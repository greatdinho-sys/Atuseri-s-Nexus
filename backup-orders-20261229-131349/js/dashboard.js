const ADMIN_USER_ID = "989014d1-a958-4915-8652-d1637626e50a";
const ADMIN_NAME = "Riliwan";

let enquiries = [];
let tasks = [];
let monthlyChart = null;
let statusChart = null;
let serviceChart = null;
let selectedEnquiry = null;
let activeTaskFilter = "Pending";
let pendingDeleteTaskId = null;
let responseTimelineInterval = null;

// ATUSERI'S NEXUS RESPONSE DEADLINE
const RESPONSE_DEADLINE_HOURS = 48;
const RESPONSE_DEADLINE_MS = RESPONSE_DEADLINE_HOURS * 60 * 60 * 1000;

const $ = id => document.getElementById(id);

const statusColors = {
    "New": "#8B9AAA",
    "Contacted": "#52749B",
    "In Discussion": "#D6A34D",
    "Converted": "#43866A",
    "Closed": "#9B7180"
};

function escapeHTML(value) {
    return String(value ?? "").replace(/[&<>"']/g, character => ({
        "&": "&amp;",
        "<": "&lt;",
        ">": "&gt;",
        '"': "&quot;",
        "'": "&#039;"
    })[character]);
}

function formatDate(value) {
    if (!value) return "—";

    return new Date(value).toLocaleDateString("en-GB", {
        day: "2-digit",
        month: "short",
        year: "numeric"
    });
}

function formatDateTime(value) {
    if (!value) return "—";

    return new Date(value).toLocaleString("en-GB", {
        day: "2-digit",
        month: "short",
        year: "numeric",
        hour: "2-digit",
        minute: "2-digit"
    });
}

function localDateString(date = new Date()) {
    const year = date.getFullYear();
    const month = String(date.getMonth() + 1).padStart(2, "0");
    const day = String(date.getDate()).padStart(2, "0");

    return `${year}-${month}-${day}`;
}

function getPriorityClass(priority) {
    return String(priority || "Normal")
        .toLowerCase()
        .replace(/[^a-z0-9-]/g, "");
}

function initialiseDashboard() {
    const hour = new Date().getHours();

    const greeting = hour < 12
        ? "Good morning"
        : hour < 17
            ? "Good afternoon"
            : "Good evening";

    $("welcomeGreeting").textContent = `${greeting}, ${ADMIN_NAME}!`;

    $("currentDate").textContent = new Date().toLocaleDateString("en-GB", {
        weekday: "long",
        day: "numeric",
        month: "long",
        year: "numeric"
    });

    $("topbarDate").textContent = new Date().toLocaleDateString("en-GB", {
        weekday: "short",
        day: "numeric",
        month: "short",
        year: "numeric"
    });
}

// AUTHENTICATION

async function checkAdminAccess() {
    const { data, error } = await supabaseClient.auth.getUser();

    if (error || !data.user) {
        window.location.href = "admin.html";
        return false;
    }

    if (data.user.id !== ADMIN_USER_ID) {
        await supabaseClient.auth.signOut();
        window.location.href = "admin.html";
        return false;
    }

    return true;
}

async function loadAdministratorProfile() {
    const emailElement = $("profileEmail");
    const nameElement = $("profileFullName");
    const avatar = $("topbarAvatar");

    try {
        const { data, error } = await supabaseClient.auth.getUser();
        if (error) throw error;

        const user = data?.user;
        const email = user?.email?.trim();
        const metadata = user?.user_metadata || {};
        const displayName = metadata.full_name || metadata.name || "Riliwan Atuseri";

        if (nameElement) nameElement.textContent = displayName;
        if (emailElement) emailElement.textContent = email || "Administrator account";
        if (avatar) {
            const initials = displayName.trim().split(/\s+/).slice(0, 2)
                .map(part => part.charAt(0).toUpperCase()).join("");
            avatar.textContent = initials || "RA";
        }
    } catch (error) {
        console.error("Unable to load administrator profile:", error);
        if (emailElement) emailElement.textContent = "Administrator account";
    }
}

function setConnection(connected) {
    const indicator = document.querySelector(".status-indicator");

    if (indicator) {
        indicator.classList.toggle("connected", connected);
    }

    $("connectionText").textContent = connected
        ? "Connected to Supabase"
        : "Connection issue";
}

// ENQUIRIES

async function loadEnquiries() {
    const refreshButton = $("refreshButton");

    refreshButton.disabled = true;
    refreshButton.innerHTML =
        '<i class="fa-solid fa-spinner fa-spin"></i> Refreshing';

    try {
        const { data, error } = await supabaseClient
            .from("client_enquiries")
            .select("*")
            .order("created_at", { ascending: false });

        if (error) throw error;

        enquiries = data || [];

        // Keep the open enquiry modal in sync with the latest database record.
        if (selectedEnquiry) {
            const refreshedSelectedEnquiry = enquiries.find(item =>
                String(item.id) === String(selectedEnquiry.id)
            );

            if (refreshedSelectedEnquiry) {
                selectedEnquiry = refreshedSelectedEnquiry;

                if ($("enquiryModal")?.classList.contains("active")) {
                    renderResponseTimeline(selectedEnquiry);
                }
            }
        }

        setConnection(true);

        updateDashboard();
        renderRecentEnquiries();
        renderEnquiries();
        renderClients();
        updateCharts();
        renderJourney();
        populateTaskEnquiryOptions();
        renderServiceBreakdown();
        renderTasks();

    } catch (error) {
        console.error("Unable to load enquiries:", error);

        setConnection(false);

        $("enquiriesList").innerHTML =
            '<p class="empty-state">Unable to load enquiries. Check your connection and refresh.</p>';

        $("recentEnquiriesList").innerHTML =
            '<p class="empty-state">Unable to load recent enquiries.</p>';

    } finally {
        refreshButton.disabled = false;
        refreshButton.innerHTML =
            '<i class="fa-solid fa-rotate"></i> Refresh Data';
    }
}

