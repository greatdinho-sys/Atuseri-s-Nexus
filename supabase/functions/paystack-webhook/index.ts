import { createClient } from "npm:@supabase/supabase-js@2";
const hex=(buffer:ArrayBuffer)=>Array.from(new Uint8Array(buffer)).map(x=>x.toString(16).padStart(2,"0")).join("");
Deno.serve(async(req)=>{
  if(req.method!=="POST")return new Response("Method not allowed",{status:405});
  try{
    const secret=Deno.env.get("PAYSTACK_SECRET_KEY")!,raw=await req.text(),signature=req.headers.get("x-paystack-signature")||"";
    const key=await crypto.subtle.importKey("raw",new TextEncoder().encode(secret),{name:"HMAC",hash:"SHA-512"},false,["sign"]);
    const expected=hex(await crypto.subtle.sign("HMAC",key,new TextEncoder().encode(raw)));
    if(!signature||signature!==expected)return new Response("Invalid signature",{status:401});
    const event=JSON.parse(raw);
    if(event.event==="charge.success"){
      const ref=event.data?.reference,amount=Number(event.data?.amount)/100,currency=String(event.data?.currency||"");
      if(ref&&currency==="NGN"){
        const db=createClient(Deno.env.get("SUPABASE_URL")!,Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,{auth:{persistSession:false,autoRefreshToken:false}});
        const {data:payment,error}=await db.from("order_payments").select("id,order_id,amount,status,client_orders!inner(payment_resolution,payment_resolved_by)").eq("payment_reference",ref).maybeSingle();
        if(error)throw error;
        if(payment&&Math.round(Number(payment.amount))===Math.round(amount)&&payment.status!=="Success"){
          const now=new Date().toISOString();
          const {error:updateError}=await db.from("order_payments").update({status:"Success",verified_at:now}).eq("id",payment.id);
          if(updateError)throw updateError;
          const resolution=payment.client_orders?.payment_resolution;
          if(resolution){
            const adminId=payment.client_orders?.payment_resolved_by;
            if(adminId){
              const {error:auditError}=await db.from("order_payment_admin_actions").insert({order_id:payment.order_id,resolution:"late_paystack_payment",amount,payment_method:"Paystack",payment_reference:ref,reason:"Paystack charge succeeded after an administrator had already resolved the order. Review for possible refund or reconciliation.",admin_id:adminId});
              if(auditError)throw auditError;
            }
          }else{
            const {error:orderError}=await db.from("client_orders").update({status:"Paid",updated_at:now}).eq("id",payment.order_id);
            if(orderError)throw orderError;
          }
        }
      }
    }
    return new Response("ok",{status:200});
  }catch(e){console.error("paystack-webhook:",e);return new Response("Webhook processing failed",{status:500});}
});
