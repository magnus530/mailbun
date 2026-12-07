import { promises as dns } from "node:dns";
import type { FastifyInstance, FastifyReply } from "fastify";
import type {
  GoogleClientInfo, GoogleClientInput, OAuthProvider, OAuthProviderInfo, ProviderDetectResult,
} from "@mailclient/shared";
import { vault } from "../crypto/vault.js";
import { accountsRepo } from "../db/accounts.js";
import { syncManager } from "../sync/manager.js";
import { emit } from "../sync/events.js";
import { exchangeCodeForTokens, invalidateAccessToken, TokenEndpointError } from "../oauth/tokens.js";
import { getProviderConfig, listProviders, redirectUri } from "../oauth/config.js";
import { GOOGLE_CLIENT_ID_RE, googleClientStore } from "../oauth/client-store.js";
import { stateStore } from "../oauth/state-store.js";
import { challengeFromVerifier, generateState, generateVerifier } from "../oauth/pkce.js";

const SUPPORTED: OAuthProvider[] = ["google", "microsoft"];

function isSupported(p: string): p is OAuthProvider {
  return (SUPPORTED as string[]).includes(p);
}

export async function registerOAuthRoutes(app: FastifyInstance) {
  // Providers + whether each has an OAuth client available. The client uses
  // this to decide which sign-in paths to offer.
  app.get("/api/oauth/providers", async () => {
    const out: OAuthProviderInfo[] = listProviders().map((p) => {
      const client = vault.isUnlocked() ? p.resolveClient() : null;
      return {
        provider: p.provider,
        displayName: p.displayName,
        configured: !!client,
        source: client?.source ?? null,
      };
    });
    return out;
  });

  // ---- The user's own Google Cloud client --------------------------------

  app.get("/api/oauth/google/client", async (_req, reply) => {
    if (!vault.isUnlocked()) return reply.code(423).send({ error: "vault locked" });
    const stored = googleClientStore.get();
    const info: GoogleClientInfo = stored
      ? { clientId: stored.clientId, hasSecret: googleClientStore.hasSecret(), source: "user" }
      : process.env.GOOGLE_OAUTH_CLIENT_ID
        ? { clientId: process.env.GOOGLE_OAUTH_CLIENT_ID, hasSecret: !!process.env.GOOGLE_OAUTH_CLIENT_SECRET, source: "builtin" }
        : { clientId: null, hasSecret: false, source: null };
    return info;
  });

  app.put<{ Body: GoogleClientInput }>("/api/oauth/google/client", async (req, reply) => {
    if (!vault.isUnlocked()) return reply.code(423).send({ error: "vault locked" });
    const clientId = String(req.body?.clientId ?? "").trim();
    const clientSecret = String(req.body?.clientSecret ?? "").trim();
    if (!GOOGLE_CLIENT_ID_RE.test(clientId)) {
      return reply.code(400).send({
        error: "That doesn't look like a Google client ID — it should end in .apps.googleusercontent.com.",
      });
    }
    if (!clientSecret) {
      return reply.code(400).send({ error: "The client secret is required (it starts with GOCSPX-)." });
    }

    // Ask Google whether the pair is valid by redeeming a dummy code: a real
    // client gets "invalid_grant" (bad code), a wrong ID or secret gets
    // "invalid_client". Catches typos before the user is mid-sign-in.
    const verdict = await verifyGoogleClient(clientId, clientSecret);
    if (verdict === "invalid") {
      return reply.code(400).send({
        error: "Google rejected this client ID and secret. Re-copy both from the Clients page — the secret must belong to this client.",
      });
    }
    googleClientStore.save(clientId, clientSecret);
    return { ok: true, verified: verdict === "ok" };
  });

  app.delete("/api/oauth/google/client", async (_req, reply) => {
    if (!vault.isUnlocked()) return reply.code(423).send({ error: "vault locked" });
    googleClientStore.clear();
    return { ok: true };
  });

  // ---- Custom-domain detection --------------------------------------------
  // you@yourcompany.com may be Google Workspace or Microsoft 365. One MX
  // lookup tells us which sign-in path to recommend.
  app.get<{ Querystring: { email?: string } }>("/api/oauth/detect", async (req) => {
    const domain = String(req.query.email ?? "").split("@")[1]?.trim().toLowerCase();
    const result: ProviderDetectResult = { provider: null };
    if (!domain || !domain.includes(".")) return result;
    try {
      const mx = await withTimeout(dns.resolveMx(domain), 3000);
      const hosts = mx.map((r) => r.exchange.toLowerCase());
      if (hosts.some((h) => /(^|\.)(google|googlemail)\.com$/.test(h))) result.provider = "google";
      else if (hosts.some((h) => /(\.protection\.outlook\.com|\.outlook\.com)$/.test(h))) result.provider = "microsoft";
    } catch { /* no MX / offline — leave null */ }
    return result;
  });

  // ---- Browser sign-in ----------------------------------------------------
  // Step 1: the app opens this URL in the system browser. We generate state
  // + PKCE verifier, stash them, then 302 to the provider's authorize page.
  //   ?login_hint=<email>  pre-fills the account on the provider's page
  //   ?account=<id>        reconnect an existing account (implies its email)
  app.get<{ Params: { provider: string }; Querystring: { login_hint?: string; account?: string } }>(
    "/api/oauth/:provider/start",
    async (req, reply) => {
      const provider = req.params.provider;
      if (!isSupported(provider)) return reply.code(404).send({ error: "unknown provider" });
      const cfg = getProviderConfig(provider);
      if (!vault.isUnlocked()) {
        return sendPage(reply, failPage("Mailbun is locked", "Unlock Mailbun with your master password, then try again."));
      }
      const client = cfg.resolveClient();
      if (!client) {
        return sendPage(reply, failPage(
          `${cfg.displayName} sign-in isn't set up`,
          provider === "google"
            ? "Add your Google Cloud client ID and secret in Mailbun first (Add account → Gmail → Sign in with Google)."
            : "This build of Mailbun has no Microsoft app registration (MICROSOFT_OAUTH_CLIENT_ID).",
        ));
      }

      let loginHint = String(req.query.login_hint ?? "").trim();
      if (req.query.account) {
        const acct = accountsRepo.getRow(Number(req.query.account));
        if (acct) loginHint = acct.email;
      }

      const state = generateState();
      const verifier = generateVerifier();
      stateStore.put(state, {
        provider, verifier, createdAt: Date.now(),
        clientId: client.clientId, clientSecret: client.clientSecret,
      });

      const params = new URLSearchParams({
        client_id: client.clientId,
        redirect_uri: redirectUri(),
        response_type: "code",
        scope: cfg.scopes.join(" "),
        state,
        code_challenge: challengeFromVerifier(verifier),
        code_challenge_method: "S256",
        ...cfg.authorizeParams,
      });
      if (loginHint.includes("@")) params.set("login_hint", loginHint);
      reply.redirect(`${cfg.authorizeUrl}?${params.toString()}`);
    },
  );

  // Step 2: the provider redirects here (in the system browser). Exchange the
  // code, persist the account, tell the app over the socket, and show a
  // "you can close this tab" page.
  app.get<{ Querystring: { code?: string; state?: string; error?: string; error_description?: string } }>(
    "/api/oauth/callback",
    async (req, reply) => {
      const { code, state, error, error_description } = req.query;
      const flow = state ? stateStore.take(state) : null;
      const provider: OAuthProvider = flow?.provider ?? "google";

      const fail = (title: string, detail: string) => {
        if (flow) emit({ type: "oauth:failed", provider: flow.provider, error: title, detail });
        return sendPage(reply, failPage(title, detail));
      };

      if (error) {
        const f = describeAuthorizeError(provider, error, error_description, flow?.clientId);
        return fail(f.title, f.detail);
      }
      if (!code || !state) return fail("Sign-in was interrupted", "The provider didn't send back a sign-in code. Start again from Mailbun.");
      if (!flow) {
        return fail("This sign-in link has expired", "Sign-in links are valid for 10 minutes and work once. Start again from Mailbun.");
      }
      if (!vault.isUnlocked()) return fail("Mailbun is locked", "Unlock Mailbun, then start the sign-in again.");

      const cfg = getProviderConfig(flow.provider);
      try {
        const tokens = await exchangeCodeForTokens(
          flow.provider, { clientId: flow.clientId, clientSecret: flow.clientSecret }, code, flow.verifier,
        );

        // Google's consent screen has a checkbox per permission; if the
        // Gmail one was unticked we'd get a token that can't read mail.
        if (!hasScope(tokens.scope, cfg.requiredScope)) {
          return fail(
            "Mail access wasn't granted",
            flow.provider === "google"
              ? "On Google's permission screen, make sure the box “Read, compose, send, and permanently delete all your email from Gmail” is ticked, then try again."
              : "Mailbun needs permission to access your mailbox. Try again and accept all requested permissions.",
          );
        }
        if (!tokens.refresh_token) {
          return fail(
            "No long-term sign-in was granted",
            "Remove Mailbun at https://myaccount.google.com/connections, then sign in again.",
          );
        }

        const email = await cfg.resolveEmail(tokens, fetch);
        const account = accountsRepo.upsertOAuth({
          email,
          provider: flow.provider,
          refreshToken: tokens.refresh_token,
          clientId: flow.clientId,
          clientSecret: flow.clientSecret,
          imapHost: cfg.imapHost, imapPort: cfg.imapPort, imapSecure: cfg.imapSecure,
          smtpHost: cfg.smtpHost, smtpPort: cfg.smtpPort, smtpSecure: cfg.smtpSecure,
        });

        // Drop any stale access token and restart the worker: on a
        // reconnect the old worker is parked on the dead grant.
        invalidateAccessToken(account.id);
        await syncManager.stopAccount(account.id);
        syncManager.startAccount(account.id).catch((err) =>
          app.log.error({ err, accountId: account.id }, "post-oauth sync start failed"),
        );

        emit({ type: "oauth:done", accountId: account.id, email, provider: flow.provider });
        return sendPage(reply, successPage(email, flow.provider));
      } catch (err: any) {
        app.log.error({ err }, "oauth callback failed");
        if (err instanceof TokenEndpointError) {
          const f = describeTokenError(flow.provider, err, flow.clientId);
          return fail(f.title, f.detail);
        }
        return fail("Sign-in couldn't be completed", err?.message ?? String(err));
      }
    },
  );
}

