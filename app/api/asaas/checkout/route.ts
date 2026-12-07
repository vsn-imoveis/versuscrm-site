import { NextResponse } from "next/server";

export const runtime = "nodejs";

const PLANS = {
  start: { name: "Start", value: 34.9 },
  essencial: { name: "Essencial", value: 67 },
  pro: { name: "Pro", value: 119.9 },
  imobiliaria: { name: "Imobiliária", value: 199.9 },
} as const;

type PlanCode = keyof typeof PLANS;

function validEmail(value: string) {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value);
}

export async function POST(request: Request) {
  let stage = "request";
  try {
    console.info("[asaas-checkout] request received");
    const apiKey = process.env.API_KEY_ASAAS || process.env.ASAAS_API_KEY;
    if (!apiKey) {
      return NextResponse.json({ error: "Integração Asaas não configurada no servidor." }, { status: 503 });
    }

    stage = "validate_payload";
    const body = await request.json();
    const planCode = String(body.plan || "").toLowerCase() as PlanCode;
    const plan = PLANS[planCode];
    const name = String(body.name || "").trim();
    const email = String(body.email || "").trim().toLowerCase();
    const cpfCnpj = String(body.cpfCnpj || "").replace(/\D/g, "");
    const phone = String(body.phone || "").replace(/\D/g, "");
    const address = String(body.address || "").trim();
    const addressNumber = String(body.addressNumber || "").trim();
    const postalCode = String(body.postalCode || "").replace(/\D/g, "");
    const province = String(body.province || "").trim();

    if (!plan) return NextResponse.json({ error: "Plano inválido." }, { status: 400 });
    if (name.length < 3 || !validEmail(email) || ![11, 14].includes(cpfCnpj.length) || phone.length < 10 || address.length < 3 || addressNumber.length < 1 || postalCode.length !== 8 || province.length < 2) {
      return NextResponse.json({ error: "Confira nome, e-mail, CPF/CNPJ e telefone." }, { status: 400 });
    }

    // Sandbox is the safe default. Production is enabled only by an explicit server-side setting.
    const environment = process.env.ASAAS_ENV === "production" ? "production" : "sandbox";
    const apiBase = environment === "production" ? "https://api.asaas.com/v3" : "https://api-sandbox.asaas.com/v3";
    const publicCheckoutBase = environment === "production" ? "https://asaas.com/checkoutSession/show?id=" : "https://sandbox.asaas.com/checkoutSession/show?id=";
    const siteUrl = (process.env.NEXT_PUBLIC_SITE_URL || "https://versuscrm.com.br").replace(/\/$/, "");

    stage = "asaas_fetch";
    let response: Response;
    try {
      response = await fetch(`${apiBase}/checkouts`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Accept: "application/json", access_token: apiKey },
      cache: "no-store",
      body: JSON.stringify({
        billingTypes: ["CREDIT_CARD"],
        chargeTypes: ["RECURRENT"],
        minutesToExpire: 60,
        externalReference: `versuscrm:${planCode}:${Date.now()}`,
        callback: {
          successUrl: `${siteUrl}/contratar?retorno=concluido`,
          cancelUrl: `${siteUrl}/contratar?retorno=cancelado&plano=${planCode}`,
          expiredUrl: `${siteUrl}/contratar?retorno=expirado&plano=${planCode}`,
        },
        items: [{ name: `Versus CRM - ${plan.name}`, description: "Assinatura mensal Versus CRM", quantity: 1, value: plan.value }],
        customerData: { name, email, cpfCnpj, phone, address, addressNumber, postalCode, province },
        subscription: { cycle: "MONTHLY", nextDueDate: new Date(Date.now() + 86400000).toISOString().slice(0, 10) },
      }),
      });
    } catch (networkError) {
      console.error("[asaas-checkout] upstream fetch failed", networkError instanceof Error ? networkError.message : "unknown");
      return NextResponse.json({ error: "O servidor não conseguiu conectar ao Asaas Sandbox.", code: "ASAAS_UPSTREAM_NETWORK" }, { status: 502 });
    }

    stage = "asaas_response";
    const raw = await response.text();
    let data: any;
    try { data = raw ? JSON.parse(raw) : {}; } catch { data = { rawResponse: raw.slice(0, 500) }; }
    if (!response.ok || !data.id) {
      console.error("[asaas-checkout] Asaas rejected checkout", { status: response.status, errors: data?.errors, message: data?.message });
      return NextResponse.json({ error: "Asaas recusou a criação do checkout.", asaasStatus: response.status, details: Array.isArray(data?.errors) ? data.errors.map((e: any) => ({ code: e.code, description: e.description })) : undefined }, { status: 502 });
    }
    return NextResponse.json({ checkoutUrl: `${publicCheckoutBase}${encodeURIComponent(data.id)}`, checkoutId: data.id, environment });
  } catch (error) {
    console.error("[asaas-checkout] internal failure", { stage, message: error instanceof Error ? error.message : "unknown" });
    return NextResponse.json({ error: "Falha interna ao iniciar contratação.", code: "CHECKOUT_INTERNAL", stage }, { status: 500 });
  }
}
