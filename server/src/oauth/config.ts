import type { OAuthProvider } from "@mailclient/shared";
import { googleClientStore, type StoredClient } from "./client-store.js";

// Per-provider OAuth configuration.
//
// Google: each user supplies their own Google Cloud "Desktop app" client in
//   the setup wizard (stored in the vault). GOOGLE_OAUTH_CLIENT_ID/SECRET env
//   vars still work as a developer override.
// Microsoft: the app ships one public client (PKCE, no secret) via
//   MICROSOFT_OAUTH_CLIENT_ID — baked into release builds from
//   electron/credentials.ts.
//
// Client IDs are resolved per request rather than snapshotted at module load,
// so a client pasted in the UI takes effect immediately.

export interface ResolvedClient extends StoredClient {
  source: "user" | "builtin";
}

export interface ProviderConfig {
  provider: OAuthProvider;
  displayName: string;
  authorizeUrl: string;
  tokenUrl: string;
  // Scopes that grant IMAP/SMTP via XOAUTH2 plus a way to read the user's
  // email address.
  scopes: string[];
  // The scope without which the account is useless. Google's granular
  // consent screen lets the user untick it, so we check the grant.
  requiredScope: string;
  // Provider-specific extras for the /authorize request.
  authorizeParams: Record<string, string>;
  // Default IMAP/SMTP host config that we know works for this provider.
  imapHost: string;
  imapPort: number;
  imapSecure: boolean;
  smtpHost: string;
  smtpPort: number;
  smtpSecure: boolean;
  // The OAuth client to use for a new sign-in. Null = not set up.
  resolveClient: () => ResolvedClient | null;
  // Pulls the user's email from the token response. Some providers ship it in
  // the id_token, others require a separate userinfo call.
  resolveEmail: (tokens: TokenResponse, fetchImpl: typeof fetch) => Promise<string>;
}

export interface TokenResponse {
  access_token: string;
  refresh_token?: string;
  id_token?: string;
  expires_in: number;
  token_type: string;
  scope?: string;
}

const decodeJwtPayload = (jwt: string): Record<string, any> | null => {
  try {
    const parts = jwt.split(".");
    if (parts.length < 2) return null;
    const payload = parts[1].replace(/-/g, "+").replace(/_/g, "/");
    const padded = payload + "=".repeat((4 - (payload.length % 4)) % 4);
    return JSON.parse(Buffer.from(padded, "base64").toString("utf8"));
  } catch {
    return null;
  }
};

const PROVIDERS: Record<OAuthProvider, ProviderConfig> = {
  google: {
    provider: "google",
    displayName: "Google",
    authorizeUrl: "https://accounts.google.com/o/oauth2/v2/auth",
    tokenUrl: "https://oauth2.googleapis.com/token",
    scopes: [
      "https://mail.google.com/",
      "openid",
      "email",
    ],
    requiredScope: "https://mail.google.com/",
    // Google only returns a refresh_token on first consent unless asked
    // again; offline + consent guarantees one every time.
    authorizeParams: { access_type: "offline", prompt: "consent" },
    imapHost: "imap.gmail.com",
    imapPort: 993,
    imapSecure: true,
    smtpHost: "smtp.gmail.com",
    smtpPort: 465,
    smtpSecure: true,
    resolveClient() {
      const user = googleClientStore.get();
      if (user?.clientId && user.clientSecret) return { ...user, source: "user" };
      const envId = process.env.GOOGLE_OAUTH_CLIENT_ID;
      if (envId) {
        return { clientId: envId, clientSecret: process.env.GOOGLE_OAUTH_CLIENT_SECRET ?? null, source: "builtin" };
      }
      return null;
    },
    async resolveEmail(tokens) {
      const claims = tokens.id_token ? decodeJwtPayload(tokens.id_token) : null;
      if (claims?.email) return String(claims.email);
      throw new Error("could not resolve email from Google id_token");
    },
  },
  microsoft: {
    provider: "microsoft",
    displayName: "Microsoft",
    // Use the /common authority so both personal and work/school accounts work.
    authorizeUrl: "https://login.microsoftonline.com/common/oauth2/v2.0/authorize",
    tokenUrl: "https://login.microsoftonline.com/common/oauth2/v2.0/token",
    scopes: [
      "https://outlook.office.com/IMAP.AccessAsUser.All",
      "https://outlook.office.com/SMTP.Send",
      "offline_access",
      "openid",
      "email",
    ],
    requiredScope: "IMAP.AccessAsUser.All",
    // offline_access (in scopes) is what yields the refresh token.
    // select_account lets people with several Microsoft accounts pick.
    authorizeParams: { prompt: "select_account" },
    imapHost: "outlook.office365.com",
    imapPort: 993,
    imapSecure: true,
    smtpHost: "smtp.office365.com",
    smtpPort: 587,
    smtpSecure: false, // STARTTLS
    resolveClient() {
      // Public client: PKCE only, never a secret (Entra rejects one with
      // AADSTS700025 when "Allow public client flows" is on).
      const id = process.env.MICROSOFT_OAUTH_CLIENT_ID;
      return id ? { clientId: id, clientSecret: null, source: "builtin" } : null;
    },
    async resolveEmail(tokens, fetchImpl) {
      const claims = tokens.id_token ? decodeJwtPayload(tokens.id_token) : null;
      if (claims?.email) return String(claims.email);
      if (claims?.preferred_username) return String(claims.preferred_username);
      // Fall back to Graph /me. Requires a User.Read scope which we don't
      // request — so this rarely runs.
      const r = await fetchImpl("https://graph.microsoft.com/v1.0/me", {
        headers: { Authorization: `Bearer ${tokens.access_token}` },
      });
      if (!r.ok) throw new Error(`Graph /me failed: ${r.status}`);
      const j = (await r.json()) as any;
      return j.mail || j.userPrincipalName;
    },
  },
};

export function getProviderConfig(provider: OAuthProvider): ProviderConfig {
  return PROVIDERS[provider];
}

export function listProviders(): ProviderConfig[] {
  return Object.values(PROVIDERS);
}

export function redirectUri(): string {
  // Loopback redirect — the only safe option for an installed app, per Google's
  // OAuth policy. Must match the redirect URI registered in Google Cloud.
  const port = Number(process.env.PORT ?? 4100);
  return `http://127.0.0.1:${port}/api/oauth/callback`;
}
