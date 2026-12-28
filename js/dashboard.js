const ADMIN_USER_ID = "989014d1-a958-4915-8652-d1637626e50a";
const ADMIN_NAME = "Riliwan";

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

// =====================================================
// DASHBOARD INITIALISATION
// =====================================================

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
// CLIENT ENQUIRIES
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

        if ($("enquiriesList")) {
            $("enquiriesList").innerHTML =
                '<p class="empty-state">Unable to load enquiries. Check your connection and refresh.</p>';
        }

        if ($("recentEnquiriesList")) {
            $("recentEnquiriesList").innerHTML =
                '<p class="empty-state">Unable to load recent enquiries.</p>';
        }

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

    if (!container) return;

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

            <button class="view-enquiry-button"
                data-view-enquiry="${escapeHTML(item.id)}">
                View
            </button>

        </div>
    `).join("");
}

function renderEnquiries() {
    const container = $("enquiriesList");

    if (!container) return;

    const search = $("enquirySearch").value.trim().toLowerCase();
    const status = $("statusFilter").value;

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

    $("resultCount").textContent =
        `${filtered.length} ${filtered.length === 1 ? "enquiry" : "enquiries"}`;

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

                    <span>
                        <i class="fa-solid fa-envelope"></i>
                        ${escapeHTML(item.email)}
                    </span>

                    <span>
                        <i class="fa-solid fa-phone"></i>
                        ${escapeHTML(item.phone)}
                    </span>

                    <span>
                        <i class="fa-solid fa-briefcase"></i>
                        ${escapeHTML(item.service_required)}
                    </span>

                </div>
            </div>

            <div class="enquiry-card-side">
                ${statusBadge(item.status)}

                <small>${formatDate(item.created_at)}</small>

                <button class="view-details-button"
                    data-view-enquiry="${escapeHTML(item.id)}">

                    View Details
                    <i class="fa-solid fa-arrow-right"></i>

                </button>
            </div>

        </article>
    `).join("");
}

