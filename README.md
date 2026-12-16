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


## 📜 License

MIT
