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
| Extension | Firefox WebExtension (Manifest V3), vanilla JS, HTML, CSS (custom properties for themes, CSS Grid + media queries for layout) |
| Backend   | Node.js, Express.js, API-key auth           |
| Real-time | Server-Sent Events (`EventSource`), `browser.alarms` background sync |
| Database  | MongoDB Atlas in production · JSON file (`server/data/db.json`) for local development |
| Hosting   | Render (Blueprint in `render.yaml`)         |
| Client storage | `browser.storage.local` for settings and the synced tracker cache |

## 📁 Project structure

```
PixelPulse/
├── extension/   # Firefox extension (Manifest V3)
│   ├── manifest.json  # Extension name, permissions, scripts, popup
│   ├── background.js  # Syncs data to local storage, notifications, badge
│   ├── content/
│   │   └── gmail.js   # Adds the pixel when you send from Gmail
│   ├── icons/icon.svg
│   └── popup/         # Popup + full-page dashboard: trackers, search, filters, themes
│       ├── popup.html
│       ├── popup.css
│       └── popup.js
├── server/      # Node.js + Express tracking backend
│   ├── index.js       # Express app: pixel, REST API, API-key auth, live events, CORS
│   ├── store/
│   │   ├── index.js       # Picks MongoDB or the JSON file
│   │   ├── mongo-store.js # MongoDB Atlas (production)
│   │   ├── json-store.js  # JSON file in data/ (local development)
│   │   └── shared.js      # Validation both stores share
│   ├── .env.example   # Settings you can put in a local .env file
│   └── package.json
└── render.yaml  # Render Blueprint: how to build and run the server
```

## 🚀 Running the server locally

Requires Node.js 22+.

```bash
cd server
npm install
npm run dev     # restarts on file changes (or: npm start)
```

The server starts on `http://localhost:3000`. To change settings locally, copy `server/.env.example` to `server/.env` and edit it. `npm run dev` loads it automatically.

| Variable      | Default        | What it does |
|---------------|----------------|--------------|
| `PORT`        | `3000`         | Port to listen on (Render sets this itself) |
| `API_KEY`     | *(empty)*      | Secret required for every `/api` request. Empty means no key is needed, which is only OK locally |
| `MONGODB_URI` | *(empty)*      | MongoDB connection string. Empty means trackers are saved to `server/data/db.json`, which git ignores |
| `MONGODB_DB`  | `pixelpulse`   | Database name inside the cluster |

## ☁️ Deploying to Render + MongoDB Atlas (free)

Render's free plan wipes the server's disk whenever it restarts, so production data lives in a free MongoDB Atlas database.

