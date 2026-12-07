# mailbun

##### Email — all in one place.

Local-first multi-account email client. Browser UI on localhost talks to a Node backend that handles IMAP/SMTP. Designed to wrap as an installable app (Electron/Tauri) later.

## Architecture

```
client/   React + Vite + Tailwind        (browser UI)
server/   Fastify + SQLite + imapflow    (IMAP/SMTP, sync, API)
shared/   TypeScript types               (DTOs shared across client/server)
```

## Quick start

```bash
npm install
npm run dev
```

- Server runs on `http://localhost:4100`
- Client runs on `http://localhost:5173` and proxies `/api` and `/ws` to the server

On first launch the UI prompts you to set a master password — this encrypts the IMAP/SMTP credentials of every account you add.

## Adding an account

Click **Add account**, type your email address, and the wizard picks the
right path, including Google Workspace and Microsoft 365 on custom domains.
Every step links straight to the page you need.

- **Gmail:** an **app password** (recommended, about 2 minutes, never
  expires), or **Sign in with Google** using your own free Google Cloud
  app. The wizard walks you through creating it, about 10 minutes once.
- **Outlook / Hotmail / Microsoft 365:** **Sign in with Microsoft**.
  Microsoft no longer allows app passwords for Outlook mail.
- **iCloud, Yahoo, Fastmail, Proton (Bridge), any IMAP server:** an app
  password, with step-by-step links in the wizard.

Building from source? See [docs/oauth-setup.md](docs/oauth-setup.md) for the
one-time Microsoft app registration.
