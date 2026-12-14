"use client";

import { FormEvent, Suspense, useEffect, useState } from "react";
import { useSearchParams } from "next/navigation";

type PublicPlan = { code:string; name:string; monthly_price:number; active:boolean };
const planNames: Record<string,string> = { start:"Start", essencial:"Essencial", pro:"Pro", imobiliaria:"Imobiliária" };
const SUPABASE_URL = "https://xmwkakimyifmspzoziji.supabase.co";
const SUPABASE_KEY = "sb_publishable_Ulvr8RljdGaSS1dqlBijkg_vIC4wT4C";
const formatPrice = (value:number) => new Intl.NumberFormat("pt-BR",{minimumFractionDigits:2,maximumFractionDigits:2}).format(value);
const inputStyle: React.CSSProperties = {display:"block",width:"100%",marginTop:4,padding:10,borderRadius:9,border:"1px solid #344760",background:"#071426",color:"#fff",boxSizing:"border-box"};

function validateCpfCnpj(raw:string):boolean {
  const value=raw.replace(/\D/g,"");
  if(/^([0-9])\1+$/.test(value)) return false;
  if(value.length===11){
    const calc=(base:string,factors:number[])=>{const sum=base.split("").reduce((acc,d,i)=>acc+Number(d)*factors[i],0);const rem=sum%11;return rem<2?0:11-rem;};
    const first=calc(value.slice(0,9),[10,9,8,7,6,5,4,3,2]);
    const second=calc(value.slice(0,9)+first,[11,10,9,8,7,6,5,4,3,2]);
    return value===value.slice(0,9)+first+second;
  }
  if(value.length===14){
    const digit=(base:string,factors:number[])=>{const sum=base.split("").reduce((acc,d,i)=>acc+Number(d)*factors[i],0);const rem=sum%11;return rem<2?0:11-rem;};
    const first=digit(value.slice(0,12),[5,4,3,2,9,8,7,6,5,4,3,2]);
    const second=digit(value.slice(0,12)+first,[6,5,4,3,2,9,8,7,6,5,4,3,2]);
    return value===value.slice(0,12)+first+second;
  }
  return false;
}

