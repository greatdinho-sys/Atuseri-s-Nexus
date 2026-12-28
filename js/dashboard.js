
const ADMIN_USER_ID = "989014d1-a958-4915-8652-d1637626e50a";
const ADMIN_NAME = "Riliwan Great Atuseri";

let enquiries = [];
let tasks = [];
let monthlyChart = null;
let statusChart = null;
let serviceChart = null;
let selectedEnquiry = null;
let activeTaskFilter = "Pending";

const $ = id => document.getElementById(id);

const statusColors = {
    "New": "#8B9AAA",
    "Contacted": "#52749B",
    "In Discussion": "#D6A34D",
    "Converted": "#43866A",
    "Closed": "#9B7180"
};

function on(id, event, handler) {
    const element = $(id);
    if (element) element.addEventListener(event, handler);
}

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

    const date = new Date(value);
    if (Number.isNaN(date.getTime())) return "—";

    return date.toLocaleDateString("en-GB", {
        day: "2-digit",
        month: "short",
        year: "numeric"
    });
}

function formatDateTime(value) {
    if (!value) return "—";

    const date = new Date(value);
    if (Number.isNaN(date.getTime())) return "—";

    return date.toLocaleString("en-GB", {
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

// =====================================================
// ADMIN PROFILE DROPDOWN
// =====================================================

async function loadAdminProfile() {
    try {
        const { data, error } = await supabaseClient.auth.getUser();

        if (error) throw error;

        const user = data?.user;

        if (!user) {
            window.location.href = "admin.html";
            return;
        }

        if ($("profileFullName")) {
            $("profileFullName").textContent = ADMIN_NAME;
        }

        if ($("profileRole")) {
            $("profileRole").textContent = "Administrator";
        }

        if ($("profileEmail")) {
            $("profileEmail").textContent = user.email || "Email unavailable";
        }

        if ($("topbarAvatar")) {
            $("topbarAvatar").textContent = "R";
        }

    } catch (error) {
        console.error("Unable to load administrator profile:", error);

        if ($("profileEmail")) {
            $("profileEmail").textContent = "Unable to load email";
        }
    }
}

function openProfileDropdown() {
    const dropdown = $("profileDropdown");
    const avatar = $("topbarAvatar");

    if (!dropdown || !avatar) return;

    dropdown.hidden = false;
    avatar.setAttribute("aria-expanded", "true");
}

function closeProfileDropdown() {
    const dropdown = $("profileDropdown");
    const avatar = $("topbarAvatar");

    if (!dropdown || !avatar) return;

    dropdown.hidden = true;
    avatar.setAttribute("aria-expanded", "false");
}

function toggleProfileDropdown() {
    const dropdown = $("profileDropdown");

    if (!dropdown) return;

    dropdown.hidden
        ? openProfileDropdown()
        : closeProfileDropdown();
}

// =====================================================
// NIGERIAN PUBLIC HOLIDAYS
// =====================================================

const NIGERIAN_DECLARED_HOLIDAYS = {
    2026: {
        "2026-03-19": "Eid al-Fitr",
        "2026-03-20": "Eid al-Fitr",
        "2026-04-03": "Good Friday",
        "2026-04-06": "Easter Monday",
        "2026-05-27": "Eid al-Adha",
        "2026-05-28": "Eid al-Adha",
        "2026-06-12": "Democracy Day",
        "2026-08-25": "Eid al-Mawlid",
        "2026-12-28": "Boxing Day observed"
    }
};

function calculateEasterSunday(year) {
    const a = year % 19;
    const b = Math.floor(year / 100);
    const c = year % 100;
    const d = Math.floor(b / 4);
    const e = b % 4;
    const f = Math.floor((b + 8) / 25);
    const g = Math.floor((b - f + 1) / 3);
    const h = (19 * a + b - d - g + 15) % 30;
    const i = Math.floor(c / 4);
    const k = c % 4;
    const l = (32 + 2 * e + 2 * i - h - k) % 7;
    const m = Math.floor((a + 11 * h + 22 * k) / 451);
    const month = Math.floor((h + l - 7 * m + 114) / 31);
    const day = ((h + l - 7 * m + 114) % 31) + 1;

    return new Date(Date.UTC(year, month - 1, day, 12));
}

function dateKeyToUTC(key) {
    const [year, month, day] = key.split("-").map(Number);
    return new Date(Date.UTC(year, month - 1, day, 12));
}

function utcDateKey(date) {
    return `${date.getUTCFullYear()}-${String(date.getUTCMonth() + 1).padStart(2, "0")}-${String(date.getUTCDate()).padStart(2, "0")}`;
}

function shiftDateKey(key, days) {
    const date = dateKeyToUTC(key);
    date.setUTCDate(date.getUTCDate() + days);
    return utcDateKey(date);
}

function getNigeriaPublicHolidays(year) {
    const holidays = {
        [`${year}-01-01`]: "New Year's Day",
        [`${year}-05-01`]: "Workers' Day",
        [`${year}-06-12`]: "Democracy Day",
        [`${year}-10-01`]: "Independence Day",
        [`${year}-12-25`]: "Christmas Day",
        [`${year}-12-26`]: "Boxing Day"
    };

    const easter = calculateEasterSunday(year);
    const easterKey = utcDateKey(easter);

    holidays[shiftDateKey(easterKey, -2)] = "Good Friday";
    holidays[shiftDateKey(easterKey, 1)] = "Easter Monday";

    if (NIGERIAN_DECLARED_HOLIDAYS[year]) {
        Object.assign(holidays, NIGERIAN_DECLARED_HOLIDAYS[year]);
    }

    return holidays;
}

function isNigeriaPublicHoliday(date) {
    const key = utcDateKey(date);
    const year = date.getUTCFullYear();

    return Boolean(getNigeriaPublicHolidays(year)[key]);
}

// =====================================================
// RESPONSE TIMELINE
// =====================================================

function lagosDateParts(value = new Date()) {
    const parts = new Intl.DateTimeFormat("en-CA", {
        timeZone: "Africa/Lagos",
        year: "numeric",
        month: "2-digit",
        day: "2-digit"
    }).formatToParts(value);

    const result = {};

    parts.forEach(part => {
        if (part.type !== "literal") {
            result[part.type] = part.value;
        }
    });

    return {
        year: Number(result.year),
        month: Number(result.month),
        day: Number(result.day)
    };
}

function isBusinessDay(date) {
    const day = date.getUTCDay();

    return day !== 0 &&
        day !== 6 &&
        !isNigeriaPublicHoliday(date);
}

function addBusinessDays(startKey, amount) {
    const date = dateKeyToUTC(startKey);
    let added = 0;

    while (added < amount) {
        date.setUTCDate(date.getUTCDate() + 1);

        if (isBusinessDay(date)) {
            added++;
        }
    }

    return utcDateKey(date);
}

function countBusinessDays(startKey, endKey) {
    const date = dateKeyToUTC(startKey);
    const end = dateKeyToUTC(endKey);
    let count = 0;

    while (date < end) {
        date.setUTCDate(date.getUTCDate() + 1);

        if (date <= end && isBusinessDay(date)) {
            count++;
        }
    }

    return count;
}

function formatLagosDate(key) {
    return dateKeyToUTC(key).toLocaleDateString("en-GB", {
        timeZone: "UTC",
        day: "2-digit",
        month: "short",
        year: "numeric"
    });
}

function getResponseTimeline(item) {
    if (!item.created_at) {
        return {
            type: "within-window",
            label: "Date unavailable",
            message: "The enquiry submission date is unavailable.",
            deadline: "—",
            recorded: item.responded_at
                ? formatDateTime(item.responded_at)
                : "Not yet responded"
        };
    }

    const submitted = lagosDateParts(new Date(item.created_at));

    const submittedKey =
        `${submitted.year}-${String(submitted.month).padStart(2, "0")}-${String(submitted.day).padStart(2, "0")}`;

    const deadlineKey = addBusinessDays(submittedKey, 5);

    const today = lagosDateParts();

    const todayKey =
        `${today.year}-${String(today.month).padStart(2, "0")}-${String(today.day).padStart(2, "0")}`;

    const elapsed = countBusinessDays(submittedKey, todayKey);

    if (item.responded_at) {
        return {
            type: "responded",
            label: "Responded",
            message: `Response recorded on ${formatDateTime(item.responded_at)}.`,
            deadline: formatLagosDate(deadlineKey),
            recorded: formatDateTime(item.responded_at)
        };
    }

    if (elapsed > 5) {
        const overdueDays = elapsed - 5;

        return {
            type: "overdue",
            label: "Overdue",
            message: `Response is overdue by ${overdueDays} business ${overdueDays === 1 ? "day" : "days"}.`,
            deadline: formatLagosDate(deadlineKey),
            recorded: "Not yet responded"
        };
    }

    if (elapsed >= 3) {
        return {
            type: "due-soon",
            label: elapsed === 5 ? "Due today" : "Due soon",
            message: elapsed === 5
                ? "The response deadline is today."
                : `Response is due within ${5 - elapsed} business ${5 - elapsed === 1 ? "day" : "days"}.`,
            deadline: formatLagosDate(deadlineKey),
            recorded: "Not yet responded"
        };
    }

    const remaining = Math.max(0, 3 - elapsed);

    return {
        type: "within-window",
        label: "Within window",
        message: `Within the 3-5 business day response window. ${remaining} business ${remaining === 1 ? "day" : "days"} until the due-soon period.`,
        deadline: formatLagosDate(deadlineKey),
        recorded: "Not yet responded"
    };
}

function responseTimelineMarkup(item) {
    const timeline = getResponseTimeline(item);

    return `<span class="response-list-badge response-${timeline.type}">${escapeHTML(timeline.label)}</span>`;
}

// =====================================================
// DASHBOARD INITIALISATION AND AUTHENTICATION
// =====================================================

function initialiseDashboard() {
    const hour = new Date().getHours();

    const greeting = hour < 12
        ? "Good morning"
        : hour < 17
            ? "Good afternoon"
            : "Good evening";

    if ($("welcomeGreeting")) {
        $("welcomeGreeting").textContent = `${greeting}, Riliwan!`;
    }

    if ($("currentDate")) {
        $("currentDate").textContent = new Date().toLocaleDateString("en-GB", {
            weekday: "long",
            day: "numeric",
            month: "long",
            year: "numeric"
        });
    }

    if ($("topbarDate")) {
        $("topbarDate").textContent = new Date().toLocaleDateString("en-GB", {
            weekday: "short",
            day: "numeric",
            month: "short",
            year: "numeric"
        });
    }
}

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

function setConnection(connected) {
    const indicator = document.querySelector(".status-indicator");

    if (indicator) {
        indicator.classList.toggle("connected", connected);
    }

    if ($("connectionText")) {
        $("connectionText").textContent = connected
            ? "Connected to Supabase"
            : "Connection issue";
    }
}

// =====================================================
// ENQUIRIES
// =====================================================

async function loadEnquiries() {
    const refreshButton = $("refreshButton");

    if (refreshButton) {
        refreshButton.disabled = true;
        refreshButton.innerHTML =
            '<i class="fa-solid fa-spinner fa-spin"></i> Refreshing';
    }

    try {
        const { data, error } = await supabaseClient
            .from("client_enquiries")
            .select("*")
            .order("created_at", { ascending: false });

        if (error) throw error;

        enquiries = data || [];

        setConnection(true);

        updateDashboard();
        renderRecentEnquiries();
        renderEnquiries();
        renderClients();
        updateCharts();
        renderJourney();
        populateTaskEnquiryOptions();
        renderServiceBreakdown();

    } catch (error) {
        console.error("Unable to load enquiries:", error);
        setConnection(false);

    } finally {
        if (refreshButton) {
            refreshButton.disabled = false;
            refreshButton.innerHTML =
                '<i class="fa-solid fa-rotate"></i> Refresh Data';
        }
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

    if ($("totalEnquiries")) $("totalEnquiries").textContent = total;
    if ($("onboardedClients")) $("onboardedClients").textContent = converted;
    if ($("pendingOnboarding")) $("pendingOnboarding").textContent = pending;
    if ($("closedEnquiries")) $("closedEnquiries").textContent = closed;

    if ($("conversionRate")) {
        $("conversionRate").textContent = total
            ? `${Math.round(converted / total * 100)}%`
            : "0%";
    }

    if ($("contactedEnquiries")) {
        $("contactedEnquiries").textContent = countStatus("Contacted");
    }

    if ($("insightClosed")) {
        $("insightClosed").textContent = closed;
    }

    const now = new Date();

    const thisMonth = enquiries.filter(item => {
        const date = new Date(item.created_at);

        return date.getMonth() === now.getMonth() &&
            date.getFullYear() === now.getFullYear();
    }).length;

    if ($("thisMonthEnquiries")) {
        $("thisMonthEnquiries").textContent = thisMonth;
    }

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

    if ($("averageEnquiries")) $("averageEnquiries").textContent = average;

    if ($("sidebarEnquiryCount")) {
        $("sidebarEnquiryCount").textContent = countStatus("New");
    }

    if ($("clientDirectoryCount")) {
        $("clientDirectoryCount").textContent = converted;
    }

    if ($("clientServiceCount")) {
        $("clientServiceCount").textContent = new Set(
            enquiries
                .filter(item => item.status === "Converted")
                .map(item => item.service_required)
        ).size;
    }

    const overdue = enquiries.filter(item =>
        !item.responded_at &&
        getResponseTimeline(item).type === "overdue"
    ).length;

    if ($("overdueEnquiries")) {
        $("overdueEnquiries").textContent = overdue;
    }
}

function statusBadge(status) {
    return `<span class="status-badge" style="--status-color:${statusColors[status] || "#8B9AAA"}">${escapeHTML(status)}</span>`;
}

function renderRecentEnquiries() {
    const container = $("recentEnquiriesList");
    if (!container) return;

    if (!enquiries.length) {
        container.innerHTML =
            '<p class="empty-state">No client enquiries yet. Website submissions will appear here.</p>';
        return;
    }

    container.innerHTML = enquiries.slice(0, 5).map(item => `
        <div class="recent-enquiry-row">
            <div class="recent-client-avatar">${escapeHTML((item.full_name || "?").charAt(0).toUpperCase())}</div>
            <div class="recent-client-info">
                <strong>${escapeHTML(item.full_name)}</strong>
                <small>${escapeHTML(item.business_name)}</small>
            </div>
            <div class="recent-service">${escapeHTML(item.service_required)}</div>
            <div class="recent-status">
                ${statusBadge(item.status)}
                ${responseTimelineMarkup(item)}
            </div>
            <div class="recent-date">${formatDate(item.created_at)}</div>
            <button class="view-enquiry-button" data-view-enquiry="${escapeHTML(item.id)}">View</button>
        </div>
    `).join("");
}

function renderEnquiries() {
    const container = $("enquiriesList");
    if (!container) return;

    const search = $("enquirySearch")?.value.trim().toLowerCase() || "";
    const status = $("statusFilter")?.value || "All";

    const filtered = enquiries.filter(item => {
        const text = [
            item.full_name,
            item.business_name,
            item.email,
            item.phone,
            item.service_required,
            item.message
        ].join(" ").toLowerCase();

        return text.includes(search) &&
            (status === "All" || item.status === status);
    });

    if ($("resultCount")) {
        $("resultCount").textContent =
            `${filtered.length} ${filtered.length === 1 ? "enquiry" : "enquiries"}`;
    }

    if (!filtered.length) {
        container.innerHTML =
            '<p class="empty-state">No enquiries match your search.</p>';
        return;
    }

    container.innerHTML = filtered.map(item => `
        <article class="enquiry-card">
            <div class="enquiry-card-avatar">
                ${escapeHTML((item.full_name || "?").charAt(0).toUpperCase())}
            </div>
            <div class="enquiry-card-main">
                <h3>${escapeHTML(item.full_name)}</h3>
                <p>${escapeHTML(item.business_name)}</p>
                <div class="enquiry-card-meta">
                    <span><i class="fa-solid fa-envelope"></i>${escapeHTML(item.email)}</span>
                    <span><i class="fa-solid fa-phone"></i>${escapeHTML(item.phone)}</span>
                    <span><i class="fa-solid fa-briefcase"></i>${escapeHTML(item.service_required)}</span>
                </div>
            </div>
            <div class="enquiry-card-side">
                <div class="enquiry-status-stack">
                    ${statusBadge(item.status)}
                    ${responseTimelineMarkup(item)}
                </div>
                <small>${formatDate(item.created_at)}</small>
                <button class="view-details-button" data-view-enquiry="${escapeHTML(item.id)}">
                    View Details <i class="fa-solid fa-arrow-right"></i>
                </button>
            </div>
        </article>
    `).join("");
}

function renderClients() {
    const container = $("clientsList");
    if (!container) return;

    const search = $("clientSearch")?.value.trim().toLowerCase() || "";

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
                <small>${escapeHTML(item.service_required)} · ${formatDate(item.created_at)}</small>
            </div>
            <div class="client-active">Onboarded</div>
            <button class="view-details-button" data-view-enquiry="${escapeHTML(item.id)}">Profile</button>
        </article>
    `).join("");
}

function openEnquiryModal(id) {
    const item = enquiries.find(enquiry => String(enquiry.id) === String(id));
    if (!item) return;

    selectedEnquiry = item;

    if ($("modalClientName")) $("modalClientName").textContent = item.full_name || "Client Details";
    if ($("modalBusinessName")) $("modalBusinessName").textContent = item.business_name || "";
    if ($("modalFullName")) $("modalFullName").textContent = item.full_name || "—";
    if ($("modalBusiness")) $("modalBusiness").textContent = item.business_name || "—";
    if ($("modalEmail")) $("modalEmail").textContent = item.email || "—";
    if ($("modalPhone")) $("modalPhone").textContent = item.phone || "—";
    if ($("modalService")) $("modalService").textContent = item.service_required || "—";
    if ($("modalDate")) $("modalDate").textContent = formatDateTime(item.created_at);
    if ($("modalMessage")) $("modalMessage").textContent = item.message || "No message supplied.";

    if ($("modalStatus")) $("modalStatus").value = item.status;
    if ($("modalStatusMessage")) $("modalStatusMessage").textContent = "";

    const timeline = getResponseTimeline(item);
    const timelineBadge = $("responseTimelineBadge");

    if (timelineBadge) {
        timelineBadge.textContent = timeline.label;
        timelineBadge.className = `response-badge response-${timeline.type}`;
    }

    if ($("responseDeadline")) $("responseDeadline").textContent = timeline.deadline;
    if ($("responseRecorded")) $("responseRecorded").textContent = timeline.recorded;
    if ($("responseTimelineMessage")) $("responseTimelineMessage").textContent = timeline.message;

    const respondedButton = $("markRespondedButton");

    if (respondedButton) {
        respondedButton.disabled = Boolean(item.responded_at);
        respondedButton.innerHTML = item.responded_at
            ? '<i class="fa-solid fa-check"></i> Response Recorded'
            : '<i class="fa-solid fa-check"></i> Mark as Responded';
    }

    if ($("enquiryModal")) $("enquiryModal").hidden = false;

    document.body.classList.add("modal-open");
    $("closeEnquiryModal")?.focus();
}

function closeEnquiryModal() {
    if ($("enquiryModal")) $("enquiryModal").hidden = true;

    document.body.classList.remove("modal-open");
    selectedEnquiry = null;
}

async function saveEnquiryStatus() {
    if (!selectedEnquiry) return;

    const id = selectedEnquiry.id;
    const newStatus = $("modalStatus")?.value;
    const button = $("saveModalStatus");
    const message = $("modalStatusMessage");

    if (!button || !newStatus) return;

    button.disabled = true;
    button.textContent = "Saving...";

    if (message) message.textContent = "";

    try {
        const { error } = await supabaseClient
            .from("client_enquiries")
            .update({ status: newStatus })
            .eq("id", id);

        if (error) throw error;

        if (message) {
            message.style.color = "#43866A";
            message.textContent = "Status updated successfully.";
        }

        await loadEnquiries();

        selectedEnquiry = enquiries.find(item => item.id === id) || null;

        if (selectedEnquiry && $("modalStatus")) {
            $("modalStatus").value = selectedEnquiry.status;
        }

    } catch (error) {
        console.error(error);

        if (message) {
            message.style.color = "#B54747";
            message.textContent = error.message || "Unable to update status.";
        }

    } finally {
        button.disabled = false;
        button.textContent = "Save Changes";
    }
}

async function markEnquiryResponded() {
    if (!selectedEnquiry || selectedEnquiry.responded_at) return;

    const id = selectedEnquiry.id;
    const button = $("markRespondedButton");
    const message = $("responseTimelineMessage");

    if (!button) return;

    button.disabled = true;
    button.textContent = "Saving response...";

    try {
        const { error } = await supabaseClient
            .from("client_enquiries")
            .update({
                responded_at: new Date().toISOString()
            })
            .eq("id", id);

        if (error) throw error;

        await loadEnquiries();
        openEnquiryModal(id);

    } catch (error) {
        console.error(error);

        if (message) {
            message.textContent =
                error.message || "Unable to record the response. Please try again.";
        }

        button.disabled = false;
        button.innerHTML =
            '<i class="fa-solid fa-check"></i> Mark as Responded';
    }
}

// =====================================================
// CHARTS
// =====================================================

function updateCharts() {
    updateMonthlyChart();
    updateStatusChart();
    updateServiceChart();
}

function updateMonthlyChart() {
    const canvas = $("monthlyChart");
    if (!canvas || typeof Chart === "undefined") return;

    const now = new Date();
    const labels = [];
    const values = [];

    for (let i = 5; i >= 0; i--) {
        const date = new Date(now.getFullYear(), now.getMonth() - i, 1);

        labels.push(date.toLocaleDateString("en-GB", {
            month: "short",
            year: "2-digit"
        }));

        values.push(enquiries.filter(item => {
            const created = new Date(item.created_at);

            return created.getMonth() === date.getMonth() &&
                created.getFullYear() === date.getFullYear();
        }).length);
    }

    if (monthlyChart) monthlyChart.destroy();

    monthlyChart = new Chart(canvas, {
        type: "line",
        data: {
            labels,
            datasets: [{
                label: "Enquiries",
                data: values,
                borderColor: "#52749B",
                backgroundColor: "rgba(82, 116, 155, 0.12)",
                fill: true,
                tension: 0.35,
                borderWidth: 2,
                pointRadius: 4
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
                }
            }
        }
    });
}

function updateStatusChart() {
    const canvas = $("statusChart");
    if (!canvas || typeof Chart === "undefined") return;

    const labels = Object.keys(statusColors);
    const values = labels.map(status => countStatus(status));

    if (statusChart) statusChart.destroy();

    statusChart = new Chart(canvas, {
        type: "doughnut",
        data: {
            labels,
            datasets: [{
                data: values,
                backgroundColor: Object.values(statusColors),
                borderWidth: 0
            }]
        },
        options: {
            responsive: true,
            maintainAspectRatio: false,
            plugins: {
                legend: { position: "bottom" }
            }
        }
    });
}

function updateServiceChart() {
    const canvas = $("serviceChart");
    if (!canvas || typeof Chart === "undefined") return;

    const services = {};

    enquiries.forEach(item => {
        const service = item.service_required || "Other";
        services[service] = (services[service] || 0) + 1;
    });

    if (serviceChart) serviceChart.destroy();

    serviceChart = new Chart(canvas, {
        type: "bar",
        data: {
            labels: Object.keys(services),
            datasets: [{
                label: "Enquiries",
                data: Object.values(services),
                backgroundColor: "#52749B",
                borderRadius: 6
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
                }
            }
        }
    });
}

function renderJourney() {
    const container = $("journeyPipeline");
    if (!container) return;

    const stages = [
        "New",
        "Contacted",
        "In Discussion",
        "Converted",
        "Closed"
    ];

    container.innerHTML = stages.map(stage => `
        <div class="journey-row">
            <span>${escapeHTML(stage)}</span>
            <strong>${countStatus(stage)}</strong>
        </div>
    `).join("");
}

function renderServiceBreakdown() {
    const container = $("serviceBreakdown");
    if (!container) return;

    const services = {};

    enquiries.forEach(item => {
        const service = item.service_required || "Other";
        services[service] = (services[service] || 0) + 1;
    });

    const entries = Object.entries(services)
        .sort((a, b) => b[1] - a[1]);

    if (!entries.length) {
        container.innerHTML =
            '<p class="empty-state">No service enquiries yet.</p>';
        return;
    }

    container.innerHTML = entries.map(([service, count]) => `
        <div class="service-breakdown-row">
            <span>${escapeHTML(service)}</span>
            <strong>${count}</strong>
        </div>
    `).join("");
}

// =====================================================
// NAVIGATION
// =====================================================

function openSection(section) {
    const allowedSections = [
        "overview",
        "enquiries",
        "clients",
        "insights",
        "tasks",
        "settings"
    ];

    if (!allowedSections.includes(section)) return;

    document.querySelectorAll(".dashboard-section").forEach(element => {
        element.classList.toggle(
            "active-section",
            element.id === section
        );
    });

    document.querySelectorAll(".sidebar-link[data-section]").forEach(link => {
        link.classList.toggle(
            "active",
            link.dataset.section === section
        );
    });

    history.replaceState(null, "", `#${section}`);

    $("dashboardSidebar")?.classList.remove("sidebar-open");
    $("sidebarOverlay")?.classList.remove("show");
}

// =====================================================
// TASK MANAGEMENT
// Uses existing public.client_tasks table.
// =====================================================

function populateTaskEnquiryOptions() {
    const select = $("taskEnquiry");
    if (!select) return;

    const currentValue = select.value;

    select.innerHTML = '<option value="">No linked enquiry</option>';

    enquiries.forEach(item => {
        const option = document.createElement("option");

        option.value = item.id;
        option.textContent =
            `${item.full_name || "Unknown"} — ${item.business_name || "No business name"}`;

        select.appendChild(option);
    });

    select.value = currentValue;
}

async function loadTasks() {
    try {
        const { data, error } = await supabaseClient
            .from("client_tasks")
            .select("*")
            .order("created_at", { ascending: false });

        if (error) throw error;

        tasks = data || [];

        renderTasks();
        updateTaskCounts();

    } catch (error) {
        console.error("Unable to load tasks:", error);
        setConnection(false);
    }
}

function updateTaskCounts() {
    const pending = tasks.filter(
        task => task.status === "Pending"
    ).length;

    const completed = tasks.filter(
        task => task.status === "Completed"
    ).length;

    const today = localDateString();

    const overdue = tasks.filter(task =>
        task.status === "Pending" &&
        task.due_date &&
        task.due_date < today
    ).length;

    if ($("pendingTaskCount")) {
        $("pendingTaskCount").textContent = pending;
    }

    if ($("completedTaskCount")) {
        $("completedTaskCount").textContent = completed;
    }

    if ($("overdueTaskCount")) {
        $("overdueTaskCount").textContent = overdue;
    }

    if ($("sidebarTaskCount")) {
        $("sidebarTaskCount").textContent = pending;
    }
}

function renderTasks() {
    const container = $("tasksList");
    if (!container) return;

    const filtered = activeTaskFilter === "All"
        ? tasks
        : tasks.filter(task => task.status === activeTaskFilter);

    if (!filtered.length) {
        container.innerHTML =
            '<p class="empty-state">No tasks found.</p>';
        return;
    }

    container.innerHTML = filtered.map(task => {
        const linkedEnquiry = enquiries.find(
            item => String(item.id) === String(task.client_enquiry_id)
        );

        return `
            <article class="task-card">

                <div class="task-card-main">

                    <h3>${escapeHTML(task.title)}</h3>

                    <p>${escapeHTML(task.description || "")}</p>

                    ${task.client_name ? `
                        <small>
                            Client: ${escapeHTML(task.client_name)}
                        </small>
                    ` : ""}

                    ${linkedEnquiry ? `
                        <small>
                            Linked to: ${escapeHTML(linkedEnquiry.full_name)}
                        </small>
                    ` : ""}

                    <small>
                        Priority: ${escapeHTML(task.priority || "Normal")}
                    </small>

                    <small>
                        Due: ${task.due_date
                            ? formatDate(task.due_date)
                            : "No due date"}
                    </small>

                </div>

                <div class="task-card-actions">

                    <span class="task-status ${
                        task.status === "Completed"
                            ? "completed"
                            : "pending"
                    }">
                        ${escapeHTML(task.status)}
                    </span>

                    <button data-toggle-task="${escapeHTML(task.id)}">
                        ${task.status === "Completed" ? "Reopen" : "Complete"}
                    </button>

                    <button data-edit-task="${escapeHTML(task.id)}">
                        Edit
                    </button>

                    <button data-delete-task="${escapeHTML(task.id)}">
                        Delete
                    </button>

                </div>

            </article>
        `;
    }).join("");
}

function openTaskModal(task = null) {
    if (!$("taskModal")) return;

    $("taskModalTitle").textContent =
        task ? "Edit Task" : "New Task";

    $("taskId").value = task?.id || "";
    $("taskTitle").value = task?.title || "";
    $("taskDescription").value = task?.description || "";
    $("taskDueDate").value = task?.due_date || "";
    $("taskClient").value = task?.client_name || "";
    $("taskPriority").value = task?.priority || "Normal";
    $("taskEnquiry").value = task?.client_enquiry_id || "";

    $("taskModal").hidden = false;

    document.body.classList.add("modal-open");

    $("taskTitle")?.focus();
}

function closeTaskModal() {
    if ($("taskModal")) {
        $("taskModal").hidden = true;
    }

    document.body.classList.remove("modal-open");

    $("taskForm")?.reset();

    if ($("taskId")) {
        $("taskId").value = "";
    }
}

async function saveTask(event) {
    event.preventDefault();

    const id = $("taskId")?.value;

    const payload = {
        title: $("taskTitle")?.value.trim() || "",
        description: $("taskDescription")?.value.trim() || null,
        client_name: $("taskClient")?.value.trim() || null,
        due_date: $("taskDueDate")?.value || null,
        priority: $("taskPriority")?.value || "Normal",
        client_enquiry_id: $("taskEnquiry")?.value || null
    };

    if (!payload.title) {
        alert("Please enter a task title.");
        return;
    }

    const button = $("saveTaskButton");
    if (!button) return;

    button.disabled = true;
    button.textContent = "Saving...";

    try {
        let query;

        if (id) {
            query = supabaseClient
                .from("client_tasks")
                .update(payload)
                .eq("id", id);

        } else {
            payload.status = "Pending";

            query = supabaseClient
                .from("client_tasks")
                .insert(payload);
        }

        const { error } = await query;

        if (error) throw error;

        closeTaskModal();

        await loadTasks();

    } catch (error) {
        console.error("Task save error:", error);

        alert(error.message || "Unable to save task.");

    } finally {
        button.disabled = false;
        button.textContent = "Save Task";
    }
}

async function toggleTask(id) {
    const task = tasks.find(
        item => String(item.id) === String(id)
    );

    if (!task) return;

    const newStatus = task.status === "Completed"
        ? "Pending"
        : "Completed";

    try {
        const { error } = await supabaseClient
            .from("client_tasks")
            .update({
                status: newStatus,
                completed_at: newStatus === "Completed"
                    ? new Date().toISOString()
                    : null
            })
            .eq("id", id);

        if (error) throw error;

        await loadTasks();

    } catch (error) {
        console.error("Task update error:", error);

        alert(error.message || "Unable to update task.");
    }
}

async function deleteTask(id) {
    const confirmed = confirm(
        "Are you sure you want to delete this task?"
    );

    if (!confirmed) return;

    try {
        const { error } = await supabaseClient
            .from("client_tasks")
            .delete()
            .eq("id", id);

        if (error) throw error;

        await loadTasks();

    } catch (error) {
        console.error("Task delete error:", error);

        alert(error.message || "Unable to delete task.");
    }
}

// =====================================================
// LOGOUT
// =====================================================

async function logout() {
    const logoutButtons = [
        $("logoutButton"),
        $("profileLogoutButton"),
        $("settingsLogoutButton")
    ].filter(Boolean);

    logoutButtons.forEach(button => {
        button.disabled = true;
    });

    try {
        const { error } = await supabaseClient.auth.signOut();

        if (error) throw error;

        window.location.href = "admin.html";

    } catch (error) {
        console.error("Unable to sign out:", error);

        logoutButtons.forEach(button => {
            button.disabled = false;
        });
    }
}

// =====================================================
// EVENT LISTENERS
// =====================================================

function attachEventListeners() {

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

    on("topbarAvatar", "click", event => {
        event.stopPropagation();
        toggleProfileDropdown();
    });

    on("profileDropdown", "click", event => {
        event.stopPropagation();
    });

    document.addEventListener("click", event => {
        const wrapper = document.querySelector(".profile-menu-wrapper");

        if (wrapper && !wrapper.contains(event.target)) {
            closeProfileDropdown();
        }
    });

    on("mobileMenuButton", "click", () => {
        $("dashboardSidebar")?.classList.toggle("sidebar-open");
        $("sidebarOverlay")?.classList.toggle("show");
    });

    on("sidebarOverlay", "click", () => {
        $("dashboardSidebar")?.classList.remove("sidebar-open");
        $("sidebarOverlay")?.classList.remove("show");
    });

    on("refreshButton", "click", async () => {
        await loadEnquiries();
        await loadTasks();
    });

    on("enquirySearch", "input", renderEnquiries);
    on("statusFilter", "change", renderEnquiries);
    on("clientSearch", "input", renderClients);

    on("recentEnquiriesList", "click", event => {
        const button = event.target.closest("[data-view-enquiry]");
        if (button) openEnquiryModal(button.dataset.viewEnquiry);
    });

    on("enquiriesList", "click", event => {
        const button = event.target.closest("[data-view-enquiry]");
        if (button) openEnquiryModal(button.dataset.viewEnquiry);
    });

    on("clientsList", "click", event => {
        const button = event.target.closest("[data-view-enquiry]");
        if (button) openEnquiryModal(button.dataset.viewEnquiry);
    });

    on("closeEnquiryModal", "click", closeEnquiryModal);

    on("enquiryModal", "click", event => {
        if (event.target === $("enquiryModal")) {
            closeEnquiryModal();
        }
    });

    on("saveModalStatus", "click", saveEnquiryStatus);
    on("markRespondedButton", "click", markEnquiryResponded);

    on("newTaskButton", "click", () => openTaskModal());

    on("quickNewTask", "click", () => {
        openSection("tasks");
        openTaskModal();
    });

    on("closeTaskModal", "click", closeTaskModal);
    on("cancelTaskButton", "click", closeTaskModal);

    on("taskModal", "click", event => {
        if (event.target === $("taskModal")) {
            closeTaskModal();
        }
    });

    on("taskForm", "submit", saveTask);

    on("tasksList", "click", event => {
        const toggle = event.target.closest("[data-toggle-task]");
        const edit = event.target.closest("[data-edit-task]");
        const remove = event.target.closest("[data-delete-task]");

        if (toggle) {
            toggleTask(toggle.dataset.toggleTask);
        }

        if (edit) {
            const task = tasks.find(
                item => String(item.id) === String(edit.dataset.editTask)
            );

            if (task) openTaskModal(task);
        }

        if (remove) {
            deleteTask(remove.dataset.deleteTask);
        }
    });

    document.querySelectorAll("[data-task-filter]").forEach(button => {
        button.addEventListener("click", () => {
            activeTaskFilter = button.dataset.taskFilter;

            document.querySelectorAll("[data-task-filter]").forEach(filter => {
                filter.classList.toggle("active", filter === button);
            });

            renderTasks();
        });
    });

    [
        "logoutButton",
        "profileLogoutButton",
        "settingsLogoutButton"
    ].forEach(id => on(id, "click", logout));

    on("globalSearch", "input", () => {
        if ($("enquirySearch")) {
            $("enquirySearch").value = $("globalSearch").value;
        }

        openSection("enquiries");
        renderEnquiries();
    });

    on("globalSearch", "keydown", event => {
        if (event.key !== "Enter") return;

        if ($("enquirySearch")) {
            $("enquirySearch").value = $("globalSearch").value;
        }

        openSection("enquiries");
        renderEnquiries();
    });

    document.addEventListener("keydown", event => {
        if (event.key === "Escape") {
            closeProfileDropdown();

            if ($("enquiryModal") && !$("enquiryModal").hidden) {
                closeEnquiryModal();
            }

            if ($("taskModal") && !$("taskModal").hidden) {
                closeTaskModal();
            }
        }
    });
}

// =====================================================
// DASHBOARD STARTUP
// =====================================================

async function startDashboard() {
    try {
        initialiseDashboard();

        const authorised = await checkAdminAccess();
        if (!authorised) return;

        attachEventListeners();

        await loadAdminProfile();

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

    } catch (error) {
        console.error("Dashboard startup error:", error);
        setConnection(false);
    }
}

startDashboard();
