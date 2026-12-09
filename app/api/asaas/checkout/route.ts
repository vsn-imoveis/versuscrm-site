import { NextResponse } from "next/server";

export const runtime = "nodejs";
type PlanCode = "start" | "essencial" | "pro" | "imobiliaria";
const validPlans = new Set<PlanCode>(["start", "essencial", "pro", "imobiliaria"]);
function validEmail(value: string) { return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value); }

async function readCrmRecord(path: string, url: string, key: string) {
  const response = await fetch(`${url.replace(/\/$/, "")}/rest/v1/${path}`, { headers: { apikey: key, Authorization: `Bearer ${key}`, Accept: "application/json" }, cache: "no-store" });
  if (!response.ok) throw new Error(`Falha ao consultar o cadastro CRM (${response.status}).`);
  return response.json();
}
async function asaasRequest(apiBase: string, apiKey: string, path: string, init: RequestInit = {}) {
  const response = await fetch(`${apiBase}${path}`, { ...init, headers: { Accept: "application/json", "Content-Type": "application/json", access_token: apiKey, ...(init.headers || {}) }, cache: "no-store" });
  const raw = await response.text(); let data: any = {};
  try { data = raw ? JSON.parse(raw) : {}; } catch { data = { rawResponse: raw.slice(0, 500) }; }
  if (!response.ok) throw new Error(`Asaas API ${response.status}: ${JSON.stringify(data.errors || data).slice(0, 500)}`);
  return data;
}
export async function POST(request: Request) {
  let stage = "request";
  try {
    const apiKey = process.env.API_KEY_ASAAS || process.env.ASAAS_API_KEY;
    if (!apiKey) return NextResponse.json({ error: "Integração Asaas não configurada no servidor." }, { status: 503 });
    stage = "validate_payload"; const body = await request.json();
    const companyId = String(body.companyId || "").trim(), name = String(body.name || "").trim(), email = String(body.email || "").trim().toLowerCase();
    const cpfCnpj = String(body.cpfCnpj || "").replace(/\D/g, ""), phone = String(body.phone || "").replace(/\D/g, "");
    const address = String(body.address || "").trim(), addressNumber = String(body.addressNumber || "").trim();
    const postalCode = String(body.postalCode || "").replace(/\D/g, ""), province = String(body.province || "").trim();
    if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(companyId)) return NextResponse.json({ error: "Identificador da conta Versus inválido. Acesse o link de contratação enviado pelo atendimento." }, { status: 400 });
    if (name.length < 3 || !validEmail(email) || ![11,14].includes(cpfCnpj.length) || phone.length < 10 || address.length < 3 || !addressNumber || postalCode.length !== 8 || province.length < 2) return NextResponse.json({ error: "Confira nome, e-mail, CPF/CNPJ, telefone e endereço." }, { status: 400 });
    stage = "validate_company";
    const supabaseUrl = process.env.SUPABASE_URL || process.env.NEXT_PUBLIC_SUPABASE_URL, serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.SUPABASE_SECRET_KEY;
    if (!supabaseUrl || !serviceKey) return NextResponse.json({ error: "Vínculo com a conta Versus não está configurado no servidor." }, { status: 503 });
    const [companies, subscriptions] = await Promise.all([
      readCrmRecord(`crm_companies?id=eq.${encodeURIComponent(companyId)}&select=id,name,contact_name,contact_email,status`, supabaseUrl, serviceKey),
      readCrmRecord(`crm_subscriptions?company_id=eq.${encodeURIComponent(companyId)}&select=plan_code,plan_name,monthly_price,status`, supabaseUrl, serviceKey),
    ]);
    const company = companies?.[0], subscription = subscriptions?.[0];
    if (!company || !subscription) return NextResponse.json({ error: "Cadastro de contratação não encontrado." }, { status: 404 });
    if (company.status !== "pending" || subscription.status !== "pending") return NextResponse.json({ error: "Esta conta não está aguardando pagamento." }, { status: 409 });
    if (String(company.contact_email || "").trim().toLowerCase() !== email) return NextResponse.json({ error: "Use o mesmo e-mail informado no cadastro do Versus CRM." }, { status: 409 });
    const planCode = String(subscription.plan_code || "").toLowerCase() as PlanCode, planName = String(subscription.plan_name || planCode), value = Number(subscription.monthly_price);
    if (!validPlans.has(planCode) || !Number.isFinite(value) || value <= 0) return NextResponse.json({ error: "Plano ou valor de assinatura inválido." }, { status: 409 });
    const production = process.env.ASAAS_ENV === "production", apiBase = production ? "https://api.asaas.com/v3" : "https://api-sandbox.asaas.com/v3";
    const checkoutBase = production ? "https://asaas.com/checkoutSession/show?id=" : "https://sandbox.asaas.com/checkoutSession/show?id=";
    const siteUrl = (process.env.NEXT_PUBLIC_SITE_URL || "https://versuscrm.com.br").replace(/\/$/, "");
    const customerExternalReference = `versuscrm-company:${companyId}`;
    stage = "lookup_asaas_customer";
    const linked = await readCrmRecord(`versus_asaas_checkout_sessions?company_id=eq.${encodeURIComponent(companyId)}&customer_id=not.is.null&select=customer_id&order=updated_at.desc&limit=1`, supabaseUrl, serviceKey);
    let customerId = linked?.[0]?.customer_id ? String(linked[0].customer_id) : "";
    if (!customerId) {
      const search = await asaasRequest(apiBase, apiKey, `/customers?externalReference=${encodeURIComponent(customerExternalReference)}&limit=10`);
      const found = Array.isArray(search.data) ? search.data.find((x: any) => x.externalReference === customerExternalReference) : null;
      if (found?.id) customerId = String(found.id);
    }
    // Recover legacy/unmapped customers by CPF/CNPJ first (canonical person/company
    // identity), then email only when the tax ID also matches. Email alone can be
    // shared by different billing entities and must not silently merge them.
    if (!customerId) {
      stage = "lookup_asaas_customer_by_cpf_cnpj";
      const byTaxId = await asaasRequest(apiBase, apiKey, `/customers?cpfCnpj=${encodeURIComponent(cpfCnpj)}&limit=100`);
      const taxMatches = Array.isArray(byTaxId.data)
        ? byTaxId.data.filter((x: any) => String(x.cpfCnpj || "").replace(/\\D/g, "") === cpfCnpj)
        : [];
      const taxMatch = taxMatches.find((x: any) => String(x.externalReference || "") === customerExternalReference) || taxMatches[0];
      if (taxMatch?.id) customerId = String(taxMatch.id);
    }
    if (!customerId) {
      stage = "lookup_asaas_customer_by_email";
      const byEmail = await asaasRequest(apiBase, apiKey, `/customers?email=${encodeURIComponent(email)}&limit=100`);
      const emailMatches = Array.isArray(byEmail.data)
        ? byEmail.data.filter((x: any) => String(x.email || "").trim().toLowerCase() === email
          && String(x.cpfCnpj || "").replace(/\\D/g, "") === cpfCnpj)
        : [];
      const exactReference = emailMatches.find((x: any) => String(x.externalReference || "") === customerExternalReference);
      const reusable = exactReference || emailMatches[0];
      if (reusable?.id) customerId = String(reusable.id);
    }
    if (!customerId) {
      stage = "create_asaas_customer";
      try {
        const created = await asaasRequest(apiBase, apiKey, "/customers", { method: "POST", body: JSON.stringify({ name, email, cpfCnpj, mobilePhone: phone, phone, address, addressNumber, postalCode, province, externalReference: customerExternalReference }) });
        if (!created?.id) throw new Error("Asaas não retornou o ID do cliente.");
        customerId = String(created.id);
      } catch (createError) {
        // Recover from an ambiguous timeout/error after Asaas may have persisted POST.
        const recovery = await asaasRequest(apiBase, apiKey, `/customers?email=${encodeURIComponent(email)}&limit=100`);
        const recovered = Array.isArray(recovery.data)
          ? recovery.data.find((x: any) => String(x.externalReference || "") === customerExternalReference)
            || recovery.data.find((x: any) => String(x.cpfCnpj || "").replace(/\\D/g, "") === cpfCnpj)
            || recovery.data.find((x: any) => String(x.email || "").trim().toLowerCase() === email && String(x.cpfCnpj || "").replace(/\\D/g, "") === cpfCnpj)
          : null;
        if (!recovered?.id) throw createError;
        customerId = String(recovered.id);
      }
    }
    if (customerId) {
      // Atualiza o cliente existente para evitar cadastros paralelos quando os dados mudam.
      stage = "update_asaas_customer";
      await asaasRequest(apiBase, apiKey, "/customers/" + encodeURIComponent(customerId), {
        method: "PUT",
        body: JSON.stringify({ name, email, cpfCnpj, mobilePhone: phone, phone, address, addressNumber, postalCode, province, externalReference: customerExternalReference }),
      });
    }
    stage = "create_checkout";
    const externalReference = `versuscrm:${planCode}:${companyId}:${Date.now()}`;
    const checkout = await asaasRequest(apiBase, apiKey, "/checkouts", { method: "POST", body: JSON.stringify({
      billingTypes: ["CREDIT_CARD"], chargeTypes: ["RECURRENT"], minutesToExpire: 60, externalReference,
      callback: { successUrl: `${siteUrl}/contratar?retorno=concluido&empresa=${encodeURIComponent(companyId)}&plano=${planCode}`, cancelUrl: `${siteUrl}/contratar?retorno=cancelado&empresa=${encodeURIComponent(companyId)}&plano=${planCode}`, expiredUrl: `${siteUrl}/contratar?retorno=expirado&empresa=${encodeURIComponent(companyId)}&plano=${planCode}` },
      items: [{ name: `Versus CRM - ${planName}`, description: `Assinatura mensal da conta ${company.name}`, quantity: 1, value }],
      // Use the already-created/reused Asaas customer ID. Sending customerData here
      // causes Checkout to treat the payer as a new inline registration instead.
      customer: customerId,
      subscription: { cycle: "MONTHLY", nextDueDate: new Date(Date.now() + 86400000).toISOString().slice(0,10) },
    }) });
    if (!checkout?.id) throw new Error("Asaas não retornou o ID do checkout.");
    stage = "persist_checkout_mapping";
    const saved = await fetch(supabaseUrl.replace(/\/$/, "") + "/rest/v1/versus_asaas_checkout_sessions", { method: "POST", headers: { apikey: serviceKey, Authorization: `Bearer ${serviceKey}`, "Content-Type": "application/json", Prefer: "resolution=merge-duplicates,return=minimal" }, body: JSON.stringify({ checkout_id: String(checkout.id), company_id: companyId, plan_code: planCode, customer_id: customerId, external_reference: externalReference, status: "created", updated_at: new Date().toISOString() }), cache: "no-store" });
    if (!saved.ok) throw new Error(`Persistência do checkout falhou: ${saved.status} ${(await saved.text()).slice(0,250)}`);
    return NextResponse.json({ checkoutUrl: `${checkoutBase}${encodeURIComponent(checkout.id)}`, checkoutId: checkout.id, customerId, environment: production ? "production" : "sandbox", companyId, planCode });
  } catch (error) {
    console.error("[asaas-checkout] failure", { stage, message: error instanceof Error ? error.message : "unknown" });
    return NextResponse.json({ error: error instanceof Error ? error.message : "Falha interna ao iniciar contratação.", code: "CHECKOUT_INTERNAL", stage }, { status: 500 });
  }
}
