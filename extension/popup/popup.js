// PixelPulse popup: creates trackers and shows opens, with search, filters,
// sorting and themes. The same page also works as a full-page dashboard
// (popup.html?view=page), where the CSS switches to a two-column layout.

const DEFAULT_SERVER = "http://localhost:3000";

// Small helpers so we don't write document.querySelector everywhere.
const $ = (selector) => document.querySelector(selector);
const $$ = (selector) => [...document.querySelectorAll(selector)];

// Full-page mode: tells the CSS to use the wide, fluid layout.
const isPage = new URLSearchParams(location.search).get("view") === "page";
document.documentElement.classList.toggle("page", isPage);

// ---------- Themes ----------
// A theme is just a data-theme attribute on <html>; the CSS does the rest.
// "system" removes it, so the CSS follows the OS light/dark setting.

function applyTheme(theme = "system") {
  if (theme === "system") document.documentElement.removeAttribute("data-theme");
  else document.documentElement.setAttribute("data-theme", theme);
  $("#theme").value = theme;
}

// ---------- Settings (saved in the extension's local storage) ----------

async function getServer() {
  const { serverUrl } = await browser.storage.local.get("serverUrl");
  return (serverUrl || DEFAULT_SERVER).replace(/\/+$/, ""); // drop trailing slashes
}

async function getApiKey() {
  const { apiKey } = await browser.storage.local.get("apiKey");
  return apiKey || "";
}

// ---------- API helper ----------

// Calls the server and returns parsed JSON, or throws a readable error.
async function api(path, options = {}) {
  const key = await getApiKey();
  const res = await fetch(`${await getServer()}${path}`, {
    ...options,
    headers: {
      "Content-Type": "application/json",
      ...(key && { Authorization: `Bearer ${key}` }),
    },
  });
  if (res.status === 401) throw new Error("Wrong or missing API key. Check Settings.");
  if (!res.ok) throw new Error(`Server replied ${res.status}`);
  return res.status === 204 ? null : res.json();
}

// ---------- Helpers ----------

// "just now", "5 min ago", "3 h ago", "2 d ago"
function timeAgo(iso) {
  const seconds = Math.floor((Date.now() - new Date(iso)) / 1000);
  if (seconds < 60) return "just now";
  if (seconds < 3600) return `${Math.floor(seconds / 60)} min ago`;
  if (seconds < 86400) return `${Math.floor(seconds / 3600)} h ago`;
  return `${Math.floor(seconds / 86400)} d ago`;
}

