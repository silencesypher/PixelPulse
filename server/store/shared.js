// Small helpers both stores use, so they validate data exactly the same way.

// A random (version 4) UUID, the only id format we accept from clients.
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

// Turn any value into a string of at most 200 characters.
const clean = (value) => String(value ?? "").slice(0, 200);

module.exports = { UUID_RE, clean };
