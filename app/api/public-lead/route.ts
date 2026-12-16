import { NextRequest, NextResponse } from "next/server";

export const runtime = "nodejs";

const crmLeadUrl = process.env.CRM_PUBLIC_LEAD_URL || "https://versuscrm.vercel.app/api/public-lead";

export async function POST(request: NextRequest) {
  let payload: unknown;
  try {
    payload = await request.json();
  } catch {
    return NextResponse.json({ success: false, error: "Dados inválidos." }, { status: 400 });
  }

  try {
    const response = await fetch(crmLeadUrl, {
      method: "POST",
      headers: { "Content-Type": "application/json", Accept: "application/json" },
      body: JSON.stringify(payload),
      cache: "no-store",
      signal: AbortSignal.timeout(15000),
    });
    const result = await response.json().catch(() => ({
      success: false,
      error: "O CRM retornou uma resposta inválida.",
    }));
    return NextResponse.json(result, {
      status: response.status,
      headers: { "Cache-Control": "no-store" },
    });
  } catch (error) {
    console.error("[public-lead-proxy] CRM request failed", error instanceof Error ? error.message : error);
    return NextResponse.json(
      { success: false, error: "Não foi possível conectar ao atendimento agora. Tente novamente." },
      { status: 502, headers: { "Cache-Control": "no-store" } },
    );
  }
}
