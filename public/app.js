// Plain vanilla JS, no build step: the control panel is served as static files.

document.querySelectorAll(".tab-btn").forEach((btn) => {
  btn.addEventListener("click", () => {
    document.querySelectorAll(".tab-btn").forEach((b) => {
      b.classList.remove("active");
      b.setAttribute("aria-selected", "false");
    });
    document.querySelectorAll(".tab").forEach((t) => t.classList.remove("active"));
    btn.classList.add("active");
    btn.setAttribute("aria-selected", "true");
    document.getElementById(`tab-${btn.dataset.tab}`).classList.add("active");
  });
});

let toastTimer;
function showToast(message, isError) {
  const toast = document.getElementById("toast");
  toast.textContent = message;
  toast.classList.toggle("error", Boolean(isError));
  toast.hidden = false;
  requestAnimationFrame(() => toast.classList.add("show"));
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => {
    toast.classList.remove("show");
    setTimeout(() => { toast.hidden = true; }, 200);
  }, 2800);
}

async function api(path, options) {
  const res = await fetch(path, options);
  if (!res.ok) {
    const body = await res.json().catch(() => ({}));
    throw new Error(body.error || `Request failed: ${res.status}`);
  }
  return res.json();
}

function fmtDate(d) {
  if (!d) return "-";
  return new Date(d).toLocaleString();
}

function escapeHtml(s) {
  const div = document.createElement("div");
  div.textContent = s;
  return div.innerHTML;
}

// The account currently selected in the "Viewing" dropdown drives which
// database the dashboard's stats/emails/health are read from.
let accountsCache = [];
let databasesCache = [];

function viewingDatabaseId() {
  const select = document.getElementById("viewing-account");
  const accountId = select.value;
  const account = accountsCache.find((a) => a.id === accountId);
  return account ? account.databaseId : null;
}

async function loadViewingOptions() {
  const select = document.getElementById("viewing-account");
  const previous = select.value;
  select.innerHTML = accountsCache
    .filter((a) => a.databaseId)
    .map((a) => `<option value="${a.id}">${escapeHtml(a.label)} (${escapeHtml(a.email)})</option>`)
    .join("");
  if (previous && accountsCache.some((a) => a.id === previous)) {
    select.value = previous;
  }
}

async function loadStats() {
  const databaseId = viewingDatabaseId();
  if (!databaseId) {
    document.getElementById("stat-tiles").innerHTML =
      '<div class="empty-note">No account with a linked database yet -- add one on the Mail Accounts tab.</div>';
    return;
  }
  const stats = await api(`/api/stats?databaseId=${databaseId}`);
  // Only INBOX has a fixed name; the spam folder's name varies by provider
  // ("[Gmail]/Spam", "Junk", "Bulk", ...), so everything else counts as spam.
  const inbox = stats.byMailbox
    .filter((r) => r.mailbox === "INBOX")
    .reduce((sum, r) => sum + Number(r.count), 0);
  const tiles = [
    { label: "Total captured", value: stats.total },
    { label: "Today", value: stats.today },
    { label: "Inbox", value: inbox },
    { label: "Spam", value: Number(stats.total) - inbox },
  ];
  document.getElementById("stat-tiles").innerHTML = tiles
    .map((t) => `<div class="stat-tile"><div class="value">${t.value}</div><div class="label">${t.label}</div></div>`)
    .join("");
}

async function loadHealth() {
  const health = await api("/api/health");
  const summary = document.getElementById("health-summary");
  if (!health.lastModified) {
    summary.textContent = "No poll.log found yet.";
  } else {
    summary.textContent = `Last poll activity: ${fmtDate(health.lastModified)}`;
  }
  document.getElementById("health-log").textContent = health.lines.join("\n") || "(empty)";
}

let currentQuery = "";

async function loadEmails() {
  const databaseId = viewingDatabaseId();
  const tbody = document.querySelector("#emails-table tbody");
  if (!databaseId) {
    tbody.innerHTML = "";
    return;
  }
  const params = new URLSearchParams({ limit: "50", databaseId });
  if (currentQuery) params.set("q", currentQuery);
  const emails = await api(`/api/emails?${params}`);

  if (emails.length === 0) {
    tbody.innerHTML = `<tr><td colspan="4"><div class="empty-note">${
      currentQuery ? "No emails match that search." : "No emails captured yet -- new mail appears here after the next poll."
    }</div></td></tr>`;
    return;
  }

  tbody.innerHTML = emails.map((e) => `
      <tr data-id="${e.id}">
        <td>${escapeHtml(e.from_addr || "-")}</td>
        <td>${escapeHtml(e.subject || "(no subject)")}</td>
        <td>${mailboxPill(e.mailbox)}</td>
        <td>${fmtDate(e.sent_at)}</td>
      </tr>`
    )
    .join("");

  tbody.querySelectorAll("tr[data-id]").forEach((row) => {
    row.addEventListener("click", () => openEmail(row.dataset.id));
  });
}

function mailboxPill(mailbox) {
  if (!mailbox) return '<span class="pill">-</span>';
  const isSpam = mailbox !== "INBOX";
  const cls = isSpam ? "mailbox-spam" : "mailbox-inbox";
  return `<span class="pill ${cls}">${escapeHtml(isSpam ? "Spam" : mailbox)}</span>`;
}

