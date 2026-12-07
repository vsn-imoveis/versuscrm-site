import { NextResponse } from "next/server";

export const runtime = "nodejs";

function mappedStatus(event: string) {
  if (event === "PAYMENT_CONFIRMED" || event === "PAYMENT_RECEIVED") return "active";
  if (event === "PAYMENT_OVERDUE") return "past_due";
  if (event === "PAYMENT_REFUNDED" || event === "PAYMENT_DELETED") return "inactive";
  return null;
}
function restHeaders(key: string, prefer = "return=minimal") {
  return { apikey: key, Authorization: `Bearer ${key}`, "Content-Type": "application/json", Prefer: prefer };
}
async function patchCrm(url: string, key: string, table: string, filter: string, body: Record<string, unknown>) {
  const response = await fetch(`${url.replace(/\\/$/, "")}/rest/v1/${table}?${filter}`, {
    method: "PATCH", headers: restHeaders(key), body: JSON.stringify(body), cache: "no-store",
  });
  if (!response.ok) throw new Error(`CRM update failed for ${table}: ${response.status} ${(await response.text()).slice(0, 300)}`);
}

export async function POST(request: Request) {
  const expected = process.env.ASAAS_WEBHOOK_TOKEN;
  const supplied = request.headers.get("asaas-access-token");
  if (!expected || !supplied || supplied !== expected) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const url = process.env.SUPABASE_URL || process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.SUPABASE_SECRET_KEY;
  if (!url || !key) return NextResponse.json({ error: "Webhook storage not configured" }, { status: 503 });

  let payload: any;
  try { payload = await request.json(); } catch { return NextResponse.json({ error: "Invalid JSON" }, { status: 400 }); }

  const event = String(payload?.event || "");
  const payment = payload?.payment || {};
  const subscriptionId = String(payment.subscription || payload?.subscription?.id || "");
  const customerId = String(payment.customer || payload?.customer?.id || "");
  const externalReference = String(payment.externalReference || payload?.subscription?.externalReference || "");
  const eventId = String(payload?.id || [event, payment.id || subscriptionId, payment.status || ""].join(":"));
  const match = externalReference.match(/^versuscrm:(start|essencial|pro|imobiliaria):([0-9a-f-]{36}):/i);
  const planCode = match?.[1]?.toLowerCase() || null;
  const companyId = match?.[2] || null;
  const status = mappedStatus(event);
  const base = url.replace(/\\/$/, "");

  try {
    const eventResponse = await fetch(`${base}/rest/v1/versus_asaas_webhook_events`, {
      method: "POST", headers: restHeaders(key, "resolution=ignore-duplicates,return=minimal"),
      body: JSON.stringify({ event_id: eventId, event, payment_id: payment.id || null, subscription_id: subscriptionId || null, payload }),
      cache: "no-store",
    });
    if (!eventResponse.ok) throw new Error(`Event persistence failed: ${eventResponse.status}`);

    if (status && companyId && planCode) {
      await patchCrm(base, key, "crm_subscriptions", `company_id=eq.${encodeURIComponent(companyId)}&plan_code=eq.${encodeURIComponent(planCode)}`, {
        status,
        billing_provider: "asaas",
        provider_customer_id: customerId || null,
        provider_subscription_id: subscriptionId || null,
        updated_at: new Date().toISOString(),
      });
      if (status === "active") {
        await patchCrm(base, key, "crm_companies", `id=eq.${encodeURIComponent(companyId)}&status=eq.pending`, { status: "active", updated_at: new Date().toISOString() });
      } else if (status === "inactive") {
        await patchCrm(base, key, "crm_companies", `id=eq.${encodeURIComponent(companyId)}`, { status: "suspended", updated_at: new Date().toISOString() });
      }
    }
    return NextResponse.json({ received: true, event, status: status || "recorded", companyLinked: Boolean(companyId && planCode) });
  } catch (error) {
    console.error("[asaas-webhook] processing failed", error instanceof Error ? error.message : "unknown");
    return NextResponse.json({ error: "Processing failed" }, { status: 503 });
  }
}
