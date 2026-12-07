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
  try {
    const apiKey = process.env.API_KEY_ASAAS || process.env.ASAAS_API_KEY;
    if (!apiKey) {
      return NextResponse.json({ error: "Integração Asaas não configurada no servidor." }, { status: 503 });
    }

    const body = await request.json();
    const planCode = String(body.plan || "").toLowerCase() as PlanCode;
    const plan = PLANS[planCode];
    const name = String(body.name || "").trim();
    const email = String(body.email || "").trim().toLowerCase();
    const cpfCnpj = String(body.cpfCnpj || "").replace(/\D/g, "");
    const phone = String(body.phone || "").replace(/\D/g, "");

    if (!plan) return NextResponse.json({ error: "Plano inválido." }, { status: 400 });
    if (name.length < 3 || !validEmail(email) || ![11, 14].includes(cpfCnpj.length) || phone.length < 10) {
      return NextResponse.json({ error: "Confira nome, e-mail, CPF/CNPJ e telefone." }, { status: 400 });
    }

    // Sandbox is the safe default. Production is enabled only by an explicit server-side setting.
    const environment = process.env.ASAAS_ENV === "production" ? "production" : "sandbox";
    const apiBase = environment === "production" ? "https://api.asaas.com/v3" : "https://api-sandbox.asaas.com/v3";
    const publicCheckoutBase = environment === "production" ? "https://asaas.com/checkoutSession/show?id=" : "https://sandbox.asaas.com/checkoutSession/show?id=";
    const siteUrl = (process.env.NEXT_PUBLIC_SITE_URL || "https://versuscrm.com.br").replace(/\/$/, "");

    const response = await fetch(`${apiBase}/checkouts`, {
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
        customerData: { name, email, cpfCnpj, phone },
        subscription: { cycle: "MONTHLY", nextDueDate: new Date(Date.now() + 86400000).toISOString().slice(0, 10) },
      }),
    });

    const data = await response.json();
    if (!response.ok || !data.id) {
      console.error("Asaas checkout error", response.status, data);
      return NextResponse.json({ error: "Não foi possível abrir o checkout. Tente novamente." }, { status: 502 });
    }
    return NextResponse.json({ checkoutUrl: `${publicCheckoutBase}${encodeURIComponent(data.id)}`, checkoutId: data.id, environment });
  } catch {
    return NextResponse.json({ error: "Falha ao iniciar contratação." }, { status: 500 });
  }
}
