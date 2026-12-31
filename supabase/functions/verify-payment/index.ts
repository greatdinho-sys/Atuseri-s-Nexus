import { createClient } from "npm:@supabase/supabase-js@2";
import { activateClientForPaidOrder } from "../_shared/activate-client.ts";
const cors={"Access-Control-Allow-Origin":"*","Access-Control-Allow-Headers":"authorization, x-client-info, apikey, content-type","Access-Control-Allow-Methods":"POST, OPTIONS"};
const json=(status:number,body:Record<string,unknown>)=>new Response(JSON.stringify(body),{status,headers:{...cors,"Content-Type":"application/json"}});
Deno.serve(async(req)=>{
 if(req.method==="OPTIONS")return new Response("ok",{headers:cors});
 if(req.method!=="POST")return json(405,{error:"Method not allowed."});
 try{
  const url=Deno.env.get("SUPABASE_URL"),service=Deno.env.get("SUPABASE_SERVICE_ROLE_KEY"),secret=Deno.env.get("PAYSTACK_SECRET_KEY");
  if(!url||!service||!secret)return json(500,{error:"Payment verification is not configured."});
  const {reference}=await req.json();if(typeof reference!=="string"||!reference.trim())return json(400,{error:"Payment reference is required."});
  const db=createClient(url,service,{auth:{persistSession:false,autoRefreshToken:false}});
  const {data:payment,error:paymentError}=await db.from("order_payments").select("id,order_id,amount,status,client_orders!inner(order_number,status,payment_resolution)").eq("payment_reference",reference.trim()).maybeSingle();
  if(paymentError)throw paymentError;if(!payment)return json(404,{error:"Payment reference was not found."});
  if(payment.client_orders.payment_resolution)return json(409,{error:"An administrator has already resolved this order. Please contact support."});
  if(payment.status!=="Success"){
   if(payment.client_orders.status!=="Awaiting Payment")return json(409,{error:"This order has not been approved for payment."});
   const paystackResponse=await fetch(`https://api.paystack.co/transaction/verify/${encodeURIComponent(reference.trim())}`,{headers:{Authorization:`Bearer ${secret}`}});
   const result=await paystackResponse.json();
   if(!paystackResponse.ok||!result.status||result.data?.status!=="success"||result.data?.currency!=="NGN")return json(200,{success:false,message:"Payment is not yet confirmed. If you have been debited, please contact support before trying again."});
   const paidAmount=Number(result.data.amount)/100;if(Math.round(paidAmount*100)!==Math.round(Number(payment.amount)*100))return json(400,{error:"The verified payment amount does not match the approved order. Please contact support."});
   const now=new Date().toISOString();
   const {error:updateError}=await db.from("order_payments").update({status:"Success",verified_at:now}).eq("id",payment.id);if(updateError)throw updateError;
   const {error:orderError}=await db.from("client_orders").update({status:"Paid",updated_at:now}).eq("id",payment.order_id);if(orderError)throw orderError;
  }
  if(payment.client_orders.status!=="Paid"){
   const {error:paidOrderError}=await db.from("client_orders").update({status:"Paid",updated_at:new Date().toISOString()}).eq("id",payment.order_id);
   if(paidOrderError)throw paidOrderError;
  }
  let activation:any={};
  try{activation=await activateClientForPaidOrder(db,payment.order_id);}catch(error){console.error("Payment verified; client activation pending:",error);activation={activation_pending:true,warning:error instanceof Error?error.message:"Client account activation is pending."};}
  return json(200,{success:true,order_number:payment.client_orders.order_number,...activation});
 }catch(error){console.error("verify-payment:",error);return json(400,{error:error instanceof Error?error.message:"Unable to verify payment."});}
});
