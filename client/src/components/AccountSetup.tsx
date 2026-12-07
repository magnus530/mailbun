import { useEffect, useState } from "react";
import { ArrowLeft, ArrowRight, ChevronRight, Lock, X } from "lucide-react";
import clsx from "clsx";
import { api } from "../lib/api";
import { useOAuthProviders } from "../lib/hooks";
import { useOAuthSignIn } from "../lib/oauth";
import { kindForEmail, PICKER_ORDER, PROVIDERS, type ProviderKind } from "../lib/providers";
import { GmailSetup, SetupFooterContext, type GmailView } from "./setup/GmailSetup";
import { OutlookSetup } from "./setup/OutlookSetup";
import { PasswordSetup } from "./setup/PasswordSetup";
import { ConnectedView, OAuthFailed, OAuthWaiting } from "./setup/OAuthStatus";
import { ProviderLogo, Spinner } from "./setup/ui";

interface Props {
  onClose: () => void;
}

type Screen =
  | { kind: "pick" }
  | { kind: "gmail"; view: GmailView; workspace: boolean }
  | { kind: "outlook" }
  | { kind: Exclude<ProviderKind, "gmail" | "outlook"> };

export function AccountSetup({ onClose }: Props) {
  const [screen, setScreen] = useState<Screen>({ kind: "pick" });
  const [email, setEmail] = useState("");
  const [connected, setConnected] = useState<{ email: string; providerName: string } | null>(null);
  const oauth = useOAuthSignIn();
  const [footerEl, setFooterEl] = useState<HTMLDivElement | null>(null);
  const providers = useOAuthProviders();
  const msProvider = providers.data?.find((p) => p.provider === "microsoft");

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") onClose(); };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  // OAuth finished in the browser → success screen.
  useEffect(() => {
    if (oauth.state.phase === "done") {
      setConnected({ email: oauth.state.email, providerName: oauth.state.provider === "google" ? "Gmail" : "Outlook" });
    }
  }, [oauth.state]);

  const restart = () => {
    oauth.reset();
    setConnected(null);
    setEmail("");
    setScreen({ kind: "pick" });
  };

  const goto = (kind: ProviderKind, workspace = false) => {
    if (kind === "gmail") setScreen({ kind: "gmail", view: "method", workspace });
    else if (kind === "outlook") setScreen({ kind: "outlook" });
    else setScreen({ kind });
  };

  const back = () => {
    if (oauth.state.phase !== "idle") { oauth.reset(); return; }
    if (screen.kind === "gmail" && screen.view !== "method") {
      setScreen({ ...screen, view: "method" });
      return;
    }
    setScreen({ kind: "pick" });
  };

  const { title, subtitle, logo } = headerFor(screen, connected);

  let body: React.ReactNode;
  if (connected) {
    body = <ConnectedView email={connected.email} providerName={connected.providerName} onDone={onClose} onAddAnother={restart} />;
  } else if (oauth.state.phase === "waiting") {
    body = <OAuthWaiting state={oauth.state} onReopen={oauth.reopen} onCancel={oauth.reset} />;
  } else if (oauth.state.phase === "failed") {
    const provider = oauth.state.provider;
    body = (
      <OAuthFailed
        state={oauth.state}
        onBack={oauth.reset}
        onRetry={() => oauth.start(provider, { loginHint: email })}
      />
    );
  } else if (screen.kind === "pick") {
    body = <ProviderPicker email={email} setEmail={setEmail} onPick={goto} />;
  } else if (screen.kind === "gmail") {
    body = (
      <GmailSetup
        view={screen.view}
        setView={(view) => setScreen({ ...screen, view })}
        workspace={screen.workspace}
        email={email}
        setEmail={setEmail}
        onStartOAuth={(hint) => oauth.start("google", { loginHint: hint })}
        onConnected={(e) => setConnected({ email: e, providerName: "Gmail" })}
      />
    );
  } else if (screen.kind === "outlook") {
    body = (
      <OutlookSetup
        email={email}
        setEmail={setEmail}
        provider={msProvider}
        onStartOAuth={(hint) => oauth.start("microsoft", { loginHint: hint })}
      />
    );
  } else {
    body = (
      <PasswordSetup
        key={screen.kind}
        kind={screen.kind}
        email={email}
        setEmail={setEmail}
        onConnected={(e) => setConnected({ email: e, providerName: PROVIDERS[screen.kind].name })}
      />
    );
  }

  const showBack = !connected && (screen.kind !== "pick" || oauth.state.phase !== "idle");

  return (
    <div className="fixed inset-0 z-40 flex items-center justify-center bg-black/55 p-4 backdrop-blur-sm">
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="account-setup-title"
        className="flex max-h-[min(92vh,760px)] w-full max-w-xl flex-col overflow-hidden rounded-2xl border border-border bg-bg shadow-2xl"
      >
        <header className="flex shrink-0 items-center gap-3 border-b border-border px-4 py-3">
          {showBack ? (
            <button onClick={back} className="rounded-lg p-1.5 text-fg-muted hover:bg-bg-hover hover:text-fg" title="Back">
              <ArrowLeft className="h-4 w-4" />
            </button>
          ) : null}
          {logo ? <ProviderLogo kind={logo} size="sm" /> : null}
          <div className="min-w-0 flex-1">
            <h2 id="account-setup-title" className="truncate text-[15px] font-semibold">{title}</h2>
            {subtitle ? <p className="truncate text-xs text-fg-subtle">{subtitle}</p> : null}
          </div>
          <button onClick={onClose} className="rounded-lg p-1.5 text-fg-muted hover:bg-bg-hover hover:text-fg" title="Close">
            <X className="h-4 w-4" />
          </button>
        </header>

        <SetupFooterContext.Provider value={footerEl}>
          <div className="min-h-0 flex-1 overflow-y-auto p-6" key={screenKey(screen, oauth.state.phase, !!connected)}>
            {body}
          </div>
        </SetupFooterContext.Provider>
        {/* Screens portal their primary action here; hidden when empty. */}
        <div ref={setFooterEl} className="shrink-0 border-t border-border bg-bg-subtle/60 px-6 py-4 empty:hidden" />
      </div>
    </div>
  );
}

