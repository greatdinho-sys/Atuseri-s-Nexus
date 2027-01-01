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
let pendingDeleteEnquiryId = null;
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
        const searchable = [order.order_number, client.full_name, client.business_name, client.email, order.status, ...(order.items || []).map(item => item.item_name)].join(" ").toLowerCase().replace(/\s+/g, " ");
        return searchable.includes(searchTerm) && (selectedStatus === "All" || order.status === selectedStatus);
    });
    $("orderResultCount").textContent = `${filteredOrders.length} ${filteredOrders.length === 1 ? "order" : "orders"}`;
    if (!filteredOrders.length) {
        list.innerHTML = '<p class="empty-state">No orders match your search or filter.</p>';
        return;
    }
    list.innerHTML = filteredOrders.map(order => {
        const client = order.client || order.legacy || {};
        const items = order.items || [];
        const itemSummary = items.map(item => `${escapeHTML(item.item_name)} × ${Number(item.quantity) || 1}`).join(", ");
        const paymentLabel = order.status === "Paid" ? (order.payment_resolution === "manual_payment" ? "Payment confirmed" : "Payment verified") : order.status === "Complimentary" ? "Scholarship / complimentary" : "Not yet paid";
        return `
            <article class="order-card order-card-compact" data-order-id="${escapeHTML(order.id)}">
                <div class="order-card-main">
                    <div class="order-card-heading">
                        <strong>${escapeHTML(order.order_number || "Order")}</strong>
                        <span class="status-badge ${getOrderStatusClass(order.status)}">${escapeHTML(order.status || "Pending")}</span>
                    </div>
                    <h3>${escapeHTML(client.full_name || "Customer")}</h3>
                    <p class="order-card-items">${itemSummary || "Order details available when opened"}</p>
                    <span class="order-card-payment">${escapeHTML(paymentLabel)}</span>
                </div>
                <div class="order-card-side">
                    <button type="button" class="secondary-button" data-view-order="${escapeHTML(order.id)}"><i class="fa-regular fa-eye"></i> View order</button>
                    <button type="button" class="order-delete-button" data-delete-order="${escapeHTML(order.id)}" aria-label="Delete order ${escapeHTML(order.order_number || '')}"><i class="fa-regular fa-trash-can"></i></button>
                </div>
            </article>`;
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

async function loadAdminNotificationDropdown() {
    const list = $("messageNotificationList");
    if (!list) return;
    list.innerHTML = '<p class="notification-empty">Loading messages…</p>';
    try {
        const { data: unread, error } = await supabaseClient
            .from("client_enquiry_messages")
            .select("id,enquiry_id,message,created_at")
            .eq("sender_role", "client")
            .is("admin_read_at", null)
            .order("created_at", { ascending: false })
            .limit(8);
        if (error) throw error;
        if (!unread?.length) { list.innerHTML = '<p class="notification-empty">You are all caught up. No unread messages.</p>'; return; }
        const ids = [...new Set(unread.map(row => row.enquiry_id))];
        const { data: threads, error: threadError } = await supabaseClient
            .from("client_enquiries")
            .select("id,full_name,business_name,service_required")
            .in("id", ids);
        if (threadError) throw threadError;
        const threadMap = new Map((threads || []).map(thread => [String(thread.id), thread]));
        list.innerHTML = unread.map(row => {
            const thread = threadMap.get(String(row.enquiry_id));
            return `<button type="button" class="notification-item" data-admin-notification="${escapeHTML(row.enquiry_id)}">
                <span class="notification-item-top"><strong>${escapeHTML(thread?.service_required || "Client enquiry")}</strong><time>${escapeHTML(formatDateTime(row.created_at))}</time></span>
                <span>${escapeHTML(String(row.message || "").replace(/\s+/g, " ").slice(0, 150))}</span>
                <small>${escapeHTML(thread?.full_name || "Client")}${thread?.business_name ? ` · ${escapeHTML(thread.business_name)}` : ""} · Open conversation →</small>
            </button>`;
        }).join("");
    } catch (error) {
        list.innerHTML = `<p class="notification-empty">Notifications could not be loaded. ${escapeHTML(error.message || "Please try again.")}</p>`;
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

        // Include website checkout orders in the same admin enquiry inbox as public service enquiries.
        // Clients see these records in Messages, so administrators must see them here too.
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
    if (!container) return;
    const search = ($("enquirySearch")?.value || "").trim().toLowerCase();
    const status = $("statusFilter")?.value || "All";
    const filtered = enquiries.filter(item => {
        const text = [item.full_name, item.business_name, item.email, item.phone, item.service_required, item.message].join(" ").toLowerCase();
        return text.includes(search) && (status === "All" || item.status === status);
    });
    const isCompletedConversation = item => ["closed", "converted"].includes(String(item.status || "").trim().toLowerCase());
    const openItems = filtered.filter(item => !isCompletedConversation(item));
    const closedItems = filtered.filter(item => isCompletedConversation(item));
    const count = $("resultCount");
    if (count) count.textContent = `${filtered.length} ${filtered.length === 1 ? "enquiry" : "enquiries"}`;

    const renderCard = (item, index, isClosed) => {
      const raw = String(item.message || "");
      const orderMarker = "ORDER ITEMS:";
      const commentsMarker = "CLIENT COMMENTS:";
      const orderStart = raw.indexOf(orderMarker);
      const commentsStart = raw.indexOf(commentsMarker);
      const orderItems = orderStart >= 0 ? raw.slice(orderStart + orderMarker.length, commentsStart >= 0 ? commentsStart : undefined).trim() : "";
      const clientComment = commentsStart >= 0 ? raw.slice(commentsStart + commentsMarker.length).trim() : (orderStart >= 0 ? "" : raw);
      let subject = String(item.service_required || "General enquiry").trim();
      if (/^calendar management$/i.test(subject)) subject = "Calendar and appointment management";
      const parsedOrderLines = orderItems.split(/\r?\n/).map(line => {
        const match = line.trim().match(/^[-•]\s*(.*?)\s+\((.*?)\)\s+x\s*(\d+)\s*:\s*NGN\s*([\d,]+)/i);
        return match ? { name: match[1].trim(), period: match[2].trim(), quantity: match[3], amount: match[4] } : null;
      }).filter(Boolean);
      const requestTitle = orderItems ? "Website order request" : subject;
      const orderLinesHtml = parsedOrderLines.length ? `<div class="admin-enquiry-order-lines">${parsedOrderLines.map(line => `<div class="admin-enquiry-order-line"><span><strong>${escapeHTML(line.name)}</strong><small>${escapeHTML(line.period)}${Number(line.quantity) > 1 ? ` · Qty ${escapeHTML(line.quantity)}` : ""}</small></span><b>₦${escapeHTML(line.amount)}</b></div>`).join("")}</div>` : (orderItems ? `<span class="inbox-preview">${escapeHTML(orderItems)}</span>` : "");
      const preview = clientComment || "No additional comment provided.";
      return `
      <article class="enquiry-card inbox-card ${isClosed ? "is-closed-enquiry" : "is-open-enquiry"}">
        <span class="enquiry-card-number" aria-label="Enquiry ${index + 1}">${String(index + 1).padStart(2, "0")}</span>
        <div class="enquiry-card-identity">
          <h3>${escapeHTML(item.full_name || "Name not provided")}</h3>
          ${item.business_name ? `<p class="enquiry-card-business">${escapeHTML(item.business_name)}</p>` : ""}
          <span class="enquiry-card-contact"><i class="fa-regular fa-envelope" aria-hidden="true"></i> ${escapeHTML(item.email || "No email provided")}</span>
          <span class="enquiry-card-contact"><i class="fa-solid fa-phone" aria-hidden="true"></i> ${escapeHTML(item.phone || "No phone provided")}</span>
        </div>
        <div class="enquiry-card-actions">
          ${statusBadge(item.status)}
          <button class="enquiry-delete-button" type="button" data-delete-enquiry="${escapeHTML(item.id)}" aria-label="Delete enquiry"><i class="fa-regular fa-trash-can" aria-hidden="true"></i></button>
          <button class="view-details-button" data-view-enquiry="${escapeHTML(item.id)}" type="button">${isClosed ? "View history" : "Open conversation"} <i class="fa-solid fa-arrow-right" aria-hidden="true"></i></button>
        </div>
        <div class="enquiry-card-details">
          <strong>${escapeHTML(requestTitle)}</strong>
          ${orderLinesHtml}
          <span class="inbox-preview">${escapeHTML(preview)}</span>
          <span class="enquiry-card-email"><i class="fa-regular fa-clock" aria-hidden="true"></i> ${escapeHTML(formatDateTime(item.created_at))}</span>
        </div>
      </article>`;
    };

    const renderGroup = (items, isClosed) => {
      const label = isClosed ? "Closed conversations" : "Open conversations";
      const description = isClosed ? "Completed enquiries · read-only history" : "Active enquiries · replies and follow-ups available";
      const cards = items.length
        ? items.map((item, index) => renderCard(item, index, isClosed)).join("")
        : `<p class="empty-state">No ${isClosed ? "closed" : "open"} conversations yet.</p>`;
      return `<section class="conversation-group ${isClosed ? "conversation-group-closed" : "conversation-group-open"}" aria-label="${label}">
        <header class="conversation-group-heading"><div><h3>${label}</h3><p>${description}</p></div><span>${items.length}</span></header>
        <div class="conversation-group-grid">${cards}</div>
      </section>`;
    };
    container.innerHTML = renderGroup(openItems, false) + renderGroup(closedItems, true);
}

function deleteEnquiry(enquiryId) {
    const item = enquiries.find(row => String(row.id) === String(enquiryId));
    if (!item) return;
    pendingDeleteEnquiryId = String(enquiryId);
    const name = $("deleteEnquiryClientName");
    if (name) name.textContent = item.full_name || "this client";
    const modal = $("deleteEnquiryConfirmModal");
    if (!modal) return;
    modal.hidden = false;
    modal.classList.add("active");
    document.body.classList.add("modal-open");
    $("confirmDeleteEnquiryButton")?.focus();
}

function closeDeleteEnquiryModal() {
    const modal = $("deleteEnquiryConfirmModal");
    if (!modal) return;
    modal.classList.remove("active");
    modal.hidden = true;
    pendingDeleteEnquiryId = null;
    if ($("orderModal")?.hidden && $("orderDeleteConfirmModal")?.hidden && $("deleteAllEnquiriesConfirmModal")?.hidden) document.body.classList.remove("modal-open");
}

async function confirmDeleteEnquiry() {
    const enquiryId = pendingDeleteEnquiryId;
    const button = $("confirmDeleteEnquiryButton");
    if (!enquiryId || button?.disabled) return;
    const trigger = document.querySelector(`[data-delete-enquiry="${CSS.escape(String(enquiryId))}"]`);
    if (button) { button.disabled = true; button.innerHTML = '<i class="fa-solid fa-spinner fa-spin"></i> Deleting…'; }
    if (trigger) trigger.disabled = true;
    try {
        const { error } = await supabaseClient.rpc("admin_delete_client_enquiry", { p_enquiry_id: enquiryId });
        if (error) throw error;
        if (selectedEnquiry && String(selectedEnquiry.id) === String(enquiryId)) closeEnquiryModal();
        closeDeleteEnquiryModal();
        await loadEnquiries();
        showOrderToast("Enquiry deleted", "The enquiry and its linked records were permanently deleted. The client account remains.", "success");
    } catch (error) {
        console.error("Unable to delete enquiry:", error);
        showOrderToast("Unable to delete enquiry", error.message || "The enquiry could not be deleted. Please try again.", "error");
        if (trigger) trigger.disabled = false;
    } finally {
        if (button) { button.disabled = false; button.innerHTML = '<i class="fa-regular fa-trash-can"></i> Delete enquiry'; }
    }
}

function deleteAllEnquiries() {
    if (!enquiries.length) {
        showOrderToast("No enquiries to delete", "There are currently no enquiries in your inbox.", "error");
        return;
    }
    const count = enquiries.length;
    const countLabel = $("deleteAllEnquiriesCount");
    if (countLabel) countLabel.textContent = `${count} ${count === 1 ? "enquiry" : "enquiries"}`;
    const modal = $("deleteAllEnquiriesConfirmModal");
    if (!modal) return;
    modal.hidden = false;
    modal.classList.add("active");
    document.body.classList.add("modal-open");
    $("confirmDeleteAllEnquiriesButton")?.focus();
}

function closeDeleteAllEnquiriesModal() {
    const modal = $("deleteAllEnquiriesConfirmModal");
    if (!modal) return;
    modal.classList.remove("active");
    modal.hidden = true;
    if ($("orderModal")?.hidden && $("orderDeleteConfirmModal")?.hidden) document.body.classList.remove("modal-open");
}

async function confirmDeleteAllEnquiries() {
    const button = $("confirmDeleteAllEnquiriesButton");
    const trigger = $("deleteAllEnquiriesButton");
    if (button?.disabled) return;
    if (button) { button.disabled = true; button.innerHTML = '<i class="fa-solid fa-spinner fa-spin"></i> Deleting…'; }
    if (trigger) trigger.disabled = true;
    try {
        const { error } = await supabaseClient.rpc("admin_delete_all_client_enquiries");
        if (error) throw error;
        selectedEnquiry = null;
        closeDeleteAllEnquiriesModal();
        await loadEnquiries();
        showOrderToast("Enquiries deleted", "All enquiries, conversation histories and linked orders were permanently deleted. Client accounts remain.", "success");
    } catch (error) {
        console.error("Unable to delete all enquiries:", error);
        closeDeleteAllEnquiriesModal();
        showOrderToast("Unable to delete enquiries", error.message || "Enquiries could not be deleted. Please try again.", "error");
    } finally {
        if (button) { button.disabled = false; button.innerHTML = '<i class="fa-regular fa-trash-can"></i> Yes, delete all'; }
        if (trigger) trigger.disabled = false;
    }
}

function applyClosedConversationState(item) {
    const closed = item?.status === "Closed";
    if (closed) toggleEnquiryEmailComposer(false);
    const composer = $("enquiryReplyForm");
    const externalActions = document.querySelector(".enquiry-reply-actions");
    const statusTrigger = $("statusPickerTrigger");
    const saveStatus = $("saveModalStatus");
    const markResponded = $("markRespondedButton");
    const statusArea = document.querySelector(".modal-status-area");
    const notice = $("closedConversationNotice");
    if (composer) {
        composer.hidden = closed;
        composer.querySelectorAll("input,textarea,button").forEach(control => control.disabled = closed);
    }
    if (externalActions) externalActions.hidden = closed;
    if (statusTrigger) { statusTrigger.disabled = closed; statusTrigger.setAttribute("aria-disabled", String(closed)); }
    if (saveStatus) saveStatus.disabled = closed;
    if (markResponded) markResponded.disabled = closed;
    const nativeStatus = $("modalStatus");
    if (nativeStatus) nativeStatus.disabled = closed;
    if (statusArea) statusArea.classList.toggle("is-locked", closed);
    if (notice) notice.hidden = !closed;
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

function openClientProfileModal(clientId) {
    const client = clientProfiles.find(item => String(item.id) === String(clientId));
    if (!client) return;
    let modal = $("clientProfileModal");
    if (!modal) {
        modal = document.createElement("div"); modal.id = "clientProfileModal"; modal.className = "client-profile-modal";
        modal.innerHTML = '<section role="dialog" aria-modal="true" aria-labelledby="clientProfileModalTitle"><header><div><span class="section-eyebrow">CLIENT RECORD</span><h2 id="clientProfileModalTitle">Client information</h2></div><button type="button" data-close-client-profile aria-label="Close">×</button></header><div class="client-profile-modal-content" id="clientProfileModalContent"></div></section>';
        document.body.appendChild(modal);
        modal.addEventListener("click", e => { if (e.target === modal || e.target.closest("[data-close-client-profile]")) modal.hidden = true; });
        document.addEventListener("keydown", e => { if (e.key === "Escape" && !modal.hidden) modal.hidden = true; });
    }
    const items = (client.orders || []).flatMap(order => order.items || []), services = [...new Set(items.map(x => x.item_name).filter(Boolean))];
    const paid = (client.orders || []).filter(o => o.status === "Paid").length;
    $("clientProfileModalContent").innerHTML = `<div class="client-profile-modal-grid"><div><small>Full name</small><strong>${escapeHTML(client.full_name || "Unnamed client")}</strong></div><div><small>Business</small><strong>${escapeHTML(client.business_name || "Individual customer")}</strong></div><div><small>Email</small><strong>${escapeHTML(client.email || "Not provided")}</strong></div><div><small>Phone</small><strong>${escapeHTML(client.phone || "Not provided")}</strong></div><div><small>Account status</small><strong>${escapeHTML(client.status || "Active")}</strong></div><div><small>Date joined</small><strong>${formatDate(client.created_at)}</strong></div><div><small>Orders</small><strong>${(client.orders || []).length} total · ${paid} paid</strong></div><div class="wide"><small>Services purchased</small><strong>${services.length ? services.map(escapeHTML).join(", ") : "No services ordered yet"}</strong></div></div>`;
    modal.hidden = false;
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
    }).sort((a,b)=>(a.full_name||a.email||"").localeCompare(b.full_name||b.email||"",undefined,{sensitivity:"base"}));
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
                <button type="button" class="view-details-button client-profile-toggle" data-client-profile="${escapeHTML(item.id)}">View client information <i class="fa-solid fa-chevron-down"></i></button>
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
        container.innerHTML = selectedEnquiry?.status === "Closed"
            ? '<p class="conversation-empty">No messages were recorded before this conversation was closed.</p>'
            : '<p class="conversation-empty">No replies yet. Send the first message to start this conversation.</p>';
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
    if (!(await enquiryHasActiveClientProfile(selectedEnquiry))) {
        const feedback = $("enquiryReplyFeedback");
        if (feedback) feedback.textContent = "This enquiry does not belong to an active client profile. Please reply by email or WhatsApp.";
        return;
    }
    if (selectedEnquiry.status === "Closed") {
        const closedFeedback = $("enquiryReplyFeedback");
        if (closedFeedback) closedFeedback.textContent = "This conversation is closed. It is available for viewing only.";
        return;
    }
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

async function enquiryHasActiveClientProfile(item) {
    const email = String(item?.email || "").trim().toLowerCase();
    if (!email) return false;
    const cached = clientProfiles.find(profile =>
        String(profile.email || "").trim().toLowerCase() === email &&
        String(profile.status || "active").trim().toLowerCase() === "active"
    );
    if (cached) return true;
    try {
        const { data, error } = await supabaseClient
            .from("client_profiles")
            .select("id,status")
            .ilike("email", email)
            .limit(1)
            .maybeSingle();
        if (error) throw error;
        return Boolean(data && String(data.status || "active").trim().toLowerCase() === "active");
    } catch (error) {
        console.warn("Unable to verify client profile for enquiry messaging:", error);
        return false;
    }
}

async function loadEnquiryEmailHistory(enquiryId) {
    const container = $("enquiryEmailHistory");
    if (!container) return;
    container.innerHTML = '<p>Loading email history…</p>';
    try {
        const { data, error } = await supabaseClient.from("client_enquiry_email_replies")
            .select("id,subject,message,send_status,created_at")
            .eq("enquiry_id", enquiryId).order("created_at", { ascending: false }).limit(8);
        if (error) throw error;
        if (!data?.length) { container.innerHTML = '<p>No email replies recorded yet.</p>'; return; }
        container.innerHTML = data.map(row => `<article class="enquiry-email-history-item"><div><strong>${escapeHTML(row.subject || "Enquiry")}</strong><span class="email-send-status ${row.send_status === "sent" ? "is-sent" : "is-failed"}">${row.send_status === "sent" ? "Accepted for sending" : "Send failed"}</span></div><time>${escapeHTML(formatDateTime(row.created_at))}</time><p>${escapeHTML(row.message || "").replace(/\n/g, "<br>")}</p></article>`).join("");
    } catch (error) {
        console.warn("Unable to load email reply history:", error);
        container.innerHTML = '<p>Email history is temporarily unavailable. The email reply feature can still be used.</p>';
    }
}

function toggleEnquiryEmailComposer(forceOpen) {
    const panel = $("enquiryEmailComposer");
    const trigger = $("replyToEnquiry");
    const workspace = document.querySelector("#enquiryModal .conversation-workspace");
    if (!panel || !trigger || !workspace) return;
    const open = typeof forceOpen === "boolean" ? forceOpen : panel.hidden;
    panel.hidden = !open;
    workspace.classList.toggle("email-mode", open);
    trigger.setAttribute("aria-expanded", String(open));
    if (open) $("enquiryEmailMessage")?.focus();
}

async function sendEnquiryEmail(event) {
    event.preventDefault();
    if (!selectedEnquiry) return;
    const messageInput = $("enquiryEmailMessage");
    const button = $("sendEnquiryEmail");
    const feedback = $("enquiryEmailFeedback");
    const message = messageInput.value.trim();
    if (!message) return;
    button.disabled = true;
    button.innerHTML = '<i class="fa-solid fa-spinner fa-spin"></i> Sending…';
    feedback.textContent = "";
    try {
        const { data, error } = await supabaseClient.functions.invoke("send-enquiry-email", {
            body: { enquiry_id: selectedEnquiry.id, message }
        });
        if (error) throw error;
        if (!data?.success) throw new Error(data?.error || "The email could not be sent.");
        messageInput.value = "";
        feedback.style.color = "#43866A";
        feedback.textContent = "Email accepted for sending.";
        await loadEnquiryEmailHistory(selectedEnquiry.id);
    } catch (error) {
        console.error("Unable to send enquiry email:", error);
        feedback.style.color = "#B54747";
        feedback.textContent = error.message || "Unable to send the email. Please try again.";
    } finally {
        button.disabled = false;
        button.innerHTML = '<i class="fa-solid fa-paper-plane"></i> Send email';
    }
}

async function openEnquiryModal(id) {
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
    const serviceLabel = /^calendar management$/i.test(String(item.service_required || "").trim())
        ? "Calendar and appointment management" : (item.service_required || "â€”");
    $("modalService").textContent = serviceLabel;
    $("modalDate").textContent = formatDateTime(item.created_at);
    const originalRequest = String(item.message || "");
    const orderMarker = "ORDER ITEMS:";
    const commentsMarker = "CLIENT COMMENTS:";
    const orderStart = originalRequest.indexOf(orderMarker);
    const commentsStart = originalRequest.indexOf(commentsMarker);
    if (orderStart >= 0) {
        const selectedItems = originalRequest.slice(orderStart + orderMarker.length, commentsStart >= 0 ? commentsStart : undefined).trim();
        const clientComment = commentsStart >= 0 ? originalRequest.slice(commentsStart + commentsMarker.length).trim() : "No additional comments provided.";
        $("modalMessage").textContent = `Selected products / services:\n${selectedItems || "Order details unavailable."}\n\nClient comments:\n${clientComment || "No additional comments provided."}`;
    } else {
        $("modalMessage").textContent = originalRequest || "No message supplied.";
    }
    const replyLink = $("replyToEnquiry");
    const whatsappLink = $("messageOnWhatsApp");
    if (replyLink) {
        replyLink.setAttribute("aria-expanded", "false");
        const composer = $("enquiryEmailComposer");
        if (composer) composer.hidden = true;
        $("enquiryEmailTo").value = item.email || "";
        $("enquiryEmailSubject").value = "Enquiry";
        $("enquiryEmailMessage").value = "";
        $("enquiryEmailFeedback").textContent = "";
        loadEnquiryEmailHistory(item.id);
    }
    if (whatsappLink) whatsappLink.href = `https://wa.me/${String(item.phone || "").replace(/[^0-9]/g, "")}`;

    $("enquiryReplyText").value = "";
    $("enquiryReplyFeedback").textContent = "";

    const hasActiveProfile = await enquiryHasActiveClientProfile(item);
    // Public enquiries remain email/WhatsApp only. Never show an in-platform
    // conversation unless the enquiry email belongs to an active client profile.
    const conversationWorkspace = document.querySelector(".conversation-workspace");
    if (conversationWorkspace) {
        // Both communication methods use this same workspace. Public enquiries
        // start with an empty communication area; email opens only on user action.
        conversationWorkspace.hidden = false;
        conversationWorkspace.classList.remove("email-mode");
        conversationWorkspace.classList.toggle("public-enquiry", !hasActiveProfile);
        conversationWorkspace.setAttribute("aria-label", hasActiveProfile ? "In-platform client conversation" : "Email communication area");
    }
    const emailComposer = $("enquiryEmailComposer");
    if (emailComposer) emailComposer.hidden = true;
    if (replyLink) replyLink.hidden = false;
    if (hasActiveProfile) {
        markAdminConversationRead(item.id);
        await loadEnquiryConversation(item.id);
    }

    setStatusPicker(item.status);
    applyClosedConversationState(item);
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
    if (!selectedEnquiry || selectedEnquiry.status === "Closed") return;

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
            applyClosedConversationState(selectedEnquiry);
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
    if ($("orderModalClientNotes")) $("orderModalClientNotes").textContent = order.client_notes || client.message || "No additional requirements were provided.";
    $("orderModalItems").innerHTML = items.length ? items.map(item => `<div class="order-modal-line"><div><strong>${escapeHTML(item.item_name)}</strong><small>Quantity: ${Number(item.quantity)||1} · Unit price: ${escapeHTML(formatCurrency(item.unit_price))}</small></div><strong>${escapeHTML(formatCurrency(item.line_total))}</strong></div>`).join("") : '<p class="empty-state">No order items were found.</p>';
    $("orderModalOriginalTotal").textContent = formatCurrency(order.original_total);
    $("orderApprovedTotal").value = order.approved_total || order.original_total || "";
    $("orderAdminComments").value = order.admin_notes || "";
    const reviewable = ["Pending Approval", "Under Review", "Changes Requested"].includes(order.status);
    $("orderDecisionActions").hidden = !reviewable;
    $("orderPaymentNotice").hidden = false;
    $("orderPaymentNotice").textContent = order.status === "Paid" ? (order.payment_resolution === "manual_payment" ? `Manual payment confirmed by administrator. ${order.payment_resolution_reason || ""}` : "Payment verified. Client account activation and onboarding can proceed.") : order.status === "Complimentary" ? `Complimentary / scholarship access approved. No payment was collected. ${order.payment_resolution_reason || ""}` : order.status === "Awaiting Payment" ? "This order is awaiting payment. Regular checkout customers are sent directly to Paystack; payment is confirmed only after server-side verification." : "Payment is not yet due. Review and approve the order before generating a payment link.";
    $("orderPaymentNotice").hidden = false;
    const resolutionPanel = $("orderPaymentResolutionPanel");
    if (resolutionPanel) resolutionPanel.hidden = !["Awaiting Payment", "Payment Pending"].includes(order.status);
    const paymentLinkPanel = $("approvedPaymentLinkPanel");
    if (paymentLinkPanel) paymentLinkPanel.hidden = order.status !== "Awaiting Payment";
    if ($("approvedPaymentUrl")) $("approvedPaymentUrl").value = "";
    if ($("copyApprovedPaymentLink")) $("copyApprovedPaymentLink").disabled = true;
    if ($("approvedPaymentLinkFeedback")) $("approvedPaymentLinkFeedback").textContent = "";
    if ($("paymentResolutionType")) $("paymentResolutionType").value = "manual_payment";
    if ($("manualPaymentFields")) $("manualPaymentFields").hidden = false;
    if ($("manualPaymentReference")) $("manualPaymentReference").value = "";
    if ($("paymentResolutionReason")) $("paymentResolutionReason").value = "";
    if ($("paymentResolutionFeedback")) { $("paymentResolutionFeedback").textContent = ""; $("paymentResolutionFeedback").classList.remove("error"); }
    $("orderDecisionMessage").textContent = "";
    $("orderModal").hidden = false;
    $("orderModal").classList.add("active");
    document.body.classList.add("modal-open");
    if (order.status === "Awaiting Payment") {
        (async () => {
            const feedback = $("approvedPaymentLinkFeedback"), urlInput = $("approvedPaymentUrl"), copyButton = $("copyApprovedPaymentLink"), generateButton = $("generateApprovedPaymentLink");
            try {
                const { data: payment, error } = await supabaseClient.from("order_payments").select("payment_reference,authorization_url,status,created_at").eq("order_id", order.id).order("created_at", { ascending: false }).limit(1).maybeSingle();
                if (error) throw error;
                if (payment?.authorization_url && payment.status === "Pending") {
                    urlInput.value = payment.authorization_url; copyButton.disabled = false; generateButton.hidden = true;
                    feedback.textContent = `Customer checkout is already initialized. Reference: ${payment.payment_reference || "Pending"}.`;
                } else {
                    generateButton.hidden = false;
                    feedback.textContent = "No active Paystack session is recorded. You can generate a manual link for this older approved order if needed.";
                }
            } catch (error) { feedback.textContent = error.message || "Unable to load payment details."; }
        })();
    }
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

async function decideClientOrder(decision) {
    if (!selectedOrder) return;
    const comments = ($("orderAdminComments")?.value || "").trim();
    const approvedTotal = Number($("orderApprovedTotal")?.value);
    if (decision === "Approved" && (!Number.isFinite(approvedTotal) || approvedTotal <= 0)) { $("orderDecisionMessage").textContent = "Enter a valid approved amount."; return; }
    if (decision !== "Approved" && !comments) { $("orderDecisionMessage").textContent = decision === "Rejected" ? "Enter a reason for rejecting this order." : "Explain what changes are required."; return; }
    if (!confirm(`${decision} ${selectedOrder.order_number}?`)) return;
    const buttons = [$("approveOrderButton"), $("requestOrderChangesButton"), $("rejectOrderButton")].filter(Boolean);
    buttons.forEach(b => b.disabled = true); $("orderDecisionMessage").textContent = "Saving your decision…";
    try {
        const { data, error } = await supabaseClient.rpc("admin_decide_client_order", { p_order_id: selectedOrder.id, p_decision: decision, p_comments: comments || null, p_approved_total: decision === "Approved" ? approvedTotal : null });
        if (error) throw error;
        if (!data?.success) throw new Error("The order decision could not be confirmed.");
        const id = selectedOrder.id; await loadOrders(); openOrderModal(id);
        $("orderDecisionMessage").textContent = decision === "Approved" ? "Order approved. Generate a Paystack link below and share it with the customer." : `Order ${decision.toLowerCase()} and recorded.`;
    } catch (error) { $("orderDecisionMessage").textContent = error.message || "Unable to save the order decision."; }
    finally { buttons.forEach(b => b.disabled = false); }
}

async function generateApprovedPaymentLink() {
    if (!selectedOrder) return;
    const button = $("generateApprovedPaymentLink"), feedback = $("approvedPaymentLinkFeedback");
    button.disabled = true; button.innerHTML = '<i class="fa-solid fa-spinner fa-spin"></i> Generating…'; feedback.textContent = "Connecting securely to Paystack…";
    try {
        const { data, error } = await supabaseClient.functions.invoke("initialize-approved-payment", { body: { order_id: selectedOrder.id } });
        if (error || !data?.success || !data?.authorization_url) throw new Error(data?.error || error?.message || "The payment link could not be generated.");
        $("approvedPaymentUrl").value = data.authorization_url; $("copyApprovedPaymentLink").disabled = false;
        feedback.textContent = data.reused ? "Existing pending payment link loaded." : "Payment link generated. Copy and send it to the customer.";
    } catch (error) { feedback.textContent = error.message || "Unable to generate the payment link."; }
    finally { button.disabled = false; button.innerHTML = '<i class="fa-solid fa-link"></i> Generate Paystack link'; }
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
    const ownerOnly = ["team", "scholarships"];
    document.querySelectorAll(".sidebar-link[data-section]").forEach(link => {
        const section = link.dataset.section;
        const allowed = ownerOnly.includes(section) ? window.__nexusPrimaryAdmin : canAccessSection(section);
        link.hidden = !allowed;
    });
    const profileRole = document.querySelector(".sidebar-profile small");
    if (profileRole) profileRole.textContent = window.__nexusPrimaryAdmin ? "Primary Administrator" : (currentTeamMember?.role === "administrator" ? "Administrator" : "Restricted Team Member");
}

function auditSafeText(value) { return String(value ?? "").replace(/[&<>"']/g, c => ({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#039;"}[c])); }
let auditPage = 1;
const AUDIT_PAGE_SIZE = 10;
let auditFilteredRows = [];
function auditActionLabel(item) {
    const action = String(item.action || "Activity").replace(/_/g, " ").toLowerCase();
    const entity = String(item.entity_table || "record").replace(/_/g, " ").toLowerCase();
    const verbs = { INSERT: "Created", UPDATE: "Updated", DELETE: "Deleted" };
    const verb = verbs[String(item.action || "").toUpperCase()] || action.replace(/^./, c => c.toUpperCase());
    return `${verb} ${entity}`;
}
async function loadAuditLog(resetPage = true) {
    const rows = $("auditLogRows"); if (!rows) return;
    if (resetPage) auditPage = 1;
    rows.innerHTML = '<div class="audit-empty">Loading audit activity…</div>';
    let query = supabaseClient.from("nexus_audit_log").select("id,actor_name,actor_email,action,entity_table,record_id,record_label,old_data,new_data,created_at").order("created_at", { ascending: false }).limit(1000);
    const filter = $("auditEntityFilter")?.value || "all"; if (filter !== "all") query = query.eq("entity_table", filter);
    const { data, error } = await query;
    if (error) { rows.innerHTML = `<div class="audit-empty">${auditSafeText(error.message)}. Apply the latest audit-log update migration.</div>`; return; }
    const term = ($("auditSearch")?.value || "").toLowerCase();
    auditFilteredRows = (data || []).filter(item => `${item.action} ${item.entity_table} ${item.record_label || ""} ${item.record_id || ""} ${item.actor_name || ""} ${JSON.stringify(item.old_data || {})} ${JSON.stringify(item.new_data || {})}`.toLowerCase().includes(term));
    const totalPages = Math.max(1, Math.ceil(auditFilteredRows.length / AUDIT_PAGE_SIZE)); auditPage = Math.min(auditPage, totalPages);
    const pageRows = auditFilteredRows.slice((auditPage - 1) * AUDIT_PAGE_SIZE, auditPage * AUDIT_PAGE_SIZE);
    rows.innerHTML = pageRows.length ? pageRows.map(item => {
        const changes = [];
        const oldData = item.old_data || {}, newData = item.new_data || {};
        [...new Set([...Object.keys(oldData), ...Object.keys(newData)])].slice(0, 5).forEach(key => {
            if (JSON.stringify(oldData[key]) !== JSON.stringify(newData[key])) changes.push(`${key.replace(/_/g," ")}: ${oldData[key] === undefined ? "—" : String(oldData[key])} → ${newData[key] === undefined ? "—" : String(newData[key])}`);
        });
        const actor = item.actor_name || "Administrator name not recorded";
        return `<article class="audit-entry"><div class="audit-entry-main"><span class="audit-entry-type">${auditSafeText(item.entity_table.replaceAll("_", " "))}</span><strong>${auditSafeText(auditActionLabel(item))}</strong><p>${auditSafeText(item.record_label || "Record")}</p>${changes.length ? `<small class="audit-change-summary">${auditSafeText(changes.join(" · "))}</small>` : ""}</div><div class="audit-entry-meta"><span><i class="fa-regular fa-user"></i> ${auditSafeText(actor)}</span><time><i class="fa-regular fa-clock"></i> ${auditSafeText(formatDateTime(item.created_at))}</time></div></article>`;
    }).join("") : '<div class="audit-empty">No matching audit activity yet.</div>';
    let pager = $("auditPager"); if (!pager) { pager = document.createElement("div"); pager.id = "auditPager"; pager.className = "audit-pagination"; rows.after(pager); }
    pager.innerHTML = `<span>Showing ${auditFilteredRows.length ? (auditPage-1)*AUDIT_PAGE_SIZE+1 : 0}–${Math.min(auditPage*AUDIT_PAGE_SIZE,auditFilteredRows.length)} of ${auditFilteredRows.length}</span><div><button type="button" data-audit-page="prev" ${auditPage<=1?"disabled":""}>Previous</button><strong>Page ${auditPage} of ${totalPages}</strong><button type="button" data-audit-page="next" ${auditPage>=totalPages?"disabled":""}>Next</button></div>`;
    pager.querySelectorAll("[data-audit-page]").forEach(button => button.addEventListener("click", () => { auditPage += button.dataset.auditPage === "next" ? 1 : -1; loadAuditLog(false); }));
}

async function loadTeamMembers() {
    const target = $("teamMembersList"); if (!target) return;
    target.innerHTML = '<p class="empty-state">Loading team members…</p>';
    const { data, error } = await supabaseClient.from("nexus_team_members").select("id,email,display_name,role,permissions,is_active,invited_at,accepted_at").order("invited_at", { ascending: false });
    if (error) { target.innerHTML = `<p class="empty-state">${auditSafeText(error.message)}. Apply migration 202612300003 first.</p>`; return; }
    const permissionLabels = { enquiries: "Client Enquiries & Conversations", clients: "Clients", orders: "Orders & Payments", tasks: "Tasks & Follow-ups", insights: "Service Insights" };
    const now = Date.now();
    const expiredPending = (data || []).filter(m => !m.accepted_at && m.is_active && now - new Date(m.invited_at).getTime() > 24*60*60*1000);
    if (expiredPending.length) await supabaseClient.from("nexus_team_members").update({is_active:false}).in("id", expiredPending.map(m=>m.id));
    target.innerHTML = data?.length ? data.map(member => {
      const invitationExpired = !member.accepted_at && now - new Date(member.invited_at).getTime() > 24*60*60*1000;
      const permissions = member.permissions || {};
      const accessSummary = member.role === "administrator" ? "Administrator · Full dashboard access" : Object.entries(permissionLabels).filter(([key]) => permissions[key]).map(([,label]) => label).join(" · ") || "No sections assigned";
      return `<article class="team-member-card" data-team-card="${member.id}">
        <div class="team-member-row"><div class="team-member-avatar">${auditSafeText((member.display_name || member.email).slice(0,1).toUpperCase())}</div><div class="team-member-details"><strong>${auditSafeText(member.display_name || (member.accepted_at ? "Name not provided" : "Invitation pending"))}</strong><small>${auditSafeText(member.email)}</small><small>${auditSafeText(accessSummary)}</small><small>${member.accepted_at ? "Registered · invitation accepted" : invitationExpired ? "Invitation expired · resend required" : "Invitation pending · expires after 24 hours"}</small></div><span class="team-member-status ${member.is_active && !invitationExpired ? "is-active" : "is-disabled"}">${member.accepted_at ? (member.is_active ? "Active" : "Disabled") : invitationExpired ? "Expired" : "Pending"}</span><div class="team-member-actions"><button type="button" class="secondary-button" data-team-edit="${member.id}">Manage access</button><button type="button" class="secondary-button team-toggle-button" data-team-id="${member.id}" data-active="${member.is_active && !invitationExpired}">${member.is_active && !invitationExpired ? "Disable" : "Restore"}</button></div></div>
        <div class="team-access-editor" id="teamAccess-${member.id}" hidden>
          <div class="team-access-editor-heading"><strong>Access permissions</strong><small>Choose exactly which dashboard areas this person can access.</small></div>
          <label class="team-role-label">Access type<select data-team-role="${member.id}"><option value="restricted" ${member.role === "restricted" ? "selected" : ""}>Restricted team member</option><option value="administrator" ${member.role === "administrator" ? "selected" : ""}>Administrator · Full access</option></select></label>
          <div class="team-access-options" data-team-permissions="${member.id}">${Object.entries(permissionLabels).map(([key,label]) => `<label><input type="checkbox" value="${key}" ${permissions[key] ? "checked" : ""} ${member.role === "administrator" ? "disabled" : ""}> ${label}</label>`).join("")}</div>
          <div class="team-access-footer"><span class="team-access-feedback" role="status"></span><button type="button" class="primary-button" data-team-save="${member.id}">Save access changes</button></div>
        </div>
      </article>`;
    }).join("") : '<p class="empty-state">No team members have been invited yet.</p>';

    target.querySelectorAll("[data-team-edit]").forEach(button => button.addEventListener("click", () => {
      const editor = $("teamAccess-" + button.dataset.teamEdit);
      editor.hidden = !editor.hidden;
      button.textContent = editor.hidden ? "Manage access" : "Close editor";
    }));
    target.querySelectorAll("[data-team-role]").forEach(select => select.addEventListener("change", () => {
      const options = target.querySelector(`[data-team-permissions="${select.dataset.teamRole}"]`);
      const full = select.value === "administrator";
      options.querySelectorAll("input").forEach(input => { input.disabled = full; if (full) input.checked = true; });
    }));
    target.querySelectorAll("[data-team-save]").forEach(button => button.addEventListener("click", async () => {
      const id = button.dataset.teamSave, editor = $("teamAccess-" + id), role = editor.querySelector(`[data-team-role="${id}"]`).value;
      const options = editor.querySelector(`[data-team-permissions="${id}"]`);
      const permissions = role === "administrator" ? { enquiries: true, clients: true, orders: true, tasks: true, insights: true } : Object.fromEntries([...options.querySelectorAll("input")].map(input => [input.value, input.checked]));
      if (role === "restricted" && !Object.values(permissions).some(Boolean)) { editor.querySelector(".team-access-feedback").textContent = "Select at least one permission before saving."; return; }
      button.disabled = true; button.textContent = "Saving…";
      const { error: saveError } = await supabaseClient.from("nexus_team_members").update({ role, permissions, updated_at: new Date().toISOString() }).eq("id", id);
      button.disabled = false; button.textContent = "Save access changes";
      if (saveError) { editor.querySelector(".team-access-feedback").textContent = saveError.message || "Unable to update access."; return; }
      await loadTeamMembers();
    }));
    target.querySelectorAll("[data-team-id]").forEach(button => button.addEventListener("click", async () => {
      const active = button.dataset.active === "true"; if (!confirm(`${active ? "Disable access for" : "Restore access for"} this team member?`)) return;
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


// Branded scholarship decision pop-out (shared for approval and rejection).
function ensureScholarshipDecisionModal() {
    let overlay = document.getElementById("scholarshipDecisionModal");
    if (overlay) return overlay;
    overlay = document.createElement("div");
    overlay.id = "scholarshipDecisionModal";
    overlay.className = "scholarship-decision-overlay";
    overlay.hidden = true;
    overlay.innerHTML = `
      <section class="scholarship-decision-dialog" role="dialog" aria-modal="true" aria-labelledby="scholarshipDecisionTitle">
        <button type="button" class="scholarship-decision-close" data-scholarship-modal-close aria-label="Close">&times;</button>
        <div class="scholarship-decision-mark" id="scholarshipDecisionMark"><i class="fa-solid fa-graduation-cap"></i></div>
        <span class="scholarship-decision-eyebrow">ATUSERI'S NEXUS · SCHOLARSHIP REVIEW</span>
        <h2 id="scholarshipDecisionTitle">Review scholarship</h2>
        <p class="scholarship-decision-subtitle" id="scholarshipDecisionSubtitle">Add a note for the learner before confirming your decision.</p>
        <div class="scholarship-decision-learner" id="scholarshipDecisionLearner"></div>
        <label for="scholarshipDecisionNotes" id="scholarshipDecisionLabel">Approval note</label>
        <textarea id="scholarshipDecisionNotes" rows="5" maxlength="1500" placeholder="Write a clear, thoughtful message for the learner…"></textarea>
        <p class="scholarship-decision-footnote" id="scholarshipDecisionFootnote">This note will be saved with the scholarship decision.</p>
        <p class="scholarship-decision-error" id="scholarshipDecisionError" role="alert" hidden></p>
        <div class="scholarship-decision-actions">
          <button type="button" class="secondary-button" data-scholarship-modal-close>Cancel</button>
          <button type="button" class="primary-button" id="confirmScholarshipDecision">Confirm decision</button>
        </div>
      </section>`;
    document.body.appendChild(overlay);
    overlay.querySelectorAll("[data-scholarship-modal-close]").forEach(button => button.addEventListener("click", () => closeScholarshipDecisionModal()));
    overlay.addEventListener("click", event => { if (event.target === overlay) closeScholarshipDecisionModal(); });
    document.addEventListener("keydown", event => { if (event.key === "Escape" && !overlay.hidden) closeScholarshipDecisionModal(); });
    return overlay;
}

function showScholarshipDecisionToast(message, type = "success") {
    let toast = document.getElementById("scholarshipDecisionToast");
    if (!toast) {
        toast = document.createElement("div");
        toast.id = "scholarshipDecisionToast";
        toast.className = "scholarship-decision-toast";
        toast.setAttribute("role", "status");
        toast.setAttribute("aria-live", "polite");
        document.body.appendChild(toast);
    }
    toast.className = `scholarship-decision-toast ${type === "warning" ? "is-warning" : "is-success"}`;
    toast.innerHTML = `<span class="scholarship-toast-icon">${type === "warning" ? '<i class="fa-solid fa-circle-exclamation"></i>' : '<i class="fa-solid fa-circle-check"></i>'}</span><span>${auditSafeText(message)}</span><button type="button" aria-label="Dismiss notification">&times;</button>`;
    toast.querySelector("button").onclick = () => toast.classList.remove("is-visible");
    requestAnimationFrame(() => toast.classList.add("is-visible"));
    window.clearTimeout(toast._dismissTimer);
    toast._dismissTimer = window.setTimeout(() => toast.classList.remove("is-visible"), 5200);
}

function closeScholarshipDecisionModal() {
    const overlay = document.getElementById("scholarshipDecisionModal");
    if (overlay) overlay.hidden = true;
    document.body.classList.remove("scholarship-modal-open");
}

function openScholarshipDecisionModal({ decision, learner, programme, requestId, retryActivation = false, trigger }) {
    const overlay = ensureScholarshipDecisionModal();
    const rejected = decision === "Rejected";
    const title = document.getElementById("scholarshipDecisionTitle");
    const subtitle = document.getElementById("scholarshipDecisionSubtitle");
    const label = document.getElementById("scholarshipDecisionLabel");
    const notes = document.getElementById("scholarshipDecisionNotes");
    const confirmButton = document.getElementById("confirmScholarshipDecision");
    document.getElementById("scholarshipDecisionMark").className = `scholarship-decision-mark ${rejected ? "is-rejection" : "is-approval"}`;
    document.getElementById("scholarshipDecisionMark").innerHTML = rejected ? '<i class="fa-solid fa-message"></i>' : '<i class="fa-solid fa-award"></i>';
    title.textContent = retryActivation ? "Complete learner activation" : rejected ? "Reason for rejection" : "Approve scholarship";
    subtitle.textContent = retryActivation ? "Retry the learner's portal invitation and profile activation." : rejected ? "Write a considerate message explaining why this scholarship request cannot be approved." : "Add an optional note to accompany your approval.";
    document.getElementById("scholarshipDecisionLearner").textContent = `${learner || "Learner"}${programme ? " · " + programme : ""}`;
    label.textContent = rejected ? "Reason for rejection" : "Approval note (optional)";
    notes.placeholder = rejected ? "Enter the reason for rejecting this scholarship request…" : "Add a welcome message or any useful approval instructions…";
    notes.value = "";
    notes.required = rejected;
    document.getElementById("scholarshipDecisionFootnote").textContent = rejected ? "The learner-facing reason will be saved with this decision." : "Your note will be saved with the approval record.";
    const errorBox = document.getElementById("scholarshipDecisionError");
    errorBox.hidden = true; errorBox.textContent = "";
    confirmButton.textContent = retryActivation ? "Retry activation" : rejected ? "Confirm rejection" : "Confirm approval";
    confirmButton.className = rejected ? "danger-button" : "primary-button";
    overlay.hidden = false;
    document.body.classList.add("scholarship-modal-open");
    window.setTimeout(() => notes.focus(), 60);
    confirmButton.onclick = async () => {
        const note = notes.value.trim();
        if (rejected && !note) { errorBox.textContent = "Please enter the reason for rejection."; errorBox.hidden = false; notes.focus(); return; }
        confirmButton.disabled = true; confirmButton.textContent = "Saving decision…";
        if (trigger) trigger.disabled = true;
        const { data, error } = await supabaseClient.functions.invoke("review-scholarship-request", { body: { request_id: requestId, decision, notes: note || null } });
        if (error || !data?.success) {
            errorBox.textContent = data?.error || error?.message || "The decision could not be saved.";
            errorBox.hidden = false; confirmButton.disabled = false;
            confirmButton.textContent = retryActivation ? "Retry activation" : rejected ? "Confirm rejection" : "Confirm approval";
            if (trigger) trigger.disabled = false;
            return;
        }
        closeScholarshipDecisionModal();
        if (data.account_activation === "pending") showScholarshipDecisionToast(data.warning || "Decision saved, but learner account activation is still pending.", "warning");
        else showScholarshipDecisionToast(decision === "Approved" ? "Scholarship approved successfully." : "Scholarship rejection saved successfully.", "success");
        await loadScholarshipWorkspace();
        await loadOrders();
    };
}

// SCHOLARSHIP AND TRAINING MANAGEMENT (primary administrator)
async function loadScholarshipWorkspace() {
    if (!window.__nexusPrimaryAdmin) return;
    const requestBox = $("scholarshipRequestsList"), codeFeedback = $("scholarshipCodeFeedback");
    if (requestBox) requestBox.innerHTML = '<p class="empty-state">Loading scholarship requests…</p>';
    const [programmesResult, codesResult, requestsResult] = await Promise.all([
        supabaseClient.from("training_programmes").select("programme_key,title,description,duration,price,is_active").order("title"),
        supabaseClient.from("scholarship_codes").select("id,code,learner_email,programme_key,expires_at,is_active,used_at,redeemed_email,created_at").order("created_at", { ascending: false }).limit(100),
        supabaseClient.from("scholarship_requests").select("id,learner_user_id,learner_email,programme_key,status,decision_notes,created_at,order:client_orders(order_number,original_total,client_profile_id)").order("created_at", { ascending: false }).limit(100)
    ]);
    const programmeBox = $("trainingProgrammesList"), programmeSelect = $("scholarshipProgramme");
    const fallbackProgrammes = [
        { programme_key: "training-cx", title: "Customer Experience Management", duration: "To be confirmed", price: 150000, is_active: true },
        { programme_key: "training-email", title: "Email Management & Marketing", duration: "To be confirmed", price: 150000, is_active: true },
        { programme_key: "training-calendar", title: "Calendar & Appointment Management", duration: "To be confirmed", price: 150000, is_active: true },
        { programme_key: "training-admin", title: "Virtual Administrative Support", duration: "To be confirmed", price: 150000, is_active: true },
        { programme_key: "training-operations", title: "Business Data & Operations", duration: "To be confirmed", price: 150000, is_active: true },
        { programme_key: "training-professional", title: "Professional Administrative Skills", duration: "To be confirmed", price: 150000, is_active: true }
    ];
    const databaseProgrammes = programmesResult.data || [];
    const programmes = databaseProgrammes.length ? databaseProgrammes : fallbackProgrammes;
    const programmeOptions = programmes.filter(p => p.is_active).map(p => `<option value="${auditSafeText(p.programme_key)}">${auditSafeText(p.title)}</option>`).join("");
    if (programmeSelect) programmeSelect.innerHTML = programmeOptions;
    if (codesResult.error) {
        if (requestBox) requestBox.innerHTML = `<p class="empty-state">${auditSafeText(codesResult.error.message)}</p>`;
    } else {
        const codes = codesResult.data || [];
        const codesPanel = $("scholarshipCodesList");
        if (codesPanel) codesPanel.innerHTML = codes.length ? codes.map(c => {
            const expired = !c.used_at && c.expires_at && new Date(c.expires_at).getTime() <= Date.now();
            const state = c.used_at ? `Redeemed by ${auditSafeText(c.redeemed_email || "learner")}` : !c.is_active ? "Reclaimed by administrator" : expired ? "Expired · ready to reclaim" : "Unused · redemption open for 5 days";
            return `<div class="scholarship-record"><div class="scholarship-record-main"><strong class="scholarship-code-value">${auditSafeText(c.code)}</strong><small>${auditSafeText(c.learner_email)} · ${auditSafeText(c.programme_key)} · ${state}${c.expires_at ? ` · ${expired ? "Expired" : "Expires"} ${auditSafeText(formatDateTime(c.expires_at))}` : ""}</small></div><div class="scholarship-record-actions">${!c.used_at && c.is_active && expired ? `<button class="danger-button" type="button" data-reclaim-scholarship="${auditSafeText(c.id)}">Reclaim scholarship</button>` : !c.used_at && c.is_active ? `<span class="scholarship-expiry-hint">Available for 5 days</span>` : ""}<button class="secondary-button" type="button" data-copy-scholarship="${auditSafeText(c.code)}">Copy code</button></div></div>`;
        }).join("") : '<p class="empty-state">No scholarship codes issued yet.</p>';
        codesPanel?.querySelectorAll("[data-copy-scholarship]").forEach(button => button.addEventListener("click", async () => { try { await navigator.clipboard.writeText(button.dataset.copyScholarship); button.textContent = "Copied"; } catch { alert(button.dataset.copyScholarship); } }));
        codesPanel?.querySelectorAll("[data-reclaim-scholarship]").forEach(button => button.addEventListener("click", async () => {
            if (!confirm("Reclaim this expired, unused scholarship? The code will be permanently disabled and can no longer be redeemed.")) return;
            button.disabled = true; button.textContent = "Reclaiming…";
            const { error } = await supabaseClient.from("scholarship_codes").update({ is_active: false }).eq("id", button.dataset.reclaimScholarship).eq("is_active", true).is("used_at", null);
            if (error) { alert("The scholarship could not be reclaimed: " + error.message); button.disabled = false; button.textContent = "Reclaim scholarship"; return; }
            await loadScholarshipWorkspace();
        }));
    }
    if (requestsResult.error) {
        if (requestBox) requestBox.innerHTML = `<p class="empty-state">${auditSafeText(requestsResult.error.message)}</p>`;
        return;
    }
    const requests = requestsResult.data || [];
    const pending = requests.filter(r => r.status === "Pending Review").length;
    if ($("pendingScholarshipCount")) $("pendingScholarshipCount").textContent = `${pending} pending`;
    if (!requests.length) { requestBox.innerHTML = '<p class="empty-state">No scholarship requests have been submitted yet.</p>'; return; }
    requestBox.innerHTML = requests.map(r => `<article class="scholarship-record"><div class="scholarship-record-main"><strong>${auditSafeText(r.learner_email)}</strong><small>${auditSafeText(r.order?.order_number || "Training request")} · ${auditSafeText(r.programme_key)} · ${auditSafeText(formatDateTime(r.created_at))}</small><span class="scholarship-status ${r.status === "Approved" ? "approved" : r.status === "Rejected" || r.status === "Revoked" ? "rejected" : "pending"}">${auditSafeText(r.status)}</span>${r.decision_notes ? `<small>${auditSafeText(r.decision_notes)}</small>` : ""}</div><div class="scholarship-record-actions">${r.status === "Pending Review" ? `<button type="button" class="primary-button" data-scholarship-decision="Approved" data-scholarship-id="${r.id}">Approve</button><button type="button" class="danger-button" data-scholarship-decision="Rejected" data-scholarship-id="${r.id}">Reject</button>` : r.status === "Approved" ? `${(!r.learner_user_id || !r.order?.client_profile_id) ? `<button type="button" class="secondary-button" data-scholarship-decision="Approved" data-scholarship-id="${r.id}">Retry portal activation</button>` : ""}<button type="button" class="danger-button" data-revoke-scholarship="${r.id}">Revoke scholarship</button>` : ""}</div></article>`).join("");
    requestBox.querySelectorAll("[data-scholarship-decision]").forEach(button => button.addEventListener("click", () => {
        const decision = button.dataset.scholarshipDecision;
        const retryActivation = button.textContent.toLowerCase().includes("retry");
        const record = button.closest(".scholarship-record");
        const learner = record?.querySelector(".scholarship-record-main > strong")?.textContent?.trim() || "Learner";
        const programme = record?.querySelector(".scholarship-record-main > small")?.textContent?.split(" · ")[1] || "";
        openScholarshipDecisionModal({ decision, learner, programme, requestId: button.dataset.scholarshipId, retryActivation, trigger: button });
    }));
    requestBox.querySelectorAll("[data-revoke-scholarship]").forEach(button => button.addEventListener("click", async () => {
        const record = button.closest(".scholarship-record");
        const learner = record?.querySelector(".scholarship-record-main > strong")?.textContent?.trim() || "this learner";
        const reason = prompt(`Revoke scholarship access for ${learner}. Enter the reason for the audit record:`);
        if (reason === null) return;
        if (!reason.trim()) { alert("A reason is required to revoke scholarship access."); return; }
        if (!confirm(`Revoke scholarship training access for ${learner}? This will cancel the linked training enrolment and retain an audit record.`)) return;
        button.disabled = true; button.textContent = "Revoking…";
        const { data, error } = await supabaseClient.rpc("admin_revoke_scholarship", { p_request_id: button.dataset.revokeScholarship, p_reason: reason.trim() });
        if (error || !data?.success) { alert(error?.message || data?.error || "Unable to revoke scholarship."); button.disabled = false; button.textContent = "Revoke scholarship"; return; }
        await loadScholarshipWorkspace();
    }));
    const enrolmentBox = $("trainingEnrolmentsList");
    if (enrolmentBox) {
        const { data: enrolments, error: enrolmentError } = await supabaseClient.from("training_enrolments").select("id,learner_email,programme_key,status,progress_percent").order("created_at", { ascending: false }).limit(200);
        const learnerSelect = $("trainingResourceLearner");
        if (learnerSelect) learnerSelect.innerHTML = '<option value="">Select an enrolled learner</option>' + (enrolments || []).map(e => `<option value="${auditSafeText(e.id)}" data-programme="${auditSafeText(e.programme_key)}">${auditSafeText(e.learner_email)} · ${auditSafeText(e.programme_key)}</option>`).join("");
        if (enrolmentError) enrolmentBox.innerHTML = `<p class="empty-state">${auditSafeText(enrolmentError.message)}</p>`;
        else if (!enrolments?.length) enrolmentBox.innerHTML = '<p class="empty-state">Approved training enrolments will appear here.</p>';
        else {
            enrolmentBox.innerHTML = enrolments.map(e => `<div class="training-enrolment-row" data-enrolment-row="${e.id}"><div><strong>${auditSafeText(e.learner_email)}</strong><small>${auditSafeText(e.programme_key)} · Individual training</small></div><select data-enrolment-status aria-label="Training status"><option ${e.status === "Awaiting Onboarding" ? "selected" : ""}>Awaiting Onboarding</option><option ${e.status === "Scheduled" ? "selected" : ""}>Scheduled</option><option ${e.status === "Active" ? "selected" : ""}>Active</option><option ${e.status === "On Hold" ? "selected" : ""}>On Hold</option><option ${e.status === "Completed" ? "selected" : ""}>Completed</option><option ${e.status === "Cancelled" ? "selected" : ""}>Cancelled</option></select><input data-enrolment-progress type="number" min="0" max="100" value="${Number(e.progress_percent)||0}" aria-label="Learning progress percent"><button type="button" class="secondary-button" data-save-enrolment="${e.id}">Save</button></div>`).join("");
            enrolmentBox.querySelectorAll("[data-save-enrolment]").forEach(button => button.addEventListener("click", async () => {
                const row = button.closest("[data-enrolment-row]"), status = row.querySelector("[data-enrolment-status]").value, progress = Number(row.querySelector("[data-enrolment-progress]").value);
                if (!Number.isInteger(progress) || progress < 0 || progress > 100) { alert("Progress must be between 0 and 100."); return; }
                button.disabled = true;
                const { error } = await supabaseClient.from("training_enrolments").update({ enrolment_type: "individual", cohort_id: null, status, progress_percent: progress, completed_at: status === "Completed" ? new Date().toISOString() : null, updated_at: new Date().toISOString() }).eq("id", button.dataset.saveEnrolment);
                button.disabled = false;
                if (error) alert(error.message); else { button.textContent = "Saved"; }
            }));
        }
    }
    await loadTrainingSessions();
}


async function loadTrainingSessions() {
    const box = $("trainingSessionsList");
    if (!box) return;
    const { data, error } = await supabaseClient.from("training_sessions").select("id,session_title,programme_key,delivery_mode,starts_at,duration_minutes,zoom_url,learner_email:training_enrolments(learner_email)").order("starts_at", { ascending: true }).limit(250);
    if (error) { box.innerHTML = `<p class="empty-state">${auditSafeText(error.message)}</p>`; return; }
    if (!data?.length) { box.innerHTML = '<p class="empty-state">No published sessions yet.</p>'; return; }
    box.innerHTML = data.map(s => {
        const local = s.starts_at ? new Date(new Date(s.starts_at).getTime() + 60*60000).toISOString().slice(0,16) : "";
        const learner = Array.isArray(s.learner_email) ? s.learner_email[0]?.learner_email : s.learner_email?.learner_email;
        return `<div class="training-session-row" data-session-row="${auditSafeText(s.id)}"><div><strong>${auditSafeText(s.session_title)}</strong><small>${auditSafeText(learner || "Learner")} · ${auditSafeText(s.programme_key)} · ${auditSafeText(s.delivery_mode)}</small></div><label>New date/time (WAT)<input type="datetime-local" data-session-time value="${auditSafeText(local)}"></label><label>Zoom link<input type="url" data-session-zoom value="${auditSafeText(s.zoom_url || "")}" placeholder="https://zoom.us/…"></label><button type="button" class="secondary-button" data-reschedule-session="${auditSafeText(s.id)}">Save changes</button></div>`;
    }).join("");
    box.querySelectorAll("[data-reschedule-session]").forEach(button => button.addEventListener("click", async () => {
        const row = button.closest("[data-session-row]"), value = row.querySelector("[data-session-time]").value;
        if (!value) { alert("Choose a new date and time."); return; }
        button.disabled = true; button.textContent = "Saving…";
        const zoomUrl = row.querySelector("[data-session-zoom]").value.trim();
        if (zoomUrl) { try { if (new URL(zoomUrl).protocol !== "https:") throw new Error(); } catch { alert("Enter a valid HTTPS Zoom link."); button.disabled = false; button.textContent = "Save changes"; return; } }
        const { error: updateError } = await supabaseClient.from("training_sessions").update({ starts_at: new Date(`${value}:00+01:00`).toISOString(), zoom_url: zoomUrl || null }).eq("id", button.dataset.rescheduleSession);
        if (updateError) { alert(updateError.message); button.disabled = false; button.textContent = "Save changes"; return; }
        button.textContent = "Saved";
    }));
}

async function saveTrainingResource(event) {
    event.preventDefault();
    const feedback = $("trainingResourceFeedback"), form = event.currentTarget, button = event.submitter || form.querySelector("button[type=submit]");
    const title = $("trainingResourceTitle").value.trim(), mode = $("trainingResourceMode").value, url = $("trainingResourceUrl").value.trim(), date = $("trainingResourceDate").value;
    const learnerId = $("trainingResourceLearner")?.value || "";
    let parsedUrl; try { parsedUrl = new URL(url); } catch { parsedUrl = null; }
    if (!learnerId || !title || !url || !parsedUrl || parsedUrl.protocol !== "https:") { feedback.textContent = "Select an enrolled learner and enter a title and valid HTTPS URL."; return; }
    if (mode === "live_zoom" && !date) { feedback.textContent = "Choose the live session date and start time before publishing."; return; }
    button.disabled = true; feedback.textContent = "Publishing…";
    try {
        const { data: enrolment, error: enrolmentError } = await supabaseClient.from("training_enrolments").select("id,programme_key,status").eq("id", learnerId).single();
        if (enrolmentError) throw enrolmentError;
        if (!enrolment || ["Cancelled","Completed"].includes(enrolment.status)) throw new Error("This learner's training enrolment is not available for publishing.");
        const row = { programme_key: enrolment.programme_key, enrolment_id: enrolment.id, cohort_id: null, session_title: title, delivery_mode: mode, zoom_url: mode === "live_zoom" ? url : null, recording_url: mode === "recorded" ? url : null, starts_at: date ? new Date(`${date}:00+01:00`).toISOString() : null, duration_minutes: Number($("trainingResourceDuration")?.value || 60) };
        const { error } = await supabaseClient.from("training_sessions").insert(row);
        if (error) throw error;
        if (mode === "recorded") {
            const { error: lessonError } = await supabaseClient.from("training_lessons").insert({ programme_key: enrolment.programme_key, title, content_url: url, is_published: true });
            if (lessonError) throw new Error("Session saved, but lesson publishing failed: " + lessonError.message);
        }
        feedback.textContent = "Training resource published. You can now select the next learner.";
        form.reset();
        const learnerSelect = $("trainingResourceLearner"); if (learnerSelect) learnerSelect.value = "";
    } catch (error) { feedback.textContent = error.message || "Unable to publish training resource."; }
    finally { button.disabled = false; }
}

function nexusWATIso(dateString, timeString) {
    return new Date(`${dateString}T${timeString}:00+01:00`).toISOString();
}

async function loadTrainingHolidays() {
    const box = $("trainingHolidayList");
    if (!box) return;
    const { data, error } = await supabaseClient.from("nigerian_public_holidays").select("holiday_date,name").order("holiday_date");
    if (error) { box.textContent = "Holiday calendar unavailable. Apply the training scheduler database update."; return; }
    box.innerHTML = data?.length ? "Excluded dates: " + data.map(h => `${auditSafeText(h.name)} (${auditSafeText(h.holiday_date)})`).join(" · ") : "No declared holidays recorded yet.";
}

async function addTrainingHoliday() {
    const date = $("trainingHolidayDate")?.value, name = $("trainingHolidayName")?.value.trim();
    if (!date || !name) { $("trainingScheduleFeedback").textContent = "Enter a holiday date and name."; return; }
    const { error } = await supabaseClient.from("nigerian_public_holidays").upsert({ holiday_date: date, name, source: "Administrator declaration" }, { onConflict: "holiday_date" });
    if (error) { $("trainingScheduleFeedback").textContent = error.message; return; }
    $("trainingHolidayDate").value = ""; $("trainingHolidayName").value = "";
    $("trainingScheduleFeedback").textContent = "Holiday saved. Future timetable generation will exclude this date.";
    await loadTrainingHolidays();
}

async function generateTrainingSchedule() {
    const learnerId = $("trainingResourceLearner")?.value, monthValue = $("trainingScheduleMonth")?.value, feedback = $("trainingScheduleFeedback"), button = $("generateTrainingSchedule");
    if (!learnerId || !monthValue) { feedback.textContent = "Select an enrolled learner and month first."; return; }
    button.disabled = true; feedback.textContent = "Generating timetable…";
    try {
        const { data: enrolment, error: eErr } = await supabaseClient.from("training_enrolments").select("id,programme_key,status").eq("id", learnerId).single();
        if (eErr) throw eErr;
        if (!enrolment || ["Cancelled","Completed"].includes(enrolment.status)) throw new Error("This learner is not eligible for a new timetable.");
        const [year, month] = monthValue.split("-").map(Number), first = new Date(Date.UTC(year, month - 1, 1)), last = new Date(Date.UTC(year, month, 0));
        const { data: holidays, error: hErr } = await supabaseClient.from("nigerian_public_holidays").select("holiday_date,name").gte("holiday_date", `${monthValue}-01`).lte("holiday_date", `${monthValue}-${String(last.getUTCDate()).padStart(2,"0")}`);
        if (hErr) throw hErr;
        const holidaySet = new Set((holidays || []).map(h => h.holiday_date));
        const monthStartIso = new Date(Date.UTC(year, month - 1, 1)).toISOString();
        const monthEndIso = new Date(Date.UTC(year, month, 1)).toISOString();
        const { data: existingSessions, error: existingError } = await supabaseClient.from("training_sessions").select("starts_at").eq("enrolment_id", enrolment.id).gte("starts_at", monthStartIso).lt("starts_at", monthEndIso);
        if (existingError) throw existingError;
        const existingTimes = new Set((existingSessions || []).map(s => new Date(s.starts_at).getTime()));
        const schedule = [];
        for (let day = 1; day <= last.getUTCDate(); day++) {
            const date = new Date(Date.UTC(year, month - 1, day)), weekday = date.getUTCDay();
            const dayString = `${monthValue}-${String(day).padStart(2,"0")}`;
            if (holidaySet.has(dayString)) continue;
            if (weekday === 3) schedule.push({ dayString, title: "Live training session — Wednesday", time: "20:00" });
            if (weekday === 5) schedule.push({ dayString, title: "Live training session — Friday", time: "20:00" });
            if (weekday === 6) schedule.push({ dayString, title: "Live training session — Saturday", time: "11:00" });
        }
        if (!schedule.length) { feedback.textContent = "No sessions fall in this month after excluding declared holidays."; return; }
        const rows = schedule.map(s => ({ programme_key: enrolment.programme_key, enrolment_id: enrolment.id, cohort_id: null, session_title: s.title, delivery_mode: "live_zoom", starts_at: nexusWATIso(s.dayString, s.time), duration_minutes: 60 })).filter(s => !existingTimes.has(new Date(s.starts_at).getTime()));
        if (!rows.length) { feedback.textContent = "This learner already has sessions scheduled for that month; no duplicates were created."; return; }
        const { error: insertError } = await supabaseClient.from("training_sessions").insert(rows);
        if (insertError) throw insertError;
        await supabaseClient.from("training_enrolments").update({ status: "Scheduled", updated_at: new Date().toISOString() }).eq("id", enrolment.id);
        feedback.textContent = `${rows.length} sessions generated for ${monthValue}, excluding ${holidaySet.size} declared Nigerian public holiday(s). Add Zoom links to each session before sharing with learners.`;
    } catch (error) { feedback.textContent = error.message || "Unable to generate the timetable."; }
    finally { button.disabled = false; }
}

async function issueScholarshipCode(event) {
    event.preventDefault();
    if (!window.__nexusPrimaryAdmin) return;
    const feedback = $("scholarshipCodeFeedback"), button = $("issueScholarshipCode");
    const email = $("scholarshipLearnerEmail").value.trim().toLowerCase(), programmeKey = $("scholarshipProgramme").value;
    if (!email || !programmeKey) { feedback.textContent = "Enter the learner email and programme."; return; }
    const { data: authData } = await supabaseClient.auth.getUser();
    const userId = authData?.user?.id;
    if (!userId) { feedback.textContent = "Your administrator session has expired."; return; }
    const random = new Uint8Array(8); crypto.getRandomValues(random);
    const code = "NEXUS-" + Array.from(random, b => b.toString(16).padStart(2, "0")).join("").toUpperCase();
    button.disabled = true; feedback.textContent = "Generating code…";
    const { error } = await supabaseClient.from("scholarship_codes").insert({ code, learner_email: email, programme_key: programmeKey, expires_at: new Date(Date.now() + 5 * 24 * 60 * 60 * 1000).toISOString(), issued_by: userId });
    button.disabled = false;
    if (error) { feedback.textContent = error.message; return; }
    feedback.textContent = `Code created: ${code}. Copy it and send it directly to the assigned learner.`;
    $("scholarshipCodeForm").reset();
    await loadScholarshipWorkspace();
}

// NAVIGATION

function openSection(sectionId) {
    if (sectionId === "team" && !window.__nexusPrimaryAdmin) sectionId = "overview";
    if (["audit", "settings", "scholarships"].includes(sectionId) && !window.__nexusPrimaryAdmin) sectionId = "overview";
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
    if (sectionId === "scholarships" && window.__nexusPrimaryAdmin) loadScholarshipWorkspace();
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
    $("approveOrderButton")?.addEventListener("click", () => decideClientOrder("Approved"));
    $("requestOrderChangesButton")?.addEventListener("click", () => decideClientOrder("Changes Requested"));
    $("rejectOrderButton")?.addEventListener("click", () => decideClientOrder("Rejected"));
    $("generateApprovedPaymentLink")?.addEventListener("click", generateApprovedPaymentLink);
    $("copyApprovedPaymentLink")?.addEventListener("click", async () => { const value = $("approvedPaymentUrl")?.value; if (!value) return; try { await navigator.clipboard.writeText(value); $("copyApprovedPaymentLink").textContent = "Copied"; } catch { $("approvedPaymentUrl").select(); document.execCommand("copy"); $("copyApprovedPaymentLink").textContent = "Copied"; } });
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
        if (event.key === "Escape" && $("deleteAllEnquiriesConfirmModal") && !$("deleteAllEnquiriesConfirmModal").hidden) closeDeleteAllEnquiriesModal();
        else if (event.key === "Escape" && $("orderDeleteConfirmModal") && !$("orderDeleteConfirmModal").hidden) closeOrderDeleteModal();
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
        const deleteButton = event.target.closest("[data-delete-enquiry]");
        if (deleteButton) { event.preventDefault(); event.stopPropagation(); deleteEnquiry(deleteButton.dataset.deleteEnquiry); return; }
        const button = event.target.closest("[data-view-enquiry]");
        if (button) openEnquiryModal(button.dataset.viewEnquiry);
    });
    $("cancelDeleteEnquiryButton")?.addEventListener("click", closeDeleteEnquiryModal);
    $("closeDeleteEnquiryModal")?.addEventListener("click", closeDeleteEnquiryModal);
    $("confirmDeleteEnquiryButton")?.addEventListener("click", confirmDeleteEnquiry);
    $("deleteEnquiryConfirmModal")?.addEventListener("click", event => { if (event.target === $("deleteEnquiryConfirmModal")) closeDeleteEnquiryModal(); });
    $("deleteAllEnquiriesButton")?.addEventListener("click", deleteAllEnquiries);
    $("cancelDeleteAllEnquiriesButton")?.addEventListener("click", closeDeleteAllEnquiriesModal);
    $("closeDeleteAllEnquiriesModal")?.addEventListener("click", closeDeleteAllEnquiriesModal);
    $("confirmDeleteAllEnquiriesButton")?.addEventListener("click", confirmDeleteAllEnquiries);
    $("deleteAllEnquiriesConfirmModal")?.addEventListener("click", event => { if (event.target === $("deleteAllEnquiriesConfirmModal")) closeDeleteAllEnquiriesModal(); });

    $("clientsList").addEventListener("click", event => {
        const profileToggle = event.target.closest(".client-profile-toggle");
        if (profileToggle) { openClientProfileModal(profileToggle.dataset.clientProfile); return; }
        const button = event.target.closest("[data-view-enquiry]");

        if (button) {
            openEnquiryModal(button.dataset.viewEnquiry);
        }
    });

    // Enquiry modal and in-platform replies
    $("enquiryReplyForm")?.addEventListener("submit", sendEnquiryReply);
    $("replyToEnquiry")?.addEventListener("click", () => toggleEnquiryEmailComposer());
    $("closeEnquiryEmailComposer")?.addEventListener("click", () => toggleEnquiryEmailComposer(false));
    $("enquiryEmailForm")?.addEventListener("submit", sendEnquiryEmail);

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
    $("auditSearch")?.addEventListener("input", () => loadAuditLog(true));
    $("refreshTeamMembers")?.addEventListener("click", loadTeamMembers);
    $("refreshScholarshipWorkspace")?.addEventListener("click", loadScholarshipWorkspace);
    $("scholarshipCodeForm")?.addEventListener("submit", issueScholarshipCode);
    $("trainingResourceForm")?.addEventListener("submit", saveTrainingResource);
    $("generateTrainingSchedule")?.addEventListener("click", generateTrainingSchedule);
    $("addTrainingHoliday")?.addEventListener("click", addTrainingHoliday);
    loadTrainingHolidays();
    if ($("trainingScheduleMonth") && !$("trainingScheduleMonth").value) $("trainingScheduleMonth").value = new Date().toISOString().slice(0,7);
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


function initialiseLearningAdminModals() {
    const modal = $("learningAdminModal"), content = $("learningModalContent");
    if (!modal || !content || modal.dataset.ready === "true") return;
    const scholarshipWrap = document.createElement("div"); scholarshipWrap.id = "scholarshipModalWorkspace";
    const trainingWrap = document.createElement("div"); trainingWrap.id = "trainingModalWorkspace";
    [$("scholarshipAdminContent"), $("issuedScholarshipPanel")].forEach(node => { if (node) scholarshipWrap.appendChild(node); });
    if ($("trainingAdminContent")) trainingWrap.appendChild($("trainingAdminContent"));
    content.append(scholarshipWrap, trainingWrap);
    scholarshipWrap.hidden = true; trainingWrap.hidden = true;
    const title = $("learningModalTitle");
    const close = () => { modal.hidden = true; document.body.classList.remove("learning-modal-open"); };
    document.querySelectorAll("[data-learning-open]").forEach(button => button.addEventListener("click", () => {
        const training = button.dataset.learningOpen === "training";
        scholarshipWrap.hidden = training; trainingWrap.hidden = !training;
        if (title) title.textContent = training ? "Training management" : "Scholarship management";
        modal.hidden = false; document.body.classList.add("learning-modal-open");
    }));
    $("closeLearningAdminModal")?.addEventListener("click", close);
    modal.addEventListener("click", event => { if (event.target === modal) close(); });
    document.addEventListener("keydown", event => { if (event.key === "Escape" && !modal.hidden) close(); });
    modal.dataset.ready = "true";
}

async function startDashboard() {
    initialiseLearningAdminModals();
    initialiseDashboard();

    const authorised = await checkAdminAccess();

    if (!authorised) return;

    startAdminIdleTimeout();
    attachEventListeners();
    if ($("statusFilter")) $("statusFilter").value = "All";
    if ($("enquirySearch")) $("enquirySearch").value = "";
    $("messageNotificationButton")?.addEventListener("click", async event => {
        event.stopPropagation();
        const panel = $("messageNotificationPanel");
        const button = $("messageNotificationButton");
        const opening = panel.hidden;
        panel.hidden = !opening;
        button.setAttribute("aria-expanded", String(opening));
        if (opening) await loadAdminNotificationDropdown();
    });
    $("messageNotificationList")?.addEventListener("click", event => {
        const button = event.target.closest("[data-admin-notification]");
        if (!button) return;
        const enquiryId = button.dataset.adminNotification;
        $("messageNotificationPanel").hidden = true;
        $("messageNotificationButton").setAttribute("aria-expanded", "false");
        openSection("enquiries");
        openEnquiryModal(enquiryId);
    });
    document.addEventListener("click", event => {
        if (!event.target.closest(".message-notification-wrap")) {
            const panel = $("messageNotificationPanel");
            if (panel) panel.hidden = true;
            $("messageNotificationButton")?.setAttribute("aria-expanded", "false");
        }
    });
    await loadAdministratorProfile();
    applyWorkspacePermissions();

    const requestedSection = window.location.hash.replace("#", "");

    const allowedSections = [
        "overview",
        "enquiries",
        "orders",
        "scholarships",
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
