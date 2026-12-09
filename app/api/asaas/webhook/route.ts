import { after, NextResponse } from "next/server";
import { createClient } from "@supabase/supabase-js";

export const runtime = "nodejs";
export const maxDuration = 60;

function mappedStatus(event: string) {
  if (event === "PAYMENT_CONFIRMED" || event === "PAYMENT_RECEIVED" || event === "CHECKOUT_PAID") return "active";
  if (event === "PAYMENT_OVERDUE") return "past_due";
  if (event === "PAYMENT_REFUNDED" || event === "CHECKOUT_CANCELED" || event === "CHECKOUT_EXPIRED") return "inactive";
  return null;
}
function restHeaders(key: string, prefer = "return=minimal") {
  return { apikey: key, Authorization: `Bearer ${key}`, "Content-Type": "application/json", Prefer: prefer };
}
async function patchCrm(url: string, key: string, table: string, filter: string, body: Record<string, unknown>) {
  const response = await fetch(`${url.replace(/\/$/, "")}/rest/v1/${table}?${filter}`, {
    method: "PATCH", headers: restHeaders(key), body: JSON.stringify(body), cache: "no-store",
  });
  if (!response.ok) throw new Error(`CRM update failed for ${table}: ${response.status} ${(await response.text()).slice(0, 300)}`);
}
async function provisionOwner(client: any, companyId: string) {
  const { data: companyData, error: companyError } = await client.from("crm_companies")
    .select("id,name,slug,contact_name,contact_email,status").eq("id", companyId).maybeSingle();
  const company = companyData as { id: string; name: string; slug: string; contact_name: string | null; contact_email: string | null; status: string } | null;
  if (companyError || !company) throw new Error(companyError?.message || "CRM company not found for paid checkout");
  const email = String(company.contact_email || "").trim().toLowerCase();
  if (!email) throw new Error("Company contact email is missing");

  const { data: existingUsers, error: usersError } = await client.auth.admin.listUsers({ page: 1, perPage: 1000 });
  if (usersError) throw usersError;
  const existingUser = existingUsers.users.find((u: { email?: string | null }) => String(u.email || "").trim().toLowerCase() === email);
  let user = existingUser;
  const appUrl = (process.env.NEXT_PUBLIC_CRM_APP_URL || "https://app.versuscrm.com.br").replace(/\/$/, "");
  const slug = String((company as any).slug || "").trim().toLowerCase();
  if (!slug) throw new Error("Company slug is missing; cannot build tenant login URL");
  const loginUrl = appUrl + "/" + encodeURIComponent(slug) + "/admin/painel-login.html";
  const redirectTo = appUrl + "/auth/callback?next=" + encodeURIComponent("/" + slug + "/admin/painel-login.html");
  if (!user) {
    const { data, error } = await client.auth.admin.inviteUserByEmail(email, {
      data: { company_id: companyId, company_name: company.name, role: "owner" },
      redirectTo,
    });
    if (error || !data.user) throw new Error(error?.message || "Supabase invite did not return a user");
    user = data.user;
  }
  const userId = user.id;
  const { data: membershipData, error: membershipReadError } = await client.from("crm_memberships")
    .select("company_id,role").eq("user_id", userId).maybeSingle();
  if (membershipReadError) throw membershipReadError;
  const membership = membershipData as { company_id: string; role: string } | null;
  if (membership && membership.company_id !== companyId) throw new Error("Auth email is already linked to another CRM company");
  if (!membership) {
    const profilePayload = { id: userId, full_name: company.contact_name || company.name, role: "owner" };
    const { error } = await client.from("profiles").upsert(profilePayload as any, { onConflict: "id" });
    if (error) throw error;
    const membershipPayload = { company_id: companyId, user_id: userId, role: "owner" };
    const { error: membershipError } = await client.from("crm_memberships").insert(membershipPayload as any);
    if (membershipError) throw membershipError;
  }
  const { data: permissionData, error: permissionError } = await client.from("permissions").select("key");
  if (permissionError) throw permissionError;
  const permissionCatalog = permissionData as { key: string }[] | null;
  if (permissionCatalog?.length) {
    const keys = [...new Set(permissionCatalog.map((p) => p.key).filter(Boolean))];
    const { data: currentData, error: currentError } = await client.from("user_permissions")
      .select("permission_key").eq("user_id", userId);
    if (currentError) throw currentError;
    const current = currentData as { permission_key: string }[] | null;
    const existing = new Set((current || []).map((p) => p.permission_key));
    const toInsert = keys.filter((k) => !existing.has(k)).map((permission_key) => ({ user_id: userId, permission_key, allowed: true }));
    // Preserve explicit permission choices; only create missing default rows.
    if (toInsert.length) {
      const { error: insertError } = await client.from("user_permissions").insert(toInsert);
      if (insertError) throw insertError;
    }
  }
  const resendKey = process.env.RESEND_API_KEY;
  if (!resendKey) throw new Error("RESEND_API_KEY is not configured");
  const { data: linkData, error: linkError } = await client.auth.admin.generateLink({ type: "recovery", email, options: { redirectTo } });
  if (linkError || !linkData?.properties?.action_link) throw new Error(linkError?.message || "Supabase recovery link generation failed");
  const recoveryUrl = linkData.properties.action_link;
  const companyLabel = String(company.name || "sua imobiliária");
  const contactLabel = String(company.contact_name || "Olá");
  const html = `
<!doctype html><html lang="pt-BR"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Seu acesso ao Versus CRM</title></head>
<body style="margin:0;background:#f3f5f8;font-family:Arial,Helvetica,sans-serif;color:#17202a">
<table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="background:#f3f5f8;padding:32px 12px"><tr><td align="center">
<table role="presentation" width="600" cellspacing="0" cellpadding="0" style="max-width:600px;width:100%;background:#ffffff;border:1px solid #e5e8ed;border-radius:16px;overflow:hidden">
<tr><td style="background:#081b2b;padding:30px 36px;text-align:center"><div style="font-size:28px;letter-spacing:3px;font-weight:800;color:#f0cb70">VERSUS CRM</div><div style="font-size:11px;letter-spacing:3px;color:#dce3ea;margin-top:8px">GESTÃO IMOBILIÁRIA INTELIGENTE</div></td></tr>
<tr><td style="padding:36px">
<div style="font-size:12px;letter-spacing:2px;font-weight:bold;color:#b58b37">ACESSO LIBERADO</div>
<h1 style="font-size:27px;line-height:1.3;margin:12px 0 18px;color:#17202a">Bem-vindo(a) ao Versus CRM!</h1>
<p style="font-size:16px;line-height:1.7;margin:0 0 14px">${contactLabel}, seu acesso para <strong>${companyLabel}</strong> está pronto.</p>
<p style="font-size:15px;line-height:1.7;color:#596575;margin:0 0 24px">Use o botão abaixo para abrir o painel da sua imobiliária. Para definir sua senha, clique no link de criação/recuperação.</p>
<div style="text-align:center;margin:28px 0"><a href="${loginUrl}" style="display:inline-block;background:#d4ad58;color:#17202a;padding:15px 28px;border-radius:9px;text-decoration:none;font-weight:bold;font-size:15px">ACESSAR MEU PAINEL</a></div>
<div style="background:#f7f8fa;border:1px solid #e7eaf0;border-radius:10px;padding:18px"><p style="font-size:14px;font-weight:bold;margin:0 0 8px">Primeiro acesso ou senha esquecida?</p><p style="font-size:14px;line-height:1.6;margin:0">Na tela de login, informe seu e-mail e clique em <strong>“Esqueci minha senha”</strong>, ou use o link seguro abaixo:</p><p style="margin:18px 0 0"><a href="${recoveryUrl}" style="color:#9a7125;font-weight:bold">CRIAR / RECUPERAR MINHA SENHA</a></p></div>
<p style="font-size:13px;line-height:1.6;color:#687383;margin:24px 0 0">Se você não solicitou este acesso, ignore esta mensagem.</p>
</td></tr><tr><td style="background:#f7f8fa;padding:20px 36px;text-align:center;color:#788291;font-size:12px;line-height:1.6">Versus CRM · Gestão imobiliária inteligente<br>suporte@versuscrm.com.br</td></tr>
</table></td></tr></table></body></html>`;
  const mailResponse = await fetch("https://api.resend.com/emails", { method: "POST", headers: { Authorization: "Bearer " + resendKey, "Content-Type": "application/json" }, body: JSON.stringify({ from: process.env.RESEND_FROM_EMAIL || "Versus CRM <suporte@versuscrm.com.br>", to: [email], subject: "Bem-vindo ao Versus CRM — seu acesso está pronto", html }), cache: "no-store" });
  if (!mailResponse.ok) throw new Error("Resend welcome email failed: " + mailResponse.status + " " + (await mailResponse.text()).slice(0,300));
  return { userId, email, loginUrl };
}

