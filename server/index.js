// PixelPulse server: serves an invisible 1x1 tracking pixel, records each open,
// exposes a REST API the extension uses to create and read trackers, and
// pushes live updates to the extension over Server-Sent Events.

const express = require("express");
const store = require("./store");

const app = express();
const PORT = process.env.PORT || 3000; // Render sets PORT for us in production

// Render runs the app behind a proxy. This makes req.ip the real visitor IP
// and req.protocol "https" instead of the proxy's own values.
app.set("trust proxy", true);

// Parse JSON request bodies (POST /api/trackers sends JSON).
app.use(express.json({ limit: "10kb" }));

// CORS: the browser only lets a page on another origin (like our extension's
// popup) read our responses if we say so with these headers.
app.use((req, res, next) => {
  res.set({
    "Access-Control-Allow-Origin": "*",
    "Access-Control-Allow-Methods": "GET, POST, DELETE, OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type",
  });
  if (req.method === "OPTIONS") return res.sendStatus(204); // preflight request
  next();
});

// The smallest valid transparent GIF (42 bytes), stored as base64.
// Every tracked email embeds <img src="https://<server>/pixel/<id>.gif">.
const PIXEL = Buffer.from(
  "R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7",
  "base64"
);

const baseUrl = (req) => `${req.protocol}://${req.get("host")}`;

// Health check: handy for Render and for checking the server is up.
app.get("/", (req, res) => {
  res.json({ name: "PixelPulse", status: "ok" });
});

// ---------- Tracking pixel ----------

app.get("/pixel/:id.gif", (req, res) => {
  const { id } = req.params;
  const recorded = store.recordOpen(id, {
    ip: req.ip,
    userAgent: req.get("user-agent") || "",
  });

  if (recorded) {
    console.log(`📬 Open recorded | id=${id} | ip=${req.ip}`);
    broadcast({ type: "open", id });
  }

  // Always send the pixel, even for unknown ids, so the email never shows a broken image.
  res.set({
    "Content-Type": "image/gif",
    "Content-Length": PIXEL.length,
    // Tell browsers and proxies never to cache, so every open hits the server.
    "Cache-Control": "no-store, no-cache, must-revalidate, private",
    Pragma: "no-cache",
    Expires: "0",
  });
  res.send(PIXEL);
});

// ---------- REST API ----------

// Create a tracker for an email you are about to send.
app.post("/api/trackers", (req, res) => {
  const { id, subject, recipient } = req.body || {};
  let tracker;
  try {
    tracker = store.createTracker({ id, subject, recipient });
  } catch (err) {
    return res.status(400).json({ error: err.message });
  }
  broadcast({ type: "created", id: tracker.id });
  res.status(201).json({
    ...tracker,
    pixelUrl: `${baseUrl(req)}/pixel/${tracker.id}.gif`,
  });
});

// List all trackers with their open counts.
app.get("/api/trackers", (req, res) => {
  res.json(store.listTrackers());
});

// One tracker with every individual open.
app.get("/api/trackers/:id", (req, res) => {
  const tracker = store.getTracker(req.params.id);
  if (!tracker) return res.status(404).json({ error: "Tracker not found" });
  res.json(tracker);
});

// Stop tracking an email and delete its history.
app.delete("/api/trackers/:id", (req, res) => {
  if (!store.deleteTracker(req.params.id)) {
    return res.status(404).json({ error: "Tracker not found" });
  }
  broadcast({ type: "deleted", id: req.params.id });
  res.sendStatus(204);
});

// ---------- Live updates (Server-Sent Events) ----------
// Instead of the extension asking "anything new?" over and over (polling),
// it opens ONE long-lived request here and the server pushes a message
// down it whenever something happens. The browser's EventSource API
// reconnects automatically if the connection drops.

const clients = new Set();

app.get("/api/events", (req, res) => {
  res.set({
    "Content-Type": "text/event-stream",
    "Cache-Control": "no-cache",
    Connection: "keep-alive",
    "X-Accel-Buffering": "no", // ask proxies not to hold messages back
  });
  res.flushHeaders();
  res.write("retry: 5000\n\n"); // tell the browser to retry after 5 s if disconnected
  clients.add(res);
  req.on("close", () => clients.delete(res));
});

// Each SSE message is "data: <text>" followed by a blank line.
function broadcast(event) {
  const message = `data: ${JSON.stringify(event)}\n\n`;
  for (const client of clients) client.write(message);
}

// Hosting platforms close connections that stay silent too long.
// A comment line (starting with ":") every 25 s keeps the stream alive.
setInterval(() => {
  for (const client of clients) client.write(": ping\n\n");
}, 25_000);

app.listen(PORT, () => {
  console.log(`⚡ PixelPulse server running on http://localhost:${PORT}`);
});
