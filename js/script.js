
document.addEventListener("DOMContentLoaded", () => {
  // Mobile navigation
  const menuToggle = document.getElementById("menuToggle");
  const navMenu = document.getElementById("navMenu");

  if (menuToggle && navMenu) {
    menuToggle.addEventListener("click", () => {
      const isOpen = navMenu.classList.toggle("open");
      menuToggle.setAttribute("aria-expanded", String(isOpen));
    });

    navMenu.querySelectorAll("a").forEach(link => {
      link.addEventListener("click", () => {
        navMenu.classList.remove("open");
        menuToggle.setAttribute("aria-expanded", "false");
      });
    });
  }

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

    // Match the existing Supabase client_enquiries table.
    const enquiry = {
      full_name: document.getElementById("clientName").value.trim(),
      business_name: document.getElementById("businessName").value.trim() || "Not provided",
      email: document.getElementById("clientEmail").value.trim(),
      phone: document.getElementById("clientPhone").value.trim() || "Not provided",
      service_required: document.getElementById("service").value,
      message: document.getElementById("message").value.trim()
    };

    messageBox.textContent = "";
    messageBox.className = "form-message";

    if (
      !enquiry.full_name ||
      !enquiry.email ||
      !enquiry.service_required ||
      !enquiry.message
    ) {
      messageBox.textContent = "Please complete all required fields.";
      messageBox.classList.add("error");
      return;
    }

    if (typeof supabaseClient === "undefined" || !supabaseClient) {
      messageBox.textContent =
        "Our online enquiry service is unavailable. Please contact us on WhatsApp.";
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

      messageBox.textContent =
        "Thank you! Your enquiry has been received. We'll be in touch.";

      messageBox.classList.add("success");
      form.reset();

    } catch (error) {
      console.error("Enquiry submission failed:", error);

      messageBox.textContent =
        "We couldn't submit your enquiry. Please try again or contact us on WhatsApp.";

      messageBox.classList.add("error");

    } finally {
      submitButton.disabled = false;
      submitButton.innerHTML = 'Submit enquiry <span>→</span>';
    }
  });
});
