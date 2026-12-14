import { NextResponse } from "next/server";

export const runtime = "nodejs";

const publicPlanCodes = new Set(["start", "essencial", "pro", "imobiliaria"]);

const validEmail = (s: string) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(s);

export async function POST(request: Request) {
  try {
    const body = await request.json();
    const planCode = String(body.plan || "").toLowerCase();
    const name = String(body.name || "").trim();
    const email = String(body.email || "").trim().toLowerCase();
    const phone = String(body.phone || "").replace(/\D/g, "");
    if (!publicPlanCodes.has(planCode)) return NextResponse.json({ error: "Plano inválido." }, { status: 400 });
    if (name.length < 3 || !validEmail(email) || phone.length < 10) return NextResponse.json({ error: "Informe nome, e-mail e telefone válidos." }, { status: 400 });

    const url = process.env.SUPABASE_URL || process.env.NEXT_PUBLIC_SUPABASE_URL;
    const key = process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.SUPABASE_SECRET_KEY;
    if (!url || !key) return NextResponse.json({ error: "Integração CRM indisponível." }, { status: 503 });
    const base = url.replace(/\/$/, "") + "/rest/v1/";
    const headers = { apikey: key, Authorization: `Bearer ${key}`, "Content-Type": "application/json", Accept: "application/json", Prefer: "return=representation" };
    const planResponse = await fetch(base + "crm_plans?code=eq." + encodeURIComponent(planCode) + "&active=eq.true&select=code,name,monthly_price,property_limit,photo_limit,user_limit&limit=1", { headers, cache: "no-store" });
    if (!planResponse.ok) throw new Error("Não foi possível consultar o plano selecionado.");
    const planRow = (await planResponse.json())?.[0];
    if (!planRow) return NextResponse.json({ error: "Este plano não está disponível para contratação." }, { status: 400 });
    const plan = { name: String(planRow.name || ""), price: Number(planRow.monthly_price), property_limit: Number(planRow.property_limit), photo_limit: Number(planRow.photo_limit), user_limit: Number(planRow.user_limit) };
    if (!plan.name || !Number.isFinite(plan.price) || plan.price <= 0 || !Number.isInteger(plan.property_limit) || plan.property_limit < 1 || !Number.isInteger(plan.photo_limit) || plan.photo_limit < 1 || !Number.isInteger(plan.user_limit) || plan.user_limit < 1) throw new Error("O plano selecionado possui preço ou limites inválidos.");

    // Prevent parallel checkout requests for the same normalized email from creating
    // separate pending tenant rows. A single pending company is reused by email.
    const allEmailRows = await fetch(base + "crm_companies?contact_email=eq." + encodeURIComponent(email) + "&select=id,name,slug,contact_email,status&order=created_at.desc&limit=20", { headers, cache: "no-store" });
    if (!allEmailRows.ok) throw new Error("Não foi possível verificar cadastros existentes por e-mail.");
    const emailCompanies = await allEmailRows.json();
    const pendingCompanyExisting = emailCompanies.find((row:any)=>String(row.status).toLowerCase()==="pending");
    const activeCompanyExisting = emailCompanies.find((row:any)=>String(row.status).toLowerCase()==="active");
    if (activeCompanyExisting && !pendingCompanyExisting) {
      return NextResponse.json({ error: "Este e-mail já possui uma conta ativa. Acesse o painel ou use Recuperar senha.", code: "EMAIL_ALREADY_ACTIVE" }, { status: 409 });
    }
    // Resolve pending checkout by normalized email first. Never create/update a second
    // Asaas customer from a name-only match; names are not unique identifiers.
    const lookup = await fetch(base + "crm_companies?contact_email=eq." + encodeURIComponent(email) + "&select=id,name,slug,contact_email,status&order=created_at.desc&limit=20", { headers, cache: "no-store" });
    if (!lookup.ok) throw new Error("Não foi possível consultar contratação pendente.");
    const pendingRows = await lookup.json();
    const pendingCompany = pendingRows?.find((row: any) => String(row.status).toLowerCase() === "pending");
    if (pendingCompany) {
      const subRes = await fetch(base + "crm_subscriptions?company_id=eq." + encodeURIComponent(pendingCompany.id) + "&select=id,plan_code,status&limit=1", { headers, cache: "no-store" });
      if (!subRes.ok) throw new Error("Não foi possível consultar assinatura pendente.");
      const existingSub = (await subRes.json())?.[0];
      if (existingSub && existingSub.status !== "pending") return NextResponse.json({ error: "Este e-mail já possui uma assinatura não pendente. Entre em contato com o suporte." }, { status: 409 });
      const subscriptionPayload = {plan_code:planCode,plan_name:plan.name,monthly_price:plan.price,property_limit:plan.property_limit,photo_limit:plan.photo_limit,user_limit:plan.user_limit,status:"pending",updated_at:new Date().toISOString()};
      const subWrite = existingSub
        ? await fetch(base + "crm_subscriptions?id=eq." + encodeURIComponent(existingSub.id), {method:"PATCH",headers,body:JSON.stringify(subscriptionPayload),cache:"no-store"})
        : await fetch(base + "crm_subscriptions", {method:"POST",headers,body:JSON.stringify({...subscriptionPayload,company_id:pendingCompany.id}),cache:"no-store"});
      if (!subWrite.ok) { const detail=await subWrite.text(); console.error("[asaas-precheckout] subscription upsert failed",subWrite.status,detail); return NextResponse.json({error:"Falha ao sincronizar assinatura pendente: "+detail.slice(0,400)},{status:500}); }
      const companyWrite=await fetch(base+"crm_companies?id=eq."+encodeURIComponent(pendingCompany.id),{method:"PATCH",headers,body:JSON.stringify({contact_name:name,contact_phone:phone,max_properties:plan.property_limit,max_photos_per_property:plan.photo_limit}),cache:"no-store"});
      if(!companyWrite.ok){const detail=await companyWrite.text();throw new Error("Não foi possível atualizar dados pendentes: "+detail.slice(0,300));}
      return NextResponse.json({companyId:pendingCompany.id});
    }

    const slug = "contratacao-" + crypto.randomUUID().slice(0, 12);
    const companyRes = await fetch(base + "crm_companies", { method: "POST", headers, body: JSON.stringify({ name, slug, contact_name: name, contact_email: email, contact_phone: phone, status: "pending", max_properties: plan.property_limit, max_photos_per_property: plan.photo_limit }), cache: "no-store" });
    const companyRows = await companyRes.json().catch(() => []);
    if (!companyRes.ok || !companyRows?.[0]?.id) {
      console.error("[asaas-precheckout] company insert failed", companyRes.status, companyRows);
      const dbError = Array.isArray(companyRows) ? null : companyRows as { message?: string; details?: string; hint?: string; code?: string };
      throw new Error("CRM rejeitou o cadastro" + (dbError?.code ? " [" + dbError.code + "]" : "") + ": " + (dbError?.message || "resposta inválida do banco") + (dbError?.details ? " — " + dbError.details : ""));
    }
    const company = companyRows[0];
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