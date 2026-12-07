import { useEffect, useState } from "react";
import { AlertTriangle, Check, Copy, ExternalLink as ExternalIcon, Info } from "lucide-react";
import type { OAuthProvider } from "@mailclient/shared";
import type { OAuthSignInState } from "../../lib/oauth";
import { Callout, CopyButton, ProviderLogo, Spinner } from "./ui";

const NAME: Record<OAuthProvider, string> = { google: "Google", microsoft: "Microsoft" };

// "Finish in your browser" screen shown while the provider's page is open.
export function OAuthWaiting({
  state, onReopen, onCancel,
}: {
  state: Extract<OAuthSignInState, { phase: "waiting" }>;
  onReopen: () => void;
  onCancel: () => void;
}) {
  const [copied, setCopied] = useState(false);
  const [slow, setSlow] = useState(false);
  useEffect(() => {
    const t = setTimeout(() => setSlow(true), 12_000);
    return () => clearTimeout(t);
  }, []);
  const name = NAME[state.provider];

  return (
    <div className="flex flex-col items-center px-2 py-4 text-center animate-setup-in">
      <div className="relative mb-5">
        <span className="absolute inset-0 animate-ping rounded-2xl bg-accent/20" style={{ animationDuration: "2.2s" }} />
        <ProviderLogo kind={state.provider === "google" ? "gmail" : "outlook"} size="lg" />
      </div>
      <h3 className="text-lg font-semibold">Finish signing in in your browser</h3>
      <p className="mt-1.5 max-w-sm text-sm text-fg-muted">
        We opened {name}'s sign-in page. Approve access there and this window updates on its own.
      </p>
      <div className="mt-4 inline-flex items-center gap-2 rounded-full border border-border bg-bg-subtle px-3 py-1.5 text-xs text-fg-muted">
        <Spinner className="h-3.5 w-3.5 text-accent" />
        Waiting for {name}…
      </div>

      <div className="mt-6 w-full space-y-2.5 text-left">
        {state.provider === "google" ? (
          <>
            <Callout tone="info" icon={<Info className="h-4 w-4 text-accent" />} title="“Google hasn't verified this app”">
              This is expected: it's your own Google Cloud app. Click <strong className="text-fg">Advanced</strong>, then{" "}
              <strong className="text-fg">Go to Mailbun (unsafe)</strong>.
            </Callout>
            <Callout tone="info" icon={<Check className="h-4 w-4 text-accent" />} title="Allow mail access">
              On the permissions screen, make sure <strong className="text-fg">Read, compose, send, and permanently delete all your email</strong> is ticked, then click Continue.
            </Callout>
          </>
        ) : (
          <Callout tone="info" icon={<Info className="h-4 w-4 text-accent" />} title="Pick your account and click Accept">
            Mailbun asks for permission to read and send mail over IMAP/SMTP and to stay signed in. Work or school accounts may need your IT admin's approval.
          </Callout>
        )}
      </div>

      <div className={`mt-5 flex flex-wrap items-center justify-center gap-2 transition-opacity ${slow ? "opacity-100" : "opacity-70"}`}>
        <span className="text-xs text-fg-subtle">Browser didn't open?</span>
        <button type="button" onClick={onReopen} className="btn-ghost !px-2 !py-1 text-xs">
          <ExternalIcon className="h-3.5 w-3.5" /> Open again
        </button>
        <button
          type="button"
          onClick={() => {
            void navigator.clipboard.writeText(state.url).then(() => {
              setCopied(true);
              setTimeout(() => setCopied(false), 1500);
            });
          }}
          className="btn-ghost !px-2 !py-1 text-xs"
        >
          {copied ? <Check className="h-3.5 w-3.5 text-emerald-400" /> : <Copy className="h-3.5 w-3.5" />}
          {copied ? "Copied" : "Copy link"}
        </button>
      </div>
      <button type="button" onClick={onCancel} className="mt-3 text-xs text-fg-subtle hover:text-fg">
        Cancel
      </button>
    </div>
  );
}

export function OAuthFailed({
  state, onRetry, onBack, extra,
}: {
  state: Extract<OAuthSignInState, { phase: "failed" }>;
  onRetry: () => void;
  onBack: () => void;
  extra?: React.ReactNode;
}) {
  return (
    <div className="flex flex-col items-center px-2 py-4 text-center animate-setup-in">
      <span className="mb-4 grid h-14 w-14 place-items-center rounded-full bg-amber-500/15 text-amber-400">
        <AlertTriangle className="h-7 w-7" />
      </span>
      <h3 className="text-lg font-semibold">{state.error}</h3>
      {state.detail ? <FailureDetail detail={state.detail} /> : null}
      {extra ? <div className="mt-4 w-full text-left">{extra}</div> : null}
      <div className="mt-6 flex gap-2">
        <button type="button" onClick={onBack} className="btn-ghost">Back</button>
        <button type="button" onClick={onRetry} className="btn-primary !w-auto">Try again</button>
      </div>
    </div>
  );
}

export function ConnectedView({ email, providerName, onDone, onAddAnother }: {
  email: string;
  providerName: string;
  onDone: () => void;
  onAddAnother: () => void;
}) {
  return (
    <div className="flex flex-col items-center px-2 py-8 text-center animate-setup-in">
      <span className="mb-5 grid h-16 w-16 place-items-center rounded-full bg-emerald-500/15 text-emerald-400 animate-setup-pop">
        <Check className="h-8 w-8" strokeWidth={2.5} />
      </span>
      <h3 className="text-xl font-semibold">{providerName} is connected</h3>
      <p className="mt-1.5 text-sm text-fg-muted">
        <span className="font-medium text-fg">{email}</span> is syncing now. Your newest mail shows up first.
      </p>
      <div className="mt-7 flex gap-2">
        <button type="button" onClick={onAddAnother} className="btn-ghost">Add another account</button>
        <button type="button" onClick={onDone} className="btn-primary !w-auto px-6">Go to inbox</button>
      </div>
    </div>
  );
}

// Server-provided error text. URLs (e.g. an admin-consent link to forward)
// are pulled out into their own copyable box instead of wrapping mid-text.
function FailureDetail({ detail }: { detail: string }) {
  const urls = detail.match(/https:\/\/[^\s]+[^\s.,)]/g) ?? [];
  const text = urls.reduce((t, u) => t.replace(u, ""), detail).replace(/:\s*$/, ".").trim();
  return (
    <div className="mt-1.5 w-full max-w-md space-y-3">
      <p className="whitespace-pre-line break-words text-sm text-fg-muted">{text}</p>
      {urls.map((u) => (
        <div key={u} className="flex items-center gap-2 rounded-lg border border-border bg-bg-subtle px-3 py-2 text-left">
          <a href={u} target="_blank" rel="noreferrer" className="min-w-0 flex-1 truncate font-mono text-[11.5px] text-accent hover:underline" title={u}>
            {u}
          </a>
          <CopyButton value={u} label="Copy link" />
        </div>
      ))}
    </div>
  );
}
