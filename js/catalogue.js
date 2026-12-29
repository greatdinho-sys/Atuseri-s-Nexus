(() => {
  const KEY = "anx_cart_v1";
  const money = value => new Intl.NumberFormat("en-NG", { style: "currency", currency: "NGN", maximumFractionDigits: 0 }).format(value);
  const read = () => {
    try {
      const value = JSON.parse(localStorage.getItem(KEY) || "[]");
      return Array.isArray(value) ? value : [];
    } catch {
      return [];
    }
  };
  const save = items => {
    localStorage.setItem(KEY, JSON.stringify(items));
    updateCount();
  };
  const updateCount = () => {
    const element = document.getElementById("cartCount");
    if (element) element.textContent = read().reduce((count, item) => count + (Number(item.qty) || 1), 0);
  };
  const escapeText = value => String(value ?? "").replace(/[&<>"']/g, character => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;",
  }[character]));
  const renderCart = () => {
    const host = document.getElementById("cartItems");
    if (!host) return;
    const items = read();
    if (!items.length) {
      host.innerHTML = '<div class="checkout-empty">Your selection is empty. Choose a service or training programme to get started.</div>';
    } else {
      host.innerHTML = items.map(item => `
        <div class="cart-line">
          <div><strong>${escapeText(item.name)}</strong><small>${escapeText(item.period)} · ${money(item.price)}</small></div>
          <div><strong>${money(Number(item.price) * Number(item.qty || 1))}</strong><button type="button" data-remove="${escapeText(item.id)}" aria-label="Remove ${escapeText(item.name)}">Remove</button></div>
        </div>`).join("");
    }
    const total = items.reduce((sum, item) => sum + (Number(item.price) || 0) * (Number(item.qty) || 1), 0);
    const totalElement = document.getElementById("cartTotal");
    if (totalElement) totalElement.textContent = money(total);
  };

  document.addEventListener("click", event => {
    const addButton = event.target.closest(".add-package");
    if (addButton) {
      const item = {
        id: addButton.dataset.id,
        name: addButton.dataset.name,
        price: Number(addButton.dataset.price),
        period: addButton.dataset.period,
        qty: 1,
      };
      const items = read();
      const existing = items.find(row => row.id === item.id);
      if (existing) existing.qty += 1;
      else items.push(item);
      save(items);
      const previousText = addButton.textContent;
      addButton.textContent = "Added ✓";
      setTimeout(() => { addButton.textContent = previousText; }, 1100);
      return;
    }
    const removeButton = event.target.closest("[data-remove]");
    if (removeButton) {
      save(read().filter(item => item.id !== removeButton.dataset.remove));
      renderCart();
    }
  });

  document.addEventListener("DOMContentLoaded", () => {
    updateCount();
    renderCart();
    const form = document.getElementById("orderForm");
    if (!form) return;

    form.addEventListener("submit", async event => {
      event.preventDefault();
      const items = read();
      const message = document.getElementById("orderMessage");
      const button = document.getElementById("orderSubmit");
      if (!items.length) {
        message.textContent = "Please add at least one item before submitting.";
        message.className = "form-message error";
        return;
      }
      if (!supabaseClient) {
        message.textContent = "The order service is unavailable. Please try again later or contact us on WhatsApp.";
        message.className = "form-message error";
        return;
      }

      const payload = {
        full_name: document.getElementById("orderName").value.trim(),
        business_name: document.getElementById("orderBusiness").value.trim(),
        email: document.getElementById("orderEmail").value.trim(),
        phone: document.getElementById("orderPhone").value.trim(),
        client_notes: document.getElementById("orderNotes").value.trim(),
        // Only catalogue keys and quantities are sent. The server determines names and prices.
        items: items.map(item => ({ catalogue_key: String(item.id), quantity: Number(item.qty) || 1 })),
      };

      button.disabled = true;
      button.textContent = "Submitting...";
      message.textContent = "";
      message.className = "form-message";
      try {
        const { data, error } = await supabaseClient.functions.invoke("submit-order", { body: payload });
        if (error) throw error;
        if (!data?.success || !data?.order?.order_number) throw new Error("The server did not return an order confirmation");

        localStorage.removeItem(KEY);
        renderCart();
        updateCount();
        form.reset();
        message.textContent = `Your order request has been submitted successfully. Your reference is ${data.order.order_number}. Our team will review it and contact you. No payment has been taken.`;
        message.className = "form-message success";
      } catch (error) {
        console.error("Order submission failed:", error);
        message.textContent = error?.context?.error || error?.message || "We couldn't submit your order. Please try again or contact us on WhatsApp.";
        message.className = "form-message error";
      } finally {
        button.disabled = false;
        button.textContent = "Submit order request →";
      }
    });
  });
})();
