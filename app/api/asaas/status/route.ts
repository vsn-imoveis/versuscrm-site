import { NextResponse } from "next/server";

export const runtime = "nodejs";

export async function GET(request: Request) {
  const companyId = new URL(request.url).searchParams.get("empresa") || "";
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(companyId)) {
    return NextResponse.json({ error: "Identificador inválido." }, { status: 400 });
  }
  const url = process.env.CRM_SUPABASE_URL || process.env.SUPABASE_URL || process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.CRM_SUPABASE_SERVICE_ROLE_KEY || process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.SUPABASE_SECRET_KEY;
  if (!url || !key) return NextResponse.json({ error: "CRM indisponível." }, { status: 503 });
  const headers = { apikey: key, Authorization: `Bearer ${key}`, Accept: "application/json" };
  try {
    const base = url.replace(/\/$/, "");
    const [companies, subscriptions] = await Promise.all([
      fetch(`${base}/rest/v1/crm_companies?id=eq.${encodeURIComponent(companyId)}&select=id,status,slug`, { headers, cache: "no-store" }),
      fetch(`${base}/rest/v1/crm_subscriptions?company_id=eq.${encodeURIComponent(companyId)}&select=status,plan_name,plan_code&limit=1`, { headers, cache: "no-store" }),
    ]);
    if (!companies.ok || !subscriptions.ok) return NextResponse.json({ error: "Não foi possível consultar a contratação." }, { status: 502 });
    const companyRows = await companies.json();
    const subscriptionRows = await subscriptions.json();
    if (!companyRows?.[0] || !subscriptionRows?.[0]) return NextResponse.json({ status: "pending" });
    return NextResponse.json({ companyStatus: companyRows[0].status, subscriptionStatus: subscriptionRows[0].status, slug: companyRows[0].slug, plan: subscriptionRows[0].plan_name, planCode: subscriptionRows[0].plan_code });
  } catch {
    return NextResponse.json({ error: "Falha ao consultar status." }, { status: 500 });
  }
}
