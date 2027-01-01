(() => {
  const KEY='anx_cart_v1';
  const ADMIN_USER_ID='989014d1-a958-4915-8652-d1637626e50a';
  const money=value=>new Intl.NumberFormat('en-NG',{style:'currency',currency:'NGN',maximumFractionDigits:0}).format(value);
  const read=()=>{try{const v=JSON.parse(localStorage.getItem(KEY)||'[]');return Array.isArray(v)?v:[]}catch{return[]}};
  const updateCount=()=>{const el=document.getElementById('cartCount');if(el)el.textContent=read().reduce((n,x)=>n+(Number(x.qty)||1),0)};
  const escapeText=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  const render=()=>{const host=document.getElementById('cartItems');if(!host)return;const items=read();host.innerHTML=items.length?items.map(x=>`<div class="cart-line"><div><strong>${escapeText(x.name)}</strong><small>${escapeText(x.period)} · ${money(x.price)}</small></div><div><strong>${money(Number(x.price)*Number(x.qty||1))}</strong><button type="button" data-remove="${escapeText(x.id)}">Remove</button></div></div>`).join(''):'<div class="checkout-empty">Your selection is empty. Choose a service or training programme to get started.</div>';const total=items.reduce((n,x)=>n+(Number(x.price)||0)*(Number(x.qty)||1),0);const totalEl=document.getElementById('cartTotal');if(totalEl)totalEl.textContent=money(total);};
  document.addEventListener('click',e=>{const add=e.target.closest('.add-package');if(add){const item={id:add.dataset.id,name:add.dataset.name,price:Number(add.dataset.price),period:add.dataset.period,qty:1};const items=read(),old=items.find(x=>x.id===item.id);if(old)old.qty+=1;else items.push(item);localStorage.setItem(KEY,JSON.stringify(items));updateCount();const oldText=add.textContent;add.textContent='Added ✓';setTimeout(()=>add.textContent=oldText,1100);return;}const remove=e.target.closest('[data-remove]');if(remove){localStorage.setItem(KEY,JSON.stringify(read().filter(x=>x.id!==remove.dataset.remove)));render();updateCount();}});
  document.addEventListener('DOMContentLoaded',async()=>{
    updateCount();render();
    const form=document.getElementById('orderForm');if(!form)return;
    const signedOut=document.getElementById('checkoutSignedOut'),summary=document.getElementById('accountSummary');
    const scholarshipToggle=document.getElementById('scholarshipToggle'),scholarshipModal=document.getElementById('scholarshipModal'),scholarshipCodeInput=document.getElementById('scholarshipCode');
    const scholarshipFeedback=document.getElementById('scholarshipModalFeedback');
    const showScholarshipFeedback=message=>{if(scholarshipFeedback){scholarshipFeedback.textContent=message;scholarshipFeedback.hidden=!message;} };
    const clearScholarshipFeedback=()=>showScholarshipFeedback('');
    const getFunctionErrorMessage=async error=>{
      let message=error?.message||'Your scholarship request could not be submitted. Please try again.';
      const context=error?.context;
      if(context&&typeof context.clone==='function'){
        try{const response=context.clone();let body;try{body=await response.json();}catch{body=null;}if(body?.error)message=body.error;else if(body?.message)message=body.message;else if(body?.msg)message=body.msg;}catch{}
      }
      return message;
    };
    const openScholarship=()=>{clearScholarshipFeedback();scholarshipToggle?.setAttribute('aria-expanded','true');if(scholarshipModal)scholarshipModal.hidden=false;document.body.classList.add('scholarship-modal-open');document.getElementById('orderSubmit').textContent='Submit order for review →';setTimeout(()=>scholarshipCodeInput?.focus(),50);};
    const closeScholarship=()=>{clearScholarshipFeedback();scholarshipToggle?.setAttribute('aria-expanded','false');if(scholarshipModal)scholarshipModal.hidden=true;document.body.classList.remove('scholarship-modal-open');if(scholarshipCodeInput)scholarshipCodeInput.value='';document.getElementById('orderSubmit').textContent='Proceed to checkout →';};
    scholarshipCodeInput?.addEventListener('input',clearScholarshipFeedback);
    scholarshipToggle?.addEventListener('click',openScholarship);
    document.getElementById('closeScholarshipModal')?.addEventListener('click',closeScholarship);
    scholarshipModal?.addEventListener('click',e=>{if(e.target===scholarshipModal)closeScholarship();});
    document.addEventListener('keydown',e=>{if(e.key==='Escape'&&scholarshipModal&&!scholarshipModal.hidden)closeScholarship();});
    document.getElementById('scholarshipModalSubmit')?.addEventListener('click',()=>{if(!scholarshipCodeInput?.value.trim()){scholarshipCodeInput?.focus();showScholarshipFeedback('Please enter your scholarship code.');return;}document.getElementById('orderForm').requestSubmit();});
    let user=null,profile={};
    try{
      if(!window.supabase||!supabaseClient)throw new Error('The secure order service is not available. Please refresh the page.');
      const {data:sessionData,error:sessionError}=await supabaseClient.auth.getSession();
      if(sessionError)throw sessionError;
      if(sessionData?.session){
        const {data:userData,error:userError}=await supabaseClient.auth.getUser();
        if(userError)throw userError;
        user=userData?.user||null;
      }
      if(user&&user.id===ADMIN_USER_ID){
        form.hidden=true;signedOut.hidden=false;summary.hidden=true;
      }else if(user){
        const meta=user.user_metadata||{};
        profile={full_name:meta.full_name||user.email||'',business_name:meta.business_name||'',phone:meta.phone||'',country:meta.country||''};
        try{
          const {data:savedProfile,error:profileError}=await supabaseClient.from('client_profiles').select('full_name,business_name,phone,email,country').eq('user_id',user.id).maybeSingle();
          if(profileError)console.warn('Client profile lookup unavailable; using account details:',profileError.message);
          else if(savedProfile)profile={...profile,...savedProfile};
        }catch(profileLookupError){console.warn('Client profile lookup skipped:',profileLookupError);}
        document.getElementById('orderName').value=profile.full_name||user.email||'';
        document.getElementById('orderName').readOnly=true;
        document.getElementById('orderEmail').value=user.email||'';
        document.getElementById('orderEmail').readOnly=true;
        document.getElementById('orderBusiness').value=profile.business_name||'';
        document.getElementById('orderPhone').value=profile.phone||'';window.setCountrySelectValue?.(document.getElementById('orderCountry'),profile.country||user.user_metadata?.country||'');
        summary.hidden=false;summary.textContent=`Signed in as ${user.email}. Your order will proceed directly to secure Paystack payment unless you choose the scholarship-code option.`;
        signedOut.hidden=true;form.hidden=false;
      }else{
        signedOut.hidden=true;summary.hidden=false;
        summary.textContent="Complete your details to proceed directly to secure Paystack payment. If you have a scholarship code issued by ATUSERI'S NEXUS, open the scholarship option below instead.";
        form.hidden=false;
        document.getElementById('orderName').readOnly=false;
        document.getElementById('orderEmail').readOnly=false;
      }
    }catch(err){
      console.error('Unable to check client session; allowing secure public order submission:',err);
      user=null;signedOut.hidden=true;summary.hidden=false;
      summary.textContent='Enter your details to proceed directly to secure Paystack payment. Scholarship-code requests are reviewed separately by the administrator.';
      form.hidden=false;document.getElementById('orderName').readOnly=false;document.getElementById('orderEmail').readOnly=false;
    }

    form.addEventListener('submit',async e=>{
      e.preventDefault();
      const items=read(),msg=document.getElementById('orderMessage'),button=document.getElementById('orderSubmit'),scholarshipOpen=scholarshipToggle?.getAttribute('aria-expanded')==='true',scholarshipCode=scholarshipOpen?(document.getElementById('scholarshipCode')?.value||'').trim():'';
      if(!items.length){msg.textContent='Please add at least one item before continuing.';msg.className='form-message error';return;}
      const payload={full_name:document.getElementById('orderName').value.trim(),email:document.getElementById('orderEmail').value.trim().toLowerCase(),business_name:document.getElementById('orderBusiness').value.trim(),phone:document.getElementById('orderPhone').value.trim(),country:document.getElementById('orderCountry').value.trim(),business_website:document.getElementById('businessWebsite').value.trim(),client_notes:document.getElementById('orderNotes').value.trim(),items:items.map(x=>({catalogue_key:String(x.id),quantity:Number(x.qty)||1}))};
      if(!payload.full_name||!payload.email||!payload.phone||!payload.country){msg.textContent='Please enter your full name, a valid email address, phone number and country.';msg.className='form-message error';return;}
      if(payload.business_website){try{const website=new URL(payload.business_website);if(website.protocol!=='https:')throw new Error();}catch{msg.textContent='Enter a valid HTTPS business website or leave the field blank.';msg.className='form-message error';return;}}
      if(!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(payload.email)){msg.textContent='Please enter a valid email address.';msg.className='form-message error';return;}
      if(scholarshipOpen&&!scholarshipCode){msg.textContent='Please enter the scholarship code issued to you, or close the scholarship option to pay normally.';msg.className='form-message error';return;}
      if(scholarshipOpen)clearScholarshipFeedback();button.disabled=true;button.textContent=scholarshipOpen?'Submitting scholarship request...':'Connecting to Paystack...';const modalSubmit=document.getElementById('scholarshipModalSubmit');if(modalSubmit)modalSubmit.disabled=true;msg.textContent='';msg.className='form-message';
      try{
        if(scholarshipCode){
          if(items.length!==1||!String(items[0].id).startsWith('training-'))throw new Error('Scholarship codes can only be used for one training programme at a time. Remove other items and submit the training programme separately.');
          const {data,error}=await supabaseClient.functions.invoke('submit-scholarship-request',{body:{code:scholarshipCode,programme_key:String(items[0].id),full_name:payload.full_name,email:payload.email,phone:payload.phone,business_name:payload.business_name,country:payload.country,business_website:payload.business_website,client_notes:payload.client_notes}});
          if(error)throw error;if(!data?.success)throw new Error(data?.error||'Your scholarship request could not be submitted.');
          localStorage.removeItem(KEY);render();updateCount();
          msg.textContent=`Scholarship request ${data.order_number||''} submitted for ${items[0].name}. It is awaiting administrator review. A valid code does not mean the scholarship has been approved. You will not be redirected to Paystack.`;
          msg.className='form-message success';button.textContent='Scholarship request submitted';button.disabled=true;const modalSubmit=document.getElementById('scholarshipModalSubmit');if(modalSubmit)modalSubmit.disabled=true;const modal=document.getElementById('scholarshipModal');if(modal)modal.hidden=true;document.body.classList.remove('scholarship-modal-open');return;
        }
        const {data,error}=await supabaseClient.functions.invoke('initialize-payment',{body:payload});
        if(error)throw error;if(!data?.success||!data?.authorization_url)throw new Error(data?.error||'Unable to start your Paystack checkout.');
        msg.textContent=`Order ${data.order_number||''} has been created. Redirecting you to Paystack to complete payment securely.`;
        msg.className='form-message success';button.textContent='Opening Paystack…';
        window.location.assign(data.authorization_url);
      }catch(err){
        console.error(scholarshipCode?'Scholarship request submission failed:':'Order submission failed:',err);
        if(scholarshipCode){
          const detail=await getFunctionErrorMessage(err);
          showScholarshipFeedback(detail);
          // Keep the scholarship dialog open and the learner's code intact for correction/retry.
          if(scholarshipModal)scholarshipModal.hidden=false;
          document.body.classList.add('scholarship-modal-open');
        }else{
          msg.textContent=err?.context?.error||err.message||'Unable to submit your request. Please try again.';
          msg.className='form-message error';
        }
        button.disabled=false;
        button.textContent=scholarshipToggle?.getAttribute('aria-expanded')==='true'?'Submit order for review →':'Proceed to checkout →';
        const modalSubmit=document.getElementById('scholarshipModalSubmit');if(modalSubmit)modalSubmit.disabled=false;
      }
    });
  });
})();