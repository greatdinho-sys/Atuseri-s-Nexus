import { createClient } from "npm:@supabase/supabase-js@2";
const cors={"Access-Control-Allow-Origin":"*","Access-Control-Allow-Headers":"authorization, x-client-info, apikey, content-type","Access-Control-Allow-Methods":"POST, OPTIONS"};
const json=(status:number,body:Record<string,unknown>)=>new Response(JSON.stringify(body),{status,headers:{...cors,"Content-Type":"application/json"}});
const ADMIN_ID="989014d1-a958-4915-8652-d1637626e50a";
Deno.serve(async(req)=>{
 if(req.method==="OPTIONS")return new Response("ok",{headers:cors});
 if(req.method!=="POST")return json(405,{error:"Method not allowed."});
 try{
  const url=Deno.env.get("SUPABASE_URL"),anon=Deno.env.get("SUPABASE_ANON_KEY"),service=Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if(!url||!anon||!service)return json(500,{error:"Scholarship review is not configured."});
  const authorization=req.headers.get("Authorization");if(!authorization)return json(401,{error:"Administrator sign-in is required."});
  const userClient=createClient(url,anon,{global:{headers:{Authorization:authorization}},auth:{persistSession:false,autoRefreshToken:false}});
  const {data:{user},error:authError}=await userClient.auth.getUser();
  if(authError||!user||user.id!==ADMIN_ID)return json(403,{error:"Only the primary administrator can review scholarship requests."});
  const body=await req.json(),requestId=String(body.request_id||""),decision=String(body.decision||""),notes=String(body.notes||"").trim();
  if(!requestId||!['Approved','Rejected'].includes(decision))return json(400,{error:"Choose a valid scholarship decision."});
  if(decision==='Rejected'&&!notes)return json(400,{error:"Enter a reason for rejecting this request."});
  const db=createClient(url,service,{auth:{persistSession:false,autoRefreshToken:false}});
  const {data:request,error:requestError}=await db.from('scholarship_requests').select('id,order_id,learner_email,learner_name,learner_phone,learner_business_name,programme_key,status').eq('id',requestId).single();
  if(requestError||!request)return json(404,{error:'Scholarship request was not found.'});
  let decisionResult:any={success:true,request_id:requestId,decision,order_id:request.order_id};
  if(request.status==='Pending Review'){
   const {data,error:decisionError}=await db.rpc('admin_review_scholarship_request',{p_request_id:requestId,p_decision:decision,p_notes:notes||null,p_admin_id:user.id});
   if(decisionError)return json(400,{error:decisionError.message});
   decisionResult=data||decisionResult;
  }else if(!(request.status==='Approved'&&decision==='Approved')){
   return json(409,{error:'This scholarship request has already been reviewed.'});
  }
  if(decision!=='Approved')return json(200,{...decisionResult,account_activation:'not_required'});

  // Scholarship approval is the alternative to verified payment for access activation.
  // Create/invite the portal identity only after the administrator approves the request.
  let learnerUser:any=null;
  const {data:inviteData,error:inviteError}=await db.auth.admin.inviteUserByEmail(request.learner_email,{data:{full_name:request.learner_name,business_name:request.learner_business_name||'',phone:request.learner_phone},redirectTo:'https://greatdinho-sys.github.io/Atuseri-s-Nexus/client-login.html?invite=1'});
  if(!inviteError)learnerUser=inviteData?.user||null;
  else {
    const {data:listData,error:listError}=await db.auth.admin.listUsers({page:1,perPage:1000});
    if(listError) return json(200,{...decisionResult,account_activation:'pending',warning:'Scholarship approved, but account invitation could not be completed. '+inviteError.message});
    learnerUser=(listData?.users||[]).find((u:any)=>String(u.email||'').toLowerCase()===request.learner_email.toLowerCase())||null;
    if(!learnerUser)return json(200,{...decisionResult,account_activation:'pending',warning:'Scholarship approved, but the learner account could not be created. '+inviteError.message});
  }
  let {data:profile,error:profileError}=await db.from('client_profiles').select('id,user_id').eq('user_id',learnerUser.id).limit(1).maybeSingle();
  if(profileError)return json(200,{...decisionResult,account_activation:'pending',warning:'Scholarship approved and invitation sent, but the client profile could not be checked: '+profileError.message});
  // Reuse an existing client profile for this email instead of creating a duplicate.
  if(!profile?.id){
   const {data:emailProfile,error:emailProfileError}=await db.from('client_profiles').select('id,user_id').ilike('email',request.learner_email).limit(1).maybeSingle();
   if(emailProfileError)return json(200,{...decisionResult,account_activation:'pending',warning:'Scholarship approved and invitation sent, but the existing client profile could not be checked: '+emailProfileError.message});
   profile=emailProfile;
  }
  if(profile?.id){
    const {error:updateProfileError}=await db.from('client_profiles').update({user_id:learnerUser.id,full_name:request.learner_name,email:request.learner_email,business_name:request.learner_business_name||null,phone:request.learner_phone,status:'Active'}).eq('id',profile.id);
    if(updateProfileError)return json(200,{...decisionResult,account_activation:'pending',warning:'Scholarship approved and invitation sent, but the client profile could not be updated: '+updateProfileError.message});
  }else{
    const {data:newProfile,error:insertProfileError}=await db.from('client_profiles').insert({user_id:learnerUser.id,full_name:request.learner_name,email:request.learner_email,business_name:request.learner_business_name||null,phone:request.learner_phone,status:'Active'}).select('id').single();
    if(insertProfileError)return json(200,{...decisionResult,account_activation:'pending',warning:'Scholarship approved and invitation sent, but the client profile could not be prepared: '+insertProfileError.message});
    profile=newProfile;
  }
  const {error:linkError}=await db.from('scholarship_requests').update({learner_user_id:learnerUser.id}).eq('id',requestId);
  if(linkError)console.error('Could not link scholarship learner identity:',linkError.message);
  const {error:orderLinkError}=await db.from('client_orders').update({client_profile_id:profile.id,updated_at:new Date().toISOString()}).eq('id',request.order_id);
  if(orderLinkError)console.error('Could not link scholarship order to client profile:',orderLinkError.message);
  const {error:enrolmentError}=await db.from('training_enrolments').update({user_id:learnerUser.id,client_profile_id:profile.id}).eq('order_id',request.order_id);
  if(enrolmentError)return json(200,{...decisionResult,account_activation:'pending',warning:'Scholarship approved and invitation sent, but the training enrolment could not be linked: '+enrolmentError.message});
  return json(200,{...decisionResult,account_activation:'invitation_sent',learner_email:request.learner_email});
 }catch(error){console.error('review-scholarship-request:',error);return json(500,{error:error instanceof Error?error.message:'Unable to review scholarship request.'});}
});
