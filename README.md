# 📬⚡ PixelPulse

> Know the moment your email is opened: a real-time email open tracker, built as a Firefox extension with a Node.js backend.

PixelPulse puts an invisible 1×1 **tracking pixel** in the emails you send. When the recipient opens the email, their mail client loads that image from the PixelPulse server. The server logs the open, and the extension shows it to you live.

## 🧠 How it works

```
 ┌──────────────┐  1. create tracker   ┌──────────────────┐
 │   Firefox    │ ───────────────────▶ │  Node + Express  │
 │  Extension   │ ◀─────────────────── │  server (Render) │
 │ (vanilla JS) │  4. poll for opens   └──────────────────┘
 └──────────────┘                              ▲
        │ 2. pixel injected in email           │ 3. recipient opens email →
        ▼                                      │    <img src=".../pixel/:id.gif">
   📧 Gmail compose  ──── sent ────▶  📥 Recipient's inbox
```

## 🛠️ Tech stack

| Layer     | Tech                                        |
|-----------|---------------------------------------------|
| Extension | Firefox WebExtension (Manifest V2/V3), vanilla JS, HTML, CSS |
| Backend   | Node.js, Express.js                         |
| Hosting   | Render                                      |
| Storage   | `browser.storage.local` for syncing data on the client |

## 📁 Project structure

```
PixelPulse/
├── extension/   # Firefox extension (Manifest V3)
│   ├── manifest.json  # Extension name, permissions, popup
│   ├── icons/icon.svg
│   └── popup/         # Toolbar popup: create trackers, see opens, settings
│       ├── popup.html
│       ├── popup.css
│       └── popup.js
└── server/      # Node.js + Express tracking backend
    ├── index.js       # Express app: tracking pixel, REST API, CORS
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

The dot in the header shows whether the server can be reached: green means online, red means offline.

Temporary add-ons are removed when Firefox closes. Load it again the same way, or click **Reload** on the debugging page after editing the code.

## 🔌 API

| Method   | Endpoint             | Description |
|----------|----------------------|-------------|
| `GET`    | `/`                  | Health check. Returns `{ "name": "PixelPulse", "status": "ok" }` |
| `GET`    | `/pixel/:id.gif`     | Returns a transparent 1×1 GIF and records an open if `id` is a known tracker |
| `POST`   | `/api/trackers`      | Creates a tracker. Body: `{ "subject", "recipient" }`. Returns the tracker plus its `pixelUrl` |
| `GET`    | `/api/trackers`      | Lists all trackers, newest first, with `openCount` and `lastOpenedAt` |
| `GET`    | `/api/trackers/:id`  | One tracker, including every open (`time`, `ip`, `userAgent`) |
| `DELETE` | `/api/trackers/:id`  | Deletes a tracker and its opens |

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
