import { NextResponse } from "next/server";

export const runtime = "nodejs";
type PlanCode = "start" | "essencial" | "pro" | "imobiliaria";
const plans: Record<PlanCode, { name: string; price: number; property_limit: number; photo_limit: number; user_limit: number }> = {
  start: { name: "Start", price: 34.9, property_limit: 5, photo_limit: 35, user_limit: 1 },
  essencial: { name: "Essencial", price: 67, property_limit: 50, photo_limit: 35, user_limit: 1 },
  pro: { name: "Pro", price: 119.9, property_limit: 100, photo_limit: 35, user_limit: 2 },
  imobiliaria: { name: "Imobiliária", price: 199.9, property_limit: 300, photo_limit: 35, user_limit: 5 },
};
const validEmail = (value: string) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value);
const restHeaders = (key: string) => ({ apikey: key, Authorization: `Bearer ${key}`, "Content-Type": "application/json", Accept: "application/json" });

async function asaasRequest(apiBase: string, apiKey: string, path: string, init: RequestInit = {}) {
  const response = await fetch(`${apiBase}${path}`, {
    ...init,
    headers: { Accept: "application/json", "Content-Type": "application/json", access_token: apiKey, ...(init.headers || {}) },
    cache: "no-store",
  });
  const raw = await response.text();
  let data: any = {};
  try { data = raw ? JSON.parse(raw) : {}; } catch { data = { rawResponse: raw.slice(0, 400) }; }
  if (!response.ok) throw new Error(`Asaas API ${response.status}: ${JSON.stringify(data.errors || data).slice(0, 400)}`);
  return data;
}

