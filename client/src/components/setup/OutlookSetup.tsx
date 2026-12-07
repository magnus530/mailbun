import { HelpCircle, Info } from "lucide-react";
import type { OAuthProviderInfo } from "@mailclient/shared";
import { Callout, Disclosure, ExternalLink, Field, MicrosoftMark } from "./ui";

export function OutlookSetup({
  email, setEmail, provider, onStartOAuth,
}: {
  email: string;
  setEmail: (v: string) => void;
  provider: OAuthProviderInfo | undefined;
  onStartOAuth: (loginHint: string) => void;
}) {
  if (!provider?.configured) {
    return (
      <div className="space-y-4 animate-setup-in">
        <Callout tone="warn" icon={<Info className="h-4 w-4" />} title="Microsoft sign-in isn't available in this build">
          This copy of Mailbun was built without a Microsoft app registration. Microsoft no longer accepts passwords for
          Outlook mail, so Outlook accounts can't be added here.
        </Callout>
        <p className="text-xs text-fg-subtle">
          Building Mailbun yourself? Set <code className="font-mono">MICROSOFT_OAUTH_CLIENT_ID</code> in <code className="font-mono">.env</code>.
          See <code className="font-mono">docs/oauth-setup.md</code>.
        </p>
      </div>
    );
  }

  return (
    <div className="space-y-5 animate-setup-in">
      <div className="flex flex-col items-center rounded-2xl border border-border bg-bg-subtle/60 px-5 py-6 text-center">
        <span className="mb-3 grid h-12 w-12 place-items-center rounded-xl border border-border bg-white shadow-sm">
          <MicrosoftMark className="h-6 w-6" />
        </span>
        <p className="text-[15px] font-semibold">Sign in with your Microsoft account</p>
        <p className="mt-1 max-w-sm text-[13px] text-fg-muted">
          Works with Outlook.com, Hotmail, Live and MSN, plus Microsoft 365 work and school accounts. You stay signed in, with
          no password to manage.
        </p>

        <div className="mt-4 w-full max-w-xs text-left">
          <Field label="Email address" optional hint="Skips the account picker on Microsoft's page.">
            <input
              className="input" type="email" value={email} onChange={(e) => setEmail(e.target.value)}
              placeholder="you@outlook.com" autoComplete="email"
            />
          </Field>
        </div>

        <button
          type="button"
          onClick={() => onStartOAuth(email)}
          className="mt-4 inline-flex items-center justify-center gap-3 rounded-md border border-[#8c8c8c] bg-white px-5 py-2.5 text-sm font-semibold text-[#5e5e5e] shadow-sm transition hover:bg-[#f3f3f3]"
        >
          <MicrosoftMark className="h-[18px] w-[18px]" /> Sign in with Microsoft
        </button>
      </div>

      <Disclosure title={<span className="inline-flex items-center gap-2"><HelpCircle className="h-4 w-4" />Trouble signing in?</span>}>
        <p className="font-medium text-fg">“Need admin approval” (work or school account)</p>
        <p>
          Your organization only allows apps that IT has approved. Ask your admin to approve Mailbun. If you sign in again,
          Mailbun shows the exact approval link to send them.
        </p>
        <p className="pt-1 font-medium text-fg">Signed in, but mail doesn't sync</p>
        <p>
          On Outlook.com, IMAP access may be off. Open <strong className="text-fg">Settings → Mail → Forwarding and IMAP</strong>, turn on{" "}
          <em>Let devices and apps use IMAP</em>, and save.
        </p>
        <ExternalLink href="https://outlook.live.com/mail/0/options/mail/forwarding">Open Outlook IMAP settings</ExternalLink>
        <p>For Microsoft 365 work accounts, your admin has to enable IMAP and Authenticated SMTP for your mailbox.</p>
        <p className="pt-1 font-medium text-fg">Why not an app password?</p>
        <p>Microsoft switched off password sign-in for Outlook mail apps in 2024. Signing in with Microsoft is now the only option.</p>
      </Disclosure>
    </div>
  );
}
