(() => {
  const KEY='anx_cart_v1';
  const ADMIN_USER_ID='989014d1-a958-4915-8652-d1637626e50a';
  const money=value=>new Intl.NumberFormat('en-NG',{style:'currency',currency:'NGN',maximumFractionDigits:0}).format(value);
  const read=()=>{try{const v=JSON.parse(localStorage.getItem(KEY)||'[]');return Array.isArray(v)?v:[]}catch{return[]}};
  const updateCount=()=>{const el=document.getElementById('cartCount');if(el)el.textContent=read().reduce((n,x)=>n+(Number(x.qty)||1),0)};
  const escapeText=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  const render=()=>{const host=document.getElementById('cartItems');if(!host)return;const items=read();host.innerHTML=items.length?items.map(x=>`<div class="cart-line"><div><strong>${escapeText(x.name)}</strong><small>${escapeText(x.period)} · ${money(x.price)}</small></div><div><strong>${money(Number(x.price)*Number(x.qty||1))}</strong><button type="button" data-remove="${escapeText(x.id)}">Remove</button></div></div>`).join(''):'<div class="checkout-empty">Your selection is empty. Choose a service or training programme to get started.</div>';const total=items.reduce((n,x)=>n+(Number(x.price)||0)*(Number(x.qty)||1),0);const totalEl=document.getElementById('cartTotal');if(totalEl)totalEl.textContent=money(total);};
  document.addEventListener('click',e=>{const add=e.target.closest('.add-package');if(add){const item={id:add.dataset.id,name:add.dataset.name,price:Number(add.dataset.price),period:add.dataset.period,qty:1};const items=read(),old=items.find(x=>x.id===item.id);if(old)old.qty+=1;else items.push(item);localStorage.setItem(KEY,JSON.stringify(items));updateCount();const oldText=add.textContent;add.textContent='Added ✓';setTimeout(()=>add.textContent=oldText,1100);return;}const remove=e.target.closest('[data-remove]');if(remove){localStorage.setItem(KEY,JSON.stringify(read().filter(x=>x.id!==remove.dataset.remove)));render();updateCount();}});
  document.addEventListener('DOMContentLoaded',async()=>{updateCount();render();const form=document.getElementById('orderForm');if(!form)return;const signedOut=document.getElementById('checkoutSignedOut'),summary=document.getElementById('accountSummary');let user=null,profile={};
    try{
      if(!window.supabase||!supabaseClient)throw new Error('The secure account service is not available. Please refresh the page.');
      const {data:sessionData,error:sessionError}=await supabaseClient.auth.getSession();
      if(sessionError)throw sessionError;
      let session=sessionData?.session;
      if(!session){signedOut.hidden=false;summary.hidden=true;return;}
      const {data:userData,error:userError}=await supabaseClient.auth.getUser();
      if(userError)throw userError;
      user=userData?.user;
      if(!user){signedOut.hidden=false;summary.hidden=true;return;}
      // The administrator account is for managing the business, not purchasing as a client.
      if(user.id===ADMIN_USER_ID){user=null;form.hidden=true;signedOut.hidden=false;summary.hidden=true;return;}
      const meta=user.user_metadata||{};
      profile={full_name:meta.full_name||user.email||'',business_name:meta.business_name||'',phone:meta.phone||''};
      // Profile lookup is helpful for pre-filling fields, but must not block checkout.
      // The initialize-payment Edge Function securely creates/updates the profile server-side.
      try{
        const {data:savedProfile,error:profileError}=await supabaseClient.from('client_profiles').select('full_name,business_name,phone,email').eq('user_id',user.id).maybeSingle();
        if(profileError)console.warn('Client profile lookup unavailable; using account details:',profileError.message);
        else if(savedProfile)profile={...profile,...savedProfile};
      }catch(profileLookupError){console.warn('Client profile lookup skipped:',profileLookupError);}
      form.hidden=false;
      summary.hidden=false;summary.textContent=`Signed in as ${user.email}. Your order will be saved to your client workspace.`;
      document.getElementById('orderName').value=profile.full_name||user.email||'';
      document.getElementById('orderEmail').value=user.email||'';
      document.getElementById('orderEmail').readOnly=true;
      document.getElementById('orderBusiness').value=profile.business_name||'';
      document.getElementById('orderPhone').value=profile.phone||'';
    }catch(err){
      console.error('Unable to verify client session:',err);
      signedOut.hidden=false;
      summary.hidden=true;
    }
    form.addEventListener('submit',async e=>{e.preventDefault();const items=read(),msg=document.getElementById('orderMessage'),button=document.getElementById('orderSubmit');if(!items.length){msg.textContent='Please add at least one item before continuing.';msg.className='form-message error';return;}if(!user){msg.textContent='Please sign in to continue.';msg.className='form-message error';return;}button.disabled=true;button.textContent='Preparing secure payment...';msg.textContent='';msg.className='form-message';try{const payload={business_name:document.getElementById('orderBusiness').value.trim(),phone:document.getElementById('orderPhone').value.trim(),client_notes:document.getElementById('orderNotes').value.trim(),items:items.map(x=>({catalogue_key:String(x.id),quantity:Number(x.qty)||1}))};if(!payload.phone)throw new Error('Please enter your phone number.');const {data,error}=await supabaseClient.functions.invoke('initialize-payment',{body:payload});if(error)throw error;if(!data?.authorization_url)throw new Error(data?.error||'Paystack did not return a payment link.');window.location.assign(data.authorization_url);}catch(err){console.error('Payment initialisation failed:',err);msg.textContent=err?.context?.error||err.message||'Unable to start payment. Please try again.';msg.className='form-message error';button.disabled=false;button.textContent='Continue to secure payment →';}});
  });
})();