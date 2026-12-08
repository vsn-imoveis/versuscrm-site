import { NextResponse } from "next/server";

export const runtime = "nodejs";

const plans = {
  start: { name: "Start", price: 34.9, property_limit: 5, photo_limit: 35, user_limit: 1 },
  essencial: { name: "Essencial", price: 67, property_limit: 50, photo_limit: 35, user_limit: 1 },
  pro: { name: "Pro", price: 119.9, property_limit: 100, photo_limit: 35, user_limit: 2 },
  imobiliaria: { name: "Imobiliária", price: 199.9, property_limit: 300, photo_limit: 35, user_limit: 5 },
} as const;

const validEmail = (s: string) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(s);

export async function POST(request: Request) {
  try {
    const body = await request.json();
    const planCode = String(body.plan || "").toLowerCase() as keyof typeof plans;
    const plan = plans[planCode];
    const name = String(body.name || "").trim();
    const email = String(body.email || "").trim().toLowerCase();
    const phone = String(body.phone || "").replace(/\D/g, "");
    if (!plan) return NextResponse.json({ error: "Plano inválido." }, { status: 400 });
    if (name.length < 3 || !validEmail(email) || phone.length < 10) return NextResponse.json({ error: "Informe nome, e-mail e telefone válidos." }, { status: 400 });

    const url = process.env.SUPABASE_URL || process.env.NEXT_PUBLIC_SUPABASE_URL;
    const key = process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.SUPABASE_SECRET_KEY;
    if (!url || !key) return NextResponse.json({ error: "Integração CRM indisponível." }, { status: 503 });
    const base = url.replace(/\/$/, "") + "/rest/v1/";
    const headers = { apikey: key, Authorization: `Bearer ${key}`, "Content-Type": "application/json", Accept: "application/json", Prefer: "return=representation" };

    // A company name is unique regardless of email. Reuse a matching pending account by normalized name,
    // and synchronize contact data and plan limits rather than attempting a duplicate insert.
    const nameLookup = await fetch(base + "crm_companies?name=eq." + encodeURIComponent(name) + "&select=id,name,slug,contact_email,status&limit=1", { headers, cache: "no-store" });
    if (!nameLookup.ok) throw new Error("Não foi possível consultar empresa existente pelo nome.");
    const namedCompanies = await nameLookup.json();
    const namedCompany = namedCompanies?.[0];
    if (namedCompany) {
      if (namedCompany.status !== "pending") {
        return NextResponse.json({ error: "Já existe uma conta ativa com esse nome. Entre em contato com o atendimento para vincular sua contratação." }, { status: 409 });
      }
      const subLookup = await fetch(base + "crm_subscriptions?company_id=eq." + encodeURIComponent(namedCompany.id) + "&status=eq.pending&select=id,plan_code&limit=1", { headers, cache: "no-store" });
      if (!subLookup.ok) throw new Error("Não foi possível consultar o plano pendente.");
      const namedSubs = await subLookup.json();
      if (namedSubs?.[0] && namedSubs[0].plan_code !== planCode) {
        // This schema enforces UNIQUE(company_id), so change the existing pending row in place.
        const updateSub = await fetch(base + "crm_subscriptions?id=eq." + encodeURIComponent(namedSubs[0].id), { method:"PATCH", headers, body:JSON.stringify({plan_code:planCode,plan_name:plan.name,monthly_price:plan.price,property_limit:plan.property_limit,photo_limit:plan.photo_limit,user_limit:plan.user_limit,status:"pending",updated_at:new Date().toISOString()}), cache:"no-store" });
        if (!updateSub.ok) {
          const detail = await updateSub.text();
          console.error("[asaas-precheckout] pending subscription update failed", updateSub.status, detail);
          return NextResponse.json({ error: "Falha ao atualizar assinatura pendente: " + detail.slice(0, 500) }, { status: 500 });
        }
      } else if (!namedSubs?.[0]) {
        const createSub = await fetch(base + "crm_subscriptions", {method:"POST",headers,body:JSON.stringify({company_id:namedCompany.id,plan_code:planCode,plan_name:plan.name,monthly_price:plan.price,property_limit:plan.property_limit,photo_limit:plan.photo_limit,user_limit:plan.user_limit,status:"pending"}),cache:"no-store"});
        if (!createSub.ok) throw new Error("Não foi possível associar o plano à conta existente.");
      }
      const updateCompany = await fetch(base + "crm_companies?id=eq." + encodeURIComponent(namedCompany.id), {method:"PATCH",headers,body:JSON.stringify({contact_name:name,contact_email:email,contact_phone:phone}),cache:"no-store"});
      if (!updateCompany.ok) throw new Error("Não foi possível atualizar os dados da conta pendente.");
      return NextResponse.json({companyId:namedCompany.id});
    }

    // Pending signup email reuse: allow switching plans by updating the same pending subscription,
    // instead of trapping the customer behind a stale plan selection.
    const lookup = await fetch(base + "crm_companies?contact_email=eq." + encodeURIComponent(email) + "&status=eq.pending&select=id,name,slug,contact_email&limit=1", { headers, cache: "no-store" });
    if (!lookup.ok) throw new Error("Não foi possível consultar o cadastro CRM.");
    const pending = await lookup.json();
    let company = pending?.[0];
    if (company) {
      const subRes = await fetch(base + "crm_subscriptions?company_id=eq." + encodeURIComponent(company.id) + "&status=eq.pending&select=id,plan_code&limit=1", { headers, cache: "no-store" });
      if (!subRes.ok) throw new Error("Não foi possível consultar a assinatura pendente.");
      const subs = await subRes.json();
      if (subs?.[0]) {
        const updateSub = await fetch(base + "crm_subscriptions?id=eq." + encodeURIComponent(subs[0].id), { method:"PATCH", headers, body:JSON.stringify({plan_code:planCode,plan_name:plan.name,monthly_price:plan.price,property_limit:plan.property_limit,photo_limit:plan.photo_limit,user_limit:plan.user_limit,status:"pending",updated_at:new Date().toISOString()}), cache:"no-store" });
        if (!updateSub.ok) { const detail = await updateSub.text(); console.error("[asaas-precheckout] email pending update failed", updateSub.status, detail); return NextResponse.json({ error: "Falha ao atualizar assinatura pendente: " + detail.slice(0, 500) }, { status: 500 }); }
      } else {
        const createSub = await fetch(base + "crm_subscriptions", {method:"POST",headers,body:JSON.stringify({company_id:company.id,plan_code:planCode,plan_name:plan.name,monthly_price:plan.price,property_limit:plan.property_limit,photo_limit:plan.photo_limit,user_limit:plan.user_limit,status:"pending"}),cache:"no-store"});
        if (!createSub.ok) throw new Error("Não foi possível associar o plano à conta pendente.");
      }
      await fetch(base + "crm_companies?id=eq." + encodeURIComponent(company.id), {method:"PATCH",headers,body:JSON.stringify({contact_name:name,contact_phone:phone}),cache:"no-store"});
      return NextResponse.json({ companyId: company.id });
    }

    const slug = "contratacao-" + crypto.randomUUID().slice(0, 12);
    const companyRes = await fetch(base + "crm_companies", { method: "POST", headers, body: JSON.stringify({ name, slug, contact_name: name, contact_email: email, contact_phone: phone, status: "pending", max_properties: plan.property_limit, max_photos_per_property: plan.photo_limit }), cache: "no-store" });
    const companyRows = await companyRes.json().catch(() => []);
    if (!companyRes.ok || !companyRows?.[0]?.id) {
      console.error("[asaas-precheckout] company insert failed", companyRes.status, companyRows);
      const dbError = Array.isArray(companyRows) ? null : companyRows as { message?: string; details?: string; hint?: string; code?: string };
      throw new Error("CRM rejeitou o cadastro" + (dbError?.code ? " [" + dbError.code + "]" : "") + ": " + (dbError?.message || "resposta inválida do banco") + (dbError?.details ? " — " + dbError.details : ""));
    }
    company = companyRows[0];
    const subRes = await fetch(base + "crm_subscriptions", { method: "POST", headers, body: JSON.stringify({ company_id: company.id, plan_code: planCode, plan_name: plan.name, monthly_price: plan.price, property_limit: plan.property_limit, photo_limit: plan.photo_limit, user_limit: plan.user_limit, status: "pending" }), cache: "no-store" });
    if (!subRes.ok) {
      const details = await subRes.text();
      // Compensating delete so a failed subscription insert does not leave an orphaned pending company.
      await fetch(base + "crm_companies?id=eq." + encodeURIComponent(company.id), { method: "DELETE", headers: { apikey: key, Authorization: `Bearer ${key}` } }).catch(() => null);
      console.error("[asaas-precheckout] subscription insert failed", subRes.status, details);
      throw new Error("Não foi possível registrar o plano escolhido no CRM.");
    }
    return NextResponse.json({ companyId: company.id });
  } catch (error) {
    console.error("[asaas-precheckout] error", error instanceof Error ? error.message : error);
    return NextResponse.json({ error: error instanceof Error ? error.message : "Falha ao iniciar cadastro." }, { status: 500 });
  }
}