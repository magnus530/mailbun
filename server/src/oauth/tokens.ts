import type { OAuthProvider } from "@mailclient/shared";
import { accountsRepo } from "../db/accounts.js";
import { emit } from "../sync/events.js";
import { getProviderConfig, redirectUri, type TokenResponse } from "./config.js";

interface CachedAccess {
  accessToken: string;
  expiresAt: number;
}

const cache = new Map<number, CachedAccess>();
// One refresh in flight per account. IDLE, folder sync and SMTP send can all
// ask for a token at the same moment; with rotating refresh tokens
// (Microsoft) parallel refreshes would race to persist different tokens.
const inflight = new Map<number, Promise<string>>();
const SAFETY_WINDOW_MS = 60_000;

// Thrown when the provider no longer accepts the stored grant. The account is
// flagged needs_reauth and the UI offers "Reconnect".
export class ReauthRequiredError extends Error {
  readonly reauthRequired = true;
}

export interface OAuthClientCreds {
  clientId: string;
  clientSecret: string | null;
}

// Exchange an authorization code for tokens.
export async function exchangeCodeForTokens(
  provider: OAuthProvider,
  client: OAuthClientCreds,
  code: string,
  verifier: string,
): Promise<TokenResponse> {
  const cfg = getProviderConfig(provider);
  const body = new URLSearchParams({
    code,
    client_id: client.clientId,
    code_verifier: verifier,
    redirect_uri: redirectUri(),
    grant_type: "authorization_code",
  });
  if (client.clientSecret) body.set("client_secret", client.clientSecret);

  const res = await fetch(cfg.tokenUrl, {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body: body.toString(),
  });
  if (!res.ok) {
    const text = await res.text();
    throw new TokenEndpointError(res.status, text);
  }
  return (await res.json()) as TokenResponse;
}

export class TokenEndpointError extends Error {
  readonly code: string;
  readonly description: string;
  constructor(public status: number, body: string) {
    let code = "";
    let description = body;
    try {
      const j = JSON.parse(body);
      code = String(j.error ?? "");
      description = String(j.error_description ?? j.error ?? body);
    } catch { /* not JSON */ }
    super(`token endpoint ${status}: ${code || description}`);
    this.code = code;
    this.description = description;
  }
}

// Refresh an access token using the stored refresh token. Microsoft rotates
// refresh tokens on every use: persist the new one before anything else, or
// the account is logged out once the old one ages out.
async function doRefresh(accountId: number): Promise<string> {
  const account = accountsRepo.getRow(accountId);
  if (!account || account.auth_method !== "oauth" || !account.oauth_provider) {
    throw new Error(`account ${accountId} is not an oauth account`);
  }
  const cfg = getProviderConfig(account.oauth_provider);
  const refresh = accountsRepo.getOAuthRefresh(accountId);
  if (!refresh) {
    throw markReauth(accountId, `${cfg.displayName} sign-in is missing — reconnect this account.`);
  }

  // The client that minted this refresh token. Accounts from before
  // per-account clients were stored fall back to the configured client and
  // adopt it once a refresh succeeds.
  const stored = accountsRepo.getOAuthClient(accountId);
  const client = stored ?? cfg.resolveClient();
  if (!client) {
    throw markReauth(
      accountId,
      account.oauth_provider === "google"
        ? "No Google Cloud app is set up any more — reconnect with an app password or your own Google Cloud app."
        : "This build has no Microsoft app registration configured.",
    );
  }

  const body = new URLSearchParams({
    client_id: client.clientId,
    refresh_token: refresh,
    grant_type: "refresh_token",
  });
  if (client.clientSecret) body.set("client_secret", client.clientSecret);

  let res: Response;
  try {
    res = await fetch(cfg.tokenUrl, {
      method: "POST",
      headers: { "content-type": "application/x-www-form-urlencoded" },
      body: body.toString(),
    });
  } catch (err: any) {
    // Network failure — transient, don't flag the account.
    throw new Error(`couldn't reach ${cfg.displayName} to refresh sign-in: ${err?.message ?? err}`);
  }
  if (!res.ok) {
    const err = new TokenEndpointError(res.status, await res.text());
    // invalid_grant: revoked, expired (Google "Testing" apps: 7 days;
    // Microsoft: 90 days unused), or password changed.
    // invalid_client / unauthorized_client: the OAuth client was deleted
    // or its secret rotated.
    if (["invalid_grant", "invalid_client", "unauthorized_client"].includes(err.code)) {
      throw markReauth(accountId, reauthMessage(account.oauth_provider, err));
    }
    throw new Error(`${cfg.displayName} token refresh failed: ${err.description}`);
  }

  const tokens = (await res.json()) as TokenResponse;
  if (tokens.refresh_token && tokens.refresh_token !== refresh) {
    accountsRepo.setOAuthRefresh(accountId, tokens.refresh_token);
  }
  if (!stored) accountsRepo.setOAuthClient(accountId, client.clientId, client.clientSecret);
  cache.set(accountId, {
    accessToken: tokens.access_token,
    expiresAt: Date.now() + tokens.expires_in * 1000,
  });
  return tokens.access_token;
}

function reauthMessage(provider: OAuthProvider, err: TokenEndpointError): string {
  if (provider === "google") {
    if (err.code === "invalid_grant") {
      return "Google sign-in expired or was revoked. Reconnect — and if this keeps happening every 7 days, publish your Google Cloud app (Audience → Publish app).";
    }
    return "Your Google Cloud OAuth client was deleted or its secret changed. Reconnect with updated client details.";
  }
  return "Microsoft sign-in expired or was revoked — reconnect this account.";
}

function markReauth(accountId: number, message: string): ReauthRequiredError {
  accountsRepo.setNeedsReauth(accountId, message);
  cache.delete(accountId);
  emit({ type: "sync:error", accountId, error: message });
  return new ReauthRequiredError(message);
}

export function refreshAccessToken(accountId: number): Promise<string> {
  const pending = inflight.get(accountId);
  if (pending) return pending;
  const p = doRefresh(accountId).finally(() => inflight.delete(accountId));
  inflight.set(accountId, p);
  return p;
}

// Get a valid access token for an account, refreshing if needed. Used by the
// IMAP/SMTP layers via XOAUTH2.
export async function getAccessToken(accountId: number): Promise<string> {
  const cached = cache.get(accountId);
  if (cached && cached.expiresAt - SAFETY_WINDOW_MS > Date.now()) {
    return cached.accessToken;
  }
  const row = accountsRepo.getRow(accountId);
  if (row?.needs_reauth) {
    throw new ReauthRequiredError(row.last_error ?? "Sign-in expired — reconnect this account.");
  }
  return refreshAccessToken(accountId);
}

export function invalidateAccessToken(accountId: number) {
  cache.delete(accountId);
}
