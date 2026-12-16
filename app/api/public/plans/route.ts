import { NextResponse } from "next/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const publicPlanCodes = ["start", "essencial", "pro", "imobiliaria", "imobiliaria-essencial", "imobiliaria-pro"];

export async function GET() {
  const url = process.env.SUPABASE_URL || process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.SUPABASE_SECRET_KEY;
  if (!url || !key) {
    return NextResponse.json({ error: "Planos temporariamente indisponíveis." }, { status: 503, headers: { "Cache-Control": "no-store" } });
  }

  try {
    const endpoint = new URL("/rest/v1/crm_plans", url);
    endpoint.searchParams.set("select", "code,name,description,monthly_price,user_limit,property_limit,photo_limit,active,display_order");
    endpoint.searchParams.set("active", "eq.true");
    endpoint.searchParams.set("code", `in.(${publicPlanCodes.join(",")})`);
    endpoint.searchParams.set("order", "display_order.asc");

    const response = await fetch(endpoint, {
      headers: { apikey: key, Authorization: `Bearer ${key}`, Accept: "application/json" },
      cache: "no-store",
    });
    if (!response.ok) {
      return NextResponse.json({ error: "Planos temporariamente indisponíveis." }, { status: 502, headers: { "Cache-Control": "no-store" } });
    }

    const rows = await response.json();
    const plans = Array.isArray(rows) ? rows.filter(plan => publicPlanCodes.includes(plan.code) && plan.active === true) : [];
    return NextResponse.json(plans, { headers: { "Cache-Control": "no-store" } });
  } catch {
    return NextResponse.json({ error: "Planos temporariamente indisponíveis." }, { status: 502, headers: { "Cache-Control": "no-store" } });
  }
}