function countStatus(status) {
    return enquiries.filter(item => item.status === status).length;
}

function updateDashboard() {
    const total = enquiries.length;
    const converted = countStatus("Converted");
    const closed = countStatus("Closed");
    const pending = total - converted - closed;

    $("totalEnquiries").textContent = total;
    $("onboardedClients").textContent = converted;
    $("pendingOnboarding").textContent = pending;
    $("closedEnquiries").textContent = closed;

    $("conversionRate").textContent = total
        ? `${Math.round(converted / total * 100)}%`
        : "0%";

    $("contactedEnquiries").textContent = countStatus("Contacted");
    $("insightClosed").textContent = closed;

    const now = new Date();

    const thisMonth = enquiries.filter(item => {
        const date = new Date(item.created_at);

        return date.getMonth() === now.getMonth() &&
            date.getFullYear() === now.getFullYear();
    }).length;

    $("thisMonthEnquiries").textContent = thisMonth;

    let average = 0;

    if (total) {
        const oldest = new Date(enquiries[enquiries.length - 1].created_at);

        const months = Math.max(
            1,
            (now.getFullYear() - oldest.getFullYear()) * 12 +
            now.getMonth() - oldest.getMonth() + 1
        );

        average = (total / months).toFixed(1);
    }

    $("averageEnquiries").textContent = average;
    $("sidebarEnquiryCount").textContent = countStatus("New");
    $("clientDirectoryCount").textContent = converted;

    $("clientServiceCount").textContent = new Set(
        enquiries
            .filter(item => item.status === "Converted")
            .map(item => item.service_required)
    ).size;
}

function statusBadge(status) {
    return `
        <span class="status-badge"
            style="--status-color:${statusColors[status] || "#8B9AAA"}">
            ${escapeHTML(status)}
        </span>
    `;
}

function renderRecentEnquiries() {
    const container = $("recentEnquiriesList");

    if (!enquiries.length) {
        container.innerHTML =
            '<p class="empty-state">No client enquiries yet. Website submissions will appear here.</p>';
        return;
    }

    container.innerHTML = enquiries.slice(0, 5).map(item => `
        <div class="recent-enquiry-row">
            <div class="recent-client-avatar">
                ${escapeHTML((item.full_name || "?").charAt(0).toUpperCase())}
            </div>

            <div class="recent-client-info">
                <strong>${escapeHTML(item.full_name)}</strong>
                <small>${escapeHTML(item.business_name)}</small>
            </div>

            <div class="recent-service">
                ${escapeHTML(item.service_required)}
            </div>

            <div class="recent-status">
                ${statusBadge(item.status)}
            </div>

            <div class="recent-date">
                ${formatDate(item.created_at)}
            </div>

            <button class="view-enquiry-button" type="button"
                data-view-enquiry="${escapeHTML(item.id)}">
                View record <i class="fa-solid fa-arrow-up-right-from-square"></i>
            </button>
        </div>
    `).join("");
}

function renderEnquiries() {
    const container = $("enquiriesList");
    const search = $("enquirySearch").value.trim().toLowerCase();
    const status = $("statusFilter").value;

    const filtered = enquiries.filter(item => {
        const text = [
            item.full_name, item.business_name, item.email,
            item.phone, item.service_required, item.message
        ].join(" ").toLowerCase();
        return text.includes(search) && (status === "All" || item.status === status);
    });

    $("resultCount").textContent = `${filtered.length} ${filtered.length === 1 ? "enquiry" : "enquiries"}`;

    if (!filtered.length) {
        container.innerHTML = '<p class="empty-state">No enquiries match your search. New website submissions will appear here.</p>';
        return;
    }

    container.innerHTML = filtered.map(item => `
        <article class="enquiry-card">
            <div class="enquiry-card-avatar">${escapeHTML((item.full_name || "?").charAt(0).toUpperCase())}</div>
            <div class="enquiry-card-identity">
                <h3>${escapeHTML(item.full_name || "Unnamed client")}</h3>
                <p>${escapeHTML(item.business_name || "Individual enquiry")}</p>
                <small>Received ${formatDate(item.created_at)}</small>
            </div>
            <div class="enquiry-card-details">
                <strong>${escapeHTML(item.service_required || "Service not specified")}</strong>
                <span><i class="fa-regular fa-envelope"></i> ${escapeHTML(item.email || "No email provided")}</span>
                <span><i class="fa-solid fa-phone"></i> ${escapeHTML(item.phone || "No phone provided")}</span>
            </div>
            <div class="enquiry-card-actions">
                ${statusBadge(item.status)}
                <button class="view-details-button" data-view-enquiry="${escapeHTML(item.id)}" type="button">View details <i class="fa-solid fa-arrow-right"></i></button>
            </div>
        </article>
    `).join("");
}

function renderClients() {
    const container = $("clientsList");
    const search = $("clientSearch").value.trim().toLowerCase();

    const clients = enquiries
        .filter(item => item.status === "Converted")
        .filter(item => [
            item.full_name,
            item.business_name,
            item.email,
            item.phone,
            item.service_required
        ].join(" ").toLowerCase().includes(search));

    if (!clients.length) {
        container.innerHTML =
            '<p class="empty-state">No onboarded clients yet. When an enquiry is marked Converted, it will appear here.</p>';
        return;
    }

    container.innerHTML = clients.map(item => `
        <article class="client-card">

            <div class="client-card-avatar">
                ${escapeHTML((item.full_name || "?").charAt(0).toUpperCase())}
            </div>

            <div>
                <h3>${escapeHTML(item.full_name)}</h3>
                <p>${escapeHTML(item.business_name)}</p>
                <small>${escapeHTML(item.email)}</small><br>
                <small>
                    ${escapeHTML(item.service_required)}
                    · ${formatDate(item.created_at)}
                </small>
            </div>

            <div class="client-active">Onboarded</div>

            <button class="view-details-button"
                data-view-enquiry="${escapeHTML(item.id)}">
                Profile
            </button>

        </article>
    `).join("");
}

