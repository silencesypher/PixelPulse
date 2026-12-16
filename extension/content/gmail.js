// PixelPulse Gmail content script: adds a tracking pixel to every email you
// send from Gmail. It runs inside mail.google.com and watches for "Send".
//
// Why we make the tracker id here instead of asking the server first:
// the pixel has to be in the email BEFORE Gmail sends it, and waiting for the
// server would be too slow. So we pick a random UUID, insert the pixel right
// away, and tell the server about it in the background.

(() => {
  const DEFAULT_SERVER = "http://localhost:3000";
  const settings = { serverUrl: DEFAULT_SERVER, autoTrack: true };

  // Load settings once, then keep them in sync when the popup changes them.
  browser.storage.local.get(["serverUrl", "autoTrack"]).then(applySettings);
  browser.storage.onChanged.addListener((changes) => {
    const updated = {};
    for (const key in changes) updated[key] = changes[key].newValue;
    applySettings(updated);
  });

  function applySettings(values) {
    if (values.serverUrl) settings.serverUrl = values.serverUrl.replace(/\/+$/, "");
    if (typeof values.autoTrack === "boolean") settings.autoTrack = values.autoTrack;
  }

  // Each compose window keeps one tracker id, so clicking Send twice
  // (e.g. after a "please add a recipient" error) doesn't create two trackers.
  const composeIds = new WeakMap();

  // ---------- Finding things in Gmail's page ----------
  // Gmail's HTML has no public API and can change. These selectors are the
  // fragile part of any Gmail extension; keep them all here.

  const BODY_SELECTOR = 'div[contenteditable="true"][role="textbox"]';

  function isSendButton(el) {
    const button = el.closest('[role="button"]');
    if (!button) return null;
    const label = button.getAttribute("data-tooltip") || button.getAttribute("aria-label") || "";
    // "aoO" is the class Gmail has used for the Send button for years;
    // the label check covers English if that class changes.
    return button.classList.contains("aoO") || /^Send\b/.test(label) ? button : null;
  }

  // Walk up from the Send button until we reach the element that also holds
  // the message body: that's this compose window.
  function findCompose(el) {
    let node = el;
    while (node && !node.querySelector?.(BODY_SELECTOR)) node = node.parentElement;
    return node;
  }

  function readEmailDetails(compose, body) {
    const subject = compose.querySelector('input[name="subjectbox"]')?.value || "";
    // Recipient "chips" carry the address in one of these attributes.
    const recipients = [...compose.querySelectorAll("[email], [data-hovercard-id]")]
      .filter((chip) => !body.contains(chip)) // ignore addresses inside the message text
      .map((chip) => chip.getAttribute("email") || chip.getAttribute("data-hovercard-id"))
      .filter((address) => address && address.includes("@"));
    return { subject, recipient: [...new Set(recipients)].join(", ") };
  }

  // ---------- Adding the pixel ----------

  function isOurPixel(img) {
    return img.src.startsWith(`${settings.serverUrl}/pixel/`);
  }

  function addPixel(compose) {
    const body = compose.querySelector(BODY_SELECTOR);
    if (!body) return;

    // Replies quote the earlier email. If that one was tracked, its pixel is
    // in the quote and would count YOUR reply's opens as opens of the old email.
    body.querySelectorAll("img").forEach((img) => isOurPixel(img) && img.remove());

    let id = composeIds.get(compose);
    if (!id) {
      id = crypto.randomUUID();
      composeIds.set(compose, id);
    }

    const pixel = document.createElement("img");
    pixel.src = `${settings.serverUrl}/pixel/${id}.gif`;
    pixel.width = 1;
    pixel.height = 1;
    pixel.alt = "";
    pixel.style.cssText = "width:1px;height:1px;border:0";
    body.appendChild(pixel);

    const details = readEmailDetails(compose, body);
    browser.runtime
      .sendMessage({ type: "createTracker", tracker: { id, ...details } })
      .catch((err) => console.warn("PixelPulse: couldn't save tracker:", err));
  }

  // ---------- Watching for Send ----------
  // We listen in the "capture" phase on the window. Capture runs from the top
  // of the page down to the clicked element, so our code runs before Gmail's
  // own Send handler and the pixel is already in the body when Gmail reads it.

  window.addEventListener(
    "mouseup",
    (event) => {
      if (!settings.autoTrack || event.button !== 0) return;
      const button = isSendButton(event.target);
      const compose = button && findCompose(button);
      if (compose) addPixel(compose);
    },
    true
  );

  // Ctrl+Enter (Cmd+Enter on Mac) also sends in Gmail.
  window.addEventListener(
    "keydown",
    (event) => {
      if (!settings.autoTrack) return;
      if (event.key !== "Enter" || !(event.ctrlKey || event.metaKey)) return;
      const body = event.target.closest?.(BODY_SELECTOR);
      const compose = body && findCompose(body);
      if (compose) addPixel(compose);
    },
    true
  );
})();
