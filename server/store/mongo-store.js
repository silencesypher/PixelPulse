// MongoDB store: used in production (Render), when MONGODB_URI is set.
// Render's free disk is wiped on every restart, so data has to live in a
// database outside the server. MongoDB Atlas has a free tier for that.
//
// Each tracker is one document, with its opens embedded as an array:
// { _id: "<uuid>", subject, recipient, createdAt, opens: [ { time, ip, userAgent } ] }

const crypto = require("crypto");
const { MongoClient } = require("mongodb");
const { UUID_RE, clean } = require("./shared");

let trackers; // the "trackers" collection, set by init()

// Ask MongoDB to compute the summary fields, so we never download every open
// just to count them.
const SUMMARY = {
  _id: 0,
  id: "$_id",
  subject: 1,
  recipient: 1,
  createdAt: 1,
  openCount: { $size: "$opens" },
  lastOpenedAt: { $ifNull: [{ $last: "$opens.time" }, null] },
};

async function init() {
  const client = new MongoClient(process.env.MONGODB_URI);
  await client.connect(); // fail at startup, not on the first request
  trackers = client.db(process.env.MONGODB_DB || "pixelpulse").collection("trackers");
  await trackers.createIndex({ createdAt: -1 }); // makes "newest first" fast
}

async function summaryOf(id) {
  const [doc] = await trackers.aggregate([{ $match: { _id: id } }, { $project: SUMMARY }]).toArray();
  return doc || null;
}

// "Upsert" = update if it exists, insert if it doesn't, in one atomic step.
// Re-sending the same id (Send clicked twice) just updates the details.
async function createTracker({ id, subject, recipient, creator }) {
  if (id !== undefined && !UUID_RE.test(id)) throw new Error("id must be a random (v4) UUID");
  const _id = id || crypto.randomUUID();

  await trackers.updateOne(
    { _id },
    {
      $set: { subject: clean(subject), recipient: clean(recipient) },
      // creator = { ip, userAgent } of the sender's browser (see recordOpen)
      $setOnInsert: { createdAt: new Date().toISOString(), creator, opens: [] },
    },
    { upsert: true }
  );
  return summaryOf(_id);
}

async function listTrackers() {
  return trackers.aggregate([{ $sort: { createdAt: -1 } }, { $project: SUMMARY }]).toArray();
}

async function getTracker(id) {
  const doc = await trackers.findOne({ _id: id });
  if (!doc) return null;
  return { ...(await summaryOf(id)), opens: doc.opens };
}

async function deleteTracker(id) {
  const { deletedCount } = await trackers.deleteOne({ _id: id });
  return deletedCount === 1;
}

// $push adds the open to the array inside MongoDB, so two opens arriving at
// the same moment can't overwrite each other.
// The $nor skips requests from the sender's own browser: same IP AND same
// browser as the creator (see isSender in shared.js for why).
async function recordOpen(id, { ip, userAgent }) {
  const { matchedCount } = await trackers.updateOne(
    { _id: id, $nor: [{ "creator.ip": ip, "creator.userAgent": userAgent }] },
    { $push: { opens: { time: new Date().toISOString(), ip, userAgent } } }
  );
  return matchedCount === 1;
}

module.exports = { name: "MongoDB", init, createTracker, listTrackers, getTracker, deleteTracker, recordOpen };