// ENQUIRY RESPONSE TIMELINE

function getEnquiryResponseDeadline(item) {
    if (!item?.created_at) return null;

    const submittedAt = new Date(item.created_at);

    if (Number.isNaN(submittedAt.getTime())) return null;

    return new Date(submittedAt.getTime() + RESPONSE_DEADLINE_MS);
}

function getResponseTimelineState(item, now = new Date()) {
    if (item?.responded_at) return "Responded";

    const deadline = getEnquiryResponseDeadline(item);

    if (!deadline) return "Pending";

    return now.getTime() >= deadline.getTime()
        ? "Overdue"
        : "Pending";
}

function formatRemainingResponseTime(milliseconds) {
    const totalMinutes = Math.max(1, Math.ceil(milliseconds / 60000));
    const hours = Math.floor(totalMinutes / 60);
    const minutes = totalMinutes % 60;

    if (hours === 0) {
        return `${minutes} minute${minutes === 1 ? "" : "s"} remaining`;
    }

    if (minutes === 0) {
        return `${hours} hour${hours === 1 ? "" : "s"} remaining`;
    }

    return `${hours}h ${minutes}m remaining`;
}

function renderResponseTimeline(item) {
    const deadlineElement = $("responseDeadline");
    const recordedElement = $("responseRecorded");
    const badge = $("responseTimelineBadge");
    const message = $("responseTimelineMessage");
    const button = $("markRespondedButton");

    if (!deadlineElement || !recordedElement || !badge || !message || !button || !item) {
        return;
    }

    const now = new Date();
    const deadline = getEnquiryResponseDeadline(item);
    const state = getResponseTimelineState(item, now);
    const hasResponse = Boolean(item.responded_at);

    deadlineElement.textContent = deadline
        ? formatDateTime(deadline)
        : "Unavailable";

    recordedElement.textContent = hasResponse
        ? formatDateTime(item.responded_at)
        : "Not yet responded";

    badge.textContent = state;
    badge.dataset.state = state.toLowerCase();
    badge.classList.remove("is-pending", "is-overdue", "is-responded");
    badge.classList.add(`is-${state.toLowerCase()}`);

    const badgeStyles = {
        Pending: {
            color: "#805B12",
            backgroundColor: "#FFF6DF",
            borderColor: "#EAD49B"
        },
        Overdue: {
            color: "#A83232",
            backgroundColor: "#FFF0EF",
            borderColor: "#F0C1BD"
        },
        Responded: {
            color: "#246B4B",
            backgroundColor: "#EAF6EF",
            borderColor: "#B9DEC8"
        }
    }[state];

    Object.assign(badge.style, badgeStyles, {
        display: "inline-flex",
        alignItems: "center",
        padding: "6px 11px",
        border: "1px solid",
        borderRadius: "999px",
        fontWeight: "700",
        lineHeight: "1.2"
    });

    // An enquiry already responded to is treated as complete.
    if (hasResponse) {
        const responseTime = new Date(item.responded_at);

        const responseWasOnTime = Boolean(
            deadline &&
            !Number.isNaN(responseTime.getTime()) &&
            responseTime.getTime() <= deadline.getTime()
        );

        message.textContent = responseWasOnTime
            ? "Your response was recorded within the 48-hour response window."
            : deadline && !Number.isNaN(responseTime.getTime())
                ? "Your response was recorded after the 48-hour response deadline."
                : "Your response has been recorded successfully.";

        message.style.color = "#246B4B";

        button.disabled = true;
        button.innerHTML = '<i class="fa-solid fa-check"></i> Response Recorded';
        button.title = "A response timestamp has already been saved for this enquiry.";

        return;
    }

    button.disabled = false;
    button.innerHTML = '<i class="fa-solid fa-check"></i> Mark as Responded';
    button.title = "Save the current date and time as the response timestamp.";

    if (!deadline) {
        message.textContent =
            "The enquiry submission date is unavailable, so its 48-hour response deadline cannot be calculated.";

        message.style.color = "#667085";
        return;
    }

    if (state === "Overdue") {
        message.textContent =
            `The 48-hour response deadline passed on ${formatDateTime(deadline)}. No response has been recorded yet.`;

        message.style.color = "#A83232";
        return;
    }

    message.textContent =
        `A response is due by ${formatDateTime(deadline)}. ${formatRemainingResponseTime(deadline.getTime() - now.getTime())}.`;

    message.style.color = "#667085";
}

function startResponseTimelineRefresh() {
    stopResponseTimelineRefresh();

    // Recalculate the countdown every minute while the enquiry modal is open.
    responseTimelineInterval = window.setInterval(() => {
        const modal = $("enquiryModal");

        if (!selectedEnquiry || !modal?.classList.contains("active")) {
            stopResponseTimelineRefresh();
            return;
        }

        renderResponseTimeline(selectedEnquiry);
    }, 60000);
}

function stopResponseTimelineRefresh() {
    if (responseTimelineInterval !== null) {
        window.clearInterval(responseTimelineInterval);
        responseTimelineInterval = null;
    }
}

