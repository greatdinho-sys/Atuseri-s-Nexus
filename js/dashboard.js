const ADMIN_USER_ID = "989014d1-a958-4915-8652-d1637626e50a";
const ADMIN_NAME = "Riliwan";

let enquiries = [];
let clientProfiles = [];
let tasks = [];
let monthlyChart = null;
let statusChart = null;
let serviceChart = null;
let selectedEnquiry = null;
let activeTaskFilter = "All";
let activeClientDirectoryFilter = "all";
let pendingDeleteTaskId = null;
let responseTimelineInterval = null;
let currentTeamMember = null;
let currentPermissions = { enquiries: true, clients: true, orders: true, tasks: true, insights: true };
const IS_PRIMARY_ADMIN = () => supabaseClient?.auth?.getUser && window.__nexusPrimaryAdmin === true;

// ATUSERI'S NEXUS RESPONSE DEADLINE
const RESPONSE_DEADLINE_HOURS = 48;
const RESPONSE_DEADLINE_MS = RESPONSE_DEADLINE_HOURS * 60 * 60 * 1000;

// Sign out only after 15 minutes without user activity.
const ADMIN_IDLE_TIMEOUT_MS = 15 * 60 * 1000;
let adminIdleTimer = null;

function resetAdminIdleTimer() {
    if (adminIdleTimer) window.clearTimeout(adminIdleTimer);

    adminIdleTimer = window.setTimeout(async () => {
        try {
            await supabaseClient.auth.signOut();
        } catch (error) {
            console.error("Automatic administrator sign-out failed:", error);
        }
        window.location.replace("admin.html?timeout=1");
    }, ADMIN_IDLE_TIMEOUT_MS);
}

function startAdminIdleTimeout() {
    const activityEvents = ["pointerdown", "pointermove", "keydown", "scroll", "touchstart", "click"];
    activityEvents.forEach(eventName => {
        document.addEventListener(eventName, resetAdminIdleTimer, { passive: true });
    });
    resetAdminIdleTimer();
}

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
    if (!value) return "â€”";

    return new Date(value).toLocaleDateString("en-GB", {
        day: "2-digit",
        month: "short",
        year: "numeric"
    });
}

