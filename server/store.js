// A tiny data store: keeps everything in memory and saves it to a JSON file,
// so trackers survive a server restart. Good enough for learning; a real app
// would use a database (Render's free disk is wiped on every redeploy).

const fs = require("fs");
const path = require("path");
const crypto = require("crypto");

const DATA_DIR = path.join(__dirname, "data");
const DB_FILE = path.join(DATA_DIR, "db.json");

// Shape: { trackers: { [id]: { id, subject, recipient, createdAt, opens: [ { time, ip, userAgent } ] } } }
let db = { trackers: {} };

function load() {
  try {
    db = JSON.parse(fs.readFileSync(DB_FILE, "utf8"));
  } catch {
    db = { trackers: {} }; // first run, or the file is missing or broken
  }
}

function save() {
  fs.mkdirSync(DATA_DIR, { recursive: true });
  // Write to a temp file and then rename, so a crash mid-write can't corrupt the db.
  const tmp = DB_FILE + ".tmp";
  fs.writeFileSync(tmp, JSON.stringify(db, null, 2));
  fs.renameSync(tmp, DB_FILE);
}

// What the API returns for a tracker: opens are summarized, not listed.
function summarize(t) {
  return {
    id: t.id,
    subject: t.subject,
    recipient: t.recipient,
    createdAt: t.createdAt,
    openCount: t.opens.length,
    lastOpenedAt: t.opens.length ? t.opens[t.opens.length - 1].time : null,
  };
}

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

// The extension may send its own random id (it must put the pixel in the email
// before the server replies). If that id already exists, the email was re-sent
// (e.g. Send was clicked twice), so we just update its details.
function createTracker({ id, subject = "", recipient = "" }) {
  if (id !== undefined && !UUID_RE.test(id)) {
    throw new Error("id must be a random (v4) UUID");
  }
  const existing = id && db.trackers[id];
  if (existing) {
    existing.subject = String(subject).slice(0, 200);
    existing.recipient = String(recipient).slice(0, 200);
    save();
    return summarize(existing);
  }

  const tracker = {
    id: id || crypto.randomUUID(), // unguessable, so nobody can fake opens for your emails
    subject: String(subject).slice(0, 200),
    recipient: String(recipient).slice(0, 200),
    createdAt: new Date().toISOString(),
    opens: [],
  };
  db.trackers[tracker.id] = tracker;
  save();
  return summarize(tracker);
}

function listTrackers() {
  return Object.values(db.trackers)
    .map(summarize)
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt)); // newest first
}

function getTracker(id) {
  const t = db.trackers[id];
  return t ? { ...summarize(t), opens: t.opens } : null;
}

function deleteTracker(id) {
  if (!db.trackers[id]) return false;
  delete db.trackers[id];
  save();
  return true;
}

// Returns false if the id is unknown (a random or deleted pixel URL).
function recordOpen(id, { ip, userAgent }) {
  const t = db.trackers[id];
  if (!t) return false;
  t.opens.push({ time: new Date().toISOString(), ip, userAgent });
  save();
  return true;
}

load();

module.exports = { createTracker, listTrackers, getTracker, deleteTracker, recordOpen };