async function markEnquiryResponded() {
    if (!selectedEnquiry) return;

    if (selectedEnquiry.responded_at) {
        renderResponseTimeline(selectedEnquiry);
        return;
    }

    const enquiryId = selectedEnquiry.id;
    const button = $("markRespondedButton");
    const message = $("responseTimelineMessage");

    if (!button || !message) return;

    button.disabled = true;
    button.innerHTML =
        '<i class="fa-solid fa-spinner fa-spin"></i> Saving response...';

    message.textContent = "Saving the response timestamp...";
    message.style.color = "#667085";

    const respondedAt = new Date().toISOString();

    try {
        const { data, error } = await supabaseClient
            .from("client_enquiries")
            .update({ responded_at: respondedAt })
            .eq("id", enquiryId)
            .is("responded_at", null)
            .select("id, responded_at")
            .maybeSingle();

        if (error) throw error;

        let savedResponse = data;

        // If another action already saved it, retrieve that existing timestamp.
        if (!savedResponse?.responded_at) {
            const { data: existingRecord, error: readError } = await supabaseClient
                .from("client_enquiries")
                .select("id, responded_at")
                .eq("id", enquiryId)
                .maybeSingle();

            if (readError) throw readError;

            if (!existingRecord?.responded_at) {
                throw new Error(
                    "The response timestamp was not saved. Please refresh and try again."
                );
            }

            savedResponse = existingRecord;
        }

        selectedEnquiry.responded_at = savedResponse.responded_at;

        enquiries = enquiries.map(item =>
            String(item.id) === String(enquiryId)
                ? { ...item, responded_at: savedResponse.responded_at }
                : item
        );

        renderResponseTimeline(selectedEnquiry);

        message.textContent = "Response timestamp saved successfully.";
        message.style.color = "#246B4B";

        // Reload the record so the saved timestamp is confirmed from Supabase.
        await loadEnquiries();

        const refreshedEnquiry = enquiries.find(item =>
            String(item.id) === String(enquiryId)
        );

        if (refreshedEnquiry) {
            selectedEnquiry = refreshedEnquiry;
            renderResponseTimeline(selectedEnquiry);
        }

    } catch (error) {
        console.error("Unable to save enquiry response timestamp:", error);

        button.disabled = false;
        button.innerHTML =
            '<i class="fa-solid fa-check"></i> Mark as Responded';

        message.textContent =
            error.message || "Unable to save the response timestamp. Please try again.";

        message.style.color = "#A83232";
    }
}

// ENQUIRY MODAL

function openEnquiryModal(id) {
    const item = enquiries.find(enquiry =>
        String(enquiry.id) === String(id)
    );

    if (!item) return;

    selectedEnquiry = item;

    $("modalClientName").textContent = item.full_name || "Client Details";
    $("modalBusinessName").textContent = item.business_name || "";
    $("modalFullName").textContent = item.full_name || "—";
    $("modalBusiness").textContent = item.business_name || "—";
    $("modalEmail").textContent = item.email || "—";
    $("modalPhone").textContent = item.phone || "—";
    $("modalService").textContent = item.service_required || "—";
    $("modalDate").textContent = formatDateTime(item.created_at);
    $("modalMessage").textContent = item.message || "No message supplied.";

    setStatusPicker(item.status);
    $("modalStatusMessage").textContent = "";

    // Show the 48-hour response deadline and saved response timestamp.
    renderResponseTimeline(item);

    $("enquiryModal").hidden = false;
    $("enquiryModal").classList.add("active");

    startResponseTimelineRefresh();

    document.body.classList.add("modal-open");

    $("closeEnquiryModal").focus();
}

function closeEnquiryModal() {
    stopResponseTimelineRefresh();

    $("enquiryModal").hidden = true;
    $("enquiryModal").classList.remove("active");

    document.body.classList.remove("modal-open");

    selectedEnquiry = null;
}

function setStatusPicker(status) {
    const select = $("modalStatus");
    const value = status || "New";
    if (select) select.value = value;

    const label = $("statusPickerValue");
    const trigger = $("statusPickerTrigger");

    if (label) label.textContent = value;
    if (trigger) trigger.dataset.status = value;

    document.querySelectorAll("#statusPickerMenu [data-status]").forEach(option => {
        const active = option.dataset.status === value;

        option.classList.toggle("selected", active);
        option.setAttribute("aria-selected", String(active));
    });
}

function initialiseStatusPicker() {
    const trigger = $("statusPickerTrigger");
    const picker = $("statusPicker");
    const menu = $("statusPickerMenu");

    if (!trigger || !picker || !menu) return;

    // Render the menu at document level so it floats above the modal instead
    // of extending the modal content or being clipped by its scroll container.
    if (menu.parentElement !== document.body) {
        document.body.appendChild(menu);
    }

    const close = () => {
        menu.hidden = true;
        trigger.setAttribute("aria-expanded", "false");
    };

    const positionMenu = () => {
        const rect = trigger.getBoundingClientRect();
        const menuHeight = menu.offsetHeight || 230;
        const roomBelow = window.innerHeight - rect.bottom;

        const top = roomBelow >= menuHeight + 12 || rect.top < menuHeight + 16
            ? rect.bottom + 8
            : rect.top - menuHeight - 8;

        const width = Math.min(260, window.innerWidth - 24);
        const left = Math.max(12, Math.min(rect.left, window.innerWidth - width - 12));

        menu.style.top =
            `${Math.max(12, Math.min(top, window.innerHeight - menuHeight - 12))}px`;

        menu.style.left = `${left}px`;
        menu.style.width = `${width}px`;
    };

    trigger.addEventListener("click", () => {
        const shouldOpen = menu.hidden;

        if (!shouldOpen) return close();

        menu.hidden = false;
        positionMenu();

        trigger.setAttribute("aria-expanded", "true");
    });

    menu.querySelectorAll("[data-status]").forEach(option => {
        option.addEventListener("click", () => {
            setStatusPicker(option.dataset.status);
            close();
        });
    });

    document.addEventListener("click", event => {
        if (!picker.contains(event.target) && !menu.contains(event.target)) {
            close();
        }
    });

    document.addEventListener("keydown", event => {
        if (event.key === "Escape") close();
    });

    window.addEventListener("resize", () => {
        if (!menu.hidden) positionMenu();
    });

    window.addEventListener("scroll", () => {
        if (!menu.hidden) positionMenu();
    }, true);
}

