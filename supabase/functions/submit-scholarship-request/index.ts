import { createClient } from "npm:@supabase/supabase-js@2";
const cors={"Access-Control-Allow-Origin":"*","Access-Control-Allow-Headers":"authorization, x-client-info, apikey, content-type","Access-Control-Allow-Methods":"POST, OPTIONS"};
const json=(status:number,body:Record<string,unknown>)=>new Response(JSON.stringify(body),{status,headers:{...cors,"Content-Type":"application/json"}});
Deno.serve(async(req)=>{
 if(req.method==="OPTIONS")return new Response("ok",{headers:cors});
 if(req.method!=="POST")return json(405,{error:"Method not allowed."});
 try{
  const url=Deno.env.get("SUPABASE_URL"),service=Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if(!url||!service)return json(500,{error:"Scholarship service is not configured."});
  const body=await req.json();
  const code=String(body.code||"").trim(),programmeKey=String(body.programme_key||"").trim(),fullName=String(body.full_name||"").trim(),email=String(body.email||"").trim().toLowerCase(),phone=String(body.phone||"").trim(),country=String(body.country||"").trim(),website=String(body.business_website||"").trim(),notes=[String(body.client_notes||"").trim(),`Country: ${country}`,website?`Business website: ${website}`:""].filter(Boolean).join("\n");
  if(!code||code.length>80)return json(400,{error:"Enter your scholarship code."});
  if(!fullName||!email||!phone||!country)return json(400,{error:"Enter your full name, email address, phone number and country."});
  if(!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email))return json(400,{error:"Enter a valid email address."});
  if(fullName.length>150||email.length>254||phone.length>40||country.length>100||String(body.business_name||"").length>180||website.length>300||notes.length>3200)return json(400,{error:"One or more fields exceed the allowed length."});
  if(website){try{const site=new URL(website);if(site.protocol!=="https:")throw new Error();}catch{return json(400,{error:"Business website must be a valid HTTPS URL."});}}
  if(!programmeKey.startsWith("training-"))return json(400,{error:"Scholarship codes apply to training programmes only."});
  const db=createClient(url,service,{auth:{persistSession:false,autoRefreshToken:false}});
  const {data,error}=await db.rpc("submit_scholarship_request",{p_code:code,p_programme_key:programmeKey,p_full_name:fullName,p_email:email,p_phone:phone,p_business_name:String(body.business_name||""),p_client_notes:notes});
  if(error){console.warn("Scholarship request rejected:",error.message);return json(400,{error:error.message||"The scholarship request could not be submitted."});}
  return json(201,data||{success:true});
 }catch(error){console.error("submit-scholarship-request:",error);return json(400,{error:error instanceof Error?error.message:"Unable to submit scholarship request."});}
});