export async function POST(request: Request) {
  const expectedRaw = process.env.ASAAS_WEBHOOK_TOKEN;
  const suppliedRaw = request.headers.get("asaas-access-token");
  // Normalize accidental whitespace from Vercel/Asaas configuration, without weakening auth.
  const expected = expectedRaw?.trim();
  const supplied = suppliedRaw?.trim();
  if (!expected || !supplied || supplied !== expected) {
    // Safe diagnostics only: never log either secret or its contents.
    const reason = !expected ? "server_token_missing" : !supplied ? "request_header_missing" : "token_mismatch";
    console.warn("[asaas-webhook] auth rejected", {
      reason,
      expectedConfigured: Boolean(expectedRaw),
      headerPresent: suppliedRaw !== null,
      expectedLength: expected?.length ?? 0,
      receivedLength: supplied?.length ?? 0,
    });
    return NextResponse.json({ error: "Unauthorized", code: reason }, { status: 401 });
  }

  const url = process.env.CRM_SUPABASE_URL || process.env.SUPABASE_URL || process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.CRM_SUPABASE_SERVICE_ROLE_KEY || process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.SUPABASE_SECRET_KEY;
  if (!url || !key) return NextResponse.json({ error: "CRM Supabase service credentials not configured" }, { status: 503 });

  let payload: any;
  try { payload = await request.json(); } catch { return NextResponse.json({ error: "Invalid JSON" }, { status: 400 }); }

  const event = String(payload?.event || "");
  const payment = payload?.payment || {};
  const checkout = payload?.checkout || {};
  const subscriptionId = String(payment.subscription || payload?.subscription?.id || checkout.subscription?.id || "");
  const customerId = String(payment.customer || payload?.customer?.id || checkout.customer?.id || "");
  const externalReference = String(payment.externalReference || payload?.subscription?.externalReference || checkout.externalReference || payload?.checkoutSession?.externalReference || payload?.externalReference || "");
  const eventId = String(payload?.id || [event, payment.id || checkout.id || subscriptionId, payment.status || checkout.status || ""].join(":"));
  const match = externalReference.match(/^versuscrm:(start|essencial|pro|imobiliaria):([0-9a-f-]{36}):/i);
  let planCode: string | null = match?.[1]?.toLowerCase() || null;
  let companyId: string | null = match?.[2] || null;
  const status = mappedStatus(event);
  const base = url.replace(/\/$/, "");
  const crm = createClient(base, key, { auth: { persistSession: false, autoRefreshToken: false } });

  try {
    const eventResponse = await fetch(`${base}/rest/v1/versus_asaas_webhook_events`, {
      method: "POST", headers: restHeaders(key, "resolution=ignore-duplicates,return=representation"),
      body: JSON.stringify({ event_id: eventId, event, payment_id: payment.id || checkout.id || null, subscription_id: subscriptionId || null, payload }),
      cache: "no-store",
    });
    if (!eventResponse.ok) throw new Error(`Event persistence failed: ${eventResponse.status}`);
    const inserted = await eventResponse.json();
    // Mesmo evento pode ser reenviado após falha no processamento diferido.
    // Não interromper aqui: provisionOwner/envio de e-mail precisam poder ser reexecutados.
    if (!Array.isArray(inserted) || inserted.length === 0) {
      console.warn("[asaas-webhook] duplicate event; retrying idempotent processing", { eventId, event });
    }
  } catch (error) {
    console.error("[asaas-webhook] durable event persistence failed", error instanceof Error ? error.message : "unknown");
    return NextResponse.json({ error: "Could not persist webhook event" }, { status: 503 });
  }

  after(async () => {
    try {
      if (!["PAYMENT_CONFIRMED", "PAYMENT_RECEIVED"].includes(event)) return;
      if (!payment.id || !customerId) throw new Error("Missing paid payment/customer identifiers");
      const asaasKey = process.env.API_KEY_ASAAS || process.env.ASAAS_API_KEY;
      if (!asaasKey) throw new Error("Asaas API key is not configured for payment verification");
      const apiBase = process.env.ASAAS_ENV === "production" ? "https://api.asaas.com/v3" : "https://api-sandbox.asaas.com/v3";
      const canonicalResponse = await fetch(`${apiBase}/payments/${encodeURIComponent(String(payment.id))}`, {
        headers: { Accept: "application/json", access_token: asaasKey }, cache: "no-store",
      });
      if (!canonicalResponse.ok) throw new Error("Could not verify the payment directly with Asaas");
      const canonicalPayment = await canonicalResponse.json();
      if (!["CONFIRMED", "RECEIVED"].includes(String(canonicalPayment.status || ""))) throw new Error("Asaas API does not report a paid payment");
      if (String(canonicalPayment.customer || "") !== customerId) throw new Error("Asaas API customer does not match webhook");
      if (String(canonicalPayment.externalReference || "") !== externalReference) throw new Error("Asaas API externalReference does not match webhook");

      const lookup = await fetch(`${base}/rest/v1/versus_asaas_checkout_sessions?external_reference=eq.${encodeURIComponent(externalReference)}&select=id,external_reference,plan_code,customer_id,customer_data,plan_data,status,company_id&limit=1`, { headers: restHeaders(key), cache: "no-store" });
      if (!lookup.ok) throw new Error("Could not find billing intent: " + lookup.status);
      const session = (await lookup.json())?.[0];
      if (!session) throw new Error("No billing intent matches the payment externalReference");
      if (session.customer_id && String(session.customer_id) !== customerId) throw new Error("Asaas customer mismatch");
      const receivedAmount = Number(canonicalPayment.value), expectedAmount = Number(session.plan_data?.price);
      if (!Number.isFinite(receivedAmount) || !Number.isFinite(expectedAmount) || Math.round(receivedAmount * 100) !== Math.round(expectedAmount * 100)) throw new Error("Paid amount does not match plan amount");

      let companyId = session.company_id ? String(session.company_id) : "";
      if (!companyId) {
        const data = session.customer_data || {}, plan = session.plan_data || {};
        const contactName = String(data.name || "").trim(), email = String(data.email || "").trim().toLowerCase();
        if (!contactName || !email) throw new Error("Billing intent has no customer name/email");
        const slugBase = contactName.normalize("NFD").replace(/[\\u0300-\\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 42) || "cliente";
        const slug = `${slugBase}-${crypto.randomUUID().slice(0, 8)}`;
        const { data: createdCompany, error: companyError } = await crm.from("crm_companies").insert({
          name: contactName, slug, contact_name: contactName, contact_email: email,
          contact_phone: String(data.phone || ""), status: "pending",
          max_properties: Number(plan.property_limit), max_photos_per_property: Number(plan.photo_limit),
        }).select("id").single();
        if (companyError || !createdCompany) throw new Error(companyError?.message || "Could not create CRM company");
        companyId = String(createdCompany.id);
        const { error: subError } = await crm.from("crm_subscriptions").insert({
          company_id: companyId, plan_code: session.plan_code, plan_name: String(plan.name || session.plan_code),
          monthly_price: expectedAmount, property_limit: Number(plan.property_limit),
          photo_limit: Number(plan.photo_limit), user_limit: Number(plan.user_limit), status: "pending",
        });
        if (subError) {
          await crm.from("crm_companies").delete().eq("id", companyId);
          throw new Error("Could not create CRM subscription: " + subError.message);
        }
        const linked = await fetch(`${base}/rest/v1/versus_asaas_checkout_sessions?id=eq.${encodeURIComponent(session.id)}&company_id=is.null`, {
          method: "PATCH", headers: restHeaders(key),
          body: JSON.stringify({ company_id: companyId, status: "paid", payment_id: String(payment.id), subscription_id: subscriptionId || null, paid_at: new Date().toISOString(), updated_at: new Date().toISOString() }),
          cache: "no-store",
        });
        if (!linked.ok) throw new Error("Could not link paid billing intent to the CRM tenant");
      }

      await patchCrm(base, key, "crm_subscriptions", `company_id=eq.${encodeURIComponent(companyId)}&plan_code=eq.${encodeURIComponent(session.plan_code)}`, {
        status: "active", billing_provider: "asaas", provider_customer_id: customerId,
        provider_subscription_id: subscriptionId || null, updated_at: new Date().toISOString(),
      });
      await patchCrm(base, key, "crm_companies", `id=eq.${encodeURIComponent(companyId)}`, { status: "active", updated_at: new Date().toISOString() });
      await provisionOwner(crm, companyId);
      const finalize = await fetch(`${base}/rest/v1/versus_asaas_checkout_sessions?id=eq.${encodeURIComponent(session.id)}`, {
        method: "PATCH", headers: restHeaders(key),
        body: JSON.stringify({ status: "provisioned", company_id: companyId, payment_id: String(payment.id), subscription_id: subscriptionId || null, provisioned_at: new Date().toISOString(), updated_at: new Date().toISOString() }),
        cache: "no-store",
      });
      if (!finalize.ok) throw new Error("Could not finalize billing session");
      await fetch(`${base}/rest/v1/versus_asaas_webhook_events?event_id=eq.${encodeURIComponent(eventId)}`, {
        method: "PATCH", headers: restHeaders(key), body: JSON.stringify({ processed_at: new Date().toISOString(), processing_error: null }), cache: "no-store",
      });
    } catch (error) {
      const message = error instanceof Error ? error.message : "unknown";
      console.error("[asaas-webhook] provisioning failed", { eventId, message });
      await fetch(`${base}/rest/v1/versus_asaas_webhook_events?event_id=eq.${encodeURIComponent(eventId)}`, {
        method: "PATCH", headers: restHeaders(key), body: JSON.stringify({ processing_error: message.slice(0, 1000) }), cache: "no-store",
      }).catch(() => null);
    }
  });
  return NextResponse.json({ received: true, queued: true, event }, { status: 200 });
}