function formatDateTime(value) {
    if (!value) return "â€”";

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

    if (data.user.id === ADMIN_USER_ID) {
        window.__nexusPrimaryAdmin = true;
        currentTeamMember = { role: "administrator", permissions: { enquiries: true, clients: true, orders: true, tasks: true, insights: true } };
        return true;
    }

    const { data: member, error: memberError } = await supabaseClient
        .from("nexus_team_members")
        .select("id,user_id,email,role,permissions,is_active")
        .eq("user_id", data.user.id)
        .eq("is_active", true)
        .maybeSingle();

    if (memberError || !member) {
        await supabaseClient.auth.signOut();
        window.location.href = "admin.html";
        return false;
    }

    window.__nexusPrimaryAdmin = false;
    currentTeamMember = member;
    currentPermissions = member.role === "administrator"
        ? { enquiries: true, clients: true, orders: true, tasks: true, insights: true }
        : (member.permissions || {});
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


// =========================================================
// ATUSERI'S NEXUS — ORDER MANAGEMENT
// =========================================================

let orders = [];
let selectedOrder = null;
let pendingDeleteOrderId = null;

function formatCurrency(value) {
    return new Intl.NumberFormat("en-NG", {
        style: "currency",
        currency: "NGN",
        maximumFractionDigits: 2
    }).format(Number(value) || 0);
}

function getOrderDeadline(order) {
    if (!order?.created_at) return null;

    return new Date(
        new Date(order.created_at).getTime() + RESPONSE_DEADLINE_MS
    );
}

function getOrderResponseState(order) {
    const completedStatuses = [
        "Approved",
        "Rejected"
    ];

    if (completedStatuses.includes(order.status)) {
        return "Responded";
    }

    const deadline = getOrderDeadline(order);

    if (!deadline) return "Unknown";

    return Date.now() > deadline.getTime()
        ? "Overdue"
        : "Within deadline";
}

function getOrderStatusClass(status) {
    const classes = {
        "Pending Approval": "status-pending",
        "Under Review": "status-in-discussion",
        "Changes Requested": "status-contacted",
        "Approved": "status-converted",
        "Rejected": "status-declined",
        "Awaiting Payment": "status-pending",
        "Payment Pending": "status-pending",
        "Paid": "status-converted",
        "Complimentary": "status-converted",
        "Cancelled": "status-cancelled"
    };

    return classes[status] || "status-pending";
}

async function loadOrders() {
    const list = $("ordersList");

    if (!list) return;

    list.innerHTML = '<p class="empty-state">Loading orders...</p>';

    try {
        const { data, error } = await supabaseClient
            .from("client_orders")
            .select(`
                *,
                client:client_profiles!client_orders_client_profile_id_fkey(
                    full_name,
                    business_name,
                    email,
                    phone
                ),
                legacy:client_enquiries!client_orders_client_enquiry_id_fkey(
                    full_name,
                    business_name,
                    email,
                    phone,
                    message
                ),
                items:client_order_items!client_order_items_order_id_fkey(
                    id,
                    item_name,
                    category,
                    quantity,
                    unit_price,
                    line_total
                )
            `)
            .order("created_at", { ascending: false });

        if (error) throw error;

        orders = data || [];

        updateOrderStatistics();
        renderOrders();

    } catch (error) {
        console.error("Unable to load orders:", error);

        list.innerHTML =
            '<p class="empty-state">Unable to load orders. Check your connection and refresh.</p>';

        $("orderResultCount").textContent = "Unable to load";
    }
}

function updateOrderStatistics() {
    const count = status =>
        orders.filter(order => order.status === status).length;

    $("totalOrderCount").textContent = orders.length;
    $("pendingApprovalCount").textContent = count("Pending Approval");
    $("underReviewCount").textContent = count("Under Review");
    $("awaitingPaymentCount").textContent = count("Awaiting Payment") + count("Payment Pending");
    $("paidOrderCount").textContent = count("Paid");

    if ($("sidebarOrderCount")) {
        $("sidebarOrderCount").textContent = orders.filter(order =>
            ["Pending Approval", "Under Review", "Changes Requested"].includes(order.status)
        ).length;
    }
}

function renderOrders() {
    const list = $("ordersList");

    if (!list) return;

    const searchTerm = ($("orderSearch")?.value || "").trim().toLowerCase();
    const selectedStatus = $("orderStatusFilter")?.value || "All";

    const filteredOrders = orders.filter(order => {
        const client = order.client || order.legacy || {};

        const searchable = [
            order.order_number,
            client.full_name,
            client.business_name,
            client.email,
            order.status,
            ...(order.items || []).map(item => item.item_name)
        ].join(" ").toLowerCase().replace(/\s+/g, " ");

        const matchesSearch = searchable.includes(searchTerm);
        const matchesStatus =
            selectedStatus === "All" || order.status === selectedStatus;

        return matchesSearch && matchesStatus;
    });

    $("orderResultCount").textContent =
        `${filteredOrders.length} ${filteredOrders.length === 1 ? "order" : "orders"}`;

    if (!filteredOrders.length) {
        list.innerHTML =
            '<p class="empty-state">No orders match your search or filter.</p>';
        return;
    }

    list.innerHTML = filteredOrders.map(order => {
        const client = order.client || order.legacy || {};
        const items = order.items || [];
        const deadline = getOrderDeadline(order);
        const responseState = order.status === "Paid" ? (order.payment_resolution === "manual_payment" ? "Manual payment confirmed" : "Payment verified") : order.status === "Complimentary" ? "Complimentary access approved" : "Payment not yet verified";

        const itemSummary = items.map(item =>
            `${escapeHTML(item.item_name)} × ${Number(item.quantity) || 1}`
        ).join(", ");

        return `
            <article class="order-card" data-order-id="${escapeHTML(order.id)}">
                <div class="order-card-main">
                    <div class="order-card-heading">
                        <strong>${escapeHTML(order.order_number || "Order")}</strong>
                        <span class="status-badge ${getOrderStatusClass(order.status)}">
                            ${escapeHTML(order.status)}
                        </span>
                    </div>

                    <h3>${escapeHTML(client.full_name || "Customer")}</h3>

                    <p>${escapeHTML(client.business_name || "Individual customer")}</p>

                    <p class="order-card-items">
                        ${itemSummary || "No item details available"}
                    </p>
                    <span class="order-card-payment">${order.status === "Paid" ? "Payment verified" : "Payment status: " + escapeHTML(order.status || "Pending")}</span>

                    <div class="order-card-meta">
                        <span>${escapeHTML(formatDate(order.created_at))}</span>
                        <span>${escapeHTML(responseState)}</span>
                    </div>
                </div>

                <div class="order-card-side">
                    <strong>${escapeHTML(formatCurrency(order.status === "Complimentary" ? 0 : (order.approved_total ?? order.original_total)))}</strong>
                    <div class="order-card-actions">
                        <button type="button" class="secondary-button"
                            data-view-order="${escapeHTML(order.id)}">
                            <i class="fa-regular fa-eye"></i> View Order
                        </button>
                        <button type="button" class="order-delete-button"
                            data-delete-order="${escapeHTML(order.id)}" aria-label="Delete order ${escapeHTML(order.order_number || '')}">
                            <i class="fa-regular fa-trash-can"></i> Delete
                        </button>
                    </div>
                </div>
            </article>
        `;
    }).join("");
}

async function refreshUnreadMessageNotifications() {
    const badge = $("messageNotificationBadge");
    if (!badge) return;
    try {
        const { count, error } = await supabaseClient
            .from("client_enquiry_messages")
            .select("id", { count: "exact", head: true })
            .eq("sender_role", "client")
            .is("admin_read_at", null);
        if (error) throw error;
        const unread = Number(count || 0);
        badge.textContent = unread > 99 ? "99+" : String(unread);
        badge.hidden = unread === 0;
        badge.setAttribute("aria-label", `${unread} unread client ${unread === 1 ? "message" : "messages"}`);
    } catch (error) {
        console.warn("Unable to refresh unread message notifications:", error);
    }
}

async function markAdminConversationRead(enquiryId) {
    const { error } = await supabaseClient.rpc("mark_enquiry_messages_read", { p_enquiry_ids: [enquiryId] });
    if (error) { console.warn("Unable to mark client messages as read:", error); return; }
    await refreshUnreadMessageNotifications();
}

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

        enquiries = (data || []).filter(item => item.service_required !== "Website order request");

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
        <article class="enquiry-card inbox-card">
            <div class="enquiry-card-avatar">${escapeHTML((item.full_name || "?").charAt(0).toUpperCase())}</div>
            <div class="enquiry-card-identity">
                <h3>${escapeHTML(item.full_name || "Unnamed client")}</h3>
                <p>${escapeHTML(item.business_name || "Individual customer")}</p>
                <small>${escapeHTML(formatDateTime(item.created_at))}</small>
            </div>
            <div class="enquiry-card-details">
                <strong>${escapeHTML(item.service_required || "General enquiry")}</strong>
                <span class="inbox-preview">${escapeHTML(item.message || "No message supplied.")}</span>
                <span><i class="fa-regular fa-envelope"></i> ${escapeHTML(item.email || "No email provided")}</span>
            </div>
            <div class="enquiry-card-actions">
                ${statusBadge(item.status)}
                <button class="view-details-button" data-view-enquiry="${escapeHTML(item.id)}" type="button">Open conversation <i class="fa-solid fa-arrow-right"></i></button>
            </div>
        </article>
    `).join("");
}

async function loadClients() {
    const container = $("clientsList");
    if (!container) return;
    container.innerHTML = '<p class="empty-state">Loading client profiles…</p>';
    try {
        const { data, error } = await supabaseClient
            .from("client_profiles")
            .select(`
                id, full_name, business_name, email, phone, status, created_at,
                orders:client_orders!client_orders_client_profile_id_fkey(
                    id, status, original_total,
                    items:client_order_items!client_order_items_order_id_fkey(item_name, category)
                )
            `)
            .order("created_at", { ascending: false });
        if (error) throw error;
        clientProfiles = data || [];
        renderClients();
    } catch (error) {
        console.error("Unable to load client profiles:", error);
        container.innerHTML = '<p class="empty-state">Unable to load client profiles. Check the client profile permissions and refresh.</p>';
    }
}

function renderClients() {
    const container = $("clientsList");
    if (!container) return;
    const search = ($("clientSearch")?.value || "").trim().toLowerCase();
    const clients = clientProfiles.filter(item => {
        const matchesSearch = [item.full_name, item.business_name, item.email, item.phone, ...(item.orders || []).flatMap(order => (order.items || []).map(service => service.item_name))].join(" ").toLowerCase().includes(search);
        const isActive = String(item.status || "active").toLowerCase() === "active";
        const matchesFilter = activeClientDirectoryFilter === "all" || (activeClientDirectoryFilter === "active" ? isActive : !isActive);
        return matchesSearch && matchesFilter;
    });
    const activeCount = clientProfiles.filter(item => String(item.status || "active").toLowerCase() === "active").length;
    const inactiveCount = clientProfiles.length - activeCount;
    if ($("clientAllTabCount")) $("clientAllTabCount").textContent = clientProfiles.length;
    if ($("clientActiveTabCount")) $("clientActiveTabCount").textContent = activeCount;
    if ($("clientInactiveTabCount")) $("clientInactiveTabCount").textContent = inactiveCount;
    const serviceNames = new Set(clientProfiles.flatMap(client => (client.orders || []).flatMap(order => (order.items || []).map(item => item.item_name))));
    if ($("clientDirectoryCount")) $("clientDirectoryCount").textContent = clientProfiles.length;
    if ($("clientServiceCount")) $("clientServiceCount").textContent = serviceNames.size;
    if (!clients.length) {
        container.innerHTML = '<p class="empty-state">No client accounts found. Customers will appear here after creating an account.</p>';
        return;
    }
    container.innerHTML = clients.map(item => {
        const orderItems = (item.orders || []).flatMap(order => order.items || []);
        const services = [...new Set(orderItems.map(service => service.item_name).filter(Boolean))];
        const paidOrders = (item.orders || []).filter(order => order.status === "Paid").length;
        return `
            <article class="client-card client-directory-card">
                <div class="client-card-topline">
                    <div class="client-card-avatar">${escapeHTML((item.full_name || "?").charAt(0).toUpperCase())}</div>
                    <span class="client-active"><i class="fa-solid fa-circle-check"></i> ${escapeHTML(item.status || "Active")}</span>
                </div>
                <h3>${escapeHTML(item.full_name || "Unnamed client")}</h3>
                <p class="client-business-name">${escapeHTML(item.business_name || "Individual customer")}</p>
                <div class="client-card-details">
                    <span><i class="fa-regular fa-envelope"></i> ${escapeHTML(item.email || "No email")}</span>
                    <span><i class="fa-solid fa-phone"></i> ${escapeHTML(item.phone || "No phone")}</span>
                    <span><i class="fa-solid fa-bag-shopping"></i> ${(item.orders || []).length} ${(item.orders || []).length === 1 ? "order" : "orders"} · ${paidOrders} paid</span>
                    <div class="client-service-list"><strong>Services purchased</strong><div>${services.length ? services.map(service => `<span class="client-service-chip">${escapeHTML(service)}</span>`).join("") : '<span class="client-no-service">No services ordered yet</span>'}</div></div>
                    <span><i class="fa-regular fa-calendar"></i> Joined ${formatDate(item.created_at)}</span>
                </div>
            </article>`;
    }).join("");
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

async function loadEnquiryConversation(enquiryId) {
    const container = $("enquiryConversationMessages");
    if (!container) return;
    container.innerHTML = '<p class="conversation-empty">Loading conversation…</p>';
    const { data, error } = await supabaseClient
        .from("client_enquiry_messages")
        .select("id,sender_role,message,created_at")
        .eq("enquiry_id", enquiryId)
        .order("created_at", { ascending: true });
    if (error) {
        console.error("Unable to load enquiry conversation:", error);
        const reason = error?.message ? escapeHTML(error.message) : "Supabase could not retrieve the messages.";
        container.innerHTML = `<div class="conversation-error"><strong>Conversation history could not be loaded.</strong><p>This usually means the conversation database setup has not been applied yet, or the current admin account does not have permission to read messages.</p><small>Technical detail: ${reason}</small><p>Apply <code>202612290004_enquiry_conversations.sql</code> in Supabase SQL Editor, then refresh this page.</p></div>`;
        return;
    }
    if (!data?.length) {
        container.innerHTML = '<p class="conversation-empty">No replies yet. Send the first message to start this conversation.</p>';
        return;
    }
    container.innerHTML = data.map(row => `
        <article class="conversation-message ${row.sender_role === "admin" ? "message-admin" : "message-client"}">
            <div class="conversation-message-meta"><strong>${row.sender_role === "admin" ? "ATUSERI'S NEXUS" : "CLIENT"}</strong><time>${escapeHTML(formatDateTime(row.created_at))}</time></div>
            <p>${escapeHTML(row.message).replace(/\n/g, "<br>")}</p>
        </article>`).join("");
    container.scrollTop = container.scrollHeight;
}

async function sendEnquiryReply(event) {
    event.preventDefault();
    if (!selectedEnquiry) return;
    const input = $("enquiryReplyText");
    const button = $("sendEnquiryReply");
    const feedback = $("enquiryReplyFeedback");
    const message = input.value.trim();
    if (!message) return;
    button.disabled = true;
    button.innerHTML = '<i class="fa-solid fa-spinner fa-spin"></i> Sending…';
    feedback.textContent = "";
    try {
        const { data: authData, error: authError } = await supabaseClient.auth.getUser();
        if (authError || !authData.user) throw authError || new Error("Please sign in again.");
        const { error } = await supabaseClient.from("client_enquiry_messages").insert({
            enquiry_id: selectedEnquiry.id,
            sender_role: "admin",
            sender_id: authData.user.id,
            message
        });
        if (error) throw error;
        input.value = "";
        feedback.style.color = "#43866A";
        feedback.textContent = "Reply sent and saved to the conversation.";
        await loadEnquiryConversation(selectedEnquiry.id);
        await refreshUnreadMessageNotifications();
        await supabaseClient.from("client_enquiries").update({ status: "In Discussion" }).eq("id", selectedEnquiry.id).in("status", ["New", "Contacted"]);
        await loadEnquiries();
    } catch (error) {
        feedback.style.color = "#B54747";
        feedback.textContent = error.message || "Unable to send your reply.";
    } finally {
        button.disabled = false;
        button.innerHTML = '<i class="fa-solid fa-paper-plane"></i> Send reply';
    }
}

function openEnquiryModal(id) {
    const item = enquiries.find(enquiry =>
        String(enquiry.id) === String(id)
    );

    if (!item) return;

    selectedEnquiry = item;

    $("modalClientName").textContent = item.full_name || "Client Details";
    $("modalBusinessName").textContent = item.business_name || "";
    $("modalFullName").textContent = item.full_name || "â€”";
    $("modalBusiness").textContent = item.business_name || "â€”";
    $("modalEmail").textContent = item.email || "â€”";
    $("modalPhone").textContent = item.phone || "â€”";
    $("modalService").textContent = item.service_required || "â€”";
    $("modalDate").textContent = formatDateTime(item.created_at);
    $("modalMessage").textContent = item.message || "No message supplied.";
    const replyLink = $("replyToEnquiry");
    const whatsappLink = $("messageOnWhatsApp");
    if (replyLink) replyLink.href = `mailto:${encodeURIComponent(item.email || "")}?subject=${encodeURIComponent(`ATUSERI'S NEXUS enquiry follow-up`)}`;
    if (whatsappLink) whatsappLink.href = `https://wa.me/${String(item.phone || "").replace(/[^0-9]/g, "")}`;

    markAdminConversationRead(item.id);
    loadEnquiryConversation(item.id);
    $("enquiryReplyText").value = "";
    $("enquiryReplyFeedback").textContent = "";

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

function showOrderNotice(title, message, type = "success") {
    const notice = $("orderToast");
    if (!notice) return;
    notice.className = `order-toast ${type}`;
    notice.innerHTML = `<span class="order-toast-icon"><i class="fa-solid ${type === "success" ? "fa-check" : "fa-circle-exclamation"}"></i></span><span><strong>${escapeHTML(title)}</strong><small>${escapeHTML(message)}</small></span><button type="button" aria-label="Dismiss notification" id="dismissOrderToast">&times;</button>`;
    notice.hidden = false;
    clearTimeout(showOrderNotice.timer);
    showOrderNotice.timer = setTimeout(() => { notice.hidden = true; }, 5200);
    $("dismissOrderToast")?.addEventListener("click", () => { notice.hidden = true; }, { once: true });
}

function deleteOrder(orderId) {
    const order = orders.find(item => String(item.id) === String(orderId));
    if (!order) return;
    pendingDeleteOrderId = String(orderId);
    const reference = order.order_number || "this order";
    $("orderDeleteReference").textContent = reference;
    $("orderDeleteConfirmModal").hidden = false;
    $("orderDeleteConfirmModal").classList.add("active");
    document.body.classList.add("modal-open");
}

function closeOrderDeleteModal() {
    const modal = $("orderDeleteConfirmModal");
    if (!modal) return;
    modal.classList.remove("active");
    modal.hidden = true;
    pendingDeleteOrderId = null;
    if ($("orderModal")?.hidden) document.body.classList.remove("modal-open");
}

async function confirmDeleteOrder() {
    const orderId = pendingDeleteOrderId;
    if (!orderId) return;
    const order = orders.find(item => String(item.id) === String(orderId));
    const button = $("confirmDeleteOrderButton");
    if (button) { button.disabled = true; button.innerHTML = '<i class="fa-solid fa-spinner fa-spin"></i> Deleting order'; }
    document.querySelectorAll(`[data-delete-order="${CSS.escape(String(orderId))}"]`).forEach(el => { el.disabled = true; });
    try {
        const { error } = await supabaseClient.rpc("admin_delete_client_order", { p_order_id: orderId });
        if (error) throw error;
        orders = orders.filter(item => String(item.id) !== String(orderId));
        updateOrderStatistics();
        renderOrders();
        if (selectedOrder && String(selectedOrder.id) === String(orderId)) closeOrderModal();
        closeOrderDeleteModal();
        showOrderNotice("Order deleted", `${order?.order_number || "The selected order"} and its related records have been removed.`, "success");
    } catch (error) {
        console.error("Unable to delete order:", error);
        closeOrderDeleteModal();
        showOrderNotice("Unable to delete order", error.message || "Please check the database migration and administrator permissions.", "error");
        document.querySelectorAll(`[data-delete-order="${CSS.escape(String(orderId))}"]`).forEach(el => { el.disabled = false; });
    } finally {
        if (button) { button.disabled = false; button.innerHTML = '<i class="fa-regular fa-trash-can"></i> Delete permanently'; }
    }
}

function openOrderModal(id) {
    const order = orders.find(item => String(item.id) === String(id));
    if (!order) return;
    const client = order.client || order.legacy || {};
    const items = order.items || [];
    selectedOrder = order;
    $("orderModalTitle").textContent = order.order_number || "Order details";
    $("orderModalReference").textContent = `Order reference · ${order.order_number || "Not available"}`;
    $("orderModalStatus").textContent = order.status || "Unknown";
    $("orderModalStatus").className = `status-badge ${getOrderStatusClass(order.status)}`;
    $("orderModalDate").textContent = formatDateTime(order.created_at);
    $("orderModalDeadline").textContent = "—";
    $("orderModalName").textContent = client.full_name || "—";
    $("orderModalBusiness").textContent = client.business_name || "Individual customer";
    $("orderModalEmail").textContent = client.email || "—";
    $("orderModalPhone").textContent = client.phone || "—";
    $("orderModalItems").innerHTML = items.length ? items.map(item => `<div class="order-modal-line"><div><strong>${escapeHTML(item.item_name)}</strong><small>Quantity: ${Number(item.quantity)||1} · Unit price: ${escapeHTML(formatCurrency(item.unit_price))}</small></div><strong>${escapeHTML(formatCurrency(item.line_total))}</strong></div>`).join("") : '<p class="empty-state">No order items were found.</p>';
    $("orderModalOriginalTotal").textContent = formatCurrency(order.original_total);
    $("orderApprovedTotal").value = order.approved_total || order.original_total || "";
    $("orderAdminComments").value = order.admin_notes || "";
    $("orderDecisionActions").hidden = true;
    $("orderPaymentNotice").hidden = false;
    $("orderPaymentNotice").textContent = order.status === "Paid" ? (order.payment_resolution === "manual_payment" ? `Manual payment confirmed by administrator. ${order.payment_resolution_reason || ""}` : "Payment verified. This order is ready for service delivery management.") : order.status === "Complimentary" ? `Complimentary / scholarship access approved. No payment was collected. ${order.payment_resolution_reason || ""}` : "Payment is not yet verified. Use the payment decision below only for an externally confirmed payment or approved complimentary access.";
    $("orderPaymentNotice").hidden = false;
    const resolutionPanel = $("orderPaymentResolutionPanel");
    if (resolutionPanel) resolutionPanel.hidden = ["Paid", "Complimentary", "Rejected", "Cancelled"].includes(order.status);
    if ($("paymentResolutionType")) $("paymentResolutionType").value = "manual_payment";
    if ($("manualPaymentFields")) $("manualPaymentFields").hidden = false;
    if ($("manualPaymentReference")) $("manualPaymentReference").value = "";
    if ($("paymentResolutionReason")) $("paymentResolutionReason").value = "";
    if ($("paymentResolutionFeedback")) { $("paymentResolutionFeedback").textContent = ""; $("paymentResolutionFeedback").classList.remove("error"); }
    $("orderDecisionMessage").textContent = "";
    $("orderModal").hidden = false;
    $("orderModal").classList.add("active");
    document.body.classList.add("modal-open");
}

async function applyOrderPaymentResolution() {
    if (!selectedOrder) return;
    const resolution = $("paymentResolutionType")?.value || "manual_payment";
    const reason = ($("paymentResolutionReason")?.value || "").trim();
    const method = $("manualPaymentMethod")?.value || "";
    const reference = ($("manualPaymentReference")?.value || "").trim();
    const feedback = $("paymentResolutionFeedback");
    const button = $("applyPaymentResolution");
    if (!reason) { feedback.textContent = "Please enter a reason for this decision."; feedback.classList.add("error"); return; }
    if (resolution === "manual_payment" && !method) { feedback.textContent = "Please select the payment method."; feedback.classList.add("error"); return; }
    const label = resolution === "complimentary" ? "grant complimentary / scholarship access" : "confirm that the manual payment was received";
    if (!window.confirm(`Are you sure you want to ${label} for ${selectedOrder.order_number}? This action will be recorded in the admin audit log.`)) return;
    button.disabled = true;
    button.innerHTML = '<i class="fa-solid fa-spinner fa-spin"></i> Applying…';
    feedback.textContent = ""; feedback.classList.remove("error");
    try {
        const { data, error } = await supabaseClient.rpc("admin_resolve_order_payment", {
            p_order_id: selectedOrder.id,
            p_resolution: resolution,
            p_reason: reason,
            p_payment_method: resolution === "manual_payment" ? method : null,
            p_payment_reference: resolution === "manual_payment" ? (reference || null) : null
        });
        if (error) throw error;
        if (!data?.success) throw new Error("The payment decision could not be confirmed.");
        const orderId = selectedOrder.id;
        await loadOrders();
        openOrderModal(orderId);
        if ($("paymentResolutionFeedback")) {
            $("paymentResolutionFeedback").textContent = resolution === "complimentary"
                ? "Complimentary access approved and recorded."
                : "Manual payment confirmed and recorded.";
        }
    } catch (error) {
        feedback.textContent = error.message || "Unable to apply the payment decision.";
        feedback.classList.add("error");
    } finally {
        button.disabled = false;
        button.innerHTML = '<i class="fa-solid fa-check-circle"></i> Apply payment decision';
    }
}

function closeOrderModal() {
    if (!$("orderModal")) return;
    $("orderModal").classList.remove("active");
    $("orderModal").hidden = true;
    document.body.classList.remove("modal-open");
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
                ${escapeHTML(item.full_name)} â€” ${escapeHTML(item.business_name)}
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
        if (typeof showOrderNotice === "function") showOrderNotice("Unable to update task", error.message || "Please try again.", "error");
    }
}

