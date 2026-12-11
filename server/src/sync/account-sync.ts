import type { ImapFlow } from "imapflow";
import type { FastifyBaseLogger } from "fastify";
import { accountsRepo } from "../db/accounts.js";
import { foldersRepo } from "../db/folders.js";
import { createImap, listFolders, withMailbox } from "./imap.js";
import { imapConfigForAccount } from "./auth.js";
import { persistMessage, removeMessageByUid, updateFolderCounts } from "./persist.js";
import { heldRemovals } from "./pending-removals.js";
import { emit } from "./events.js";

const INITIAL_FETCH_LIMIT_PER_FOLDER = 200;
// A message that fails to download or parse this many times in a row is
// given up on (until the app restarts), so one broken message can't stall
// its folder forever.
const MAX_FETCH_ATTEMPTS = 3;

type FolderSyncResult = "complete" | "connection-lost";

export interface AccountSyncDeps {
  log: FastifyBaseLogger;
}

export class AccountSync {
  private client: ImapFlow | null = null;
  private connecting: Promise<void> | null = null;
  private syncing = false;
  private idleStop: (() => void) | null = null;
  // `${folderId}:${uid}` -> consecutive failed download attempts.
  private fetchFailures = new Map<string, number>();

  constructor(public readonly accountId: number, private deps: AccountSyncDeps) {}

  private get log() {
    return this.deps.log.child({ accountId: this.accountId, scope: "imap" });
  }

  private async connect(): Promise<ImapFlow> {
    if (this.client && this.client.usable) return this.client;
    if (this.connecting) {
      await this.connecting;
      return this.client!;
    }
    const account = accountsRepo.getRow(this.accountId);
    if (!account) throw new Error(`account ${this.accountId} not found`);
    const config = await imapConfigForAccount(account);
    const client = createImap(config);
    // Register listeners BEFORE connect so any 'error' event emitted during
    // the handshake doesn't escape as an uncaughtException.
    client.on("error", (err: any) => this.log.error({ err: err?.message ?? err }, "imap error"));
    client.on("close", () => {
      this.log.info("imap closed");
      if (this.client === client) this.client = null;
    });
    this.connecting = (async () => {
      this.log.info("connecting to IMAP");
      await client.connect();
      this.client = client;
    })();
    try {
      await this.connecting;
    } finally {
      this.connecting = null;
    }
    return this.client!;
  }

  async syncAll(): Promise<void> {
    if (this.syncing) {
      this.log.debug("sync already in progress, skipping");
      return;
    }
    this.syncing = true;
    emit({ type: "sync:start", accountId: this.accountId });
    try {
      const remoteFolders = await listFolders(await this.connect());

      // Persist folder list (preserves uidvalidity etc.)
      for (const f of remoteFolders) {
        foldersRepo.upsert({
          accountId: this.accountId,
          path: f.path,
          name: f.name,
          delimiter: f.delimiter,
          role: f.role,
        });
      }

      // Sync content for inbox first, then other "interesting" folders.
      const ordered = [...remoteFolders].sort((a, b) => priority(a.role) - priority(b.role));
      for (const f of ordered) {
        if (f.flags.has("\\Noselect")) continue;
        // A full sync also re-scans for UIDs missed by earlier passes.
        await this.syncFolderWithReconnect(f.path, true);
      }

      accountsRepo.updateSyncedAt(this.accountId, Date.now());
      emit({ type: "sync:done", accountId: this.accountId });
    } catch (err: any) {
      const msg = describeSyncError(err, accountsRepo.getRow(this.accountId));
      this.log.error({ err }, "account sync failed");
      accountsRepo.setError(this.accountId, msg);
      emit({ type: "sync:error", accountId: this.accountId, error: msg });
    } finally {
      this.syncing = false;
    }
  }

  // Targeted refresh of just the inbox. Used for IMAP IDLE new-mail events,
  // where running a full syncAll() — which also walks Sent, Drafts,
  // [Gmail]/All Mail, Trash, etc. — delays the one folder the user is
  // actually watching by many seconds. The withMailbox lock inside
  // syncFolder serializes against any concurrent poll-driven syncAll, and
  // persistMessage's existence check makes a double-fetch harmless.
  async syncInbox(): Promise<void> {
    const inbox = foldersRepo
      .listForAccount(this.accountId)
      .find((f) => f.role === "inbox");
    if (!inbox) {
      // Inbox not discovered yet — only the first full sync finds folders.
      await this.syncAll();
      return;
    }
    await this.syncFolderWithReconnect(inbox.path, false);
  }

