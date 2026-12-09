import { NextResponse } from "next/server";

export const runtime = "nodejs";

const plans = new Set(["start", "essencial", "pro", "imobiliaria"]);
const validEmail = (s: string) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(s);

// Compatibility endpoint used by the existing contract form.
// It validates the submitted information only; it deliberately does not write to the CRM.
export async function POST(request: Request) {
  try {
    const body = await request.json();
    const plan = String(body.plan || "").toLowerCase();
    const name = String(body.name || "").trim();
    const email = String(body.email || "").trim().toLowerCase();
    const phone = String(body.phone || "").replace(/\D/g, "");
    if (!plans.has(plan) || name.length < 3 || !validEmail(email) || phone.length < 10) {
      return NextResponse.json({ error: "Informe um plano, nome, e-mail e telefone válidos." }, { status: 400 });
    }
    return NextResponse.json({ valid: true });
  } catch {
    return NextResponse.json({ error: "Não foi possível validar os dados da contratação." }, { status: 400 });
  }
}