function ContratarForm() {
  const params=useSearchParams();
  const initialPlan=(params.get("plano")||"start").toLowerCase();
  const [plan,setPlan]=useState(initialPlan in planNames?initialPlan:"start");
  const [companyId,setCompanyId]=useState(params.get("empresa")||"");
  const [open,setOpen]=useState(true),[step,setStep]=useState(1),[busy,setBusy]=useState(false),[error,setError]=useState("");
  const retorno=params.get("retorno");
  const [checkoutStatus,setCheckoutStatus]=useState("checking"),[tenantSlug,setTenantSlug]=useState("");
  const [availablePlans,setAvailablePlans]=useState<PublicPlan[]>([]),[plansLoading,setPlansLoading]=useState(true),[plansError,setPlansError]=useState("");
  useEffect(()=>{let cancelled=false;fetch(`${SUPABASE_URL}/rest/v1/crm_plans?select=code,name,monthly_price,active&active=eq.true&code=in.(start,essencial,pro,imobiliaria)&order=display_order.asc`,{headers:{apikey:SUPABASE_KEY,Authorization:`Bearer ${SUPABASE_KEY}`},cache:"no-store"}).then(async response=>{if(!response.ok)throw new Error("Não foi possível carregar os planos.");return response.json() as Promise<PublicPlan[]>}).then(data=>{if(cancelled)return;setAvailablePlans(data);setPlan(current=>data.some(item=>item.code===current)?current:data.find(item=>item.code===initialPlan)?.code||data[0]?.code||"")}).catch(()=>{if(!cancelled)setPlansError("Não foi possível carregar os planos. Atualize a página para tentar novamente.")}).finally(()=>{if(!cancelled)setPlansLoading(false)});return()=>{cancelled=true}},[initialPlan]);
  useEffect(()=>{const empresa=params.get("empresa");if(retorno!=="concluido"||!empresa)return;let stopped=false;let timer:ReturnType<typeof setInterval>;const check=async()=>{try{const r=await fetch("/api/asaas/status?empresa="+encodeURIComponent(empresa),{cache:"no-store"});const d=await r.json();if(stopped)return;if(d.slug)setTenantSlug(String(d.slug));if(d.subscriptionStatus==="active"&&d.companyStatus==="active"){setCheckoutStatus("active");clearInterval(timer);}else if(d.subscriptionStatus==="inactive"||d.companyStatus==="suspended"){setCheckoutStatus("problem");clearInterval(timer);}else setCheckoutStatus("pending");}catch{if(!stopped)setCheckoutStatus("pending");}};check();timer=setInterval(check,5000);return()=>{stopped=true;clearInterval(timer);};},[retorno,params]);
  async function submit(event:FormEvent<HTMLFormElement>){
    event.preventDefault();if(!availablePlans.some(item=>item.code===plan)){setError("Selecione um plano ativo antes de continuar.");return}setBusy(true);setError("");
    const form=new FormData(event.currentTarget);
    try{
      if(!companyId){
        const linkResponse=await fetch("/api/asaas/precheckout",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({plan,name:form.get("name"),email:form.get("email"),phone:form.get("phone")})});
        const linkData=await linkResponse.json();
        if(!linkResponse.ok||!linkData.companyId)throw new Error(linkData.error||"Não foi possível vincular sua conta.");
        setCompanyId(linkData.companyId);
        const checkoutResponse=await fetch("/api/asaas/checkout",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({companyId:linkData.companyId,plan,name:form.get("name"),email:form.get("email"),cpfCnpj:form.get("cpfCnpj"),phone:form.get("phone"),address:form.get("address"),addressNumber:form.get("addressNumber"),postalCode:form.get("postalCode"),province:form.get("province")})});
        const data=await checkoutResponse.json();
        if(!checkoutResponse.ok||!data.checkoutUrl)throw new Error(data.error||"Não foi possível iniciar checkout.");
        window.location.assign(data.checkoutUrl);return;
      }
      const response=await fetch("/api/asaas/checkout",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({companyId,plan,name:form.get("name"),email:form.get("email"),cpfCnpj:form.get("cpfCnpj"),phone:form.get("phone"),address:form.get("address"),addressNumber:form.get("addressNumber"),postalCode:form.get("postalCode"),province:form.get("province")})});
      const data=await response.json();
      if(!response.ok||!data.checkoutUrl){const details=Array.isArray(data.details)?data.details.map((item:{code?:string;description?:string})=>[item.code,item.description].filter(Boolean).join(": ")).join(" | "):"";throw new Error([data.error||"Não foi possível iniciar checkout.",data.asaasStatus?`HTTP Asaas ${data.asaasStatus}`:"",details].filter(Boolean).join(" — "));}
      window.location.assign(data.checkoutUrl);
    }catch(e){setError(e instanceof Error?e.message:"Erro inesperado.");setBusy(false);}
  }
  if(retorno==="concluido") return <main style={{minHeight:"100vh",background:"#050d1c",color:"#f3f5f9",fontFamily:"system-ui",padding:40,display:"grid",placeItems:"center"}}><section style={{maxWidth:620,textAlign:"center",background:"#0b1830",border:"1px solid #293b55",borderRadius:22,padding:32}}><div style={{fontSize:48,color:"#e7b94e"}}>{checkoutStatus==="active"?"✓":"◷"}</div><h1>Pagamento recebido</h1>{checkoutStatus==="active"?<><p>Pagamento confirmado e sua assinatura Versus CRM está ativa.</p><p>Seu site imobiliário já está vinculado à sua conta. Acesse o painel para visualizar e compartilhar o endereço público.</p><p>Enviaremos os dados de acesso ao e-mail cadastrado. Você também pode clicar em OK para abrir o login do painel e usar “Esqueci minha senha” para definir sua senha.</p><a href={`https://app.versuscrm.com.br/${tenantSlug.replaceAll("/","")}/admin/painel-login.html`} style={{display:"inline-block",marginTop:16,background:"#e7b94e",color:"#071426",padding:"12px 34px",borderRadius:999,fontWeight:800,textDecoration:"none"}}>OK</a></>:checkoutStatus==="problem"?<><p>O retorno do checkout foi recebido, mas ainda não conseguimos confirmar a ativação da assinatura.</p><p>Não considere o pagamento confirmado até que o Asaas e o CRM validem o status. Se já pagou, contate suporte@versuscrm.com.br.</p><a href="https://versuscrm.com.br" style={{display:"inline-block",marginTop:16,color:"#f3cf7a"}}>OK — Voltar ao site</a></>:<><p>Recebemos seu pedido, em breve você receberá seu acesso no e-mail cadastrado!</p><p>Pretende acessar agora? Clique em <strong>“Fazer Login agora!”</strong>, preencha seu e-mail e clique em <strong>“Esqueci minha senha”</strong> para definir sua senha.</p><a href={`https://app.versuscrm.com.br/${tenantSlug.replaceAll("/","")}/admin/painel-login.html`} style={{display:"inline-block",marginTop:16,background:"#e7b94e",color:"#071426",padding:"12px 28px",borderRadius:999,fontWeight:800,textDecoration:"none"}}>Fazer Login agora!</a></>}<a href="/" style={{display:"block",marginTop:22,color:"#f3cf7a"}}>Voltar ao site</a></section></main>;
  return <main style={{minHeight:"100vh",background:"#050d1c",color:"#f3f5f9",fontFamily:"system-ui",padding:"40px 20px"}}>
    <a href="/" style={{color:"#f3cf7a",textDecoration:"none"}}>← Versus CRM</a>
    {retorno&&<p role="status" style={{maxWidth:520,margin:"18px auto",padding:12,background:"#13243a",borderRadius:10}}>{retorno==="concluido"?"Checkout concluído. A confirmação depende da validação do pagamento.":retorno==="cancelado"?"Checkout cancelado. Você pode tentar novamente.":"Checkout expirado. Gere outro checkout."}</p>}
    <div style={{textAlign:"center",margin:"30px auto"}}><h1>Contrate seu plano</h1><p style={{color:"#aab5c8"}}>Plano <strong style={{color:"#f3cf7a"}}>{availablePlans.find(item=>item.code===plan)?.name||planNames[plan]||"Start"}</strong></p><button onClick={()=>setOpen(true)} style={{background:"#e7b94e",border:0,borderRadius:999,padding:"12px 24px",fontWeight:700,cursor:"pointer"}}>Continuar contratação</button></div>
    {open&&<div role="dialog" aria-modal="true" aria-labelledby="contract-title" onMouseDown={e=>{if(e.target===e.currentTarget)setOpen(false)}} style={{position:"fixed",inset:0,zIndex:1000,background:"rgba(0,0,0,.72)",display:"flex",alignItems:"center",justifyContent:"center",padding:16}}>
      <section style={{position:"relative",width:"100%",maxWidth:560,maxHeight:"calc(100vh - 24px)",overflowY:"auto",background:"#0b1830",border:"1px solid #293b55",borderRadius:22,padding:"18px 22px",boxShadow:"0 24px 80px rgba(0,0,0,.45)"}}>
        <button type="button" aria-label="Fechar" onClick={()=>setOpen(false)} style={{position:"absolute",right:16,top:14,background:"transparent",color:"#cbd5e1",border:0,fontSize:26,cursor:"pointer"}}>×</button>
        <h2 id="contract-title" style={{marginTop:0,fontSize:22, lineHeight:1.2}}>Cadastro para contratar</h2><p style={{color:"#9eacc2",fontSize:14,margin:"8px 0"}}>Etapa {step} de 2 · {step===1?"Dados pessoais":"Endereço de cobrança"}</p>
        
        <div style={{height:4,background:"#26364d",borderRadius:8,margin:"10px 0 14px"}}><div style={{height:4,width:step===1?"50%":"100%",background:"#e7b94e",borderRadius:8}}/></div>
        <form onSubmit={submit} style={{display:"grid",gap:9,fontSize:14}}>
          <div style={{display:step===1?"grid":"none",gap:9}}>
            <label>Nome completo<input name="name" required minLength={3} autoComplete="name" style={inputStyle}/></label>
            <label>E-mail<input name="email" type="email" required autoComplete="email" style={inputStyle}/></label>
            <label>CPF ou CNPJ<input name="cpfCnpj" required inputMode="numeric" autoComplete="off" maxLength={18} onChange={e=>{e.currentTarget.value=e.currentTarget.value.replace(/[^0-9.\/-]/g,"").slice(0,18)}} placeholder="Digite CPF (11) ou CNPJ (14)" style={inputStyle}/></label>
            <label>Celular<input name="phone" required type="tel" autoComplete="tel" style={inputStyle}/></label>
            <label style={{display:"block",fontSize:13,color:"#cbd5e1",marginBottom:10}}>Plano escolhido<select name="plan" value={plan} onChange={e=>setPlan(e.target.value)} style={{...inputStyle,marginTop:5,padding:9,fontSize:14}}>{plansLoading?<option value={plan}>Carregando planos…</option>:availablePlans.length?availablePlans.map(item=><option key={item.code} value={item.code}>{item.name} — R$ {formatPrice(Number(item.monthly_price))}/mês</option>):<option value={plan}>Nenhum plano disponível</option>}</select>{plansError&&<small role="alert" style={{display:"block",color:"#ff9b9b",marginTop:5}}>{plansError}</small>}</label>
          </div>
          <div style={{display:step===2?"grid":"none",gap:9}}>
            <label>CEP<input name="postalCode" required inputMode="numeric" autoComplete="postal-code" placeholder="00000-000" style={inputStyle}/></label>
            <label>Rua ou avenida<input name="address" required autoComplete="street-address" style={inputStyle}/></label>
            <label>Número<input name="addressNumber" required style={inputStyle}/></label>
            <label>Bairro<input name="province" required autoComplete="address-level3" style={inputStyle}/></label>
          </div>
          {error&&<p role="alert" style={{color:"#ff9b9b"}}>{error}</p>}
          <div style={{display:"flex",gap:10,marginTop:8}}>
            {step===2&&<button type="button" onClick={()=>{setError("");setStep(1)}} style={{flex:1,padding:14,borderRadius:999,border:"1px solid #40516a",background:"transparent",color:"#fff",cursor:"pointer"}}>Voltar</button>}
            {step===1?<button type="button" disabled={plansLoading||availablePlans.length===0} onClick={()=>{const f=document.querySelector("form") as HTMLFormElement;const names=["name","email","cpfCnpj","phone"];if(names.every(n=>(f.elements.namedItem(n) as HTMLInputElement).reportValidity())){const doc=(f.elements.namedItem("cpfCnpj") as HTMLInputElement).value;if(!validateCpfCnpj(doc)){setError("CPF ou CNPJ inválido. Confira os números digitados.");(f.elements.namedItem("cpfCnpj") as HTMLInputElement).focus();return;}setError("");setStep(2)}}} style={{flex:1,padding:14,border:0,borderRadius:999,background:"#e7b94e",fontWeight:800,cursor:"pointer"}}>Continuar</button>:<button disabled={busy} type="submit" style={{flex:1,padding:14,border:0,borderRadius:999,background:"#e7b94e",fontWeight:800,cursor:"pointer"}}>{busy?"Preparando checkout…":"Ir para pagamento"}</button>}
          </div>
        </form>
        <p style={{fontSize:11,color:"#8292aa",marginTop:10}}>Pagamento processado pelo Asaas. Sua conta será vinculada e ativada após a confirmação.</p>
      </section>
    </div>}
  </main>;
}
export default function ContratarPage(){return <Suspense fallback={<main style={{background:"#050d1c",color:"#fff",padding:40}}>Carregando…</main>}><ContratarForm/></Suspense>}
