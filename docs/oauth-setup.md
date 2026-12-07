# OAuth setup (maintainers)

How Mailbun signs in to the big providers:

| Provider | How users connect | What the maintainer sets up |
| --- | --- | --- |
| Gmail / Google Workspace | App password (recommended), or **their own** Google Cloud OAuth client, pasted in the Add-account wizard | Nothing |
| Outlook / Hotmail / Microsoft 365 | Sign in with Microsoft (public client + PKCE, rolling refresh tokens) | One Entra app registration; its client ID ships in the build |

Users never see this file. The wizard links them to every page they need.

---

## Microsoft: one app registration

1. Open **App registrations** at
   <https://portal.azure.com/#view/Microsoft_AAD_RegisteredApps/ApplicationsListBlade>
   (or entra.microsoft.com → Applications → App registrations) and click **New registration**.
   - **Name:** `Mailbun`. Users see this name on Microsoft's consent screen.
   - **Supported account types:** *Accounts in any organizational directory (Any Microsoft Entra ID tenant – Multitenant) and personal Microsoft accounts (e.g. Skype, Xbox)*.
   - **Redirect URI:** platform **Public client/native (mobile & desktop)**, URI
     `http://127.0.0.1/api/oauth/callback`.
     Microsoft ignores the port on loopback redirects, so the app's port 4100
     (or any `PORT`) matches.
     - If the form rejects `127.0.0.1`, register without a redirect URI, then
       open **Manifest** and set:
       ```json
       "publicClient": { "redirectUris": ["http://127.0.0.1/api/oauth/callback"] }
       ```
2. **Authentication** → **Advanced settings** → **Allow public client flows** → **Yes** → **Save**.
   Do **not** create a client secret. Mailbun is a public client, and Entra
   rejects a secret from one.
3. **API permissions** → **Add a permission** → **Microsoft Graph** → **Delegated permissions**, then add:
   `IMAP.AccessAsUser.All`, `SMTP.Send`, `offline_access`, `openid`, `email`.
   (Mailbun requests these dynamically anyway. Listing them here makes the admin-consent page show them.)
4. Optional but nice: **Branding & properties**. Add a logo and a homepage URL.
5. Copy the **Application (client) ID** from **Overview** and put it in:
   - `.env` at the repo root, for `npm run dev`:
     ```
     MICROSOFT_OAUTH_CLIENT_ID=<client id>
     ```
   - `electron/credentials.ts` (gitignored; copy `credentials.example.ts`), for local release builds.
   - The `MAILBUN_CREDENTIALS_B64` GitHub Actions secret, for CI releases:
     ```bash
     base64 -w0 electron/credentials.ts   # macOS: base64 -i electron/credentials.ts
     ```

### Work and school accounts

Many organizations only let users consent to apps from **verified
publishers**. Until the registration is publisher-verified, those users see
"Need admin approval". Mailbun's error page then gives them an admin-consent
link to forward to IT:
`https://login.microsoftonline.com/common/adminconsent?client_id=<client id>`.
Publisher verification is free. It needs a Microsoft AI Cloud Partner Program ID linked under **Branding & properties**.

Personal accounts (outlook.com, hotmail.com, live.com) aren't affected.

### Staying signed in

Mailbun requests `offline_access` and saves the rotated refresh token on
every refresh. One refresh runs at a time per account, so concurrent
IMAP/SMTP connections can't race. A grant that goes unused for 90 days
expires. The account is then flagged and shows a **Reconnect** button.

---

## Google: nothing to register

Mailbun doesn't ship a Google OAuth client. Gmail access is a
restricted scope, and a shared client would need Google's paid security
assessment. Users either:

- create an **app password** (2-Step Verification required), or
- create their own Google Cloud project and **Desktop app** OAuth client, and
  paste the client ID and secret (or drop the downloaded JSON) into the
  wizard. Mailbun checks the pair with Google before saving it, and stores it
  encrypted in the vault. The wizard tells them to **publish** the app
  (Audience → Publish app). Apps left in *Testing* get refresh tokens that
  die after 7 days.

Each OAuth account remembers which client minted its refresh token, so
changing the saved client later doesn't break existing accounts.

`GOOGLE_OAUTH_CLIENT_ID` / `GOOGLE_OAUTH_CLIENT_SECRET` in `.env` still work as
a **developer override** for the dev server. Packaged builds ignore any
`GOOGLE_*` entries in `credentials.ts`.
