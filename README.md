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
├── extension/   # Firefox extension (popup UI, content script, background)
└── server/      # Node.js + Express tracking backend
```

## 🗺️ Build roadmap

- [x] **Step 1:** Project setup, git, GitHub
- [ ] **Step 2:** Express server that serves a 1×1 tracking pixel
- [ ] **Step 3:** Log opens and expose a REST API
- [ ] **Step 4:** Minimal Firefox extension (manifest + popup)
- [ ] **Step 5:** Content script that injects the pixel into Gmail compose
- [ ] **Step 6:** Real-time dashboard: polling, local data sync
- [ ] **Step 7:** Search, filters, and multi-theme responsive UI
- [ ] **Step 8:** Deploy the server to Render and connect the extension

## 📜 License

MIT
