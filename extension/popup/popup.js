// PixelPulse popup: creates trackers and lists opens by calling the server's REST API.

const DEFAULT_SERVER = "http://localhost:3000";

// Small helper so we don't write document.querySelector everywhere.
const $ = (selector) => document.querySelector(selector);

// ---------- Settings (saved in the extension's local storage) ----------

async function getServer() {
  const { serverUrl } = await browser.storage.local.get("serverUrl");
  return (serverUrl || DEFAULT_SERVER).replace(/\/+$/, ""); // drop trailing slashes
}

async function setServer(url) {
  await browser.storage.local.set({ serverUrl: url });
}

// ---------- API helper ----------

// Calls the server and returns parsed JSON, or throws a readable error.
async function api(path, options = {}) {
  const res = await fetch(`${await getServer()}${path}`, {
    headers: { "Content-Type": "application/json" },
    ...options,
  });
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

// ---------- Tracker list ----------

function renderTracker(tracker) {
  const item = el("li", "item");

  const body = el("div", "item-body");
  body.append(
    el("div", "item-subject", tracker.subject || "(no subject)"),
    el(
      "div",
      "item-meta",
      [
        tracker.recipient,
        tracker.lastOpenedAt
          ? `opened ${timeAgo(tracker.lastOpenedAt)}`
          : `sent ${timeAgo(tracker.createdAt)}`,
      ]
        .filter(Boolean)
        .join(" · ")
    )
  );

  const badge = el("span", "badge", String(tracker.openCount));
  badge.classList.toggle("opened", tracker.openCount > 0);
  badge.title = `${tracker.openCount} open(s)`;

  const del = el("button", "btn btn-icon btn-danger", "✕");
  del.title = "Delete tracker";
  del.addEventListener("click", async () => {
    if (!confirm(`Stop tracking "${tracker.subject}"?`)) return;
    try {
      await api(`/api/trackers/${tracker.id}`, { method: "DELETE" });
      loadTrackers();
    } catch (err) {
      showError(err.message);
    }
  });

  item.append(body, badge, del);
  return item;
}

async function loadTrackers() {
  try {
    const trackers = await api("/api/trackers");
    setStatus(true);
    showError("");
    $("#list").replaceChildren(...trackers.map(renderTracker));
    $("#empty").hidden = trackers.length > 0;
  } catch {
    setStatus(false);
    showError(`Can't reach the server at ${await getServer()}. Is it running?`);
    $("#list").replaceChildren();
    $("#empty").hidden = true;
  }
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
    loadTrackers();
  } catch (err) {
    showError(err.message);
  }
});

$("#copy-url").addEventListener("click", (e) => copy($("#pixel-url").textContent, e.target));

$("#copy-img").addEventListener("click", (e) => {
  const url = $("#pixel-url").textContent;
  copy(`<img src="${url}" width="1" height="1" alt="" style="border:0">`, e.target);
});

$("#refresh").addEventListener("click", loadTrackers);

$("#settings-form").addEventListener("submit", async (event) => {
  event.preventDefault();
  await setServer($("#server-url").value.trim());
  loadTrackers();
});

// The Gmail content script listens for this setting and reacts right away.
$("#auto-track").addEventListener("change", (event) => {
  browser.storage.local.set({ autoTrack: event.target.checked });
});

// ---------- Start ----------

(async () => {
  $("#server-url").value = await getServer();
  const { autoTrack } = await browser.storage.local.get("autoTrack");
  $("#auto-track").checked = autoTrack !== false; // on by default
  loadTrackers();
})();