// ---------------------------------------------------------------------------

async function verifyGoogleClient(clientId: string, clientSecret: string): Promise<"ok" | "invalid" | "unknown"> {
  try {
    const res = await withTimeout(fetch("https://oauth2.googleapis.com/token", {
      method: "POST",
      headers: { "content-type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({
        grant_type: "authorization_code",
        code: "mailbun-client-check",
        client_id: clientId,
        client_secret: clientSecret,
        redirect_uri: redirectUri(),
      }).toString(),
    }), 8000);
    const j = (await res.json().catch(() => ({}))) as { error?: string };
    if (j.error === "invalid_client" || j.error === "unauthorized_client") return "invalid";
    return "ok";
  } catch {
    return "unknown"; // offline — save anyway, sign-in will surface problems
  }
}

function hasScope(granted: string | undefined, required: string): boolean {
  // Some token responses omit `scope` (meaning "as requested").
  if (!granted) return true;
  return granted.split(/\s+/).some((s) => s === required || s.endsWith(`/${required}`));
}

function withTimeout<T>(p: Promise<T>, ms: number): Promise<T> {
  return new Promise((resolve, reject) => {
    const t = setTimeout(() => reject(new Error("timeout")), ms);
    p.then((v) => { clearTimeout(t); resolve(v); }, (e) => { clearTimeout(t); reject(e); });
  });
}