// DELETE TASK

function deleteTask(id) {
    pendingDeleteTaskId = id;

    const task = tasks.find(item => String(item.id) === String(id));
    const targetName = $("deleteTaskTargetName");
    if (targetName) targetName.textContent = task?.title || "Selected task";

    const modal = $("deleteTaskConfirmModal");

    if (!modal) return;

    if ($("deleteTaskError")) { $("deleteTaskError").hidden = true; $("deleteTaskError").textContent = ""; }
    modal.hidden = false;
    modal.classList.add("active");

    document.body.classList.add("modal-open");

    $("confirmDeleteTaskButton").focus();
}

function closeDeleteTaskModal() {
    const modal = $("deleteTaskConfirmModal");

    if (modal) {
        modal.classList.remove("active");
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
        const errorBox = $("deleteTaskError");
        if (errorBox) {
            errorBox.textContent = error.message || "Unable to delete this task. Please check administrator permissions.";
            errorBox.hidden = false;
        }

    } finally {
        button.disabled = false;

        button.innerHTML =
            '<i class="fa-regular fa-trash-can"></i> Delete Task';
    }
}

// AUDIT LOG AND TEAM MANAGEMENT (primary administrator only)
function canAccessSection(section) {
    if (window.__nexusPrimaryAdmin || currentTeamMember?.role === "administrator") return true;
    return Boolean(currentPermissions[section]);
}

