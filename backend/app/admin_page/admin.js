// Remi admin page. Talks to /api/v1/admin/* with the admin's access token.
// Every value from the server goes into the page with textContent, never as HTML.
"use strict";

const PAGE_SIZE = 50;
const TOKEN_KEY = "remi-admin-token";
let token = readToken();
let offset = 0;
let query = "";

const $ = (selector) => document.querySelector(selector);

function readToken() {
  try {
    return sessionStorage.getItem(TOKEN_KEY);
  } catch {
    return null;
  }
}

function saveToken(value) {
  token = value;
  try {
    if (value) sessionStorage.setItem(TOKEN_KEY, value);
    else sessionStorage.removeItem(TOKEN_KEY);
  } catch {
    // Private mode: the token just lives in memory.
  }
}

class SignedOut extends Error {}

async function api(path, options = {}) {
  const response = await fetch(`/api/v1${path}`, {
    ...options,
    headers: {
      Accept: "application/json",
      ...(options.body ? { "Content-Type": "application/json" } : {}),
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
  });
  if (response.status === 401) throw new SignedOut("Your session ended. Sign in again.");
  if (response.status === 204) return null;
  const body = await response.json().catch(() => ({}));
  if (!response.ok) {
    const detail = typeof body.detail === "string" ? body.detail : `Request failed (${response.status})`;
    if (response.status === 403 && detail === "Admins only") {
      throw new SignedOut("This account is not an admin. Add its email to ADMIN_EMAILS.");
    }
    throw new Error(detail);
  }
  return body;
}

function el(tag, text, className) {
  const node = document.createElement(tag);
  if (text !== undefined && text !== null) node.textContent = String(text);
  if (className) node.className = className;
  return node;
}

function showLogin(message) {
  saveToken(null);
  $("#app").hidden = true;
  $("#sign-out").hidden = true;
  $("#login").hidden = false;
  $("#login-error").textContent = message || "";
}

function setStatus(text) {
  $("#status").textContent = text || "";
}

async function guarded(work) {
  try {
    setStatus("Loading…");
    await work();
    setStatus("");
  } catch (error) {
    if (error instanceof SignedOut) showLogin(error.message);
    else setStatus(error.message);
  }
}

const dateTime = (value) => (value ? new Date(value).toLocaleString() : "—");
const day = (value) => (value ? new Date(value).toLocaleDateString() : "—");
const som = (tiyin) => `${(tiyin / 100).toLocaleString()} so'm`;

function statCard(label, value, note) {
  const card = el("div", null, "card stat");
  card.append(el("div", value, "value"), el("div", label, "label"));
  if (note) card.append(el("div", note, "note"));
  return card;
}

async function loadStats() {
  const stats = await api("/admin/stats");
  const { users, tasks, voice } = stats;
  const paused = voice.paused_for_seconds
    ? `paused for ${Math.ceil(voice.paused_for_seconds / 60)} min (quota used up)`
    : voice.natural_voice_on
      ? "on"
      : "off: no GEMINI_API_KEY";
  $("#stat-cards").replaceChildren(
    statCard("Users", users.total, `${users.disabled} disabled`),
    statCard("Active, last 7 days", users.active_7d),
    statCard("Birthdays today", users.birthdays_today, `${users.without_birth_date} without a birth date`),
    statCard("Tasks", tasks.total, `${tasks.created_7d} in the last 7 days`),
    statCard("Made by voice", tasks.by_voice),
    statCard("Done", tasks.done),
    statCard(
      "Natural voices today",
      `${voice.made_today} / ${voice.free_tier_daily_limit}`,
      `Free tier limit. Natural voice ${paused}`,
    ),
    statCard("Saved phrases", voice.saved_phrases, "Reused without using quota"),
  );
  const max = Math.max(1, ...users.signups_by_day.map((d) => d.count));
  $("#signups").replaceChildren(
    ...users.signups_by_day.map((d) => {
      const bar = el("div", null, "bar");
      const fill = el("div", null, "fill");
      fill.style.height = `${(d.count / max) * 100}%`;
      fill.title = `${d.day}: ${d.count}`;
      bar.append(el("div", d.count, "n"), fill, el("div", d.day.slice(5), "day"));
      return bar;
    }),
  );
}

function userRow(user) {
  const row = document.createElement("tr");
  const status = el("span", user.disabled ? "Disabled" : "Active", `badge ${user.disabled ? "off" : "ok"}`);
  const actions = el("td");
  const box = el("div", null, "actions");
  if (!user.is_admin) {
    const toggle = el("button", user.disabled ? "Enable" : "Disable", "small secondary");
    toggle.addEventListener("click", () =>
      guarded(async () => {
        const verb = user.disabled ? "enable" : "disable";
        if (!confirm(`${verb[0].toUpperCase()}${verb.slice(1)} ${user.email}?`)) return;
        await api(`/admin/users/${user.id}/${verb}`, { method: "POST" });
        await loadUsers();
      }),
    );
    const remove = el("button", "Delete", "small danger");
    remove.addEventListener("click", () =>
      guarded(async () => {
        const typed = prompt(
          `Delete ${user.email} and all their tasks, birthdays and orders? This can't be undone.\n\nType the email to confirm:`,
        );
        if (typed === null) return;
        await api(`/admin/users/${user.id}`, {
          method: "DELETE",
          body: JSON.stringify({ confirm_email: typed }),
        });
        await loadUsers();
      }),
    );
    box.append(toggle, remove);
  } else {
    box.append(el("span", "admin", "badge"));
  }
  actions.append(box);
  const statusCell = el("td");
  statusCell.append(status);
  row.append(
    el("td", user.email),
    el("td", user.display_name || "—"),
    el("td", user.birth_date || "—"),
    el("td", day(user.created_at)),
    el("td", user.tasks),
    el("td", user.friends_birthdays),
    el("td", user.paid_orders),
    statusCell,
    actions,
  );
  return row;
}

async function loadUsers() {
  const params = new URLSearchParams({ limit: String(PAGE_SIZE), offset: String(offset) });
  if (query) params.set("q", query);
  const page = await api(`/admin/users?${params}`);
  $("#users").replaceChildren(...page.items.map(userRow));
  const last = Math.min(offset + PAGE_SIZE, page.total);
  $("#page").textContent = page.total ? `${offset + 1}–${last} of ${page.total}` : "No users";
  $("#prev").disabled = offset === 0;
  $("#next").disabled = last >= page.total;
}

async function loadBirthdays() {
  const data = await api("/admin/birthdays");
  const { surprises, payments } = data;
  const styles = Object.entries(surprises.by_style).map(([k, v]) => `${k}: ${v}`).join(", ");
  const statuses = Object.entries(payments.by_status).map(([k, v]) => `${k}: ${v}`).join(", ");
  $("#birthday-cards").replaceChildren(
    statCard("Friends' birthdays saved", surprises.friends_birthdays),
    statCard("Surprises sent", surprises.surprises, styles || "none yet"),
    statCard("Surprise plays", surprises.plays),
    statCard("Thank-yous", surprises.thanked),
    statCard("Orders", Object.values(payments.by_status).reduce((a, b) => a + b, 0), statuses || "none yet"),
    statCard("Revenue (paid)", som(payments.revenue_tiyin)),
  );
  $("#orders").replaceChildren(
    ...payments.recent.map((order) => {
      const row = document.createElement("tr");
      row.append(
        el("td", order.number),
        el("td", order.user_email || "deleted user"),
        el("td", order.kind === "surprise" ? "Surprise" : "Wardrobe item"),
        el("td", order.provider),
        el("td", som(order.amount_tiyin)),
        el("td", order.status),
        el("td", dateTime(order.created_at)),
        el("td", dateTime(order.paid_at)),
      );
      return row;
    }),
  );
}

const loaders = { stats: loadStats, users: loadUsers, birthdays: loadBirthdays };

function openTab(name) {
  document.querySelectorAll("[data-tab]").forEach((tab) => {
    tab.setAttribute("aria-selected", String(tab.dataset.tab === name));
  });
  document.querySelectorAll("[data-panel]").forEach((panel) => {
    panel.hidden = panel.dataset.panel !== name;
  });
  return guarded(loaders[name]);
}

async function start() {
  $("#login").hidden = true;
  $("#app").hidden = false;
  $("#sign-out").hidden = false;
  await openTab("stats");
}

document.addEventListener("DOMContentLoaded", () => {
  $("#login-form").addEventListener("submit", async (event) => {
    event.preventDefault();
    const form = new FormData(event.target);
    $("#login-error").textContent = "";
    try {
      const response = await fetch("/api/v1/auth/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email: form.get("email"), password: form.get("password") }),
      });
      const body = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(typeof body.detail === "string" ? body.detail : "Could not sign in");
      saveToken(body.tokens.access_token);
      event.target.reset();
      await start();
    } catch (error) {
      $("#login-error").textContent = error.message;
    }
  });
  $("#sign-out").addEventListener("click", () => showLogin(""));
  document.querySelectorAll("[data-tab]").forEach((tab) => {
    tab.addEventListener("click", () => openTab(tab.dataset.tab));
  });
  $("#search").addEventListener("submit", (event) => {
    event.preventDefault();
    query = new FormData(event.target).get("q").trim();
    offset = 0;
    guarded(loadUsers);
  });
  $("#prev").addEventListener("click", () => {
    offset = Math.max(0, offset - PAGE_SIZE);
    guarded(loadUsers);
  });
  $("#next").addEventListener("click", () => {
    offset += PAGE_SIZE;
    guarded(loadUsers);
  });
  if (token) start();
  else showLogin("");
});