function renderClients() {
    const container = $("clientsList");

    if (!container) return;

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
                <small>${escapeHTML(item.email)}</small>
                <br>
                <small>
                    ${escapeHTML(item.service_required)}
                    · ${formatDate(item.created_at)}
                </small>
            </div>

            <div class="client-active">
                Onboarded
            </div>

            <button class="view-details-button"
                data-view-enquiry="${escapeHTML(item.id)}">
                Profile
            </button>

        </article>
    `).join("");
}

// =====================================================
// ENQUIRY MODAL
// =====================================================

function openEnquiryModal(id) {
    const item = enquiries.find(enquiry => enquiry.id === id);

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
    $("modalStatus").value = item.status;
    $("modalStatusMessage").textContent = "";

    $("enquiryModal").hidden = false;

    document.body.classList.add("modal-open");

    $("closeEnquiryModal").focus();
}

function closeEnquiryModal() {
    $("enquiryModal").hidden = true;

    document.body.classList.remove("modal-open");

    selectedEnquiry = null;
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

        selectedEnquiry =
            enquiries.find(item => item.id === id) || null;

        if (selectedEnquiry) {
            $("modalStatus").value = selectedEnquiry.status;
        }

    } catch (error) {
        console.error(error);

        message.style.color = "#B54747";
        message.textContent =
            error.message || "Unable to update status.";

    } finally {
        button.disabled = false;
        button.textContent = "Save Changes";
    }
}

// =====================================================
// DASHBOARD INSIGHTS
// =====================================================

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
                legend: {
                    display: false
                }
            },

            scales: {
                y: {
                    beginAtZero: true,
                    ticks: {
                        precision: 0
                    }
                },

                x: {
                    grid: {
                        display: false
                    }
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
                backgroundColor: statuses.map(
                    status => statusColors[status]
                ),
                borderWidth: 0,
                hoverOffset: 5
            }]
        },

        options: {
            responsive: true,
            maintainAspectRatio: false,
            cutout: "70%",

            plugins: {
                legend: {
                    display: false
                }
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
                legend: {
                    display: false
                }
            },

            scales: {
                x: {
                    beginAtZero: true,
                    ticks: {
                        precision: 0
                    }
                },

                y: {
                    grid: {
                        display: false
                    }
                }
            }
        }
    });
}

function renderServiceBreakdown() {
    const counts = getServiceCounts();

    const entries = Object.entries(counts)
        .sort((a, b) => b[1] - a[1]);

    const max = Math.max(
        1,
        ...entries.map(entry => entry[1])
    );

    if (!entries.length) {
        $("serviceBreakdown").innerHTML =
            '<p class="empty-state">Service data will appear when enquiries are submitted.</p>';

        return;
    }

    $("serviceBreakdown").innerHTML = entries.map(
        ([service, count]) => `
            <div class="service-breakdown-row">

                <strong>${escapeHTML(service)}</strong>

                <div class="service-track">
                    <span style="width:${count / max * 100}%"></span>
                </div>

                <strong>${count}</strong>

            </div>
        `
    ).join("");
}

// =====================================================
// TASK MANAGEMENT
// =====================================================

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

        $("tasksList").innerHTML = `
            <p class="empty-state">
                Unable to load tasks. Check that the client_tasks
                table and access policy were created successfully.
            </p>
        `;
    }
}

function updateTaskSummary() {
    const pending = tasks.filter(
        task => task.status === "Pending"
    );

    const completed = tasks.filter(
        task => task.status === "Completed"
    );

    const today = localDateString();

    const overdue = pending.filter(
        task => task.due_date && task.due_date < today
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
                <i class="fa-regular fa-clipboard"></i>
                <h3>No ${activeTaskFilter.toLowerCase()} tasks</h3>
                <p>
                    There are no tasks in this category.
                    Create a task to keep track of your work.
                </p>
            </div>
        `;

        return;
    }

    const today = localDateString();

    container.innerHTML = filtered.map(task => {
        const overdue =
            task.status === "Pending" &&
            task.due_date &&
            task.due_date < today;

        const completed = task.status === "Completed";

        const priority = (task.priority || "Normal").toLowerCase();

        const linkedEnquiry = enquiries.find(
            item => String(item.id) === String(task.client_enquiry_id)
        );

        const clientName =
            task.client_name ||
            linkedEnquiry?.full_name ||
            "";

        return `
            <article class="
                task-card
                ${overdue ? "overdue" : ""}
                ${completed ? "completed-task" : ""}
            ">

                <div class="task-card-top">

                    <div class="task-card-title-area">

                        <button
                            type="button"
                            class="task-check ${completed ? "completed" : ""}"
                            data-toggle-task="${escapeHTML(task.id)}"
                            aria-label="${completed ? "Reopen task" : "Mark task complete"}"
                            title="${completed ? "Reopen task" : "Mark as completed"}">

                            ${completed
                                ? '<i class="fa-solid fa-check"></i>'
                                : ""
                            }

                        </button>

                        <div class="task-title-content">

                            <h3>${escapeHTML(task.title)}</h3>

                            <span class="task-status-label ${completed ? "completed" : overdue ? "overdue" : "pending"}">
                                ${completed
                                    ? "Completed"
                                    : overdue
                                        ? "Overdue"
                                        : "Pending"
                                }
                            </span>

                        </div>

                    </div>

                    <div class="task-card-actions">

                        <button
                            type="button"
                            class="task-action-button edit"
                            data-edit-task="${escapeHTML(task.id)}"
                            title="Edit task"
                            aria-label="Edit task">

                            <i class="fa-solid fa-pen"></i>

                        </button>

                        <button
                            type="button"
                            class="task-action-button delete"
                            data-delete-task="${escapeHTML(task.id)}"
                            title="Delete task"
                            aria-label="Delete task">

                            <i class="fa-solid fa-trash"></i>

                        </button>

                    </div>

                </div>

                <div class="task-card-description">
                    <p>
                        ${escapeHTML(
                            task.description ||
                            "No additional description provided."
                        )}
                    </p>
                </div>

                <div class="task-card-details">

                    ${clientName ? `
                        <div class="task-detail">
                            <i class="fa-solid fa-user"></i>
                            <span>${escapeHTML(clientName)}</span>
                        </div>
                    ` : ""}

                    ${linkedEnquiry ? `
                        <div class="task-detail">
                            <i class="fa-solid fa-link"></i>
                            <span>Linked enquiry</span>
                        </div>
                    ` : ""}

                    <div class="task-detail ${overdue ? "due-overdue" : ""}">
                        <i class="fa-regular fa-calendar"></i>
                        <span>
                            ${task.due_date
                                ? `Due ${formatDate(task.due_date)}`
                                : "No due date"
                            }
                        </span>
                    </div>

                    <span class="task-priority priority-${escapeHTML(priority)}">
                        <span class="priority-dot"></span>
                        ${escapeHTML(task.priority || "Normal")} Priority
                    </span>

                </div>

            </article>
        `;
    }).join("");
}

