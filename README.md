# 📬⚡ PixelPulse

> Know the moment your email is opened: a real-time email open tracker, built as a Firefox extension with a Node.js backend.

PixelPulse puts an invisible 1×1 **tracking pixel** in the emails you send. When the recipient opens the email, their mail client loads that image from the PixelPulse server. The server records the open and pushes it to the extension right away, which updates the popup, shows a notification and puts a badge on the toolbar icon.

## 🧠 How it works

```
 ┌──────────────┐  1. create tracker   ┌──────────────────┐
 │   Firefox    │ ───────────────────▶ │  Node + Express  │
 │  Extension   │ ◀─────────────────── │      server      │
 │ (vanilla JS) │  4. live push (SSE)  └──────────────────┘
 └──────────────┘     + sync every 30 s            ▲
        │ 2. pixel injected in email           │ 3. recipient opens email →
        ▼                                      │    <img src=".../pixel/:id.gif">
   📧 Gmail compose  ──── sent ────▶  📥 Recipient's inbox
```

### 🔄 Real-time updates and local sync

- **Local cache:** the background script copies the tracker list into `browser.storage.local`. The popup draws from that cache, so it opens instantly and still shows your data when the server is offline, with a "Showing saved data" note.
- **Live push:** while the popup is open, it keeps a [Server-Sent Events](https://developer.mozilla.org/docs/Web/API/Server-sent_events) connection to `/api/events`. When an email is opened, the server pushes a message, and the row updates and flashes within a second.
- **Background sync:** when the popup is closed, an alarm wakes the background script every 30 seconds to check for new opens.
- **Notifications and badge:** each new open shows a Firefox notification and adds to a count on the toolbar icon. Opening the popup clears the count.

## 🛠️ Tech stack

| Layer     | Tech                                        |
|-----------|---------------------------------------------|
| Extension | Firefox WebExtension (Manifest V3), vanilla JS, HTML, CSS |
| Backend   | Node.js, Express.js                         |
| Real-time | Server-Sent Events (`EventSource`), `browser.alarms` background sync |
| Storage   | Server: JSON file (`server/data/db.json`) · Extension: `browser.storage.local` for settings and the synced tracker cache |

## 📁 Project structure

```
PixelPulse/
├── extension/   # Firefox extension (Manifest V3)
│   ├── manifest.json  # Extension name, permissions, scripts, popup
│   ├── background.js  # Syncs data to local storage, notifications, badge
│   ├── content/
│   │   └── gmail.js   # Adds the pixel when you send from Gmail
│   ├── icons/icon.svg
│   └── popup/         # Toolbar popup: create trackers, see opens, settings
│       ├── popup.html
│       ├── popup.css
│       └── popup.js
└── server/      # Node.js + Express tracking backend
    ├── index.js       # Express app: tracking pixel, REST API, live events, CORS
    ├── store.js       # In-memory store saved to data/db.json
    └── package.json
```

## 🚀 Running the server locally

Requires Node.js 18+.

```bash
cd server
npm install
npm run dev     # restarts on file changes (or: npm start)
```

The server starts on `http://localhost:3000`. Set the `PORT` environment variable to use another port.

Trackers and opens are saved to `server/data/db.json`, which git ignores, so they survive a restart.

## 🦊 Loading the extension in Firefox

1. Start the server (see above).
2. In Firefox, go to `about:debugging#/runtime/this-firefox`.
3. Click **Load Temporary Add-on…** and pick `extension/manifest.json`.
4. Click the PixelPulse icon in the toolbar. You may need to pin it from the 🧩 extensions menu first.

In the popup you can:
- **Create a tracker:** enter a subject and an optional recipient, then copy the pixel URL or a ready-made `<img>` tag into your email.
- **See tracked emails:** each one shows its open count (green once opened) and when it was last opened. ✕ deletes it.
- **Change the server:** under **Settings**, set the server URL. It defaults to `http://localhost:3000`.
- **Turn Gmail auto-tracking on or off:** use the checkbox under **Settings**. It's on by default.

The dot in the header shows the live connection to the server: green means connected, red means offline. The "Synced …" line under the list shows when the data was last refreshed.

Firefox asks for permission to show notifications when you install the extension.

### ✉️ Automatic tracking in Gmail

With auto-tracking on, every email you send from Gmail (by clicking **Send** or pressing **Ctrl+Enter**) gets a tracking pixel automatically. It then shows up in the popup with its subject and recipients.

- The extension creates the tracker ID itself, so the pixel is in the email before Gmail sends it. The server is told in the background.
- When you reply to a tracked email, the old pixel in the quoted text is removed, so your reply's opens aren't counted for the old email.
- Clicking Send twice on the same draft (for example after a "missing recipient" error) keeps one tracker.

Firefox asks for access to `mail.google.com` when you install the extension. Allow it, or tracking won't run.

**Known limitations**
- Opens are only counted when the recipient's mail client can reach your server, so tracking real emails needs the server deployed publicly. `localhost` only works for local testing.
- Gmail and other providers load images through their own proxies, so the IP and user agent of an open are the proxy's, not the reader's.
- Viewing your own sent email can count as an open.
- Gmail's page structure isn't a public API. If Gmail changes it, the selectors in `content/gmail.js` may need updating.

Temporary add-ons are removed when Firefox closes. Load it again the same way, or click **Reload** on the debugging page after editing the code.

## 🔌 API

| Method   | Endpoint             | Description |
|----------|----------------------|-------------|
| `GET`    | `/`                  | Health check. Returns `{ "name": "PixelPulse", "status": "ok" }` |
| `GET`    | `/pixel/:id.gif`     | Returns a transparent 1×1 GIF and records an open if `id` is a known tracker |
| `POST`   | `/api/trackers`      | Creates a tracker. Body: `{ "subject", "recipient", "id"? }`. `id` is optional and must be a v4 UUID; if it already exists, the tracker's details are updated. Returns the tracker plus its `pixelUrl` |
| `GET`    | `/api/trackers`      | Lists all trackers, newest first, with `openCount` and `lastOpenedAt` |
| `GET`    | `/api/trackers/:id`  | One tracker, including every open (`time`, `ip`, `userAgent`) |
| `DELETE` | `/api/trackers/:id`  | Deletes a tracker and its opens |
| `GET`    | `/api/events`        | Server-Sent Events stream. Sends `{ "type": "open" \| "created" \| "deleted", "id" }` whenever a tracker changes |

The pixel is sent with `no-cache` headers, so every open reaches the server. Unknown ids still get the pixel, so an email never shows a broken image.

### Try it

```bash
# 1. Create a tracker
curl -X POST http://localhost:3000/api/trackers \
  -H "Content-Type: application/json" \
  -d '{"subject":"Hello","recipient":"friend@example.com"}'

# 2. Open the returned pixelUrl in your browser (this counts as an "open")

# 3. See the open
curl http://localhost:3000/api/trackers
```

## 📜 License

MIT
