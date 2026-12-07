import { NextResponse } from "next/server";

export const runtime = "nodejs";

type PlanCode = "start" | "essencial" | "pro" | "imobiliaria";
const validPlans = new Set<PlanCode>(["start", "essencial", "pro", "imobiliaria"]);
function validEmail(value: string) { return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value); }

async function readCrmRecord(path: string, url: string, key: string) {
  const response = await fetch(`${url.replace(/\/$/, "")}/rest/v1/${path}`, {
    headers: { apikey: key, Authorization: `Bearer ${key}`, Accept: "application/json" },
    cache: "no-store",
  });
  if (!response.ok) throw new Error(`Falha ao consultar o cadastro CRM (${response.status}).`);
  return response.json();
}

export async function POST(request: Request) {
  let stage = "request";
  try {
    const apiKey = process.env.API_KEY_ASAAS || process.env.ASAAS_API_KEY;
    if (!apiKey) return NextResponse.json({ error: "Integração Asaas não configurada no servidor." }, { status: 503 });

    stage = "validate_payload";
    const body = await request.json();
    const companyId = String(body.companyId || "").trim();
    const name = String(body.name || "").trim();
    const email = String(body.email || "").trim().toLowerCase();
    const cpfCnpj = String(body.cpfCnpj || "").replace(/\D/g, "");
    const phone = String(body.phone || "").replace(/\D/g, "");
    const address = String(body.address || "").trim();
    const addressNumber = String(body.addressNumber || "").trim();
    const postalCode = String(body.postalCode || "").replace(/\D/g, "");
    const province = String(body.province || "").trim();

    if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(companyId)) {
      return NextResponse.json({ error: "Identificador da conta Versus inválido. Acesse o link de contratação enviado pelo atendimento." }, { status: 400 });
    }
    if (name.length < 3 || !validEmail(email) || ![11, 14].includes(cpfCnpj.length) || phone.length < 10 || address.length < 3 || addressNumber.length < 1 || postalCode.length !== 8 || province.length < 2) {
      return NextResponse.json({ error: "Confira nome, e-mail, CPF/CNPJ, telefone e endereço." }, { status: 400 });
    }

    stage = "validate_company";
    const supabaseUrl = process.env.SUPABASE_URL || process.env.NEXT_PUBLIC_SUPABASE_URL;
    const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.SUPABASE_SECRET_KEY;
    if (!supabaseUrl || !serviceKey) return NextResponse.json({ error: "Vínculo com a conta Versus não está configurado no servidor." }, { status: 503 });
    const [companies, subscriptions] = await Promise.all([
      readCrmRecord(`crm_companies?id=eq.${encodeURIComponent(companyId)}&select=id,name,contact_name,contact_email,status`, supabaseUrl, serviceKey),
      readCrmRecord(`crm_subscriptions?company_id=eq.${encodeURIComponent(companyId)}&select=plan_code,plan_name,monthly_price,status,property_limit,photo_limit,user_limit`, supabaseUrl, serviceKey),
    ]);
    const company = companies?.[0];
    const subscription = subscriptions?.[0];
    if (!company || !subscription) return NextResponse.json({ error: "Cadastro de contratação não encontrado. Solicite um novo link ao atendimento." }, { status: 404 });
    if (company.status !== "pending" || subscription.status !== "pending") {
      return NextResponse.json({ error: "Esta conta não está aguardando pagamento. Entre em contato com o atendimento." }, { status: 409 });
    }
    if (String(company.contact_email || "").trim().toLowerCase() !== email) {
      return NextResponse.json({ error: "Use o mesmo e-mail informado no cadastro do Versus CRM." }, { status: 409 });
    }
    const planCode = String(subscription.plan_code || "").toLowerCase() as PlanCode;
    if (!validPlans.has(planCode)) return NextResponse.json({ error: "O plano desta conta não está disponível para cobrança automática." }, { status: 409 });
    const planName = String(subscription.plan_name || planCode);
    const value = Number(subscription.monthly_price);
    if (!Number.isFinite(value) || value <= 0) return NextResponse.json({ error: "Valor da assinatura inválido." }, { status: 409 });

    const environment = process.env.ASAAS_ENV === "production" ? "production" : "sandbox";
    const apiBase = environment === "production" ? "https://api.asaas.com/v3" : "https://api-sandbox.asaas.com/v3";
    const publicCheckoutBase = environment === "production" ? "https://asaas.com/checkoutSession/show?id=" : "https://sandbox.asaas.com/checkoutSession/show?id=";
    const siteUrl = (process.env.NEXT_PUBLIC_SITE_URL || "https://versuscrm.com.br").replace(/\/$/, "");
    const externalReference = `versuscrm:${planCode}:${companyId}:${Date.now()}`;

    stage = "asaas_fetch";
    const response = await fetch(`${apiBase}/checkouts`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Accept: "application/json", access_token: apiKey },
      cache: "no-store",
      body: JSON.stringify({
        billingTypes: ["CREDIT_CARD"],
        chargeTypes: ["RECURRENT"],
        minutesToExpire: 60,
        externalReference,
        callback: {
          successUrl: `${siteUrl}/contratar?retorno=concluido&empresa=${encodeURIComponent(companyId)}&plano=${planCode}`,
          cancelUrl: `${siteUrl}/contratar?retorno=cancelado&empresa=${encodeURIComponent(companyId)}&plano=${planCode}`,
          expiredUrl: `${siteUrl}/contratar?retorno=expirado&empresa=${encodeURIComponent(companyId)}&plano=${planCode}`,
        },
        items: [{ name: `Versus CRM - ${planName}`, description: `Assinatura mensal da conta ${company.name}`, quantity: 1, value }],
        customerData: { name, email, cpfCnpj, mobilePhone: phone, address, addressNumber, postalCode, province },
        subscription: { cycle: "MONTHLY", nextDueDate: new Date(Date.now() + 86400000).toISOString().slice(0, 10) },
      }),
    });

    stage = "asaas_response";
    const raw = await response.text();
    let data: any;
    try { data = raw ? JSON.parse(raw) : {}; } catch { data = { rawResponse: raw.slice(0, 500) }; }
    if (!response.ok || !data.id) {
      console.error("[asaas-checkout] Asaas rejected checkout", { status: response.status, errors: data?.errors, message: data?.message });
      return NextResponse.json({ error: "Asaas recusou a criação do checkout.", asaasStatus: response.status, details: Array.isArray(data?.errors) ? data.errors.map((e: any) => ({ code: e.code, description: e.description })) : undefined }, { status: 502 });
    }
    stage = "persist_checkout_mapping";
    const mappingResponse = await fetch(supabaseUrl.replace(/\/$/, "") + "/rest/v1/versus_asaas_checkout_sessions", {
      method: "POST",
      headers: { apikey: serviceKey, Authorization: `Bearer ${serviceKey}`, "Content-Type": "application/json", Prefer: "resolution=merge-duplicates,return=minimal" },
      body: JSON.stringify({ checkout_id: String(data.id), company_id: companyId, plan_code: planCode, external_reference: externalReference, status: "created", updated_at: new Date().toISOString() }),
      cache: "no-store",
    });
    if (!mappingResponse.ok) throw new Error("Checkout mapping persistence failed: " + mappingResponse.status + " " + (await mappingResponse.text()).slice(0, 250));
    return NextResponse.json({ checkoutUrl: `${publicCheckoutBase}${encodeURIComponent(data.id)}`, checkoutId: data.id, environment, companyId, planCode });
  } catch (error) {
    console.error("[asaas-checkout] failure", { stage, message: error instanceof Error ? error.message : "unknown" });
    return NextResponse.json({ error: error instanceof Error ? error.message : "Falha interna ao iniciar contratação.", code: "CHECKOUT_INTERNAL", stage }, { status: 500 });
  }
}