  // Sync one folder. If the connection drops partway (Outlook closes IMAP
  // sessions when the OAuth token expires and throttles big downloads),
  // reconnect and pick up where it stopped, once. Anything still missing
  // after that is retried on the next sync, because uidnext only moves past
  // messages that were actually stored.
  private async syncFolderWithReconnect(path: string, fillGaps: boolean): Promise<void> {
    for (let attempt = 1; attempt <= 2; attempt++) {
      try {
        const result = await this.syncFolder(await this.connect(), path, fillGaps);
        if (result === "complete") return;
        this.log.warn({ folder: path, attempt }, "connection lost mid-folder, reconnecting");
      } catch (err) {
        this.log.error({ err, folder: path }, "folder sync failed");
        return;
      }
    }
  }

  // Download messages from `path` we don't have yet.
  //
  // Normally that means UIDs from the folder's saved uidnext onward. With
  // fillGaps (full syncs), the scan also starts from the lowest UID stored
  // locally, so messages an earlier pass skipped are downloaded too.
  //
  // uidnext is only moved past messages that were stored (or given up on
  // after MAX_FETCH_ATTEMPTS). A failed download is retried next time
  // instead of being skipped for good.
  private async syncFolder(client: ImapFlow, path: string, fillGaps: boolean): Promise<FolderSyncResult> {
    const localRow = foldersRepo
      .listForAccount(this.accountId)
      .find((f) => f.path === path);
    if (!localRow) return "complete";
    const folderId = localRow.id;

    return withMailbox(client, path, async (): Promise<FolderSyncResult> => {
      const status = client.mailbox;
      if (!status || typeof status === "boolean") return "complete";

      const uidvalidity = Number(status.uidValidity);
      const uidnext = Number(status.uidNext);

      const persisted = foldersRepo.getRow(folderId);
      if (!persisted) return "complete";
      let savedUidnext = persisted.uidnext;

      // UIDVALIDITY changed: every UID we hold now means something else.
      // Drop the folder's messages and its sync position, then start over.
      if (persisted.uidvalidity && persisted.uidvalidity !== uidvalidity) {
        this.log.warn({ folder: path, was: persisted.uidvalidity, now: uidvalidity }, "UIDVALIDITY changed, resyncing");
        for (const uid of foldersRepo.localUids(folderId)) {
          removeMessageByUid(this.accountId, folderId, uid);
        }
        foldersRepo.setUidnext(folderId, null);
        savedUidnext = null;
        this.clearFailures(folderId);
      }
      foldersRepo.setUidvalidity(folderId, uidvalidity);

      const finish = (next: number): FolderSyncResult => {
        foldersRepo.setUidnext(folderId, next);
        updateFolderCounts(folderId);
        emit({ type: "folder:update", folderId });
        return "complete";
      };

      if (Number(status.exists ?? 0) === 0) return finish(uidnext);

      // 1) Work out which server UIDs we're missing.
      const local = new Set(foldersRepo.localUids(folderId));
      let fromUid = savedUidnext ?? Math.max(1, uidnext - INITIAL_FETCH_LIMIT_PER_FOLDER);
      if (fillGaps && local.size > 0) {
        let lowest = fromUid;
        for (const uid of local) if (uid < lowest) lowest = uid;
        fromUid = lowest;
      }
      const found = await client.search({ uid: `${fromUid}:*` }, { uid: true });
      const held = heldRemovals(folderId);
      // `N:*` matches the highest UID even when it's below N; drop that.
      const toFetch = (found || [])
        .filter((uid) => uid >= fromUid && !local.has(uid) && !held.has(uid) && !this.gaveUp(folderId, uid))
        .sort((a, b) => a - b);

      if (toFetch.length === 0) return finish(uidnext);
      if (fillGaps && savedUidnext && toFetch[0] < savedUidnext) {
        this.log.info(
          { folder: path, missing: toFetch.filter((u) => u < savedUidnext!).length },
          "re-fetching messages missed by an earlier sync",
        );
      }

      // 2) Download them oldest-first, remembering the first one that failed.
      let firstFailed: number | null = null;
      let done = 0;
      for (const uid of toFetch) {
        if (!client.usable) {
          firstFailed ??= uid;
          return this.stopEarly(folderId, firstFailed, savedUidnext);
        }
        try {
          const msg = await client.fetchOne(
            String(uid),
            { uid: true, flags: true, internalDate: true, size: true, source: true },
            { uid: true },
          );
          // No message: expunged on the server since the search. Nothing to do.
          if (msg && msg.source) {
            await persistMessage({
              accountId: this.accountId,
              folderId,
              uid: Number(msg.uid),
              flags: Array.from(msg.flags ?? []) as string[],
              internalDate: msg.internalDate ? new Date(msg.internalDate).getTime() : Date.now(),
              size: Number(msg.size ?? 0),
              source: msg.source as Buffer,
            });
          }
          this.fetchFailures.delete(`${folderId}:${uid}`);
        } catch (err) {
          if (!client.usable) {
            // The connection died: this message isn't broken, the link is.
            firstFailed ??= uid;
            return this.stopEarly(folderId, firstFailed, savedUidnext);
          }
          const attempts = this.noteFailure(folderId, uid);
          if (attempts < MAX_FETCH_ATTEMPTS) {
            this.log.warn({ err, uid, folder: path, attempts }, "failed to fetch/parse message, will retry");
            firstFailed ??= uid;
          } else {
            this.log.error({ err, uid, folder: path, attempts }, "giving up on message after repeated failures");
          }
        }
        done++;
        if (done % 25 === 0 || done === toFetch.length) {
          emit({
            type: "sync:progress",
            accountId: this.accountId,
            folder: path,
            done,
            total: toFetch.length,
          });
        }
      }

      // 3) Move the sync position past everything we now have, but not past
      // a message that failed and should be retried.
      return finish(firstFailed ?? uidnext);
    });
  }

