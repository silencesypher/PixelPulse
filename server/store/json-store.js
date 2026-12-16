// JSON-file store: keeps everything in memory and saves it to data/db.json.
// Used for local development, when no MONGODB_URI is set.
// Every function is async so it's interchangeable with the MongoDB store.

const fs = require("fs");
const path = require("path");
const crypto = require("crypto");
const { UUID_RE, clean, isSender } = require("./shared");

const DATA_DIR = path.join(__dirname, "..", "data");
const DB_FILE = path.join(DATA_DIR, "db.json");

// Shape: { trackers: { [id]: { id, subject, recipient, createdAt, opens: [ { time, ip, userAgent } ] } } }
let db = { trackers: {} };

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

async function init() {
  try {
    db = JSON.parse(fs.readFileSync(DB_FILE, "utf8"));
  } catch {
    db = { trackers: {} }; // first run, or the file is missing or broken
  }
}

// If the id already exists, the email was re-sent (e.g. Send clicked twice),
// so we just update its details.
async function createTracker({ id, subject, recipient, creator }) {
  if (id !== undefined && !UUID_RE.test(id)) throw new Error("id must be a random (v4) UUID");

  const existing = id && db.trackers[id];
  if (existing) {
    existing.subject = clean(subject);
    existing.recipient = clean(recipient);
    save();
    return summarize(existing);
  }

  const tracker = {
    id: id || crypto.randomUUID(), // unguessable, so nobody can fake opens for your emails
    subject: clean(subject),
    recipient: clean(recipient),
    createdAt: new Date().toISOString(),
    creator, // { ip, userAgent } of whoever created it (see recordOpen)
    opens: [],
  };
  db.trackers[tracker.id] = tracker;
  save();
  return summarize(tracker);
}

async function listTrackers() {
  return Object.values(db.trackers)
    .map(summarize)
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt)); // newest first
}

async function getTracker(id) {
  const t = db.trackers[id];
  return t ? { ...summarize(t), opens: t.opens } : null;
}

async function deleteTracker(id) {
  if (!db.trackers[id]) return false;
  delete db.trackers[id];
  save();
  return true;
}

// Returns false if the id is unknown (a random or deleted pixel URL), or if
// the request came from the sender's own browser (see isSender).
async function recordOpen(id, { ip, userAgent }) {
  const t = db.trackers[id];
  if (!t || isSender(t.creator, { ip, userAgent })) return false;
  t.opens.push({ time: new Date().toISOString(), ip, userAgent });
  save();
  return true;
}

module.exports = { name: "JSON file", init, createTracker, listTrackers, getTracker, deleteTracker, recordOpen };
