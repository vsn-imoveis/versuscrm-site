"use client";

import { FormEvent, Suspense, useState } from "react";
import { useSearchParams } from "next/navigation";

const planNames: Record<string,string> = { start:"Start", essencial:"Essencial", pro:"Pro", imobiliaria:"Imobiliária" };

function ContratarForm() {
  const params = useSearchParams();
  const plan = (params.get("plano") || "start").toLowerCase();
  const [busy,setBusy] = useState(false);
  const [error,setError] = useState("");
  const retorno = params.get("retorno");

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); setBusy(true); setError("");
    const form = new FormData(event.currentTarget);
    try {
      const response = await fetch("/api/asaas/checkout", { method:"POST", headers:{"Content-Type":"application/json"}, body:JSON.stringify({plan,name:form.get("name"),email:form.get("email"),cpfCnpj:form.get("cpfCnpj"),phone:form.get("phone"),address:form.get("address"),addressNumber:form.get("addressNumber"),postalCode:form.get("postalCode"),province:form.get("province")}) });
      const data = await response.json();
      if (!response.ok || !data.checkoutUrl) { const details = Array.isArray(data.details) ? data.details.map((item: {code?:string;description?:string}) => [item.code,item.description].filter(Boolean).join(": ")).join(" | ") : ""; throw new Error([data.error || "Não foi possível iniciar o checkout.", data.asaasStatus ? `HTTP Asaas ${data.asaasStatus}` : "", details].filter(Boolean).join(" — ")); }
      window.location.assign(data.checkoutUrl);
    } catch (e) { setError(e instanceof Error ? e.message : "Erro inesperado."); setBusy(false); }
  }

  return <main style={{minHeight:"100vh",background:"#050d1c",color:"#f3f5f9",fontFamily:"system-ui",padding:"40px 20px"}}>
    <div style={{maxWidth:560,margin:"0 auto",background:"#0b1830",border:"1px solid #293b55",borderRadius:22,padding:28}}>
      <a href="/" style={{color:"#f3cf7a",textDecoration:"none"}}>← Versus CRM</a>
      <h1 style={{fontSize:32,margin:"22px 0 8px"}}>Contrate seu plano</h1>
      <p style={{color:"#aab5c8",marginBottom:24}}>Plano selecionado: <strong style={{color:"#f3cf7a"}}>{planNames[plan] || "Start"}</strong>. Você seguirá para o checkout seguro hospedado pelo Asaas.</p>
      {retorno && <p role="status" style={{padding:12,background:"#13243a",borderRadius:10,marginBottom:18}}>{retorno==="concluido"?"Checkout concluído. A confirmação e ativação dependem da validação do pagamento.":retorno==="cancelado"?"Checkout cancelado. Você pode iniciar novamente.":"Checkout expirado. Gere um novo checkout para continuar."}</p>}
      <form onSubmit={submit} style={{display:"grid",gap:14}}>
        <label>Nome completo<input name="name" required minLength={3} autoComplete="name" style={inputStyle}/></label>
        <label>E-mail<input name="email" type="email" required autoComplete="email" style={inputStyle}/></label>
        <label>CPF ou CNPJ<input name="cpfCnpj" required inputMode="numeric" minLength={11} maxLength={18} placeholder="Somente números ou com pontuação" style={inputStyle}/></label>
        <label>Celular<input name="phone" required type="tel" autoComplete="tel" style={inputStyle}/></label>
        <label>CEP<input name="postalCode" required inputMode="numeric" autoComplete="postal-code" placeholder="00000-000" style={inputStyle}/></label>
        <label>Endereço (rua/avenida)<input name="address" required autoComplete="street-address" style={inputStyle}/></label>
        <label>Número<input name="addressNumber" required style={inputStyle}/></label>
        <label>Bairro<input name="province" required autoComplete="address-level3" style={inputStyle}/></label>
        {error && <p role="alert" style={{color:"#ff9b9b"}}>{error}</p>}
        <button disabled={busy} type="submit" style={{border:0,borderRadius:999,padding:15,fontWeight:800,background:"#e7b94e",color:"#111827",cursor:"pointer"}}>{busy?"Preparando checkout…":"Continuar para pagamento"}</button>
      </form>
      <p style={{fontSize:12,color:"#8292aa",marginTop:18}}>Ambiente de testes (Sandbox). Nenhuma cobrança real será efetuada enquanto a integração estiver configurada para Sandbox.</p>
    </div>
  </main>;
}

const inputStyle: React.CSSProperties = {display:"block",width:"100%",marginTop:7,padding:13,borderRadius:10,border:"1px solid #344760",background:"#071426",color:"#fff",boxSizing:"border-box"};

export default function ContratarPage() { return <Suspense fallback={<main style={{background:"#050d1c",color:"#fff",minHeight:"100vh",padding:40}}>Carregando contratação…</main>}><ContratarForm /></Suspense>; }
