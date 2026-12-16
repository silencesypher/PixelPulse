// Picks the storage backend. Both expose the same async functions, so the
// rest of the server doesn't care which one it's talking to.
//
// - MONGODB_URI set   → MongoDB (production on Render)
// - MONGODB_URI unset → JSON file in server/data (local development)

module.exports = process.env.MONGODB_URI ? require("./mongo-store") : require("./json-store");
