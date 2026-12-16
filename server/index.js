// PixelPulse server: serves an invisible 1x1 tracking pixel, records each open,
// exposes a REST API the extension uses to create and read trackers, and
// pushes live updates to the extension over Server-Sent Events.

const crypto = require("crypto");
const express = require("express");
const store = require("./store");

const app = express();
const PORT = process.env.PORT || 3000; // Render sets PORT for us in production
const API_KEY = process.env.API_KEY || "";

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
    "Access-Control-Allow-Headers": "Content-Type, Authorization",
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

// Health check: Render calls this to know the server is up.
app.get("/", (req, res) => {
  res.json({ name: "PixelPulse", status: "ok" });
});

// ---------- Tracking pixel (public: email clients must be able to load it) ----------

app.get("/pixel/:id.gif", async (req, res) => {
  const { id } = req.params;
  try {
    const recorded = await store.recordOpen(id, {
      ip: req.ip,
      userAgent: req.get("user-agent") || "",
    });
    if (recorded) {
      console.log(`📬 Open recorded | id=${id} | ip=${req.ip}`);
      broadcast({ type: "open", id });
    } else {
      console.log(`🙈 Not counted (sender's own browser or unknown id) | id=${id}`);
    }
  } catch (err) {
    // Even if the database is down, still send the image below.
    console.error("Couldn't record open:", err.message);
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

// ---------- API key check (everything under /api) ----------
// The API returns your subjects and recipients, so on a public server only
// someone with the key may use it. The extension sends the key in the
// "Authorization: Bearer <key>" header. EventSource can't set headers, so the
// live stream accepts it as ?key=... instead.

function hasValidKey(req) {
  const header = req.get("authorization") || "";
  const given = header.startsWith("Bearer ") ? header.slice(7) : String(req.query.key || "");
  const a = Buffer.from(given);
  const b = Buffer.from(API_KEY);
  // timingSafeEqual takes the same time whether the first or last character is
  // wrong, so an attacker can't guess the key one character at a time.
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

app.use("/api", (req, res, next) => {
  if (!API_KEY || hasValidKey(req)) return next(); // no key set = local dev, open access
  res.status(401).json({ error: "Missing or wrong API key" });
});

// ---------- REST API ----------

// Create a tracker for an email you are about to send.
app.post("/api/trackers", async (req, res) => {
  const { id, subject, recipient } = req.body || {};
  let tracker;
  try {
    tracker = await store.createTracker({
      id,
      subject,
      recipient,
      // Remembered so the sender's own browser loading the pixel isn't counted as an open.
      creator: { ip: req.ip, userAgent: req.get("user-agent") || "" },
    });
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
app.get("/api/trackers", async (req, res) => {
  res.json(await store.listTrackers());
});

// One tracker with every individual open.
app.get("/api/trackers/:id", async (req, res) => {
  const tracker = await store.getTracker(req.params.id);
  if (!tracker) return res.status(404).json({ error: "Tracker not found" });
  res.json(tracker);
});

// Stop tracking an email and delete its history.
app.delete("/api/trackers/:id", async (req, res) => {
  if (!(await store.deleteTracker(req.params.id))) {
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

// ---------- Errors + startup ----------

// Express 5 sends errors thrown in async routes here (e.g. the database is down).
app.use((err, req, res, next) => {
  console.error(err);
  res.status(500).json({ error: "Something went wrong on the server" });
});

store
  .init()
  .then(() => {
    if (!API_KEY) console.warn("⚠️  No API_KEY set: the API is open to anyone. Fine locally, never in production.");
    app.listen(PORT, () => {
      console.log(`⚡ PixelPulse server running on http://localhost:${PORT} (storage: ${store.name})`);
    });
  })
  .catch((err) => {
    console.error("❌ Couldn't start the storage backend:", err.message);
    process.exit(1);
  });