async function saveEnquiryStatus() {
    if (!selectedEnquiry) return;

    const id = selectedEnquiry.id;
    const newStatus = $("modalStatus").value;
    const button = $("saveModalStatus");
    const message = $("modalStatusMessage");

    button.disabled = true;
    button.textContent = "Saving...";
    message.textContent = "";

    try {
        const { error } = await supabaseClient
            .from("client_enquiries")
            .update({ status: newStatus })
            .eq("id", id);

        if (error) throw error;

        message.style.color = "#43866A";
        message.textContent = "Status updated successfully.";

        await loadEnquiries();

        selectedEnquiry = enquiries.find(item => item.id === id) || null;

        if (selectedEnquiry) {
            setStatusPicker(selectedEnquiry.status);
            renderResponseTimeline(selectedEnquiry);
        }

    } catch (error) {
        console.error(error);

        message.style.color = "#B54747";
        message.textContent = error.message || "Unable to update status.";

    } finally {
        button.disabled = false;
        button.textContent = "Save Changes";
    }
}

// CLIENT JOURNEY

function renderJourney() {
    const statuses = [
        "New",
        "Contacted",
        "In Discussion",
        "Converted",
        "Closed"
    ];

    $("journeyPipeline").innerHTML = statuses.map(status => `
        <div class="pipeline-row">
            <span class="pipeline-dot"
                style="background:${statusColors[status]}">
            </span>

            <span>${escapeHTML(status)}</span>

            <strong>${countStatus(status)}</strong>
        </div>
    `).join("");
}

// CHARTS

function updateCharts() {
    if (typeof Chart === "undefined") {
        console.error("Chart.js could not be loaded.");
        return;
    }

    updateMonthlyChart();
    updateStatusChart();
    updateServiceChart();
}

function updateMonthlyChart() {
    const labels = [];
    const values = [];

    for (let i = 5; i >= 0; i--) {
        const date = new Date();

        date.setDate(1);
        date.setMonth(date.getMonth() - i);

        labels.push(
            date.toLocaleDateString("en-GB", {
                month: "short",
                year: "2-digit"
            })
        );

        values.push(enquiries.filter(item => {
            const created = new Date(item.created_at);

            return created.getMonth() === date.getMonth() &&
                created.getFullYear() === date.getFullYear();
        }).length);
    }

    if (monthlyChart) monthlyChart.destroy();

    monthlyChart = new Chart($("monthlyChart"), {
        type: "bar",

        data: {
            labels,

            datasets: [{
                label: "Enquiries",
                data: values,
                backgroundColor: "#263E5B",
                borderRadius: 6,
                maxBarThickness: 38
            }]
        },

        options: {
            responsive: true,
            maintainAspectRatio: false,

            plugins: {
                legend: { display: false }
            },

            scales: {
                y: {
                    beginAtZero: true,
                    ticks: { precision: 0 }
                },

                x: {
                    grid: { display: false }
                }
            }
        }
    });
}

function updateStatusChart() {
    const statuses = [
        "New",
        "Contacted",
        "In Discussion",
        "Converted",
        "Closed"
    ];

    const values = statuses.map(countStatus);

    if (statusChart) statusChart.destroy();

    statusChart = new Chart($("statusChart"), {
        type: "doughnut",

        data: {
            labels: statuses,

            datasets: [{
                data: values,
                backgroundColor: statuses.map(status => statusColors[status]),
                borderWidth: 0,
                hoverOffset: 5
            }]
        },

        options: {
            responsive: true,
            maintainAspectRatio: false,
            cutout: "70%",

            plugins: {
                legend: { display: false }
            }
        }
    });

    $("statusLegend").innerHTML = statuses.map((status, index) => `
        <div class="legend-item">
            <span style="background:${statusColors[status]}"></span>
            ${escapeHTML(status)}
            <strong>${values[index]}</strong>
        </div>
    `).join("");
}

function getServiceCounts() {
    const counts = {};

    enquiries.forEach(item => {
        const service = item.service_required || "Unspecified";

        counts[service] = (counts[service] || 0) + 1;
    });

    return counts;
}

function updateServiceChart() {
    const counts = getServiceCounts();

    const labels = Object.keys(counts);
    const values = Object.values(counts);

    if (serviceChart) serviceChart.destroy();

    serviceChart = new Chart($("serviceChart"), {
        type: "bar",

        data: {
            labels,

            datasets: [{
                label: "Enquiries",
                data: values,
                backgroundColor: "#52749B",
                borderRadius: 5
            }]
        },

        options: {
            indexAxis: "y",
            responsive: true,
            maintainAspectRatio: false,

            plugins: {
                legend: { display: false }
            },

            scales: {
                x: {
                    beginAtZero: true,
                    ticks: { precision: 0 }
                },

                y: {
                    grid: { display: false }
                }
            }
        }
    });
}

function renderServiceBreakdown() {
    const counts = getServiceCounts();

    const entries = Object.entries(counts)
        .sort((a, b) => b[1] - a[1]);

    const max = Math.max(1, ...entries.map(entry => entry[1]));

    if (!entries.length) {
        $("serviceBreakdown").innerHTML =
            '<p class="empty-state">Service data will appear when enquiries are submitted.</p>';

        return;
    }

    $("serviceBreakdown").innerHTML = entries.map(([service, count]) => `
        <div class="service-breakdown-row">
            <strong>${escapeHTML(service)}</strong>

            <div class="service-track">
                <span style="width:${count / max * 100}%"></span>
            </div>

            <strong>${count}</strong>
        </div>
    `).join("");
}

// TASK MANAGEMENT

async function loadTasks() {
    try {
        const { data, error } = await supabaseClient
            .from("client_tasks")
            .select("*")
            .order("due_date", {
                ascending: true,
                nullsFirst: false
            })
            .order("created_at", {
                ascending: false
            });

        if (error) throw error;

        tasks = data || [];

        renderTasks();
        updateTaskSummary();
        renderUpcomingTasks();

    } catch (error) {
        console.error("Unable to load tasks:", error);

        $("tasksList").innerHTML =
            '<p class="empty-state">Unable to load tasks. Check that the client_tasks table and access policy were created successfully.</p>';
    }
}