function screenKey(s: Screen, phase: string, connected: boolean) {
  if (connected) return "connected";
  if (phase !== "idle") return `oauth-${phase}`;
  return s.kind === "gmail" ? `gmail-${s.view}` : s.kind;
}

function headerFor(s: Screen, connected: unknown): { title: string; subtitle?: string; logo?: ProviderKind } {
  if (connected) return { title: "All set" };
  switch (s.kind) {
    case "pick":
      return { title: "Add an email account", subtitle: "Your mail stays on this computer, encrypted with your master password." };
    case "gmail": {
      const name = s.workspace ? "Google Workspace" : "Gmail";
      if (s.view === "apppw") return { title: `Connect ${name}`, subtitle: "Using an app password", logo: "gmail" };
      if (s.view === "oauth") return { title: `Connect ${name}`, subtitle: "Signing in with Google", logo: "gmail" };
      return { title: `Connect ${name}`, logo: "gmail" };
    }
    case "outlook":
      return { title: "Connect Outlook", subtitle: "Outlook.com, Hotmail, Live and Microsoft 365", logo: "outlook" };
    default:
      return { title: `Connect ${PROVIDERS[s.kind].name}`, subtitle: PROVIDERS[s.kind].tagline, logo: s.kind };
  }
}

// ---------------------------------------------------------------------------

function ProviderPicker({
  email, setEmail, onPick,
}: {
  email: string;
  setEmail: (v: string) => void;
  onPick: (kind: ProviderKind, workspace?: boolean) => void;
}) {
  const [detecting, setDetecting] = useState(false);
  const valid = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim());
  const guess = valid ? kindForEmail(email) : null;

  const proceed = async () => {
    if (!valid) return;
    if (guess) { onPick(guess); return; }
    // Custom domain: check its MX records for Google Workspace / Microsoft 365.
    setDetecting(true);
    try {
      const r = await api.detectMailProvider(email.trim());
      if (r.provider === "google") onPick("gmail", true);
      else if (r.provider === "microsoft") onPick("outlook");
      else onPick("other");
    } catch {
      onPick("other");
    } finally {
      setDetecting(false);
    }
  };

  return (
    <div className="space-y-6 animate-setup-in">
      <form onSubmit={(e) => { e.preventDefault(); void proceed(); }} className="space-y-2">
        <label htmlFor="setup-email" className="text-sm font-medium">What's your email address?</label>
        <div className="flex gap-2">
          <input
            id="setup-email"
            className="input !py-2.5 text-[15px]"
            type="email"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            placeholder="you@example.com"
            autoComplete="email"
            autoFocus
          />
          <button type="submit" disabled={!valid || detecting} className="btn-primary !w-auto shrink-0 px-5">
            {detecting ? <Spinner className="h-4 w-4" /> : <>Continue <ArrowRight className="h-4 w-4" /></>}
          </button>
        </div>
        <p className={clsx("h-4 text-xs transition", guess ? "text-fg-muted" : "text-transparent")}>
          {guess ? <>Looks like a <span className="font-medium text-fg">{PROVIDERS[guess].name}</span> account. We'll set it up for you.</> : "."}
        </p>
      </form>

      <div className="flex items-center gap-3 text-[11px] font-medium uppercase tracking-wider text-fg-subtle">
        <span className="h-px flex-1 bg-border" /> or choose your provider <span className="h-px flex-1 bg-border" />
      </div>

      <div className="grid grid-cols-2 gap-2">
        {PICKER_ORDER.map((k) => {
          const p = PROVIDERS[k];
          const featured = k === "gmail" || k === "outlook";
          return (
            <button
              key={k}
              type="button"
              onClick={() => onPick(k)}
              className={clsx(
                "group flex items-center gap-3 rounded-xl border border-border p-3 text-left transition hover:border-accent/50 hover:bg-bg-subtle focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/50",
                featured && "bg-bg-subtle/60",
                k === "other" && "col-span-2",
              )}
            >
              <ProviderLogo kind={k} />
              <span className="min-w-0 flex-1">
                <span className="block text-sm font-medium text-fg">{p.name}</span>
                <span className="block truncate text-[11.5px] text-fg-subtle">{p.tagline}</span>
              </span>
              <ChevronRight className="h-4 w-4 shrink-0 text-fg-subtle opacity-0 transition group-hover:translate-x-0.5 group-hover:opacity-100" />
            </button>
          );
        })}
      </div>

      <p className="flex items-center justify-center gap-1.5 text-[11.5px] text-fg-subtle">
        <Lock className="h-3 w-3" /> Mailbun connects straight to your provider. No servers in between.
      </p>
    </div>
  );
}