**1. Create the database (MongoDB Atlas)**
1. Sign up at [mongodb.com/atlas](https://www.mongodb.com/atlas) and create a free **M0** cluster.
2. Under **Database Access**, add a database user with a password.
3. Under **Network Access**, allow access from anywhere (`0.0.0.0/0`). Render's free plan has no fixed IP address, so this is needed.
4. Click **Connect → Drivers** and copy the connection string (`mongodb+srv://…`). Put your user's password in place of `<password>`.

**2. Deploy the server (Render)**
1. Push this repo to GitHub.
2. In the [Render dashboard](https://dashboard.render.com), choose **New → Blueprint** and pick the repo. Render reads `render.yaml`.
3. When asked for `MONGODB_URI`, paste your Atlas connection string. Render generates `API_KEY` for you.
4. Wait for the deploy to finish, then open `https://<your-service>.onrender.com/`. You should see `{"name":"PixelPulse","status":"ok"}`. The logs show `storage: MongoDB`.

**3. Connect the extension**
1. In Render, open the service's **Environment** tab and copy the `API_KEY` value.
2. In the PixelPulse popup, open **Settings**, set **Server URL** to `https://<your-service>.onrender.com`, paste the **API key**, and click **Save**.

Free Render services go to sleep after 15 minutes without traffic, and waking up takes up to about a minute. If a recipient opens your email while the server is asleep, their mail provider may give up before it wakes, and that open is missed. A free uptime monitor that loads `/` every 10 minutes keeps it awake.

## 🦊 Loading the extension in Firefox

1. Start the server (see above).
2. In Firefox, go to `about:debugging#/runtime/this-firefox`.
3. Click **Load Temporary Add-on…** and pick `extension/manifest.json`.
4. Click the PixelPulse icon in the toolbar. You may need to pin it from the 🧩 extensions menu first.

In the popup you can:
- **Create a tracker:** enter a subject and an optional recipient, then copy the pixel URL or a ready-made `<img>` tag into your email.
- **See tracked emails:** each one shows its open count (green once opened) and when it was last opened. ✕ deletes it.
- **Change the server:** under **Settings**, set the server URL and API key. The URL defaults to `http://localhost:3000`, and the key can stay empty for a local server.
- **Turn Gmail auto-tracking on or off:** use the checkbox under **Settings**. It's on by default.

### 🔍 Search, filters and sorting

- **Search** by subject or recipient as you type. Matches are highlighted. Press **/** anywhere to jump to the search box.
- **Filter** with the **All / Opened / Unopened** chips.
- **Sort** by newest, oldest, most opens, or most recently opened.
- **Stats** at the top of the list show how many emails are tracked, how many were opened, and the open rate.

Filtering runs on the locally cached list, so results update instantly, even offline.

### 🎨 Themes

Pick a theme from the menu in the header: **System** (follows your OS light/dark mode), **Dark**, **Light**, **Ocean** or **Sunset**. Your choice is saved and applied right away in every open PixelPulse view.

### 📱 Responsive layout

Click **⤢** in the popup header to open PixelPulse as a full-page dashboard in a tab. On wide screens it uses two columns, with the form and settings on the left and the list filling the right. On narrow screens, like the popup or a phone, everything stacks in one column.

The dot in the header shows the live connection to the server: green means connected, red means offline. The "Synced …" line under the list shows when the data was last refreshed.

Firefox asks for permission to show notifications when you install the extension.

### ✉️ Automatic tracking in Gmail

With auto-tracking on, every email you send from Gmail (by clicking **Send** or pressing **Ctrl+Enter**) gets a tracking pixel automatically. It then shows up in the popup with its subject and recipients.

- The extension creates the tracker ID itself, so the pixel is in the email before Gmail sends it. The server is told in the background.
- When you reply to a tracked email, the old pixel in the quoted text is removed, so your reply's opens aren't counted for the old email.
- Clicking Send twice on the same draft (for example after a "missing recipient" error) keeps one tracker.
- Your own browser loading the pixel while you send isn't counted. The server remembers the IP address and browser that created each tracker, and ignores pixel requests that match both. A phone on the same Wi-Fi still counts, because its browser is different.
- The pixel is a transparent 1×1 image, so recipients don't see anything. To confirm it's there, use **Show original** in the received email and search for `pixel/`.

Firefox asks for access to `mail.google.com` when you install the extension. Allow it, or tracking won't run.

**Known limitations**
- Opens are only counted when the recipient's mail client can reach your server, so tracking real emails needs the deployed server (see [Deploying](#️-deploying-to-render--mongodb-atlas-free)). `localhost` only works for local testing.
- Gmail and other providers load images through their own proxies, so the IP and user agent of an open are the proxy's, not the reader's.
- Viewing your own sent email in Gmail later can count as an open. Gmail loads the image through its proxy, which looks the same as a recipient on Gmail.
- Some mail services load images automatically when an email *arrives*, before anyone reads it. Examples are Apple Mail's Privacy Protection and some company or college security scanners. These show up as opens the recipient didn't make.
- If the recipient's mail app blocks images (for example "Ask before displaying external images"), their open isn't counted.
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

**Authentication:** when `API_KEY` is set, every `/api` request needs the header `Authorization: Bearer <API_KEY>`, or it gets `401`. Because `EventSource` can't send headers, `/api/events` also accepts the key as `?key=<API_KEY>`. `/` and `/pixel/…` are always public, since mail clients must be able to load the pixel.

### Try it

Locally with no `API_KEY` set (add `-H "Authorization: Bearer <key>"` if you set one):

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
