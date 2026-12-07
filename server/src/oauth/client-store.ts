import { db } from "../db/index.js";
import { vault } from "../crypto/vault.js";

// The user's own Google Cloud OAuth client ("Desktop app" type), pasted in
// the setup wizard. Google won't let an open-source desktop app ship one
// shared client for the restricted Gmail scope without a paid security
// audit, so each user brings their own; it lives in the settings table with
// the secret encrypted by the vault.
//
// Google's docs say a Desktop client's secret "is not treated as a secret",
// but there's no reason to leave it in plaintext either.

const ID_KEY = "google_oauth_client_id";
const SECRET_KEY = "google_oauth_client_secret_enc";

function get(key: string): string | null {
  const row = db.prepare("SELECT value FROM settings WHERE key = ?").get(key) as
    | { value: string } | undefined;
  return row?.value ?? null;
}

function set(key: string, value: string) {
  db.prepare(
    "INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value",
  ).run(key, value);
}

function del(key: string) {
  db.prepare("DELETE FROM settings WHERE key = ?").run(key);
}

export interface StoredClient {
  clientId: string;
  clientSecret: string | null;
}

export const googleClientStore = {
  get(): StoredClient | null {
    const clientId = get(ID_KEY);
    if (!clientId) return null;
    const enc = get(SECRET_KEY);
    let clientSecret: string | null = null;
    if (enc && vault.isUnlocked()) {
      try { clientSecret = vault.decryptString(Buffer.from(enc, "hex")); } catch { /* corrupt */ }
    }
    return { clientId, clientSecret };
  },
  hasSecret(): boolean {
    return get(SECRET_KEY) !== null;
  },
  save(clientId: string, clientSecret: string) {
    const enc = vault.encryptString(clientSecret).toString("hex");
    db.transaction(() => {
      set(ID_KEY, clientId);
      set(SECRET_KEY, enc);
    })();
  },
  clear() {
    db.transaction(() => {
      del(ID_KEY);
      del(SECRET_KEY);
    })();
  },
};

export const GOOGLE_CLIENT_ID_RE = /^\d+-[a-z0-9]+\.apps\.googleusercontent\.com$/;
