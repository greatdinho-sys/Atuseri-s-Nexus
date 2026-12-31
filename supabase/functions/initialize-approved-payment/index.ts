import { createClient } from "npm:@supabase/supabase-js@2";
const cors={"Access-Control-Allow-Origin":"*","Access-Control-Allow-Headers":"authorization, x-client-info, apikey, content-type","Access-Control-Allow-Methods":"POST, OPTIONS"};
const json=(status:number,body:Record<string,unknown>)=>new Response(JSON.stringify(body),{status,headers:{...cors,"Content-Type":"application/json"}});
const ADMIN_ID="989014d1-a958-4915-8652-d1637626e50a";
Deno.serve(async(req)=>{
 if(req.method==="OPTIONS")return new Response("ok",{headers:cors});
 if(req.method!=="POST")return json(405,{error:"Method not allowed."});
 try{
  const url=Deno.env.get("SUPABASE_URL"),anon=Deno.env.get("SUPABASE_ANON_KEY"),service=Deno.env.get("SUPABASE_SERVICE_ROLE_KEY"),secret=Deno.env.get("PAYSTACK_SECRET_KEY");
  if(!url||!anon||!service||!secret)return json(500,{error:"Approved payment service is not configured."});
  const authorization=req.headers.get("Authorization");if(!authorization)return json(401,{error:"Administrator sign-in is required."});
  const authClient=createClient(url,anon,{global:{headers:{Authorization:authorization}},auth:{persistSession:false,autoRefreshToken:false}});
  const {data:{user},error:authError}=await authClient.auth.getUser();if(authError||!user||user.id!==ADMIN_ID)return json(403,{error:"Only the primary administrator can generate payment links."});
  const body=await req.json(),orderId=String(body.order_id||"");if(!orderId)return json(400,{error:"Order ID is required."});
  const db=createClient(url,service,{auth:{persistSession:false,autoRefreshToken:false}});
  const {data:order,error:orderError}=await db.from("client_orders").select("id,order_number,status,approved_total,original_total,payment_resolution,client_enquiries!client_orders_client_enquiry_id_fkey(full_name,email),client:client_profiles!client_orders_client_profile_id_fkey(full_name,email)").eq("id",orderId).single();
  if(orderError||!order)return json(404,{error:"Order could not be found."});
  if(order.status!=="Awaiting Payment")return json(409,{error:"A payment link can only be generated after the order has been approved."});
  if(order.payment_resolution)return json(409,{error:"This order already has a payment resolution."});
  const email=String(order.client_enquiries?.email||order.client?.email||"").trim().toLowerCase(),amount=Number(order.approved_total??order.original_total);
  if(!email||!Number.isFinite(amount)||amount<=0)return json(400,{error:"The approved order amount or customer email is invalid."});
  const {data:existing,error:existingError}=await db.from("order_payments").select("id,payment_reference,authorization_url,status,link_created_at").eq("order_id",orderId).eq("status","Pending").not("authorization_url","is",null).order("created_at",{ascending:false}).limit(1).maybeSingle();
  if(existingError)throw existingError;
  if(existing?.authorization_url&&existing.link_created_at&&Date.now()-new Date(existing.link_created_at).getTime()<20*60*1000)return json(200,{success:true,authorization_url:existing.authorization_url,reference:existing.payment_reference,order_number:order.order_number,reused:true});
  if(existing?.id){const {error:expireError}=await db.from("order_payments").update({status:"Failed"}).eq("id",existing.id);if(expireError)throw expireError;}
  const reference=`ANX-${crypto.randomUUID().replaceAll("-","").toUpperCase()}`;
  const {data:payment,error:paymentError}=await db.from("order_payments").insert({order_id:orderId,payment_provider:"Paystack",payment_reference:reference,amount,currency:"NGN",status:"Pending"}).select("id").single();
  if(paymentError)throw paymentError;
  const response=await fetch("https://api.paystack.co/transaction/initialize",{method:"POST",headers:{Authorization:`Bearer ${secret}`,"Content-Type":"application/json"},body:JSON.stringify({email,amount:Math.round(amount*100),currency:"NGN",reference,callback_url:"https://greatdinho-sys.github.io/Atuseri-s-Nexus/payment-callback.html",metadata:{order_id:orderId,order_number:order.order_number}})});
  const result=await response.json();if(!response.ok||!result.status||!result.data?.authorization_url){await db.from("order_payments").update({status:"Failed"}).eq("id",payment.id);throw new Error(result.message||"Paystack could not create the payment link.");}
  const {error:updateError}=await db.from("order_payments").update({authorization_url:result.data.authorization_url,link_created_at:new Date().toISOString()}).eq("id",payment.id);
  if(updateError)throw updateError;
  return json(200,{success:true,authorization_url:result.data.authorization_url,reference,order_number:order.order_number});
 }catch(error){console.error("initialize-approved-payment:",error);return json(400,{error:error instanceof Error?error.message:"Unable to create the payment link."});}
});
