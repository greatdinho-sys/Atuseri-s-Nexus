(() => {
  const KEY = "anx_cart_v1";
  const money = value => new Intl.NumberFormat("en-NG", {style:"currency",currency:"NGN",maximumFractionDigits:0}).format(value);
  const read = () => { try { const v=JSON.parse(localStorage.getItem(KEY)||"[]"); return Array.isArray(v)?v:[]; } catch { return []; } };
  const save = items => { localStorage.setItem(KEY,JSON.stringify(items)); updateCount(); };
  const updateCount = () => { const el=document.getElementById("cartCount"); if(el) el.textContent=read().reduce((n,x)=>n+(Number(x.qty)||1),0); };
  const renderCart = () => {
    const host=document.getElementById("cartItems"); if(!host) return;
    const items=read();
    if(!items.length){host.innerHTML='<div class="checkout-empty">Your selection is empty. Choose a service or training programme to get started.</div>';}
    else host.innerHTML=items.map(x=>`<div class="cart-line"><div><strong>${escapeText(x.name)}</strong><small>${escapeText(x.period)} · ${money(x.price)}</small></div><div><strong>${money(x.price* x.qty)}</strong><button type="button" data-remove="${escapeText(x.id)}" aria-label="Remove ${escapeText(x.name)}">Remove</button></div></div>`).join("");
    const total=items.reduce((n,x)=>n+(Number(x.price)||0)*(Number(x.qty)||1),0);
    const totalEl=document.getElementById("cartTotal"); if(totalEl) totalEl.textContent=money(total);
  };
  const escapeText = value => String(value??"").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
  document.addEventListener("click",event=>{
    const add=event.target.closest(".add-package");
    if(add){const item={id:add.dataset.id,name:add.dataset.name,price:Number(add.dataset.price),period:add.dataset.period,qty:1};const items=read();const existing=items.find(x=>x.id===item.id);if(existing)existing.qty+=1;else items.push(item);save(items);const old=add.textContent;add.textContent="Added ✓";setTimeout(()=>add.textContent=old,1100);return;}
    const remove=event.target.closest("[data-remove]"); if(remove){save(read().filter(x=>x.id!==remove.dataset.remove));renderCart();}
  });
  document.addEventListener("DOMContentLoaded",()=>{
    updateCount();renderCart();
    const form=document.getElementById("orderForm"); if(!form)return;
    form.addEventListener("submit",async event=>{
      event.preventDefault();const items=read();const msg=document.getElementById("orderMessage");const btn=document.getElementById("orderSubmit");
      if(!items.length){msg.textContent="Please add at least one item before submitting.";msg.className="form-message error";return;}
      if(typeof supabaseClient === "undefined" || !supabaseClient){msg.textContent="The request service is unavailable. Please contact us on WhatsApp.";msg.className="form-message error";return;}
      const total=items.reduce((n,x)=>n+x.price*x.qty,0);
      const details=items.map(x=>`${x.name} (${x.period}) × ${x.qty}: ${money(x.price*x.qty)}`).join("\n");
      const payload={full_name:document.getElementById("orderName").value.trim(),business_name:document.getElementById("orderBusiness").value.trim(),email:document.getElementById("orderEmail").value.trim(),phone:document.getElementById("orderPhone").value.trim(),service_required:"Website order request",message:`SELECTED ITEMS\n${details}\n\nTOTAL: ${money(total)}\n\nCLIENT COMMENTS:\n${document.getElementById("orderNotes").value.trim()}`};
      btn.disabled=true;btn.textContent="Submitting...";msg.textContent="";
      try{const {error}=await supabaseClient.from("client_enquiries").insert([payload]);if(error)throw error;localStorage.removeItem(KEY);renderCart();updateCount();form.reset();msg.textContent="Your order request has been submitted. The team will review it and contact you.";msg.className="form-message success";}
      catch(error){console.error("Order request failed",error);msg.textContent="We couldn't submit your request. Please try again or contact us on WhatsApp.";msg.className="form-message error";}
      finally{btn.disabled=false;btn.textContent="Submit order request →";}
    });
  });
})();