interface Friendly { title: string; detail: string }

// Errors the provider sends back to the redirect URI (?error=...).
function describeAuthorizeError(provider: OAuthProvider, code: string, description?: string, clientId?: string): Friendly {
  const desc = description ?? "";
  if (code === "access_denied" && !/AADSTS/.test(desc)) {
    return { title: "Sign-in was cancelled", detail: "No changes were made. You can start again from Mailbun whenever you're ready." };
  }
  if (provider === "microsoft") return describeAadsts(desc, clientId) ?? { title: "Microsoft sign-in failed", detail: desc || code };
  return { title: "Google sign-in failed", detail: desc || code };
}

// Errors from the token endpoint during code exchange.
function describeTokenError(provider: OAuthProvider, err: TokenEndpointError, clientId: string): Friendly {
  if (provider === "microsoft") {
    return describeAadsts(err.description, clientId) ?? { title: "Microsoft sign-in failed", detail: err.description };
  }
  if (err.code === "invalid_client") {
    return {
      title: "Google rejected your client secret",
      detail: "In Mailbun, open Add account → Gmail → Sign in with Google → “Change client”, and paste the secret for this exact client.",
    };
  }
  if (err.code === "redirect_uri_mismatch") {
    return {
      title: "Wrong kind of Google client",
      detail: "Your OAuth client must be of type “Desktop app”, not “Web application”. Create a Desktop app client and paste its ID and secret into Mailbun.",
    };
  }
  return { title: "Google sign-in failed", detail: err.description };
}

// Microsoft identity platform errors carry an AADSTS code; translate the ones
// people actually hit into something they can act on.
function describeAadsts(desc: string, clientId?: string): Friendly | null {
  const m = /AADSTS(\d+)/.exec(desc);
  const code = m?.[1];
  if (/not enabled for consumers|AADSTS50020/.test(desc) || code === "50020") {
    return {
      title: "Personal Microsoft accounts aren't enabled",
      detail: "The app registration must allow “personal Microsoft accounts” (Authentication → Supported account types).",
    };
  }
  switch (code) {
    case "700016":
      return { title: "App registration not found", detail: "The Microsoft client ID is wrong, or the registration doesn't allow this kind of account." };
    case "50011":
      return { title: "Redirect URI not registered", detail: `Add ${redirectUri().replace(/:\d+/, "")} under Authentication → Mobile and desktop applications.` };
    case "7000218":
      return { title: "Public client flows are off", detail: "In the app registration, set Authentication → “Allow public client flows” to Yes, and make sure the redirect is under “Mobile and desktop applications” (not Web)." };
    case "700025":
      return { title: "Client secret not allowed", detail: "The app registration is a public client and must not receive a secret. Check that Mailbun is up to date." };
    case "65001":
    case "90094":
    case "90095":
      return {
        title: "Your organization needs to approve Mailbun",
        detail: "Your IT admin must approve Mailbun before you can sign in with this work or school account."
          + (clientId ? ` Send them this approval link: https://login.microsoftonline.com/common/adminconsent?client_id=${clientId}` : ""),
      };
    case "53003":
      return { title: "Blocked by your organization's policy", detail: "A Conditional Access policy blocked the sign-in. Contact your IT admin." };
    case "50076":
    case "50079":
      return { title: "Extra verification required", detail: "Complete multi-factor sign-in on Microsoft's page, then try again." };
  }
  return null;
}

