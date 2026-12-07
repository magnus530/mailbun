import { useEffect, useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { X, Trash2, RefreshCw, AlertTriangle, Save, KeyRound, LogIn } from "lucide-react";
import clsx from "clsx";
import type { AccountDto, UpdateAccountInput } from "@mailclient/shared";
import { api, ApiError } from "../lib/api";
import { useAppStore } from "../lib/store";
import { useOAuthProviders } from "../lib/hooks";
import { useOAuthSignIn } from "../lib/oauth";
import { ExternalLink, GoogleMark, MicrosoftMark, SecretInput, Spinner } from "./setup/ui";

interface Props {
  account: AccountDto;
  onClose: () => void;
}

export function AccountSettings({ account, onClose }: Props) {
  const qc = useQueryClient();

  const [displayName, setDisplayName] = useState(account.displayName ?? "");
  const [password, setPassword] = useState("");
  const [imapHost, setImapHost] = useState(account.imapHost);
  const [imapPort, setImapPort] = useState(account.imapPort);
  const [imapSecure, setImapSecure] = useState(account.imapSecure);
  const [smtpHost, setSmtpHost] = useState(account.smtpHost);
  const [smtpPort, setSmtpPort] = useState(account.smtpPort);
  const [smtpSecure, setSmtpSecure] = useState(account.smtpSecure);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [showAppPassword, setShowAppPassword] = useState(false);
  const isOAuth = account.authMethod === "oauth";
  const providerName = account.oauthProvider === "google" ? "Google" : "Microsoft";
  const oauth = useOAuthSignIn();
  const providers = useOAuthProviders();
  const reconnectAvailable = !!providers.data?.find((p) => p.provider === account.oauthProvider)?.configured;

  useEffect(() => {
    if (oauth.state.phase === "done") qc.invalidateQueries({ queryKey: ["accounts"] });
  }, [oauth.state, qc]);

  const reconnect = () => {
    if (account.oauthProvider) oauth.start(account.oauthProvider, { accountId: account.id });
  };

  const save = useMutation({
    mutationFn: () => {
      const patch: UpdateAccountInput = {
        displayName: displayName.trim() || null,
        imapHost,
        imapPort,
        imapSecure,
        smtpHost,
        smtpPort,
        smtpSecure,
      };
      // Gmail app passwords are shown with spaces; IMAP wants them without.
      if (password.length > 0) patch.password = account.imapHost.includes("gmail") ? password.replace(/\s+/g, "") : password;
      return api.updateAccount(account.id, patch);
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["accounts"] });
      onClose();
    },
  });

  const sync = useMutation({
    mutationFn: () => api.syncAccount(account.id),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["accounts"] }),
  });

  const remove = useMutation({
    mutationFn: () => api.deleteAccount(account.id),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["accounts"] });
      qc.invalidateQueries({ queryKey: ["folders"] });
      qc.invalidateQueries({ queryKey: ["threads"] });
      // If the user was viewing this account, drop the selection.
      const sel = useAppStore.getState().selection;
      if (sel.kind === "account" && sel.accountId === account.id) {
        useAppStore.getState().setSelection({ kind: "folder", role: "inbox" });
      }
      onClose();
    },
  });

  const error =
    save.error instanceof ApiError ? save.error.message
    : remove.error instanceof ApiError ? remove.error.message
    : null;

  return (
    <div className="fixed inset-0 z-40 flex items-center justify-center bg-black/50 backdrop-blur-sm">
      <div className="flex max-h-[90vh] w-full max-w-lg flex-col rounded-2xl border border-border bg-bg shadow-2xl">
        <div className="flex shrink-0 items-center justify-between border-b border-border px-5 py-4">
          <div>
            <h2 className="text-base font-semibold">Account settings</h2>
            <p className="text-xs text-fg-muted">{account.email}</p>
          </div>
          <button onClick={onClose} className="rounded p-1 text-fg-muted hover:bg-bg-hover">
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="space-y-4 overflow-y-auto p-5">
          {account.needsReauth && isOAuth && oauth.state.phase !== "done" ? (
            <div className="space-y-3 rounded-xl border border-amber-500/40 bg-amber-500/10 p-4">
              <div className="flex gap-2.5">
                <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-400" />
                <div className="text-[13px]">
                  <p className="font-medium text-fg">Sign in again to keep syncing</p>
                  <p className="mt-0.5 text-fg-muted">{account.lastError}</p>
                </div>
              </div>
              <ReconnectControls
                providerName={providerName}
                available={reconnectAvailable}
                state={oauth.state}
                onReconnect={reconnect}
                onReopen={oauth.reopen}
              />
            </div>
          ) : account.lastError ? (
            <div className="flex gap-2 rounded-lg border border-amber-500/40 bg-amber-500/10 p-3 text-xs text-amber-300">
              <AlertTriangle className="h-4 w-4 shrink-0" />
              <div>
                <p className="font-medium">Last sync error</p>
                <p className="opacity-80">{account.lastError}</p>
              </div>
            </div>
          ) : null}

          <Section title="Identity">
            <Field label="Display name">
              <input className="input" value={displayName} onChange={(e) => setDisplayName(e.target.value)} placeholder="Your Name" />
            </Field>
          </Section>

          <Section title="Sign-in">
            {isOAuth ? (
              <div className="space-y-3">
                <div className="flex items-center gap-3 rounded-xl border border-border bg-bg-subtle/60 px-3.5 py-3">
                  <span className="grid h-8 w-8 shrink-0 place-items-center rounded-lg border border-border bg-white">
                    {account.oauthProvider === "google" ? <GoogleMark className="h-4 w-4" /> : <MicrosoftMark className="h-4 w-4" />}
                  </span>
                  <div className="min-w-0 flex-1 text-[13px]">
                    <p className="font-medium">Signed in with {providerName}</p>
                    <p className="text-xs text-fg-subtle">
                      {oauth.state.phase === "done" ? "Reconnected just now." : "Stays signed in automatically. No password stored."}
                    </p>
                  </div>
                  {!account.needsReauth ? (
                    <button
                      type="button"
                      onClick={reconnect}
                      disabled={!reconnectAvailable || oauth.state.phase === "waiting"}
                      className="btn-ghost shrink-0 text-xs"
                      title={reconnectAvailable ? `Sign in to ${providerName} again` : `${providerName} sign-in isn't set up`}
                    >
                      {oauth.state.phase === "waiting" ? <Spinner className="h-3.5 w-3.5" /> : <LogIn className="h-3.5 w-3.5" />}
                      Reconnect
                    </button>
                  ) : null}
                </div>
                {!account.needsReauth && oauth.state.phase === "waiting" ? (
                  <p className="text-xs text-fg-muted">Finish signing in in your browser…</p>
                ) : null}
                {oauth.state.phase === "failed" ? (
                  <p className="text-xs text-rose-400">{oauth.state.error}{oauth.state.detail ? ` — ${oauth.state.detail}` : ""}</p>
                ) : null}
                {account.oauthProvider === "google" ? (
                  showAppPassword ? (
                    <Field label="Gmail app password">
                      <SecretInput value={password} onChange={setPassword} placeholder="xxxx xxxx xxxx xxxx" />
                      <p className="text-xs text-fg-subtle">
                        Create one at <ExternalLink variant="inline" href="https://myaccount.google.com/apppasswords">myaccount.google.com/apppasswords</ExternalLink>.
                        Saving switches this account from Google sign-in to the app password.
                      </p>
                    </Field>
                  ) : (
                    <button type="button" onClick={() => setShowAppPassword(true)} className="text-xs text-fg-muted hover:text-fg">
                      Use an app password instead
                    </button>
                  )
                ) : null}
              </div>
            ) : (
              <Field label="Password">
                <SecretInput value={password} onChange={setPassword} placeholder="Leave blank to keep the current one" />
                <p className="text-xs text-fg-subtle">
                  <KeyRound className="mr-1 inline h-3 w-3" />
                  Checked with the server when you save. Stored encrypted with your master password.
                </p>
              </Field>
            )}
          </Section>

          {/* OAuth accounts use the provider's fixed servers. */}
          {!isOAuth ? (
            <>
          <Section title="IMAP (incoming)">
            <div className="grid grid-cols-3 gap-3">
              <Field label="Host" wide>
                <input className="input" value={imapHost} onChange={(e) => setImapHost(e.target.value)} />
              </Field>
              <Field label="Port">
                <input className="input" type="number" value={imapPort} onChange={(e) => setImapPort(Number(e.target.value))} />
              </Field>
              <Field label="TLS">
                <select
                  className="input"
                  value={imapSecure ? "tls" : "starttls"}
                  onChange={(e) => setImapSecure(e.target.value === "tls")}
                >
                  <option value="tls">SSL/TLS</option>
                  <option value="starttls">STARTTLS</option>
                </select>
              </Field>
            </div>
          </Section>

          <Section title="SMTP (outgoing)">
            <div className="grid grid-cols-3 gap-3">
              <Field label="Host" wide>
                <input className="input" value={smtpHost} onChange={(e) => setSmtpHost(e.target.value)} />
              </Field>
              <Field label="Port">
                <input className="input" type="number" value={smtpPort} onChange={(e) => setSmtpPort(Number(e.target.value))} />
              </Field>
              <Field label="TLS">
                <select
                  className="input"
                  value={smtpSecure ? "tls" : "starttls"}
                  onChange={(e) => setSmtpSecure(e.target.value === "tls")}
                >
                  <option value="tls">SSL/TLS</option>
                  <option value="starttls">STARTTLS</option>
                </select>
              </Field>
            </div>
          </Section>

            </>
          ) : null}

          <Section title="Danger zone" tone="danger">
            {!confirmDelete ? (
              <button
                onClick={() => setConfirmDelete(true)}
                className="inline-flex items-center gap-2 rounded-lg border border-rose-500/40 bg-rose-500/10 px-3 py-2 text-sm text-rose-300 hover:bg-rose-500/20"
              >
                <Trash2 className="h-4 w-4" />
                Delete this account
              </button>
            ) : (
              <div className="space-y-2 rounded-lg border border-rose-500/40 bg-rose-500/10 p-3">
                <p className="text-sm text-rose-200">
                  This removes the account, all locally cached messages, attachments, and folder state.
                  Your messages on the mail server are not deleted.
                </p>
                <div className="flex gap-2">
                  <button
                    onClick={() => remove.mutate()}
                    disabled={remove.isPending}
                    className="inline-flex items-center gap-2 rounded-lg bg-rose-500 px-3 py-1.5 text-sm font-medium text-white hover:bg-rose-600 disabled:opacity-50"
                  >
                    <Trash2 className="h-4 w-4" />
                    {remove.isPending ? "Deleting…" : "Yes, delete"}
                  </button>
                  <button onClick={() => setConfirmDelete(false)} className="btn-ghost">Cancel</button>
                </div>
              </div>
            )}
          </Section>

          {error ? <p className="text-xs text-rose-400">{error}</p> : null}
        </div>

        <div className="flex shrink-0 items-center justify-between gap-2 border-t border-border bg-bg-subtle px-5 py-3">
          <button
            onClick={() => sync.mutate()}
            disabled={sync.isPending}
            className="btn-ghost"
          >
            <RefreshCw className={clsx("h-4 w-4", sync.isPending && "animate-spin")} />
            {sync.isPending ? "Syncing…" : "Sync now"}
          </button>
          <div className="flex gap-2">
            <button onClick={onClose} className="btn-ghost">Cancel</button>
            <button
              onClick={() => save.mutate()}
              disabled={save.isPending}
              className="inline-flex items-center gap-2 rounded-lg bg-accent px-4 py-2 text-sm font-medium text-white hover:bg-accent-hover disabled:opacity-50"
            >
              <Save className="h-4 w-4" />
              {save.isPending ? "Saving…" : "Save"}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

function ReconnectControls({
  providerName, available, state, onReconnect, onReopen,
}: {
  providerName: string;
  available: boolean;
  state: ReturnType<typeof useOAuthSignIn>["state"];
  onReconnect: () => void;
  onReopen: () => void;
}) {
  if (!available) {
    return (
      <p className="text-xs text-fg-muted">
        {providerName === "Google"
          ? "Google sign-in isn't set up. Add your Google Cloud app from Add account → Gmail → Sign in with Google, or use an app password below."
          : "Microsoft sign-in isn't available in this build."}
      </p>
    );
  }
  if (state.phase === "waiting") {
    return (
      <div className="flex items-center gap-2 text-xs text-fg-muted">
        <Spinner className="h-3.5 w-3.5 text-accent" /> Finish signing in in your browser…
        <button type="button" onClick={onReopen} className="text-accent hover:underline">Open again</button>
      </div>
    );
  }
  return (
    <div className="space-y-2">
      <button
        type="button"
        onClick={onReconnect}
        className="inline-flex items-center gap-2 rounded-lg bg-amber-500 px-3.5 py-1.5 text-sm font-medium text-black hover:bg-amber-400"
      >
        <LogIn className="h-4 w-4" /> Reconnect with {providerName}
      </button>
      {state.phase === "failed" ? (
        <p className="text-xs text-rose-400">{state.error}{state.detail ? ` — ${state.detail}` : ""}</p>
      ) : null}
    </div>
  );
}

function Section({
  title, children, tone = "default",
}: { title: string; children: React.ReactNode; tone?: "default" | "danger" }) {
  return (
    <section className="space-y-2">
      <h3 className={clsx(
        "text-xs font-semibold uppercase tracking-wider",
        tone === "danger" ? "text-rose-300" : "text-fg-subtle",
      )}>{title}</h3>
      <div className="space-y-3">{children}</div>
    </section>
  );
}

function Field({ label, children, wide = false }: { label: string; children: React.ReactNode; wide?: boolean }) {
  return (
    <label className={clsx("block space-y-1", wide && "col-span-1")}>
      <span className="text-xs font-medium text-fg-muted">{label}</span>
      {children}
    </label>
  );
}
