import { NextResponse } from "next/server";

export const runtime = "nodejs";

export async function GET(request: Request) {
  const reference = new URL(request.url).searchParams.get("referencia") || "";
  if (!/^versuscrm-intent:[0-9a-f-]{36}$/i.test(reference)) {
    return NextResponse.json({ error: "Referência inválida." }, { status: 400 });
  }
  const url = process.env.CRM_SUPABASE_URL || process.env.SUPABASE_URL || process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.CRM_SUPABASE_SERVICE_ROLE_KEY || process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.SUPABASE_SECRET_KEY;
  if (!url || !key) return NextResponse.json({ error: "CRM indisponível." }, { status: 503 });
  try {
    const base = url.replace(/\/$/, "");
    const response = await fetch(`${base}/rest/v1/versus_asaas_checkout_sessions?external_reference=eq.${encodeURIComponent(reference)}&select=status,company_id&limit=1`, {
      headers: { apikey: key, Authorization: `Bearer ${key}`, Accept: "application/json" }, cache: "no-store",
    });
    if (!response.ok) return NextResponse.json({ error: "Não foi possível consultar a contratação." }, { status: 502 });
    const rows = await response.json();
    const session = rows?.[0];
    if (!session) return NextResponse.json({ status: "pending" });
    if (session.status !== "provisioned" || !session.company_id) return NextResponse.json({ status: "pending" });
    const companyResponse = await fetch(`${base}/rest/v1/crm_companies?id=eq.${encodeURIComponent(session.company_id)}&select=slug,status&limit=1`, {
      headers: { apikey: key, Authorization: `Bearer ${key}`, Accept: "application/json" }, cache: "no-store",
    });
    if (!companyResponse.ok) return NextResponse.json({ error: "Não foi possível consultar a conta criada." }, { status: 502 });
    const company = (await companyResponse.json())?.[0];
    if (!company) return NextResponse.json({ status: "pending" });
    return NextResponse.json({ status: company.status === "active" ? "active" : "pending", slug: company.slug });
  } catch {
    return NextResponse.json({ error: "Falha ao consultar status." }, { status: 500 });
  }
}