function updateTaskSummary() {
    const pending = tasks.filter(task => task.status === "Pending");
    const completed = tasks.filter(task => task.status === "Completed");

    const today = localDateString();

    const overdue = pending.filter(task =>
        task.due_date && task.due_date < today
    );

    $("pendingTaskCount").textContent = pending.length;
    $("completedTaskCount").textContent = completed.length;
    $("overdueTaskCount").textContent = overdue.length;
    $("sidebarTaskCount").textContent = pending.length;
}

function renderTasks() {
    const container = $("tasksList");

    if (!container) return;

    const filtered = tasks.filter(task =>
        activeTaskFilter === "All" ||
        task.status === activeTaskFilter
    );

    document.querySelectorAll("[data-task-filter]").forEach(button => {
        button.classList.toggle(
            "active",
            button.dataset.taskFilter === activeTaskFilter
        );
    });

    if (!filtered.length) {
        container.innerHTML = `
            <div class="task-empty-state">
                <span class="task-empty-icon">
                    <i class="fa-regular fa-clipboard"></i>
                </span>

                <strong>No ${escapeHTML(activeTaskFilter.toLowerCase())} tasks</strong>

                <p>Create a task to keep track of your client work and follow-ups.</p>
            </div>
        `;

        return;
    }

    const today = localDateString();

    container.innerHTML = filtered.map(task => {
        const linkedEnquiry = enquiries.find(item =>
            String(item.id) === String(task.client_enquiry_id)
        );

        const clientName =
            task.client_name ||
            linkedEnquiry?.full_name ||
            "Internal task";

        const overdue =
            task.status === "Pending" &&
            task.due_date &&
            task.due_date < today;

        const completed = task.status === "Completed";
        const priority = task.priority || "Normal";
        const priorityClass = getPriorityClass(priority);

        return `
            <article class="task-card ${overdue ? "is-overdue" : ""} ${completed ? "is-completed" : ""}">

                <div class="task-card-check-wrap">
                    <button
                        class="task-check ${completed ? "completed" : ""}"
                        type="button"
                        data-toggle-task="${escapeHTML(task.id)}"
                        aria-label="${completed ? "Reopen" : "Mark complete"} ${escapeHTML(task.title)}"
                        title="${completed ? "Reopen task" : "Mark task complete"}">

                        <i class="fa-solid fa-check"></i>
                    </button>
                </div>

                <div class="task-card-content">

                    <div class="task-card-heading">

                        <div class="task-title-group">
                            <h3>${escapeHTML(task.title || "Untitled task")}</h3>

                            <span class="task-status-pill ${completed
                                ? "status-completed"
                                : overdue
                                    ? "status-overdue"
                                    : "status-pending"}">

                                ${completed
                                    ? "Completed"
                                    : overdue
                                        ? "Overdue"
                                        : "Pending"}
                            </span>
                        </div>

                        <span class="task-priority priority-${priorityClass}">
                            <i class="fa-solid fa-flag"></i>
                            ${escapeHTML(priority)} priority
                        </span>

                    </div>

                    <p class="task-description">
                        ${escapeHTML(task.description || "No additional description provided.")}
                    </p>

                    <div class="task-card-meta">

                        <span class="task-meta-item">
                            <i class="fa-regular fa-user"></i>
                            <span>${escapeHTML(clientName)}</span>
                        </span>

                        <span class="task-meta-item ${overdue ? "meta-overdue" : ""}">
                            <i class="fa-regular fa-calendar"></i>
                            <span>
                                ${task.due_date
                                    ? `Due ${formatDate(task.due_date)}`
                                    : "No due date"}
                            </span>
                        </span>

                        ${linkedEnquiry ? `
                            <span class="task-meta-item task-linked-label">
                                <i class="fa-solid fa-link"></i>
                                <span>Linked enquiry</span>
                            </span>
                        ` : ""}

                    </div>
                </div>

                <div class="task-card-actions">

                    <button
                        class="task-action-button task-edit-button"
                        type="button"
                        data-edit-task="${escapeHTML(task.id)}"
                        title="Edit task"
                        aria-label="Edit ${escapeHTML(task.title)}">

                        <i class="fa-solid fa-pen"></i>
                        <span>Edit</span>
                    </button>

                    <button
                        class="task-action-button task-delete-button"
                        type="button"
                        data-delete-task="${escapeHTML(task.id)}"
                        title="Delete task"
                        aria-label="Delete ${escapeHTML(task.title)}">

                        <i class="fa-regular fa-trash-can"></i>
                        <span>Delete</span>
                    </button>

                </div>

            </article>
        `;
    }).join("");
}

function renderUpcomingTasks() {
    const pending = tasks
        .filter(task => task.status === "Pending")
        .sort((a, b) => {
            if (!a.due_date) return 1;
            if (!b.due_date) return -1;

            return a.due_date.localeCompare(b.due_date);
        })
        .slice(0, 4);

    if (!pending.length) {
        $("upcomingTasksPreview").innerHTML =
            '<p class="empty-state">No pending tasks. You are all caught up.</p>';

        return;
    }

    $("upcomingTasksPreview").innerHTML = pending.map(task => {
        const priority = task.priority || "Normal";
        const priorityClass = getPriorityClass(priority);

        return `
            <div class="task-preview-row">

                <div>
                    <strong>${escapeHTML(task.title || "Untitled task")}</strong>

                    <small>
                        ${task.due_date
                            ? `Due ${formatDate(task.due_date)}`
                            : "No due date"}
                    </small>
                </div>

                <span class="task-priority priority-${priorityClass}">
                    ${escapeHTML(priority)}
                </span>

            </div>
        `;
    }).join("");
}

function populateTaskEnquiryOptions() {
    const select = $("taskEnquiry");

    const current = select.value;

    select.innerHTML =
        '<option value="">No linked enquiry</option>' +
        enquiries.map(item => `
            <option value="${escapeHTML(item.id)}">
                ${escapeHTML(item.full_name)} — ${escapeHTML(item.business_name)}
            </option>
        `).join("");

    select.value = current;
}

// TASK MODAL