function applyWorkspacePermissions() {
    const ownerOnly = ["team"];
    document.querySelectorAll(".sidebar-link[data-section]").forEach(link => {
        const section = link.dataset.section;
        const allowed = ownerOnly.includes(section) ? window.__nexusPrimaryAdmin : canAccessSection(section);
        link.hidden = !allowed;
    });
    const profileRole = document.querySelector(".sidebar-profile small");
    if (profileRole) profileRole.textContent = window.__nexusPrimaryAdmin ? "Primary Administrator" : (currentTeamMember?.role === "administrator" ? "Administrator" : "Restricted Team Member");
}

function auditSafeText(value) { return String(value ?? "").replace(/[&<>"']/g, c => ({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#039;"}[c])); }
async function loadAuditLog() {
    const rows = $("auditLogRows"); if (!rows) return;
    rows.innerHTML = '<div class="audit-empty">Loading audit activity…</div>';
    let query = supabaseClient.from("nexus_audit_log").select("id,actor_email,action,entity_table,record_id,record_label,old_data,new_data,created_at").order("created_at", { ascending: false }).limit(200);
    const filter = $("auditEntityFilter")?.value || "all"; if (filter !== "all") query = query.eq("entity_table", filter);
    const { data, error } = await query;
    if (error) { rows.innerHTML = `<div class="audit-empty">${auditSafeText(error.message)}. Apply migration 202612300003 first.</div>`; return; }
    const term = ($("auditSearch")?.value || "").toLowerCase();
    const filtered = (data || []).filter(item => `${item.action} ${item.entity_table} ${item.record_label || ""} ${item.record_id || ""} ${item.actor_email || ""}`.toLowerCase().includes(term));
    rows.innerHTML = filtered.length ? filtered.map(item => `<article class="audit-entry"><div class="audit-entry-main"><span class="audit-entry-type">${auditSafeText(item.entity_table.replaceAll("_", " "))}</span><strong>${auditSafeText(item.action)}</strong><p>${auditSafeText(item.record_label || item.record_id || "Record")}</p></div><div class="audit-entry-meta"><span><i class="fa-regular fa-user"></i> ${auditSafeText(item.actor_email || "System / automated process")}</span><time><i class="fa-regular fa-clock"></i> ${auditSafeText(formatDateTime(item.created_at))}</time></div></article>`).join("") : '<div class="audit-empty">No matching audit activity yet.</div>';
}

