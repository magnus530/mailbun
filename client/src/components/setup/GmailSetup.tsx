import { createContext, useContext, useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import clsx from "clsx";
import {
  ArrowRight, Check, ChevronRight, Clock, FileJson, HelpCircle, KeyRound, Pencil, ShieldCheck,
  Sparkles, Upload,
} from "lucide-react";
import { api, ApiError } from "../../lib/api";
import {
  GMAIL_APP_PASSWORD_STEPS, GMAIL_SERVER, GOOGLE_CLIENT_ID_RE, GOOGLE_CLOUD_STEPS,
} from "../../lib/providers";
import {
  Badge, Callout, RevealOnMount, DetailTable, Disclosure, ExternalLink, Field, GoogleMark, SecretInput, Spinner, Step, StepList,
} from "./ui";

export type GmailView = "method" | "apppw" | "oauth";

interface Props {
  view: GmailView;
  setView: (v: GmailView) => void;
  email: string;
  setEmail: (v: string) => void;
  workspace: boolean;
  onStartOAuth: (loginHint: string) => void;
  onConnected: (email: string) => void;
}

export function GmailSetup(props: Props) {
  if (props.view === "apppw") return <GmailAppPassword {...props} />;
  if (props.view === "oauth") return <GmailOAuth {...props} />;
  return <GmailMethod {...props} />;
}

// ---------------------------------------------------------------------------
// Method choice
// ---------------------------------------------------------------------------

function GmailMethod({ setView, workspace }: Props) {
  const client = useGoogleClient();
  const ready = !!client.data?.clientId;

  return (
    <div className="space-y-3 animate-setup-in">
      <p className="text-sm text-fg-muted">Choose how Mailbun connects to your {workspace ? "Google Workspace" : "Gmail"} account.</p>

      <MethodCard
        onClick={() => setView("apppw")}
        icon={<KeyRound className="h-5 w-5" />}
        title="App password"
        badge={<Badge>Recommended</Badge>}
        meta={[<><Clock className="h-3 w-3" /> About 2 minutes</>, <><ShieldCheck className="h-3 w-3" /> Never expires</>]}
        body="Create a 16-letter password in your Google Account and paste it here. No developer setup."
      />

      <MethodCard
        onClick={() => setView("oauth")}
        icon={<GoogleMark className="h-5 w-5" />}
        title="Sign in with Google"
        badge={ready ? <Badge tone="success"><Check className="h-3 w-3" /> Set up</Badge> : null}
        meta={
          ready
            ? [<><Sparkles className="h-3 w-3" /> One click</>]
            : [<><Clock className="h-3 w-3" /> About 10 minutes, once</>, <>Uses your own free Google Cloud app</>]
        }
        body={
          ready
            ? "Your Google Cloud app is set up. Sign in through Google's own page."
            : "Sign in through Google's page instead of using a password. We'll walk you through creating the Google Cloud app it needs."
        }
      />

      {workspace ? (
        <Callout tone="info" title="Work or school account?">
          Some Google Workspace admins turn off app passwords. If you can't create one, use Sign in with Google.
        </Callout>
      ) : null}
    </div>
  );
}

function MethodCard({
  onClick, icon, title, badge, meta, body,
}: {
  onClick: () => void;
  icon: React.ReactNode;
  title: string;
  badge?: React.ReactNode;
  meta: React.ReactNode[];
  body: string;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="group flex w-full items-start gap-3.5 rounded-xl border border-border bg-bg-subtle/60 p-4 text-left transition hover:border-accent/50 hover:bg-bg-subtle focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/50"
    >
      <span className="grid h-10 w-10 shrink-0 place-items-center rounded-xl border border-border bg-bg text-fg-muted group-hover:text-accent">
        {icon}
      </span>
      <span className="min-w-0 flex-1">
        <span className="flex items-center gap-2">
          <span className="text-[15px] font-semibold text-fg">{title}</span>
          {badge}
        </span>
        <span className="mt-1 block text-[13px] leading-relaxed text-fg-muted">{body}</span>
        <span className="mt-2 flex flex-wrap gap-x-3 gap-y-1 text-[11.5px] text-fg-subtle">
          {meta.map((m, i) => <span key={i} className="inline-flex items-center gap-1">{m}</span>)}
        </span>
      </span>
      <ChevronRight className="mt-2.5 h-4 w-4 shrink-0 text-fg-subtle transition group-hover:translate-x-0.5 group-hover:text-accent" />
    </button>
  );
}

// ---------------------------------------------------------------------------
// App password
// ---------------------------------------------------------------------------

function GmailAppPassword({ email, setEmail, setView, onConnected }: Props) {
  const qc = useQueryClient();
  const [displayName, setDisplayName] = useState("");
  const [raw, setRaw] = useState("");
  const password = raw.replace(/\s+/g, "");
  const count = password.length;
  const pwOk = count === 16 && /^[a-z]+$/i.test(password);

  const create = useMutation({
    mutationFn: () =>
      api.createAccount({
        email: email.trim(),
        displayName: displayName.trim() || undefined,
        password,
        ...GMAIL_SERVER,
      }),
    onSuccess: (acct) => {
      qc.invalidateQueries({ queryKey: ["accounts"] });
      onConnected(acct.email);
    },
  });
  const error = create.error instanceof ApiError ? create.error.message : create.error ? String(create.error) : null;
  const canSubmit = email.includes("@") && count >= 16 && !create.isPending;

  return (
    <form
      id={SETUP_FORM_ID}
      className="space-y-5 animate-setup-in"
      onSubmit={(e) => { e.preventDefault(); if (canSubmit) create.mutate(); }}
    >
      <StepList>
        {GMAIL_APP_PASSWORD_STEPS.map((s, i) => (
          <Step key={s.title} n={i + 1} title={s.title}>
            <p>{s.body}</p>
            {s.link ? <ExternalLink href={s.link.href}>{s.link.label}</ExternalLink> : null}
          </Step>
        ))}
        <Step n={3} title="Paste it here" last>
          <div className="space-y-3 pt-1">
            <Field label="Gmail address">
              <input
                className="input" type="email" value={email} onChange={(e) => setEmail(e.target.value)}
                placeholder="you@gmail.com" autoComplete="email"
              />
            </Field>
            <Field
              label="App password"
              hint={
                count === 0 ? "Spaces are fine — paste it exactly as Google shows it."
                : pwOk ? <span className="text-emerald-400">✓ Looks right</span>
                : <span>{count} of 16 letters</span>
              }
            >
              <SecretInput value={raw} onChange={setRaw} placeholder="xxxx xxxx xxxx xxxx" />
            </Field>
            <Field label="Your name" optional hint="Shown to people you email.">
              <input className="input" value={displayName} onChange={(e) => setDisplayName(e.target.value)} placeholder="Jane Doe" />
            </Field>
          </div>
        </Step>
      </StepList>

      {error ? <RevealOnMount key={create.failureCount}><Callout tone="error" title="Couldn't connect">{error}</Callout></RevealOnMount> : null}

      <Disclosure title={<span className="inline-flex items-center gap-2"><HelpCircle className="h-4 w-4" />Can't find App passwords?</span>}>
        <p>
          If Google says <em>“The setting you are looking for is not available for your account”</em>, one of these is the reason:
        </p>
        <ul className="list-disc space-y-1 pl-5">
          <li>2-Step Verification isn't on yet. Finish step 1 first.</li>
          <li>Your account uses only security keys, or is enrolled in Advanced Protection.</li>
          <li>It's a work or school account and your admin turned app passwords off.</li>
        </ul>
        <p>
          In any of these cases, use{" "}
          <button type="button" onClick={() => setView("oauth")} className="font-medium text-accent hover:underline">
            Sign in with Google
          </button>{" "}
          instead.
        </p>
      </Disclosure>

      <SubmitBar>
        <button type="submit" form={SETUP_FORM_ID} disabled={!canSubmit} className="btn-primary">
          {create.isPending ? <><Spinner className="h-4 w-4" /> Checking with Gmail…</> : <>Connect Gmail <ArrowRight className="h-4 w-4" /></>}
        </button>
      </SubmitBar>
    </form>
  );
}

// ---------------------------------------------------------------------------
// Sign in with Google (user-supplied OAuth client)
// ---------------------------------------------------------------------------

function useGoogleClient() {
  return useQuery({ queryKey: ["google-client"], queryFn: api.googleClient, staleTime: 30_000 });
}

function GmailOAuth({ email, setEmail, onStartOAuth }: Props) {
  const client = useGoogleClient();
  const [editing, setEditing] = useState(false);

  if (client.isLoading) {
    return <div className="grid place-items-center py-16"><Spinner className="h-6 w-6 text-fg-subtle" /></div>;
  }
  const configured = !!client.data?.clientId && client.data.hasSecret;

  if (configured && !editing) {
    return (
      <div className="space-y-5 animate-setup-in">
        <div className="flex flex-col items-center rounded-2xl border border-border bg-bg-subtle/60 px-5 py-6 text-center">
          <span className="mb-3 grid h-12 w-12 place-items-center rounded-xl border border-border bg-white shadow-sm">
            <GoogleMark className="h-6 w-6" />
          </span>
          <p className="text-[15px] font-semibold">Your Google sign-in is ready</p>
          <p className="mt-1 text-[13px] text-fg-muted">Google's page opens in your browser. Approve it there and you'll be back here in a few seconds.</p>

          <div className="mt-4 w-full max-w-xs text-left">
            <Field label="Gmail address" optional hint="Pre-selects this account on Google's page.">
              <input className="input" type="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="you@gmail.com" />
            </Field>
          </div>

          <button
            type="button"
            onClick={() => onStartOAuth(email)}
            className="mt-4 inline-flex items-center justify-center gap-2.5 rounded-lg border border-[#dadce0] bg-white px-5 py-2.5 text-sm font-medium text-[#1f1f1f] shadow-sm transition hover:bg-[#f8f9fa] hover:shadow"
          >
            <GoogleMark className="h-[18px] w-[18px]" /> Sign in with Google
          </button>
        </div>

        <Callout tone="info" title="What you'll see">
          Google warns <em>“Google hasn't verified this app”</em> because it's your own app. Click <strong className="text-fg">Advanced → Go to Mailbun (unsafe)</strong>, then leave the Gmail permission ticked.
        </Callout>

        <div className="flex items-center justify-between rounded-xl border border-border px-3.5 py-2.5 text-xs">
          <span className="min-w-0 truncate text-fg-subtle">
            {client.data!.source === "builtin" ? "Developer client (env): " : "Google Cloud client: "}
            <code className="font-mono text-fg-muted">{shortClientId(client.data!.clientId!)}</code>
          </span>
          {client.data!.source === "user" ? (
            <button type="button" onClick={() => setEditing(true)} className="btn-ghost !px-2 !py-1 text-xs">
              <Pencil className="h-3 w-3" /> Change
            </button>
          ) : null}
        </div>
      </div>
    );
  }

  return <GoogleCloudGuide onSaved={() => setEditing(false)} onCancel={configured ? () => setEditing(false) : undefined} />;
}

function shortClientId(id: string) {
  const [num] = id.split(".");
  return num.length > 24 ? `${num.slice(0, 10)}…${num.slice(-8)}.apps.googleusercontent.com` : id;
}

const GUIDE_KEY = "mailbun.googleCloudGuide.v1";

function GoogleCloudGuide({ onSaved, onCancel }: { onSaved: () => void; onCancel?: () => void }) {
  const [done, setDone] = useState<Record<string, boolean>>(() => {
    try { return JSON.parse(localStorage.getItem(GUIDE_KEY) ?? "{}"); } catch { return {}; }
  });
  useEffect(() => { localStorage.setItem(GUIDE_KEY, JSON.stringify(done)); }, [done]);
  const doneCount = GOOGLE_CLOUD_STEPS.filter((s) => done[s.id]).length;
  const firstOpen = GOOGLE_CLOUD_STEPS.findIndex((s) => !done[s.id]);

  return (
    <div className="space-y-5 animate-setup-in">
      <div className="space-y-2">
        <p className="text-sm text-fg-muted">
          Google requires every app that signs in to Gmail to have its own Google Cloud app. Creating yours is free and takes
          about 10 minutes. Mailbun never sees your Google password.
        </p>
        <div className="flex items-center gap-3">
          <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-bg-hover">
            <div
              className="h-full rounded-full bg-accent transition-all duration-500"
              style={{ width: `${(doneCount / (GOOGLE_CLOUD_STEPS.length + 1)) * 100}%` }}
            />
          </div>
          <span className="shrink-0 text-[11px] tabular-nums text-fg-subtle">
            {doneCount} / {GOOGLE_CLOUD_STEPS.length + 1}
          </span>
        </div>
        <p className="text-[11.5px] text-fg-subtle">
          Tick each step's number when you finish it. Your progress is saved, so you can come back later.
        </p>
      </div>

      <StepList>
        {GOOGLE_CLOUD_STEPS.map((s, i) => (
          <Step
            key={s.id}
            n={i + 1}
            title={s.title}
            done={!!done[s.id]}
            active={i === firstOpen}
            onToggleDone={() => setDone((d) => ({ ...d, [s.id]: !d[s.id] }))}
          >
            <p>{s.body}</p>
            {s.details ? <DetailTable rows={s.details} /> : null}
            {s.note ? <p className="text-[12px] text-amber-300/90 [.theme-light_&]:text-amber-700">{s.note}</p> : null}
            {s.link ? (
              <div className="flex flex-wrap items-center gap-2">
                <ExternalLink href={s.link.href}>{s.link.label}</ExternalLink>
                {!done[s.id] ? (
                  <button
                    type="button"
                    onClick={() => setDone((d) => ({ ...d, [s.id]: true }))}
                    className="inline-flex items-center gap-1 rounded-lg px-2 py-1.5 text-xs text-fg-subtle hover:bg-bg-hover hover:text-fg"
                  >
                    <Check className="h-3.5 w-3.5" /> Done
                  </button>
                ) : null}
              </div>
            ) : null}
          </Step>
        ))}
        <Step n={GOOGLE_CLOUD_STEPS.length + 1} title="Paste your client details" last active={firstOpen === -1}>
          <GoogleClientForm onSaved={onSaved} onCancel={onCancel} />
        </Step>
      </StepList>

      <Disclosure title={<span className="inline-flex items-center gap-2"><HelpCircle className="h-4 w-4" />Why can't Mailbun do this for me?</span>}>
        <p>
          Gmail access is a “restricted” permission. Google only lets an app share one sign-in setup across all its users after a
          paid security audit. A Google Cloud app that you own, used only by you, skips that requirement. Your mail goes straight
          from Google to this computer.
        </p>
        <p>An app password does the same job with less setup, if your account allows it.</p>
      </Disclosure>
    </div>
  );
}

function GoogleClientForm({ onSaved, onCancel }: { onSaved: () => void; onCancel?: () => void }) {
  const qc = useQueryClient();
  const [clientId, setClientId] = useState("");
  const [secret, setSecret] = useState("");
  const [fileError, setFileError] = useState<string | null>(null);
  const [dragging, setDragging] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);

  const id = clientId.trim();
  const idState = id === "" ? "empty" : GOOGLE_CLIENT_ID_RE.test(id) ? "ok" : "bad";
  const secretState = secret.trim() === "" ? "empty" : /^GOCSPX-/.test(secret.trim()) ? "ok" : "warn";

  const save = useMutation({
    mutationFn: () => api.saveGoogleClient({ clientId: id, clientSecret: secret.trim() }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["google-client"] });
      qc.invalidateQueries({ queryKey: ["oauth", "providers"] });
      localStorage.removeItem(GUIDE_KEY);
      onSaved();
    },
  });
  const saveError = save.error instanceof ApiError ? save.error.message : save.error ? String(save.error) : null;

  const readJson = async (file: File) => {
    setFileError(null);
    try {
      const j = JSON.parse(await file.text());
      if (j.web) {
        setFileError("This is a “Web application” client. Create a Desktop app client instead (step 6).");
        return;
      }
      const c = j.installed ?? j;
      if (!c.client_id) throw new Error("no client_id");
      setClientId(String(c.client_id));
      if (c.client_secret) setSecret(String(c.client_secret));
    } catch {
      setFileError("That file isn't a Google OAuth client JSON. Download it from the client's page in Google Cloud.");
    }
  };

  const hint = useMemo(() => {
    if (idState === "bad") return <span className="text-amber-400">Should end in .apps.googleusercontent.com</span>;
    if (idState === "ok") return <span className="text-emerald-400">✓ Looks right</span>;
    return "Looks like 1234567890-abc123….apps.googleusercontent.com";
  }, [idState]);

  return (
    <form
      className="space-y-3 pt-1"
      onSubmit={(e) => { e.preventDefault(); if (idState === "ok" && secret.trim()) save.mutate(); }}
    >
      <div
        onDragOver={(e) => { e.preventDefault(); setDragging(true); }}
        onDragLeave={() => setDragging(false)}
        onDrop={(e) => {
          e.preventDefault();
          setDragging(false);
          const f = e.dataTransfer.files[0];
          if (f) void readJson(f);
        }}
        onClick={() => fileRef.current?.click()}
        className={clsx(
          "flex cursor-pointer items-center gap-3 rounded-xl border border-dashed px-3.5 py-3 transition",
          dragging ? "border-accent bg-accent/10" : "border-border hover:border-accent/50 hover:bg-bg-subtle",
        )}
      >
        <span className="grid h-9 w-9 shrink-0 place-items-center rounded-lg bg-bg-hover text-fg-muted">
          {dragging ? <Upload className="h-4 w-4" /> : <FileJson className="h-4 w-4" />}
        </span>
        <span className="text-[13px]">
          <span className="font-medium text-fg">Drop the downloaded JSON</span>
          <span className="block text-[11.5px] text-fg-subtle">client_secret_….json, or click to choose it. Fills both fields below.</span>
        </span>
        <input
          ref={fileRef} type="file" accept="application/json,.json" className="hidden"
          onChange={(e) => { const f = e.target.files?.[0]; if (f) void readJson(f); e.target.value = ""; }}
        />
      </div>
      {fileError ? <p className="text-xs text-rose-400">{fileError}</p> : null}

      <Field label="Client ID" hint={hint}>
        <input
          className={clsx("input font-mono text-[12.5px]", idState === "bad" && "!border-amber-500/60")}
          value={clientId}
          onChange={(e) => setClientId(e.target.value)}
          placeholder="1234567890-abc….apps.googleusercontent.com"
          spellCheck={false}
          autoComplete="off"
        />
      </Field>
      <Field
        label="Client secret"
        hint={secretState === "warn" ? <span className="text-amber-400">Google client secrets usually start with GOCSPX-</span> : "Starts with GOCSPX-. Stored encrypted with your master password."}
      >
        <SecretInput value={secret} onChange={setSecret} placeholder="GOCSPX-…" />
      </Field>

      {saveError ? <Callout tone="error" title="Couldn't save">{saveError}</Callout> : null}

      <div className="flex items-center gap-2 pt-1">
        {onCancel ? <button type="button" onClick={onCancel} className="btn-ghost">Cancel</button> : null}
        <button type="submit" disabled={idState !== "ok" || !secret.trim() || save.isPending} className="btn-primary">
          {save.isPending ? <><Spinner className="h-4 w-4" /> Checking with Google…</> : <>Save and continue <ArrowRight className="h-4 w-4" /></>}
        </button>
      </div>
    </form>
  );
}

// The wizard footer lives outside the scroll area (see AccountSetup); the
// active screen portals its primary button into it. The button stays wired
// to its form through the `form` attribute.
export const SetupFooterContext = createContext<HTMLElement | null>(null);
export const SETUP_FORM_ID = "account-setup-form";

export function SubmitBar({ children }: { children: React.ReactNode }) {
  const footer = useContext(SetupFooterContext);
  return footer ? createPortal(children, footer) : <div className="pt-2">{children}</div>;
}
