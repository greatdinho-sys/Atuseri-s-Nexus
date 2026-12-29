
document.addEventListener("DOMContentLoaded", () => {
  // Navigation: Explore is always closed initially and opens only on an explicit tap.
  const menuToggle = document.getElementById("menuToggle");
  const navMenu = document.getElementById("navMenu");
  const explore = navMenu?.querySelector(".nav-explore");
  const exploreTrigger = explore?.querySelector(".nav-explore-trigger");

  const closeExplore = () => {
    explore?.classList.remove("open");
    exploreTrigger?.setAttribute("aria-expanded", "false");
  };

  // Force a clean, collapsed state on every page load (including iPhone Safari).
  closeExplore();

  if (menuToggle && navMenu) {
    menuToggle.addEventListener("click", () => {
      const isOpening = !navMenu.classList.contains("open");
      if (isOpening) closeExplore();
      navMenu.classList.toggle("open", isOpening);
      menuToggle.setAttribute("aria-expanded", String(isOpening));
    });
  }

  if (explore && exploreTrigger) {
    exploreTrigger.addEventListener("click", (event) => {
      event.preventDefault();
      event.stopPropagation();
      const shouldOpen = !explore.classList.contains("open");
      closeExplore();
      if (shouldOpen) {
        explore.classList.add("open");
        exploreTrigger.setAttribute("aria-expanded", "true");
      }
    });

    document.addEventListener("click", (event) => {
      if (!explore.contains(event.target)) closeExplore();
    });

    document.addEventListener("keydown", (event) => {
      if (event.key === "Escape") closeExplore();
    });
  }

  navMenu?.querySelectorAll(".dropdown-menu a").forEach(link => {
    link.addEventListener("click", () => {
      closeExplore();
      navMenu.classList.remove("open");
      menuToggle?.setAttribute("aria-expanded", "false");
    });
  });

  // Footer year
  const year = document.getElementById("currentYear");
  if (year) {
    year.textContent = new Date().getFullYear();
  }

  // Enquiry form
  const form = document.getElementById("enquiryForm");
  const messageBox = document.getElementById("formMessage");
  const submitButton = document.getElementById("submitBtn");

  if (!form) return;

  form.addEventListener("submit", async (event) => {
    event.preventDefault();

    const enquiry = {
     full_name: document.getElementById("clientName").value.trim(),
    business_name: document.getElementById("businessName").value.trim(),
    email: document.getElementById("clientEmail").value.trim(),
    phone: document.getElementById("clientPhone").value.trim(),
    service_required: document.getElementById("service").value,
    message: document.getElementById("message").value.trim()
};

    messageBox.textContent = "";
    messageBox.className = "form-message";

    if (!enquiry.full_name || !enquiry.email || !enquiry.service_required || !enquiry.message) {
      messageBox.textContent = "Please complete all required fields.";
      messageBox.classList.add("error");
      return;
    }

    if (typeof supabaseClient === "undefined" || !supabaseClient) {
      messageBox.textContent = "Our online enquiry service is unavailable. Please contact us on WhatsApp.";
      messageBox.classList.add("error");
      return;
    }

    submitButton.disabled = true;
    submitButton.textContent = "Submitting...";

    try {
      const { error } = await supabaseClient
        .from("client_enquiries")
        .insert([enquiry]);

      if (error) throw error;

      messageBox.textContent = "Thank you! Your enquiry has been received. We'll be in touch.";
      messageBox.classList.add("success");
      form.reset();

    } catch (error) {
      console.error("Enquiry submission failed:", error);
      messageBox.textContent = "We couldn't submit your enquiry. Please try again or contact us on WhatsApp.";
      messageBox.classList.add("error");

    } finally {
      submitButton.disabled = false;
      submitButton.innerHTML = "Submit enquiry <span>→</span>";
    }
  });
});