async function loadTeamMembers() {
    const target = $("teamMembersList"); if (!target) return;
    target.innerHTML = '<p class="empty-state">Loading team members…</p>';
    const { data, error } = await supabaseClient.from("nexus_team_members").select("id,email,role,permissions,is_active,invited_at,accepted_at").order("invited_at", { ascending: false });
    if (error) { target.innerHTML = `<p class="empty-state">${auditSafeText(error.message)}. Apply migration 202612300003 first.</p>`; return; }
    target.innerHTML = data?.length ? data.map(member => `<div class="team-member-row"><div class="team-member-avatar">${auditSafeText(member.email.slice(0,1).toUpperCase())}</div><div class="team-member-details"><strong>${auditSafeText(member.email)}</strong><small>${member.role === "administrator" ? "Administrator" : `Restricted · ${Object.entries(member.permissions || {}).filter(([,v])=>v).map(([k])=>k).join(", ") || "No sections"}`}</small><small>${member.accepted_at ? "Invitation accepted" : "Invitation pending"}</small></div><span class="team-member-status ${member.is_active ? "is-active" : "is-disabled"}">${member.is_active ? "Active" : "Disabled"}</span><button type="button" class="secondary-button team-toggle-button" data-team-id="${member.id}" data-active="${member.is_active}">${member.is_active ? "Remove access" : "Restore"}</button></div>`).join("") : '<p class="empty-state">No team members have been invited yet.</p>';
    target.querySelectorAll("[data-team-id]").forEach(button => button.addEventListener("click", async () => {
      const active = button.dataset.active === "true"; if (!confirm(`${active ? "Remove access for" : "Restore access for"} this team member?`)) return;
      const { error: updateError } = await supabaseClient.from("nexus_team_members").update({ is_active: !active, updated_at: new Date().toISOString() }).eq("id", button.dataset.teamId);
      if (updateError) alert(updateError.message); else await loadTeamMembers();
    }));
}

