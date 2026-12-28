
/* ==========================================================
   ATUSERI'S NEXUS — ENQUIRY DISPLAY ENHANCEMENTS
   Works with the existing dashboard.js and Supabase records.
   ========================================================== */

window.renderEnquiries = function () {
    const container = document.getElementById("enquiriesList");
    const searchInput = document.getElementById("enquirySearch");
    const statusFilter = document.getElementById("statusFilter");

    if (!container || !searchInput || !statusFilter) return;

    const search = searchInput.value.trim().toLowerCase();
    const status = statusFilter.value;

    const filtered = enquiries.filter(item => {
        const searchable = [
            item.full_name,
            item.business_name,
            item.email,
            item.phone,
            item.service_required,
            item.message
        ].join(" ").toLowerCase();

        return searchable.includes(search) &&
            (status === "All" || item.status === status);
    });

    const count = document.getElementById("resultCount");

    if (count) {
        count.textContent =
            `${filtered.length} ${filtered.length === 1 ? "enquiry" : "enquiries"}`;
    }

    if (!filtered.length) {
        container.innerHTML = `
            <div class="empty-state">
                <i class="fa-solid fa-inbox"></i>
                <p>No enquiries match your search.</p>
            </div>
        `;
        return;
    }

    container.innerHTML = filtered.map(item => `
        <article class="enquiry-card">

            <div class="enquiry-card-avatar">
                ${escapeHTML((item.full_name || "?").charAt(0).toUpperCase())}
            </div>

            <div class="enquiry-card-main">

                <h3>${escapeHTML(item.full_name || "Unnamed client")}</h3>

                <p>${escapeHTML(item.business_name || "Business not supplied")}</p>

                <div class="enquiry-card-meta">

                    <span>
                        <i class="fa-solid fa-envelope"></i>
                        ${escapeHTML(item.email || "No email")}
                    </span>

                    <span>
                        <i class="fa-solid fa-phone"></i>
                        ${escapeHTML(item.phone || "No phone")}
                    </span>

                    <span>
                        <i class="fa-solid fa-briefcase"></i>
                        ${escapeHTML(item.service_required || "Not specified")}
                    </span>

                </div>

            </div>

            <div class="enquiry-card-side">

                ${statusBadge(item.status)}

                <small>
                    <i class="fa-regular fa-calendar"></i>
                    ${formatDate(item.created_at)}
                </small>

                <button
                    type="button"
                    class="view-details-button"
                    data-view-enquiry="${escapeHTML(item.id)}"
                    aria-label="View details for ${escapeHTML(item.full_name)}"
                >
                    View Details
                    <i class="fa-solid fa-arrow-up-right-from-square"></i>
                </button>

            </div>

        </article>
    `).join("");
};


/* Improve the existing modal interaction */

document.addEventListener("keydown", event => {
    const modal = document.getElementById("enquiryModal");

    if (!modal || modal.hidden) return;

    if (event.key === "Escape") {
        closeEnquiryModal();
    }
});


/* Make the enquiry modal focus-friendly */

document.addEventListener("DOMContentLoaded", () => {
    const modal = document.getElementById("enquiryModal");

    if (!modal) return;

    const closeButton = document.getElementById("closeEnquiryModal");

    if (closeButton) {
        closeButton.addEventListener("click", () => {
            closeEnquiryModal();
        });
    }

    modal.addEventListener("click", event => {
        if (event.target === modal) {
            closeEnquiryModal();
        }
    });
});
