import { NextResponse } from "next/server";
export const runtime = "nodejs";
const LIMITS: Record<string,{users:number;properties:number}> = { start:{users:0,properties:5}, essencial:{users:1,properties:50}, pro:{users:2,properties:100}, imobiliaria:{users:5,properties:300} };
function mappedStatus(event:string){ if(event==="PAYMENT_CONFIRMED"||event==="PAYMENT_RECEIVED") return "active"; if(event==="PAYMENT_OVERDUE") return "past_due"; if(event==="PAYMENT_REFUNDED"||event==="PAYMENT_DELETED") return "inactive"; return null; }
export async function POST(request:Request){
 const expected=process.env.ASAAS_WEBHOOK_TOKEN; const supplied=request.headers.get("asaas-access-token");
 if(!expected||!supplied||supplied!==expected) return NextResponse.json({error:"Unauthorized"},{status:401});
 const url=process.env.SUPABASE_URL||process.env.NEXT_PUBLIC_SUPABASE_URL; const key=process.env.SUPABASE_SERVICE_ROLE_KEY;
 if(!url||!key) return NextResponse.json({error:"Webhook storage not configured"},{status:503});
 let p:any; try{p=await request.json()}catch{return NextResponse.json({error:"Invalid JSON"},{status:400})}
 const event=String(p?.event||""); const pay=p?.payment||{}; const subId=String(pay.subscription||p?.subscription?.id||""); const customer=String(pay.customer||p?.customer?.id||""); const ref=String(pay.externalReference||p?.subscription?.externalReference||"");
 const eventId=String(p?.id||[event,pay.id||subId,pay.status||""].join(":")); const plan=ref.match(/versuscrm:(start|essencial|pro|imobiliaria):/i)?.[1]?.toLowerCase()||null; const status=mappedStatus(event);
 const base=url.replace(/\\/$/,""); const headers={apikey:key,Authorization:"Bearer "+key,"Content-Type":"application/json",Prefer:"resolution=ignore-duplicates,return=minimal"};
 try{
  const er=await fetch(base+"/rest/v1/versus_asaas_webhook_events",{method:"POST",headers,body:JSON.stringify({event_id:eventId,event,payment_id:pay.id||null,subscription_id:subId||null,payload:p}),cache:"no-store"});
  if(!er.ok){console.error("Asaas event persistence",er.status);return NextResponse.json({error:"Event persistence failed"},{status:503})}
  if(status&&(ref||subId)){const body={external_reference:ref||subId,asaas_subscription_id:subId||null,asaas_customer_id:customer||null,asaas_payment_id:pay.id||null,plan_code:plan,status,users_limit:plan?LIMITS[plan].users:null,properties_limit:plan?LIMITS[plan].properties:null,last_event:event,last_payment_status:pay.status||null,updated_at:new Date().toISOString()};
   const sr=await fetch(base+"/rest/v1/versus_asaas_subscriptions?on_conflict=external_reference",{method:"POST",headers:{...headers,Prefer:"resolution=merge-duplicates,return=minimal"},body:JSON.stringify(body),cache:"no-store"});
   if(!sr.ok){console.error("Asaas subscription persistence",sr.status);return NextResponse.json({error:"Subscription update failed"},{status:503})}}
  return NextResponse.json({received:true,event,status:status||"recorded"});
 }catch(e){console.error("Asaas webhook processing failed",e instanceof Error?e.message:"unknown");return NextResponse.json({error:"Processing failed"},{status:503})}
}