async function inviteTeamMember(event) {
    event.preventDefault(); const feedback = $("teamInviteFeedback"); const submit = $("sendTeamInvite");
    const email = $("teamInviteEmail").value.trim(); const role = $("teamInviteRole").value;
    const permissions = [...document.querySelectorAll('input[name="teamPermission"]:checked')].map(input => input.value);
    if (role === "restricted" && !permissions.length) { feedback.textContent = "Select at least one permission for a restricted member."; return; }
    submit.disabled = true; feedback.textContent = "Sending invitation…";
    const { data, error } = await supabaseClient.functions.invoke("invite-team-member", { body: { email, role, permissions } });
    submit.disabled = false;
    if (error || data?.error) { feedback.textContent = data?.error || error.message || "Invitation failed."; return; }
    feedback.textContent = data.message || "Invitation sent."; $("teamInviteForm").reset(); $("teamInviteRole").value = "restricted"; $("teamPermissionFields").hidden = false; await loadTeamMembers();
}

// NAVIGATION

function openSection(sectionId) {
    if (sectionId === "team" && !window.__nexusPrimaryAdmin) sectionId = "overview";
    if (["audit", "settings"].includes(sectionId) && !canAccessSection("audit")) sectionId = "overview";
    if (["enquiries", "clients", "orders", "tasks", "insights"].includes(sectionId) && !canAccessSection(sectionId)) sectionId = "overview";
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
    if (sectionId === "audit") loadAuditLog();
    if (sectionId === "team" && window.__nexusPrimaryAdmin) loadTeamMembers();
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
        await Promise.all([loadEnquiries(), loadOrders(), loadTasks(), loadClients()]);
    });

    $("orderSearch")?.addEventListener("input", () => {
        const input = $("orderSearch");
        if ($("clearOrderSearch")) $("clearOrderSearch").hidden = !input.value;
        renderOrders();
    });
    $("clearOrderSearch")?.addEventListener("click", () => {
        $("orderSearch").value = "";
        $("clearOrderSearch").hidden = true;
        renderOrders();
        $("orderSearch").focus();
    });
    $("orderStatusFilter")?.addEventListener("change", renderOrders);
    document.addEventListener("click", event => {
        const viewButton = event.target.closest("[data-view-order]");
        if (viewButton) {
            event.preventDefault();
            openOrderModal(viewButton.dataset.viewOrder);
            return;
        }
        const deleteButton = event.target.closest("[data-delete-order]");
        if (deleteButton) {
            event.preventDefault();
            deleteOrder(deleteButton.dataset.deleteOrder);
        }
    });
    $("closeOrderModal")?.addEventListener("click", closeOrderModal);
    $("paymentResolutionType")?.addEventListener("change", () => {
        if ($("manualPaymentFields")) $("manualPaymentFields").hidden = $("paymentResolutionType").value !== "manual_payment";
    });
    $("applyPaymentResolution")?.addEventListener("click", applyOrderPaymentResolution);
    $("cancelDeleteOrderButton")?.addEventListener("click", closeOrderDeleteModal);
    $("closeOrderDeleteModal")?.addEventListener("click", closeOrderDeleteModal);
    $("confirmDeleteOrderButton")?.addEventListener("click", confirmDeleteOrder);
    $("orderDeleteConfirmModal")?.addEventListener("click", event => { if (event.target === $("orderDeleteConfirmModal")) closeOrderDeleteModal(); });
    $("orderToast")?.addEventListener("click", event => { if (event.target.closest("#dismissOrderToast")) $("orderToast").hidden = true; });
    $("deleteOrderFromModal")?.addEventListener("click", () => {
        if (selectedOrder) deleteOrder(selectedOrder.id);
    });
    document.addEventListener("keydown", event => {
        if (event.key === "Escape" && $("orderDeleteConfirmModal") && !$("orderDeleteConfirmModal").hidden) closeOrderDeleteModal();
        else if (event.key === "Escape" && $("orderModal") && !$("orderModal").hidden) closeOrderModal();
    });
    $("orderModal")?.addEventListener("click", event => {
        if (event.target === $("orderModal")) closeOrderModal();
    });

    // Search and filters

    $("enquirySearch").addEventListener("input", renderEnquiries);

    $("statusFilter").addEventListener("change", renderEnquiries);

    $("clientSearch").addEventListener("input", renderClients);
    document.querySelectorAll("[data-client-filter]").forEach(button => button.addEventListener("click", () => {
        activeClientDirectoryFilter = button.dataset.clientFilter || "all";
        document.querySelectorAll("[data-client-filter]").forEach(tab => tab.classList.toggle("active", tab === button));
        renderClients();
    }));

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

    // Enquiry modal and in-platform replies
    $("enquiryReplyForm")?.addEventListener("submit", sendEnquiryReply);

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

        if (!$("orderModal").hidden) {
            closeOrderModal();
            return;
        }

        if (!$("taskModal").hidden) {
            closeTaskModal();
            return;
        }

        closeProfileDropdown();
    });

    // Audit log and team management
    $("refreshAuditLog")?.addEventListener("click", loadAuditLog);
    $("auditEntityFilter")?.addEventListener("change", loadAuditLog);
    $("auditSearch")?.addEventListener("input", loadAuditLog);
    $("refreshTeamMembers")?.addEventListener("click", loadTeamMembers);
    $("teamInviteForm")?.addEventListener("submit", inviteTeamMember);
    $("teamInviteRole")?.addEventListener("change", () => { $("teamPermissionFields").hidden = $("teamInviteRole").value === "administrator"; });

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

    startAdminIdleTimeout();
    attachEventListeners();
    $("messageNotificationButton")?.addEventListener("click", () => openSection("enquiries"));
    await loadAdministratorProfile();
    applyWorkspacePermissions();

    const requestedSection = window.location.hash.replace("#", "");

    const allowedSections = [
        "overview",
        "enquiries",
        "orders",
        "clients",
        "insights",
        "tasks",
        "audit",
        "team",
        "settings"
    ];

    openSection(
        allowedSections.includes(requestedSection)
            ? requestedSection
            : "overview"
    );

    const startupTasks = [refreshUnreadMessageNotifications()];
    if (canAccessSection("enquiries")) startupTasks.push(loadEnquiries());
    if (canAccessSection("orders")) startupTasks.push(loadOrders());
    if (canAccessSection("tasks")) startupTasks.push(loadTasks());
    if (canAccessSection("clients")) startupTasks.push(loadClients());
    if (window.__nexusPrimaryAdmin) startupTasks.push(loadTeamMembers());
    if (canAccessSection("audit") && requestedSection === "audit") startupTasks.push(loadAuditLog());
    await Promise.all(startupTasks);
    window.setInterval(refreshUnreadMessageNotifications, 30000);
}

startDashboard();
