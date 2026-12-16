// Small helpers both stores use, so they validate data exactly the same way.

// A random (version 4) UUID, the only id format we accept from clients.
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

// Turn any value into a string of at most 200 characters.
const clean = (value) => String(value ?? "").slice(0, 200);

// When the extension adds the pixel to your email, YOUR browser loads it
// right away, which would look like an open. The tracker remembers which
// IP + browser created it, and a pixel request from that same IP AND browser
// is the sender, not the recipient. Both must match: a phone on the same
// Wi-Fi has the same IP but a different browser, so its opens still count.
function isSender(creator, { ip, userAgent }) {
  return Boolean(creator) && creator.ip === ip && creator.userAgent === userAgent;
}

module.exports = { UUID_RE, clean, isSender };