export async function POST(request: Request) {
  let stage = "validate";
  try {
    const body = await request.json();
    const planCode = String(body.plan || "").toLowerCase() as PlanCode;
    const plan = plans[planCode];
    const name = String(body.name || "").trim();
    const email = String(body.email || "").trim().toLowerCase();
    const cpfCnpj = String(body.cpfCnpj || "").replace(/\D/g, "");
    const phone = String(body.phone || "").replace(/\D/g, "");
    const address = String(body.address || "").trim();
    const addressNumber = String(body.addressNumber || "").trim();
    const postalCode = String(body.postalCode || "").replace(/\D/g, "");
    const province = String(body.province || "").trim();
    if (!plan) return NextResponse.json({ error: "Plano inválido." }, { status: 400 });
    if (name.length < 3 || !validEmail(email) || ![11, 14].includes(cpfCnpj.length) || phone.length < 10 ||
        address.length < 3 || !addressNumber || postalCode.length !== 8 || province.length < 2) {
      return NextResponse.json({ error: "Confira nome, e-mail, CPF/CNPJ, telefone e endereço." }, { status: 400 });
    }

    const apiKey = process.env.API_KEY_ASAAS || process.env.ASAAS_API_KEY;
    const crmUrl = process.env.CRM_SUPABASE_URL || process.env.SUPABASE_URL || process.env.NEXT_PUBLIC_SUPABASE_URL;
    const crmKey = process.env.CRM_SUPABASE_SERVICE_ROLE_KEY || process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.SUPABASE_SECRET_KEY;
    if (!apiKey) return NextResponse.json({ error: "Integração Asaas não configurada no servidor." }, { status: 503 });
    if (!crmUrl || !crmKey) return NextResponse.json({ error: "Integração de cobrança indisponível no servidor." }, { status: 503 });

    const production = process.env.ASAAS_ENV === "production";
    const apiBase = production ? "https://api.asaas.com/v3" : "https://api-sandbox.asaas.com/v3";
    const checkoutBase = production ? "https://asaas.com/checkoutSession/show?id=" : "https://sandbox.asaas.com/checkoutSession/show?id=";
    const siteUrl = (process.env.NEXT_PUBLIC_SITE_URL || "https://versuscrm.com.br").replace(/\/$/, "");
    const base = crmUrl.replace(/\/$/, "");
    const customerData = { name, email, cpfCnpj, phone, address, addressNumber, postalCode, province };
    const planData = { ...plan, code: planCode };

    // Pending billing intent only; no crm_companies, crm_subscriptions or Auth user is created here.
    stage = "lookup_existing_intent";
    const existingResponse = await fetch(`${base}/rest/v1/versus_asaas_checkout_sessions?select=id,checkout_id,customer_id,external_reference,status,customer_data,plan_code&status=in.(creating,created)&order=created_at.desc&limit=100`, {
      headers: restHeaders(crmKey), cache: "no-store",
    });
    if (!existingResponse.ok) throw new Error("Não foi possível consultar a contratação pendente.");
    const existingRows = await existingResponse.json();
    const previous = Array.isArray(existingRows) ? existingRows.find((row: any) => String(row.customer_data?.email || "").toLowerCase() === email && row.plan_code === planCode && row.status === "created" && row.checkout_id) : null;
    if (previous?.checkout_id) {
      return NextResponse.json({ checkoutUrl: `${checkoutBase}${encodeURIComponent(previous.checkout_id)}`, checkoutId: previous.checkout_id, environment: production ? "production" : "sandbox" });
    }

    stage = "reserve_billing_intent";
    const externalReference = `versuscrm-intent:${crypto.randomUUID()}`;
    const sessionInsert = await fetch(`${base}/rest/v1/versus_asaas_checkout_sessions`, {
      method: "POST",
      headers: { ...restHeaders(crmKey), Prefer: "return=representation" },
      body: JSON.stringify({ external_reference: externalReference, plan_code: planCode, customer_data: customerData, plan_data: planData, status: "creating" }),
      cache: "no-store",
    });
    if (!sessionInsert.ok) throw new Error(`Não foi possível reservar a contratação: ${(await sessionInsert.text()).slice(0, 300)}`);
    const session = (await sessionInsert.json())?.[0];
    if (!session?.id) throw new Error("O registro da cobrança não retornou identificador.");

    stage = "find_or_create_asaas_customer";
    const search = await asaasRequest(apiBase, apiKey, `/customers?email=${encodeURIComponent(email)}&limit=100`);
    const matching = Array.isArray(search.data) ? search.data.filter((row: any) => String(row.email || "").trim().toLowerCase() === email) : [];
    let customerId = String(matching[0]?.id || "");
    const customerPayload = { name, email, cpfCnpj, mobilePhone: phone, phone, address, addressNumber, postalCode, province, externalReference: `versuscrm-customer:${email}` };
    if (!customerId) {
      const created = await asaasRequest(apiBase, apiKey, "/customers", { method: "POST", body: JSON.stringify(customerPayload) });
      if (!created?.id) throw new Error("Asaas não retornou o ID do cliente.");
      customerId = String(created.id);
    } else {
      await asaasRequest(apiBase, apiKey, `/customers/${encodeURIComponent(customerId)}`, { method: "PUT", body: JSON.stringify(customerPayload) });
    }

    stage = "create_asaas_checkout";
    const checkout = await asaasRequest(apiBase, apiKey, "/checkouts", {
      method: "POST",
      body: JSON.stringify({
        billingTypes: ["CREDIT_CARD"], chargeTypes: ["RECURRENT"], minutesToExpire: 60,
        externalReference,
        callback: {
          successUrl: `${siteUrl}/contratar?retorno=concluido&referencia=${encodeURIComponent(externalReference)}&plano=${planCode}`,
          cancelUrl: `${siteUrl}/contratar?retorno=cancelado&referencia=${encodeURIComponent(externalReference)}&plano=${planCode}`,
          expiredUrl: `${siteUrl}/contratar?retorno=expirado&referencia=${encodeURIComponent(externalReference)}&plano=${planCode}`,
        },
        items: [{ name: `Versus CRM - ${plan.name}`, description: "Assinatura mensal do Versus CRM", quantity: 1, value: plan.price }],
        customerData: { name, email, cpfCnpj, phone, address, addressNumber, postalCode, province, externalReference: `versuscrm-customer:${email}` },
        subscription: { cycle: "MONTHLY", nextDueDate: new Date(Date.now() + 86400000).toISOString().slice(0, 10) },
      }),
    });
    if (!checkout?.id) throw new Error("Asaas não retornou o ID do checkout.");

    stage = "save_checkout_mapping";
    const saved = await fetch(`${base}/rest/v1/versus_asaas_checkout_sessions?id=eq.${encodeURIComponent(session.id)}`, {
      method: "PATCH",
      headers: { ...restHeaders(crmKey), Prefer: "return=minimal" },
      body: JSON.stringify({ checkout_id: String(checkout.id), customer_id: customerId, status: "created", updated_at: new Date().toISOString() }),
      cache: "no-store",
    });
    if (!saved.ok) throw new Error(`Não foi possível salvar o vínculo do checkout: ${(await saved.text()).slice(0, 300)}`);
    return NextResponse.json({ checkoutUrl: `${checkoutBase}${encodeURIComponent(checkout.id)}`, checkoutId: checkout.id, environment: production ? "production" : "sandbox" });
  } catch (error) {
    console.error("[asaas-checkout] failure", { stage, message: error instanceof Error ? error.message : "unknown" });
    return NextResponse.json({ error: error instanceof Error ? error.message : "Falha interna ao iniciar contratação.", code: "CHECKOUT_INTERNAL", stage }, { status: 500 });
  }
}