function openTaskModal(task = null) {
    $("taskForm").reset();
    $("taskFormMessage").textContent = "";

    $("taskId").value = task?.id || "";

    $("taskModalTitle").textContent =
        task ? "Edit Task" : "Create a Task";

    $("saveTaskButton").textContent =
        task ? "Save Changes" : "Save Task";

    if (task) {
        $("taskTitle").value = task.title || "";
        $("taskDescription").value = task.description || "";
        $("taskClient").value = task.client_name || "";
        $("taskDueDate").value = task.due_date || "";
        $("taskPriority").value = task.priority || "Normal";
        $("taskEnquiry").value = task.client_enquiry_id || "";
    }

    $("taskModal").hidden = false;

    document.body.classList.add("modal-open");

    $("taskTitle").focus();
}

function closeTaskModal() {
    $("taskModal").hidden = true;

    document.body.classList.remove("modal-open");
}

async function saveTask(event) {
    event.preventDefault();

    const id = $("taskId").value;

    const linkedEnquiryId = $("taskEnquiry").value || null;

    const linkedEnquiry = enquiries.find(item =>
        String(item.id) === String(linkedEnquiryId)
    );

    const taskData = {
        title: $("taskTitle").value.trim(),

        description:
            $("taskDescription").value.trim() || null,

        client_name:
            $("taskClient").value.trim() ||
            linkedEnquiry?.full_name ||
            null,

        client_enquiry_id: linkedEnquiryId,

        due_date: $("taskDueDate").value || null,

        priority: $("taskPriority").value
    };

    const button = $("saveTaskButton");
    const message = $("taskFormMessage");

    button.disabled = true;
    button.textContent = "Saving...";
    message.textContent = "";

    try {
        let result;

        if (id) {
            result = await supabaseClient
                .from("client_tasks")
                .update(taskData)
                .eq("id", id);

        } else {
            result = await supabaseClient
                .from("client_tasks")
                .insert(taskData);
        }

        if (result.error) throw result.error;

        closeTaskModal();

        await loadTasks();

    } catch (error) {
        console.error("Unable to save task:", error);

        message.style.color = "#B54747";

        message.textContent =
            error.message || "Unable to save task.";

    } finally {
        button.disabled = false;

        button.textContent =
            id ? "Save Changes" : "Save Task";
    }
}

async function toggleTask(id) {
    const task = tasks.find(item =>
        String(item.id) === String(id)
    );

    if (!task) return;

    const newStatus = task.status === "Completed"
        ? "Pending"
        : "Completed";

    const update = {
        status: newStatus,

        completed_at: newStatus === "Completed"
            ? new Date().toISOString()
            : null
    };

    try {
        const { error } = await supabaseClient
            .from("client_tasks")
            .update(update)
            .eq("id", id);

        if (error) throw error;

        await loadTasks();

    } catch (error) {
        console.error("Unable to update task:", error);
        alert(error.message || "Unable to update task.");
    }
}

// DELETE TASK

function deleteTask(id) {
    pendingDeleteTaskId = id;

    const modal = $("deleteTaskConfirmModal");

    if (!modal) return;

    modal.hidden = false;

    document.body.classList.add("modal-open");

    $("confirmDeleteTaskButton").focus();
}

function closeDeleteTaskModal() {
    const modal = $("deleteTaskConfirmModal");

    if (modal) {
        modal.hidden = true;
    }

    pendingDeleteTaskId = null;

    document.body.classList.remove("modal-open");
}

async function confirmDeleteTask() {
    if (!pendingDeleteTaskId) return;

    const taskId = pendingDeleteTaskId;
    const button = $("confirmDeleteTaskButton");

    button.disabled = true;

    button.innerHTML =
        '<i class="fa-solid fa-spinner fa-spin"></i> Deleting...';

    try {
        const { error } = await supabaseClient
            .from("client_tasks")
            .delete()
            .eq("id", taskId);

        if (error) throw error;

        closeDeleteTaskModal();

        await loadTasks();

    } catch (error) {
        console.error("Unable to delete task:", error);

        alert(error.message || "Unable to delete task.");

    } finally {
        button.disabled = false;

        button.innerHTML =
            '<i class="fa-regular fa-trash-can"></i> Delete Task';
    }
}

// NAVIGATION

function openSection(sectionId) {
    document.querySelectorAll(".dashboard-section").forEach(section => {
        section.classList.toggle(
            "active-section",
            section.id === sectionId
        );
    });

    document.querySelectorAll(".sidebar-link[data-section]").forEach(link => {
        link.classList.toggle(
            "active",
            link.dataset.section === sectionId
        );
    });

    history.replaceState(null, "", `#${sectionId}`);

    $("dashboardSidebar").classList.remove("sidebar-open");

    $("sidebarOverlay").classList.remove("show");

    if (sectionId === "insights") {
        requestAnimationFrame(() => {
            monthlyChart?.resize();
            statusChart?.resize();
            serviceChart?.resize();
        });
    }
}

// PROFILE DROPDOWN

function toggleProfileDropdown() {
    const dropdown = $("profileDropdown");

    dropdown.hidden = !dropdown.hidden;

    $("topbarAvatar").setAttribute(
        "aria-expanded",
        String(!dropdown.hidden)
    );
}

function closeProfileDropdown() {
    $("profileDropdown").hidden = true;

    $("topbarAvatar").setAttribute("aria-expanded", "false");
}

// LOGOUT

async function signOutAdmin() {
    const logoutButtons = [
        $("logoutButton"),
        $("profileLogoutButton"),
        $("settingsLogoutButton")
    ];

    logoutButtons.forEach(button => {
        if (button) button.disabled = true;
    });

    try {
        const { error } = await supabaseClient.auth.signOut();

        if (error) throw error;

        window.location.href = "admin.html";

    } catch (error) {
        console.error("Unable to sign out:", error);

        logoutButtons.forEach(button => {
            if (button) button.disabled = false;
        });
    }
}

// EVENT LISTENERS