function sendPage(reply: FastifyReply, html: string) {
  return reply.type("text/html").header("cache-control", "no-store").send(html);
}

function esc(s: string): string {
  return s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}

// Escape, then turn bare https:// URLs into links.
function linkify(s: string): string {
  return esc(s).replace(/https:\/\/[^\s<]+[^\s<.,)]/g, (u) => `<a href="${u}" target="_blank" rel="noreferrer">${u}</a>`);
}

function pageShell(opts: { ok: boolean; title: string; bodyHtml: string }): string {
  const icon = opts.ok
    ? `<svg viewBox="0 0 24 24" width="28" height="28" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><path d="M20 6 9 17l-5-5"/></svg>`
    : `<svg viewBox="0 0 24 24" width="28" height="28" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><path d="M12 8v5M12 16.5v.5"/><circle cx="12" cy="12" r="9.5"/></svg>`;
  return `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${esc(opts.title)} · Mailbun</title>
<style>
  :root { --bg:#0b0e14; --card:#11151d; --border:#232935; --fg:#e6e9f0; --muted:#a0a7b8; --subtle:#6e768a; --link:#60a5fa;
          --tone:${opts.ok ? "#10b981" : "#f59e0b"}; color-scheme: dark; }
  @media (prefers-color-scheme: light) {
    :root { --bg:#f7f8fa; --card:#fff; --border:#e0e3ea; --fg:#181b21; --muted:#575e6e; --subtle:#828a9a; --link:#2563eb;
            --tone:${opts.ok ? "#059669" : "#d97706"}; color-scheme: light; }
  }
  * { box-sizing: border-box; }
  body { margin:0; min-height:100vh; display:grid; place-items:center; padding:24px;
         font: 15px/1.55 Inter, system-ui, -apple-system, "Segoe UI", sans-serif; background:var(--bg); color:var(--fg); }
  .card { width:100%; max-width:440px; padding:36px 32px 28px; border-radius:20px; background:var(--card);
          border:1px solid var(--border); text-align:center; box-shadow:0 20px 60px rgba(0,0,0,.25);
          animation: in .35s cubic-bezier(.2,.8,.2,1); }
  @keyframes in { from { opacity:0; transform: translateY(8px) scale(.98); } }
  .badge { width:56px; height:56px; margin:0 auto 18px; border-radius:50%; display:grid; place-items:center;
           color:var(--tone); background: color-mix(in srgb, var(--tone) 14%, transparent); }
  h1 { margin:0 0 8px; font-size:20px; font-weight:650; letter-spacing:-.01em; }
  p { margin:0 0 6px; color:var(--muted); }
  strong { color:var(--fg); font-weight:600; }
  a { color:var(--link); word-break: break-all; }
  .hint { margin-top:22px; padding-top:16px; border-top:1px solid var(--border); font-size:13px; color:var(--subtle); }
  .brand { margin-top:18px; font-size:12px; color:var(--subtle); letter-spacing:.02em; }
</style></head>
<body>
  <main class="card">
    <div class="badge">${icon}</div>
    <h1>${esc(opts.title)}</h1>
    ${opts.bodyHtml}
    <p class="hint">You can close this tab and go back to Mailbun.</p>
    <div class="brand">Mailbun</div>
  </main>
  <script>
    // Closes the tab when the browser allows it (tabs opened by the app in
    // web mode); in the system browser this is a harmless no-op.
    setTimeout(function () { try { window.close(); } catch (e) {} }, ${opts.ok ? 2500 : 600000});
  </script>
</body></html>`;
}

function successPage(email: string, provider: OAuthProvider): string {
  const name = provider === "google" ? "Gmail" : "Outlook";
  return pageShell({
    ok: true,
    title: `${name} is connected`,
    bodyHtml: `<p><strong>${esc(email)}</strong> is now syncing in Mailbun.</p>`,
  });
}

function failPage(title: string, detail: string): string {
  return pageShell({ ok: false, title, bodyHtml: `<p>${linkify(detail)}</p>` });
}
