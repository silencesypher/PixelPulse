// PixelPulse background script: the extension's "brain".
//
// - Talks to the server for content scripts (they run inside Gmail's page).
// - Syncs the tracker list into browser.storage.local, the extension's local
//   cache. The popup only reads that cache, so it opens instantly, even offline.
// - Checks for new opens every 30 s and shows a notification + toolbar badge.
//
// This script is the ONLY place that writes the tracker cache. One writer means
// two parts of the extension can never overwrite each other's data.

const DEFAULT_SERVER = "http://localhost:3000";
const SYNC_ALARM = "pixelpulse-sync";

async function getServer() {
  const { serverUrl } = await browser.storage.local.get("serverUrl");
  return (serverUrl || DEFAULT_SERVER).replace(/\/+$/, "");
}

// Headers for every API call, including the API key if one is saved.
async function apiHeaders() {
  const { apiKey } = await browser.storage.local.get("apiKey");
  return {
    "Content-Type": "application/json",
    ...(apiKey && { Authorization: `Bearer ${apiKey}` }),
  };
}

// ---------- Talking to the server ----------

async function createTracker({ id, subject, recipient }) {
  const res = await fetch(`${await getServer()}/api/trackers`, {
    method: "POST",
    headers: await apiHeaders(),
    body: JSON.stringify({ id, subject, recipient }),
  });
  if (!res.ok) throw new Error(`Server replied ${res.status}`);
  const tracker = await res.json();
  sync(); // add the new email to the cache right away
  return tracker;
}

// ---------- Syncing ----------

// If a sync is already running, callers share it instead of starting another.
let running = null;

function sync() {
  running ??= doSync().finally(() => (running = null));
  return running;
}

async function doSync() {
  const server = await getServer();
  const cache = await browser.storage.local.get(["trackers", "unseenOpens"]);

  let trackers;
  try {
    const res = await fetch(`${server}/api/trackers`, { headers: await apiHeaders() });
    if (res.status === 401) throw new Error("Wrong or missing API key (see Settings)");
    if (!res.ok) throw new Error(`${server} replied ${res.status}`);
    trackers = await res.json();
  } catch (err) {
    // Keep the old cached list so the popup still has something to show.
    // A TypeError means the request never got an answer (offline, wrong URL).
    const message = err instanceof TypeError ? `Can't reach ${server}` : err.message;
    await browser.storage.local.set({ syncError: message });
    return;
  }

  // Compare with the cached copy to find emails that got new opens.
  // On the very first sync there's nothing to compare with, so no alerts.
  let newOpens = 0;
  if (cache.trackers) {
    const before = new Map(cache.trackers.map((t) => [t.id, t.openCount]));
    for (const tracker of trackers) {
      const oldCount = before.get(tracker.id);
      if (oldCount !== undefined && tracker.openCount > oldCount) {
        newOpens += tracker.openCount - oldCount;
        notifyOpen(tracker);
      }
    }
  }

  const unseenOpens = (cache.unseenOpens || 0) + newOpens;
  await browser.storage.local.set({
    trackers,
    lastSync: Date.now(),
    syncError: "",
    unseenOpens,
  });
  updateBadge(unseenOpens);
}

// ---------- Badge + notifications ----------

function updateBadge(count) {
  browser.action.setBadgeBackgroundColor({ color: "#ff4d8d" });
  browser.action.setBadgeText({ text: count > 0 ? String(count) : "" });
}

function notifyOpen(tracker) {
  browser.notifications.create(`open-${tracker.id}-${tracker.openCount}`, {
    type: "basic",
    title: "📬 Your email was opened",
    message:
      `"${tracker.subject || "(no subject)"}"` +
      (tracker.recipient ? ` to ${tracker.recipient}` : "") +
      ` · ${tracker.openCount} open${tracker.openCount === 1 ? "" : "s"}`,
  });
}

// Opening the popup counts as "seeing" new opens, which clears the badge.
async function markSeen() {
  await browser.storage.local.set({ unseenOpens: 0 });
  updateBadge(0);
}

// ---------- Wiring it up ----------

// Messages from the popup and content scripts. Returning a promise sends its
// result back to the sender.
browser.runtime.onMessage.addListener((message) => {
  switch (message.type) {
    case "createTracker":
      return createTracker(message.tracker);
    case "sync":
      return sync();
    case "markSeen":
      return markSeen();
  }
});

// Manifest V3 background scripts are unloaded when idle, so a setInterval
// would stop. An alarm wakes this script up again on schedule.
browser.alarms.onAlarm.addListener((alarm) => {
  if (alarm.name === SYNC_ALARM) sync();
});

browser.alarms.get(SYNC_ALARM).then((alarm) => {
  if (!alarm) browser.alarms.create(SYNC_ALARM, { periodInMinutes: 0.5 });
});

// Restore the badge after Firefox restarts, then sync.
browser.storage.local.get("unseenOpens").then(({ unseenOpens }) => updateBadge(unseenOpens || 0));
sync();
