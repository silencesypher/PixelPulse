// PixelPulse background script: the extension's "middleman".
// Content scripts run inside Gmail's page, so they ask this script to talk to
// our server for them. That keeps all API calls in one place, away from the
// page's own security rules.

const DEFAULT_SERVER = "http://localhost:3000";

async function getServer() {
  const { serverUrl } = await browser.storage.local.get("serverUrl");
  return (serverUrl || DEFAULT_SERVER).replace(/\/+$/, "");
}

async function createTracker({ id, subject, recipient }) {
  const res = await fetch(`${await getServer()}/api/trackers`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ id, subject, recipient }),
  });
  if (!res.ok) throw new Error(`Server replied ${res.status}`);
  const tracker = await res.json();
  console.log("PixelPulse: tracking", tracker.subject, tracker.id);
  return tracker;
}

// Messages from content scripts. Returning a promise sends its result back.
browser.runtime.onMessage.addListener((message) => {
  if (message.type === "createTracker") {
    return createTracker(message.tracker);
  }
});