async function openEmail(id) {
  const databaseId = viewingDatabaseId();
  const email = await api(`/api/emails/${id}?databaseId=${databaseId}`);
  document.getElementById("modal-subject").textContent = email.subject || "(no subject)";
  document.getElementById("modal-meta").textContent =
    `From: ${email.from_addr || "-"}  |  To: ${email.to_addr || "-"}  |  ${fmtDate(email.sent_at)}  |  ${email.mailbox || "-"}`;
  document.getElementById("modal-body").textContent = email.body_text || "(no text content)";
  document.getElementById("email-modal").classList.remove("hidden");
}

document.getElementById("modal-close").addEventListener("click", () => {
  document.getElementById("email-modal").classList.add("hidden");
});
document.getElementById("email-modal").addEventListener("click", (e) => {
  if (e.target.id === "email-modal") e.target.classList.add("hidden");
});

let searchTimer;
document.getElementById("email-search").addEventListener("input", (e) => {
  clearTimeout(searchTimer);
  searchTimer = setTimeout(() => {
    currentQuery = e.target.value;
    loadEmails();
  }, 300);
});

document.getElementById("viewing-account").addEventListener("change", () => {
  loadStats().catch(console.error);
  loadEmails().catch(console.error);
});

async function loadAccounts() {
  const { accounts } = await api("/api/accounts");
  accountsCache = accounts;
  await loadViewingOptions();

  const tbody = document.querySelector("#accounts-table tbody");
  tbody.innerHTML = accounts
    .map((a) => {
      const dbOptions = databasesCache
        .map(
          (d) =>
            `<option value="${d.id}" ${d.id === a.databaseId ? "selected" : ""}>${escapeHtml(d.label)}</option>`
        )
        .join("");
      return `
      <tr>
        <td>${escapeHtml(a.label)}</td>
        <td>${escapeHtml(a.email)}</td>
        <td class="muted">${escapeHtml(`${a.imapHost}:${a.imapPort}`)}</td>
        <td><select data-account-id="${a.id}" class="account-database"><option value="">(none)</option>${dbOptions}</select></td>
        <td><input type="checkbox" data-account-id="${a.id}" class="account-enabled" ${a.enabled ? "checked" : ""} /></td>
      </tr>`;
    })
    .join("");

  tbody.querySelectorAll(".account-database").forEach((select) => {
    select.addEventListener("change", async () => {
      try {
        await api(`/api/accounts/${select.dataset.accountId}/database`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ databaseId: select.value }),
        });
        await loadAccounts();
        showToast("Database updated.");
      } catch (err) {
        showToast(err.message, true);
      }
    });
  });

  tbody.querySelectorAll(".account-enabled").forEach((checkbox) => {
    checkbox.addEventListener("change", async () => {
      try {
        await api(`/api/accounts/${checkbox.dataset.accountId}/enabled`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ enabled: checkbox.checked }),
        });
        await loadAccounts();
        showToast(checkbox.checked ? "Account enabled." : "Account disabled.");
      } catch (err) {
        showToast(err.message, true);
      }
    });
  });
}

document.getElementById("account-form").addEventListener("submit", async (e) => {
  e.preventDefault();
  const button = e.target.querySelector("button[type=submit]");
  const label = button.querySelector("span");
  const original = label.textContent;
  button.disabled = true;
  label.textContent = "Adding...";
  try {
    const form = new FormData(e.target);
    await api("/api/accounts", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(Object.fromEntries(form)),
    });
    e.target.reset();
    await loadAccounts();
    showToast("Account added.");
  } catch (err) {
    showToast(err.message, true);
  } finally {
    button.disabled = false;
    label.textContent = original;
  }
});

async function loadDatabases() {
  const { databases } = await api("/api/databases");
  databasesCache = databases;

  const tbody = document.querySelector("#databases-table tbody");
  tbody.innerHTML = databases
    .map(
      (d) => `
      <tr>
        <td>${escapeHtml(d.label)}</td>
        <td>${escapeHtml(d.databaseUrl)}</td>
      </tr>`
    )
    .join("");

  const formSelect = document.getElementById("account-form-database");
  formSelect.innerHTML =
    `<option value="">No database (add one on the Databases tab)</option>` +
    databases.map((d) => `<option value="${d.id}">${escapeHtml(d.label)}</option>`).join("");
}

document.getElementById("database-form").addEventListener("submit", async (e) => {
  e.preventDefault();
  const button = e.target.querySelector("button[type=submit]");
  const label = button.querySelector("span");
  const original = label.textContent;
  button.disabled = true;
  label.textContent = "Adding...";
  try {
    const form = new FormData(e.target);
    await api("/api/databases", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(Object.fromEntries(form)),
    });
    e.target.reset();
    await loadDatabases();
    await loadAccounts();
    showToast("Database added.");
  } catch (err) {
    showToast(err.message, true);
  } finally {
    button.disabled = false;
    label.textContent = original;
  }
});

function refreshAll() {
  loadStats().catch(console.error);
  loadHealth().catch(console.error);
  loadEmails().catch(console.error);
}

async function init() {
  await loadDatabases();
  await loadAccounts();
  refreshAll();
  setInterval(refreshAll, 15000);
}

init().catch(console.error);