function renderUpcomingTasks() {
    const container = $("upcomingTasksPreview");

    if (!container) return;

    const pending = tasks
        .filter(task => task.status === "Pending")
        .sort((a, b) => {
            if (!a.due_date) return 1;
            if (!b.due_date) return -1;

            return a.due_date.localeCompare(b.due_date);
        })
        .slice(0, 4);

    if (!pending.length) {
        container.innerHTML =
            '<p class="empty-state">No pending tasks. You are all caught up.</p>';

        return;
    }

    container.innerHTML = pending.map(task => `
        <div class="task-preview-row">

            <div>
                <strong>${escapeHTML(task.title)}</strong>

                <small>
                    ${task.due_date
                        ? `Due ${formatDate(task.due_date)}`
                        : "No due date"
                    }
                </small>
            </div>

            <span class="task-priority priority-${escapeHTML((task.priority || "Normal").toLowerCase())}">
                ${escapeHTML(task.priority || "Normal")}
            </span>

        </div>
    `).join("");
}

function populateTaskEnquiryOptions() {
    const select = $("taskEnquiry");

    if (!select) return;

    const current = select.value;

    select.innerHTML =
        '<option value="">No linked enquiry</option>' +

        enquiries.map(item => `
            <option value="${escapeHTML(item.id)}">
                ${escapeHTML(item.full_name)}
                — ${escapeHTML(item.business_name)}
            </option>
        `).join("");

    select.value = current;
}

function openTaskModal(task = null) {
    $("taskForm").reset();

    $("taskFormMessage").textContent = "";

    $("taskId").value = task?.id || "";

    $("taskModalTitle").textContent = task
        ? "Edit Task"
        : "Create a Task";

    $("saveTaskButton").textContent = task
        ? "Save Changes"
        : "Save Task";

    if (task) {
        $("taskTitle").value = task.title || "";
        $("taskDescription").value = task.description || "";
        $("taskClient").value = task.client_name || "";
        $("taskDueDate").value = task.due_date || "";
        $("taskPriority").value = task.priority || "Normal";
        $("taskEnquiry").value = task.client_enquiry_id || "";
    }

    $("taskModal").hidden = false;

    $("taskTitle").focus();
}

function closeTaskModal() {
    $("taskModal").hidden = true;
}

async function saveTask(event) {
    event.preventDefault();

    const id = $("taskId").value;

    const linkedEnquiryId =
        $("taskEnquiry").value || null;

    const linkedEnquiry = enquiries.find(
        item => item.id === linkedEnquiryId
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
        console.error(error);

        message.style.color = "#B54747";

        message.textContent =
            error.message || "Unable to save task.";

    } finally {
        button.disabled = false;

        button.textContent = id
            ? "Save Changes"
            : "Save Task";
    }
}

