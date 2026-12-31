import { createClient } from "npm:@supabase/supabase-js@2";
import { sendAdminNotification } from "../_shared/send-admin-notification.ts";
const cors={"Access-Control-Allow-Origin":"*","Access-Control-Allow-Headers":"authorization, x-client-info, apikey, content-type","Access-Control-Allow-Methods":"POST, OPTIONS"};
const json=(status:number,body:Record<string,unknown>)=>new Response(JSON.stringify(body),{status,headers:{...cors,"Content-Type":"application/json"}});
Deno.serve(async(req)=>{
 if(req.method==="OPTIONS")return new Response("ok",{headers:cors});
 if(req.method!=="POST")return json(405,{error:"Method not allowed"});
 try{
  const url=Deno.env.get("SUPABASE_URL"),key=Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if(!url||!key)return json(500,{error:"Enquiry service is not configured."});
  const body=await req.json();
  const full_name=String(body.full_name||"").trim(),business_name=String(body.business_name||"").trim(),email=String(body.email||"").trim().toLowerCase(),phone=String(body.phone||"").trim(),service_required=String(body.service_required||"").trim(),message=String(body.message||"").trim();
  if(!full_name||!email||!service_required||!message||!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email))return json(400,{error:"Please complete all required fields with a valid email address."});
  if(full_name.length>150||business_name.length>180||email.length>254||phone.length>40||service_required.length>180||message.length>5000)return json(400,{error:"One or more fields exceed the allowed length."});
  const db=createClient(url,key,{auth:{persistSession:false,autoRefreshToken:false}});
  const {data,error}=await db.from("client_enquiries").insert({full_name,business_name,email,phone,service_required,message}).select("id,created_at").single();
  if(error){console.error("Enquiry insert failed",error);return json(400,{error:"Your enquiry could not be submitted. Please try again."});}
  const notification_sent=await sendAdminNotification("New website enquiry received",[["Client",full_name],["Business",business_name||"Not provided"],["Email",email],["Phone",phone||"Not provided"],["Enquiry about",service_required],["Client comment",message],["Submitted",data.created_at]]);
  return json(201,{success:true,enquiry:data,notification_sent});
 }catch(error){console.error("submit-enquiry failed",error);return json(400,{error:"Your enquiry could not be processed."});}
});