  // Connection lost mid-folder: save progress so the retry resumes at the
  // first message we didn't get, and tell the caller to reconnect.
  private stopEarly(folderId: number, resumeAt: number, savedUidnext: number | null): FolderSyncResult {
    // Never move the position forward past a message we don't have, and
    // never backward past what was already confirmed.
    if (savedUidnext == null || resumeAt > savedUidnext) {
      foldersRepo.setUidnext(folderId, resumeAt);
    }
    updateFolderCounts(folderId);
    emit({ type: "folder:update", folderId });
    return "connection-lost";
  }

  private noteFailure(folderId: number, uid: number): number {
    const key = `${folderId}:${uid}`;
    const n = (this.fetchFailures.get(key) ?? 0) + 1;
    this.fetchFailures.set(key, n);
    return n;
  }

  private gaveUp(folderId: number, uid: number): boolean {
    return (this.fetchFailures.get(`${folderId}:${uid}`) ?? 0) >= MAX_FETCH_ATTEMPTS;
  }

  private clearFailures(folderId: number) {
    for (const key of this.fetchFailures.keys()) {
      if (key.startsWith(`${folderId}:`)) this.fetchFailures.delete(key);
    }
  }

  async disconnect(): Promise<void> {
    if (this.idleStop) {
      this.idleStop();
      this.idleStop = null;
    }
    if (this.client) {
      try {
        await this.client.logout();
      } catch {
        /* ignore */
      }
      this.client = null;
    }
  }
}

// Turn a raw sync error into a message worth showing the user. imapflow
// collapses a failed login to a generic "Command failed"; the useful signal
// is on the error object (authenticationFailed / responseText). Surface a
// clear, actionable line for the common cases instead.
export function describeSyncError(
  err: any,
  account?: { auth_method: string; oauth_provider: string | null; imap_host?: string } | null,
): string {
  // Token layer already produced a user-facing "reconnect" message.
  if (err?.reauthRequired) return err.message;
  if (err?.authenticationFailed || err?.serverResponseCode === "AUTHENTICATIONFAILED") {
    if (account?.auth_method === "oauth" && account.oauth_provider === "microsoft") {
      return "Outlook refused IMAP access. Make sure IMAP is on (Outlook.com: Settings → Mail → Forwarding and IMAP; work accounts: ask your admin to enable IMAP), then reconnect.";
    }
    if (account?.auth_method === "oauth") {
      return "Gmail refused the sign-in — reconnect this account.";
    }
    if (/gmail|googlemail/i.test(account?.imap_host ?? "")) {
      return "Gmail rejected the password. Use a 16-character app password from myaccount.google.com/apppasswords — your normal Google password won't work.";
    }
    if (/office365|outlook/i.test(account?.imap_host ?? "")) {
      return "Microsoft no longer accepts passwords for Outlook IMAP — use “Sign in with Microsoft” instead.";
    }
    return "Invalid credentials — check the email and password (some providers require an app password).";
  }
  if (/ENOTFOUND|EAI_AGAIN|getaddrinfo/i.test(err?.message ?? "")) {
    return "Can't reach the mail server — check the IMAP host and your connection.";
  }
  if (/ECONNREFUSED|ETIMEDOUT|ECONN|ENETUNREACH/i.test(err?.message ?? "")) {
    return "Connection to the mail server failed — check the IMAP host, port, and TLS setting.";
  }
  // Prefer the server's own response text over imapflow's collapsed message.
  return err?.responseText || err?.message || String(err);
}

function priority(role: string | null): number {
  if (role === "inbox") return 0;
  if (role === "sent") return 1;
  if (role === "drafts") return 2;
  if (role === "archive") return 3;
  if (role === "all") return 4;
  if (role === "trash") return 6;
  if (role === "spam") return 7;
  return 5;
}