// Builds an element. We set text with textContent, never innerHTML, so a subject
// like "<script>…" shows up as plain text instead of running as code (XSS).
function el(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

function showError(message) {
  $("#error").textContent = message;
  $("#error").hidden = !message;
}

function setStatus(online) {
  const dot = $("#status");
  dot.classList.toggle("online", online);
  dot.classList.toggle("offline", !online);
  dot.title = online ? "Server online" : "Server offline";
}

async function copy(text, button) {
  await navigator.clipboard.writeText(text);
  const label = button.textContent;
  button.textContent = "Copied ✓";
  setTimeout(() => (button.textContent = label), 1200);
}

// Wraps every match of `query` in <mark>, building DOM nodes instead of an
// HTML string, so search highlighting can't be used for XSS either.
function highlight(text, query) {
  const fragment = document.createDocumentFragment();
  if (!query) {
    fragment.append(text);
    return fragment;
  }
  const lower = text.toLowerCase();
  let start = 0;
  let index;
  while ((index = lower.indexOf(query, start)) !== -1) {
    fragment.append(text.slice(start, index), el("mark", "", text.slice(index, index + query.length)));
    start = index + query.length;
  }
  fragment.append(text.slice(start));
  return fragment;
}

// ---------- Tracker list ----------

function renderTracker(tracker, query) {
  const item = el("li", "item");

  const subject = el("div", "item-subject");
  subject.append(highlight(tracker.subject || "(no subject)", query));
  subject.title = tracker.subject;

  const meta = el("div", "item-meta");
  if (tracker.recipient) meta.append(highlight(tracker.recipient, query), " · ");
  meta.append(
    tracker.lastOpenedAt ? `opened ${timeAgo(tracker.lastOpenedAt)}` : `sent ${timeAgo(tracker.createdAt)}`
  );

  const body = el("div", "item-body");
  body.append(subject, meta);

  const badge = el("span", "badge", String(tracker.openCount));
  badge.classList.toggle("opened", tracker.openCount > 0);
  badge.title = `${tracker.openCount} open(s)`;

  const del = el("button", "btn btn-icon btn-danger", "✕");
  del.title = "Delete tracker";
  del.addEventListener("click", async () => {
    if (!confirm(`Stop tracking "${tracker.subject}"?`)) return;
    try {
      await api(`/api/trackers/${tracker.id}`, { method: "DELETE" });
      requestSync();
    } catch (err) {
      showError(err.message);
    }
  });

  item.append(body, badge, del);
  return item;
}

// All trackers from the cache, and what the user wants to see of them.
let allTrackers = [];
let hasCache = false;
const view = { query: "", filter: "all", sort: "newest" };

// Open counts from the last data load, so we can flash rows that just got opened.
let shownCounts = new Map();
let pulseIds = new Set();

const FILTERS = {
  all: () => true,
  opened: (t) => t.openCount > 0,
  unopened: (t) => t.openCount === 0,
};

const SORTS = {
  newest: (a, b) => b.createdAt.localeCompare(a.createdAt),
  oldest: (a, b) => a.createdAt.localeCompare(b.createdAt),
  opens: (a, b) => b.openCount - a.openCount,
  recent: (a, b) => (b.lastOpenedAt || "").localeCompare(a.lastOpenedAt || ""),
};

function renderStats() {
  const sent = allTrackers.length;
  const opened = allTrackers.filter(FILTERS.opened).length;
  const rate = sent ? Math.round((opened / sent) * 100) : 0;
  const stat = (value, label) => {
    const box = el("div", "stat");
    box.append(el("b", "", String(value)), el("span", "", label));
    return box;
  };
  $("#stats").replaceChildren(stat(sent, "tracked"), stat(opened, "opened"), stat(`${rate}%`, "open rate"));
}

// Filters, searches and sorts the in-memory list, then draws it. This runs on
// every keystroke, so it never touches storage or the network: that's what
// makes the filtering feel instant.
function drawList() {
  const query = view.query.trim().toLowerCase();
  const matches = (t) =>
    !query || t.subject.toLowerCase().includes(query) || t.recipient.toLowerCase().includes(query);

  const visible = allTrackers.filter(FILTERS[view.filter]).filter(matches).sort(SORTS[view.sort]);

  $("#list").replaceChildren(
    ...visible.map((tracker) => {
      const item = renderTracker(tracker, query);
      if (pulseIds.has(tracker.id)) item.classList.add("pulse");
      return item;
    })
  );
  pulseIds.clear(); // flash once, not again on the next keystroke

  const empty = $("#empty");
  empty.hidden = !hasCache || visible.length > 0;
  empty.textContent = allTrackers.length
    ? "No emails match your search or filter."
    : "No tracked emails yet. Create one above, or send an email from Gmail!";
}

// Loads the list from the local cache (browser.storage.local). The popup never
// waits for the network to show something: the background script keeps the
// cache fresh, and we reload whenever it changes.
async function render() {
  const { trackers, lastSync, syncError } = await browser.storage.local.get([
    "trackers",
    "lastSync",
    "syncError",
  ]);
  hasCache = Boolean(trackers);
  allTrackers = trackers || [];

  for (const t of allTrackers) {
    const before = shownCounts.get(t.id);
    if (before !== undefined && t.openCount > before) pulseIds.add(t.id);
  }
  shownCounts = new Map(allTrackers.map((t) => [t.id, t.openCount]));

  renderStats();
  drawList();
  showError(syncError ? `${syncError}. Showing saved data.` : "");
  $("#sync-info").textContent = lastSync ? `Synced ${timeAgo(lastSync)}` : "Syncing…";
}

// Ask the background script to fetch fresh data. The cache change then
// triggers render() through storage.onChanged below.
function requestSync() {
  return browser.runtime.sendMessage({ type: "sync" });
}

// React whenever storage changes, whoever changed it. This also keeps an open
// popup and a full-page tab in sync with each other (theme included).
browser.storage.onChanged.addListener((changes, area) => {
  if (area !== "local") return;
  if ("trackers" in changes || "syncError" in changes || "lastSync" in changes) render();
  if ("theme" in changes) applyTheme(changes.theme.newValue);
});

// ---------- Live connection to the server ----------
// While the popup is open we listen to the server's event stream, so a new
// open shows up within a second instead of at the next 30-second sync.

let events = null;

async function connectLive() {
  events?.close();
  // EventSource can't send headers, so the key goes in the URL for this one request.
  const key = await getApiKey();
  const query = key ? `?key=${encodeURIComponent(key)}` : "";
  events = new EventSource(`${await getServer()}/api/events${query}`);
  events.onopen = () => setStatus(true);
  events.onerror = () => setStatus(false); // EventSource retries by itself
  events.onmessage = () => requestSync(); // "something changed" → fetch the details
}

// ---------- Event handlers ----------

$("#create-form").addEventListener("submit", async (event) => {
  event.preventDefault(); // stop the form from reloading the popup
  try {
    const tracker = await api("/api/trackers", {
      method: "POST",
      body: JSON.stringify({
        subject: $("#subject").value.trim(),
        recipient: $("#recipient").value.trim(),
      }),
    });
    $("#pixel-url").textContent = tracker.pixelUrl;
    $("#result").hidden = false;
    event.target.reset();
    requestSync();
  } catch (err) {
    showError(err.message);
  }
});

$("#copy-url").addEventListener("click", (e) => copy($("#pixel-url").textContent, e.target));

$("#copy-img").addEventListener("click", (e) => {
  const url = $("#pixel-url").textContent;
  copy(`<img src="${url}" width="1" height="1" alt="" style="border:0">`, e.target);
});

$("#refresh").addEventListener("click", requestSync);

// ---------- Search, filters, sort ----------

$("#search").addEventListener("input", (event) => {
  view.query = event.target.value;
  drawList();
});

$$(".chip").forEach((chip) =>
  chip.addEventListener("click", () => {
    view.filter = chip.dataset.filter;
    $$(".chip").forEach((c) => c.setAttribute("aria-pressed", String(c === chip)));
    drawList();
  })
);

$("#sort").addEventListener("change", (event) => {
  view.sort = event.target.value;
  drawList();
});

// Press "/" anywhere to jump to the search box (like GitHub or YouTube).
document.addEventListener("keydown", (event) => {
  const typing = ["INPUT", "SELECT", "TEXTAREA"].includes(document.activeElement.tagName);
  if (event.key === "/" && !typing) {
    event.preventDefault();
    $("#search").focus();
  }
});

// ---------- Theme + full-page view ----------

$("#theme").addEventListener("change", (event) => {
  // Saving it is enough: storage.onChanged applies it here and in every other open view.
  browser.storage.local.set({ theme: event.target.value });
});

$("#open-tab").addEventListener("click", () => {
  browser.tabs.create({ url: browser.runtime.getURL("popup/popup.html?view=page") });
  window.close();
});

$("#settings-form").addEventListener("submit", async (event) => {
  event.preventDefault();
  const serverUrl = $("#server-url").value.trim().replace(/\/+$/, "");
  const changedServer = serverUrl !== (await getServer());
  await browser.storage.local.set({ serverUrl, apiKey: $("#api-key").value.trim() });
  // The cached list belongs to the old server, so throw it away.
  if (changedServer) await browser.storage.local.remove(["trackers", "lastSync", "unseenOpens"]);
  connectLive();
  requestSync();
  $("#settings-saved").hidden = false;
  setTimeout(() => ($("#settings-saved").hidden = true), 1500);
});

// The Gmail content script listens for this setting and reacts right away.
$("#auto-track").addEventListener("change", (event) => {
  browser.storage.local.set({ autoTrack: event.target.checked });
});

// ---------- Start ----------

(async () => {
  const { autoTrack, theme } = await browser.storage.local.get(["autoTrack", "theme"]);
  applyTheme(theme);
  $("#server-url").value = await getServer();
  $("#api-key").value = await getApiKey();
  $("#auto-track").checked = autoTrack !== false; // on by default

  await render(); // 1. show cached data instantly
  browser.runtime.sendMessage({ type: "markSeen" }); // 2. clear the toolbar badge
  requestSync(); // 3. fetch fresh data in the background
  connectLive(); // 4. listen for live updates while open

  // Keep "5 min ago" labels current while the popup stays open.
  setInterval(render, 30_000);
})();