function attachEventListeners() {

    // Sidebar navigation

    document.querySelectorAll(".sidebar-link[data-section]").forEach(link => {
        link.addEventListener("click", event => {
            event.preventDefault();

            openSection(link.dataset.section);
        });
    });

    document.querySelectorAll("[data-open-section]").forEach(button => {
        button.addEventListener("click", () => {
            openSection(button.dataset.openSection);
        });
    });

    // Refresh dashboard

    $("refreshButton").addEventListener("click", async () => {
        await loadEnquiries();
        await loadTasks();
    });

    // Search and filters

    $("enquirySearch").addEventListener("input", renderEnquiries);

    $("statusFilter").addEventListener("change", renderEnquiries);

    $("clientSearch").addEventListener("input", renderClients);

    // Enquiry viewing

    $("recentEnquiriesList").addEventListener("click", event => {
        const button = event.target.closest("[data-view-enquiry]");

        if (button) {
            openEnquiryModal(button.dataset.viewEnquiry);
        }
    });

    $("enquiriesList").addEventListener("click", event => {
        const button = event.target.closest("[data-view-enquiry]");

        if (button) {
            openEnquiryModal(button.dataset.viewEnquiry);
        }
    });

    $("clientsList").addEventListener("click", event => {
        const button = event.target.closest("[data-view-enquiry]");

        if (button) {
            openEnquiryModal(button.dataset.viewEnquiry);
        }
    });

    // Enquiry modal

    $("closeEnquiryModal").addEventListener(
        "click",
        closeEnquiryModal
    );

    $("enquiryModal").addEventListener("click", event => {
        if (event.target === $("enquiryModal")) {
            closeEnquiryModal();
        }
    });

    $("saveModalStatus").addEventListener(
        "click",
        saveEnquiryStatus
    );

    // Save the current response timestamp to client_enquiries.responded_at.
    $("markRespondedButton").addEventListener(
        "click",
        markEnquiryResponded
    );

    initialiseStatusPicker();

    // Create task

    $("newTaskButton").addEventListener("click", () => {
        openTaskModal();
    });

    $("quickNewTask").addEventListener("click", () => {
        openSection("tasks");
        openTaskModal();
    });

    // Task modal

    $("closeTaskModal").addEventListener(
        "click",
        closeTaskModal
    );

    $("cancelTaskButton").addEventListener(
        "click",
        closeTaskModal
    );

    $("taskModal").addEventListener("click", event => {
        if (event.target === $("taskModal")) {
            closeTaskModal();
        }
    });

    $("taskForm").addEventListener("submit", saveTask);

    // Delete task modal

    $("cancelDeleteTaskButton").addEventListener(
        "click",
        closeDeleteTaskModal
    );

    $("closeDeleteTaskModal").addEventListener(
        "click",
        closeDeleteTaskModal
    );

    $("confirmDeleteTaskButton").addEventListener(
        "click",
        confirmDeleteTask
    );

    $("deleteTaskConfirmModal").addEventListener("click", event => {
        if (event.target === $("deleteTaskConfirmModal")) {
            closeDeleteTaskModal();
        }
    });

    // Task actions

    $("tasksList").addEventListener("click", event => {
        const toggle = event.target.closest("[data-toggle-task]");
        const edit = event.target.closest("[data-edit-task]");
        const remove = event.target.closest("[data-delete-task]");

        if (toggle) {
            toggleTask(toggle.dataset.toggleTask);
            return;
        }

        if (edit) {
            const task = tasks.find(item =>
                String(item.id) === String(edit.dataset.editTask)
            );

            if (task) openTaskModal(task);

            return;
        }

        if (remove) {
            deleteTask(remove.dataset.deleteTask);
        }
    });

    // Task filters

    document.querySelectorAll("[data-task-filter]").forEach(button => {
        button.addEventListener("click", () => {
            activeTaskFilter = button.dataset.taskFilter;

            renderTasks();
        });
    });

    // Profile dropdown

    $("topbarAvatar").addEventListener("click", event => {
        event.stopPropagation();

        toggleProfileDropdown();
    });

    document.addEventListener("click", event => {
        if (!event.target.closest(".profile-menu-wrapper")) {
            closeProfileDropdown();
        }
    });

    // Escape key

    document.addEventListener("keydown", event => {
        if (event.key !== "Escape") return;

        if (!$("deleteTaskConfirmModal").hidden) {
            closeDeleteTaskModal();
            return;
        }

        if (!$("enquiryModal").hidden) {
            closeEnquiryModal();
            return;
        }

        if (!$("taskModal").hidden) {
            closeTaskModal();
            return;
        }

        closeProfileDropdown();
    });

    // Logout

    $("logoutButton").addEventListener("click", signOutAdmin);

    $("profileLogoutButton").addEventListener("click", signOutAdmin);

    $("settingsLogoutButton").addEventListener("click", signOutAdmin);

    // Mobile sidebar

    $("mobileMenuButton").addEventListener("click", () => {
        $("dashboardSidebar").classList.add("sidebar-open");

        $("sidebarOverlay").classList.add("show");
    });

    $("sidebarOverlay").addEventListener("click", () => {
        $("dashboardSidebar").classList.remove("sidebar-open");

        $("sidebarOverlay").classList.remove("show");
    });

    // Global search

    $("globalSearch").addEventListener("keydown", event => {
        if (event.key !== "Enter") return;

        $("enquirySearch").value = $("globalSearch").value;

        openSection("enquiries");

        renderEnquiries();
    });
}

// START DASHBOARD

async function startDashboard() {
    initialiseDashboard();

    const authorised = await checkAdminAccess();

    if (!authorised) return;

    attachEventListeners();
    await loadAdministratorProfile();

    const requestedSection = window.location.hash.replace("#", "");

    const allowedSections = [
        "overview",
        "enquiries",
        "clients",
        "insights",
        "tasks",
        "settings"
    ];

    openSection(
        allowedSections.includes(requestedSection)
            ? requestedSection
            : "overview"
    );

    await loadEnquiries();

    await loadTasks();
}

startDashboard();