async function toggleTask(id) {
    const task = tasks.find(item => item.id === id);

    if (!task) return;

    const newStatus =
        task.status === "Completed"
            ? "Pending"
            : "Completed";

    const update = {
        status: newStatus,

        completed_at:
            newStatus === "Completed"
                ? new Date().toISOString()
                : null
    };

    const { error } = await supabaseClient
        .from("client_tasks")
        .update(update)
        .eq("id", id);

    if (error) {
        alert(error.message);
        return;
    }

    await loadTasks();
}

async function deleteTask(id) {
    if (!confirm("Delete this task permanently?")) return;

    const { error } = await supabaseClient
        .from("client_tasks")
        .delete()
        .eq("id", id);

    if (error) {
        alert(error.message);
        return;
    }

    await loadTasks();
}

// =====================================================
// NAVIGATION
// =====================================================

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

// =====================================================
// ADMIN PROFILE
// =====================================================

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

    $("topbarAvatar").setAttribute(
        "aria-expanded",
        "false"
    );
}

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

    $("refreshButton").addEventListener("click", async () => {
        await loadEnquiries();
        await loadTasks();
    });

    $("enquirySearch").addEventListener("input", renderEnquiries);

    $("statusFilter").addEventListener("change", renderEnquiries);

    $("clientSearch").addEventListener("input", renderClients);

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

    $("newTaskButton").addEventListener("click", () => {
        openTaskModal();
    });

    $("quickNewTask").addEventListener("click", () => {
        openSection("tasks");
        openTaskModal();
    });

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

    $("tasksList").addEventListener("click", event => {

        const toggle = event.target.closest("[data-toggle-task]");
        const edit = event.target.closest("[data-edit-task]");
        const remove = event.target.closest("[data-delete-task]");

        if (toggle) {
            toggleTask(toggle.dataset.toggleTask);
            return;
        }

        if (edit) {
            const task = tasks.find(
                item => item.id === edit.dataset.editTask
            );

            if (task) openTaskModal(task);

            return;
        }

        if (remove) {
            deleteTask(remove.dataset.deleteTask);
        }
    });

    document.querySelectorAll("[data-task-filter]").forEach(button => {
        button.addEventListener("click", () => {
            activeTaskFilter = button.dataset.taskFilter;

            renderTasks();
        });
    });

    $("topbarAvatar").addEventListener("click", event => {
        event.stopPropagation();

        toggleProfileDropdown();
    });

    document.addEventListener("click", event => {
        if (!event.target.closest(".profile-menu-wrapper")) {
            closeProfileDropdown();
        }
    });

    document.addEventListener("keydown", event => {
        if (event.key === "Escape") {
            closeEnquiryModal();
            closeTaskModal();
            closeProfileDropdown();
        }
    });

    $("logoutButton").addEventListener(
        "click",
        signOutAdmin
    );

    $("profileLogoutButton").addEventListener(
        "click",
        signOutAdmin
    );

    $("settingsLogoutButton").addEventListener(
        "click",
        signOutAdmin
    );

    $("mobileMenuButton").addEventListener("click", () => {
        $("dashboardSidebar").classList.add("sidebar-open");
        $("sidebarOverlay").classList.add("show");
    });

    $("sidebarOverlay").addEventListener("click", () => {
        $("dashboardSidebar").classList.remove("sidebar-open");
        $("sidebarOverlay").classList.remove("show");
    });

    $("globalSearch").addEventListener("keydown", event => {
        if (event.key !== "Enter") return;

        $("enquirySearch").value = $("globalSearch").value;

        openSection("enquiries");

        renderEnquiries();
    });
}

// =====================================================
// START DASHBOARD
// =====================================================

async function startDashboard() {
    initialiseDashboard();

    const authorised = await checkAdminAccess();

    if (!authorised) return;

    attachEventListeners();

    const requestedSection =
        window.location.hash.replace("#", "");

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