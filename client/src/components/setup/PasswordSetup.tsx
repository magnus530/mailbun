import { useEffect, useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { ArrowRight, Server } from "lucide-react";
import { api, ApiError } from "../../lib/api";
import { PROVIDERS, type ProviderKind, type ServerPreset } from "../../lib/providers";
import { Callout, Disclosure, ExternalLink, Field, RevealOnMount, SecretInput, Spinner, Step, StepList } from "./ui";
import { SETUP_FORM_ID, SubmitBar } from "./GmailSetup";

// App-password providers (iCloud, Yahoo, Fastmail, Proton Bridge) and the
// manual "Other" IMAP/SMTP form.
export function PasswordSetup({
  kind, email, setEmail, onConnected,
}: {
  kind: Exclude<ProviderKind, "gmail" | "outlook">;
  email: string;
  setEmail: (v: string) => void;
  onConnected: (email: string) => void;
}) {
  const qc = useQueryClient();
  const info = PROVIDERS[kind];
  const isOther = kind === "other";
  const [displayName, setDisplayName] = useState("");
  const [password, setPassword] = useState("");
  const [server, setServer] = useState<ServerPreset>(
    info.server ?? { imapHost: "", imapPort: 993, imapSecure: true, smtpHost: "", smtpPort: 465, smtpSecure: true },
  );

  // "Other": guess imap./smtp.<domain> once the domain is typed, until the
  // user edits the hosts themselves.
  const [hostsTouched, setHostsTouched] = useState(false);
  useEffect(() => {
    if (!isOther || hostsTouched) return;
    const domain = email.split("@")[1]?.trim();
    if (domain && domain.includes(".")) {
      setServer((s) => ({ ...s, imapHost: `imap.${domain}`, smtpHost: `smtp.${domain}` }));
    }
  }, [email, isOther, hostsTouched]);

  const create = useMutation({
    mutationFn: () =>
      api.createAccount({
        email: email.trim(),
        displayName: displayName.trim() || undefined,
        password: kind === "icloud" ? password.trim() : password,
        ...server,
      }),
    onSuccess: (acct) => {
      qc.invalidateQueries({ queryKey: ["accounts"] });
      onConnected(acct.email);
    },
  });
  const error = create.error instanceof ApiError ? create.error.message : create.error ? String(create.error) : null;
  const canSubmit = email.includes("@") && password.length > 0 && server.imapHost && server.smtpHost && !create.isPending;
  const steps = info.passwordSteps ?? [];

  const form = (
    <div className="space-y-3">
      <Field label="Email address">
        <input className="input" type="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="you@example.com" autoComplete="email" />
      </Field>
      <Field label={info.passwordLabel ?? "Password"}>
        <SecretInput value={password} onChange={setPassword} placeholder={info.passwordPlaceholder} />
      </Field>
      <Field label="Your name" optional hint="Shown to people you email.">
        <input className="input" value={displayName} onChange={(e) => setDisplayName(e.target.value)} placeholder="Jane Doe" />
      </Field>
    </div>
  );

  const serverFields = (
    <ServerFields
      value={server}
      onChange={(v) => { setHostsTouched(true); setServer(v); }}
    />
  );

  return (
    <form id={SETUP_FORM_ID} className="space-y-5 animate-setup-in" onSubmit={(e) => { e.preventDefault(); if (canSubmit) create.mutate(); }}>
      {steps.length ? (
        <StepList>
          {steps.map((s, i) => (
            <Step key={s.title} n={i + 1} title={s.title}>
              <p>{s.body}</p>
              {s.link ? <ExternalLink href={s.link.href}>{s.link.label}</ExternalLink> : null}
            </Step>
          ))}
          <Step n={steps.length + 1} title="Paste it here" last>
            <div className="pt-1">{form}</div>
          </Step>
        </StepList>
      ) : (
        <>
          <p className="text-sm text-fg-muted">
            Enter your account details. If your provider uses two-factor authentication, you'll probably need an app password
            instead of your normal one.
          </p>
          {form}
        </>
      )}

      {isOther ? (
        <div className="space-y-3 rounded-xl border border-border p-4">
          <p className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-fg-subtle">
            <Server className="h-3.5 w-3.5" /> Server settings
          </p>
          {serverFields}
          <p className="text-[11.5px] text-fg-subtle">Your provider's help pages list these, usually under “IMAP settings”.</p>
        </div>
      ) : (
        <Disclosure title={<span className="inline-flex items-center gap-2"><Server className="h-4 w-4" />Server settings (filled in for you)</span>}>
          {serverFields}
        </Disclosure>
      )}

      {error ? <RevealOnMount key={create.failureCount}><Callout tone="error" title="Couldn't connect">{error}</Callout></RevealOnMount> : null}

      <SubmitBar>
        <button type="submit" form={SETUP_FORM_ID} disabled={!canSubmit} className="btn-primary">
          {create.isPending ? <><Spinner className="h-4 w-4" /> Checking your login…</> : <>Connect {isOther ? "account" : info.name} <ArrowRight className="h-4 w-4" /></>}
        </button>
      </SubmitBar>
    </form>
  );
}

function ServerFields({ value, onChange }: { value: ServerPreset; onChange: (v: ServerPreset) => void }) {
  const set = <K extends keyof ServerPreset>(k: K, v: ServerPreset[K]) => onChange({ ...value, [k]: v });
  return (
    <div className="space-y-3">
      <div className="grid grid-cols-[1fr_5.5rem_7.5rem] gap-2">
        <Field label="Incoming (IMAP)">
          <input className="input" value={value.imapHost} onChange={(e) => set("imapHost", e.target.value)} placeholder="imap.example.com" />
        </Field>
        <Field label="Port">
          <input className="input" type="number" value={value.imapPort} onChange={(e) => set("imapPort", Number(e.target.value))} />
        </Field>
        <Field label="Security">
          <select className="input" value={value.imapSecure ? "tls" : "starttls"} onChange={(e) => set("imapSecure", e.target.value === "tls")}>
            <option value="tls">SSL/TLS</option>
            <option value="starttls">STARTTLS</option>
          </select>
        </Field>
      </div>
      <div className="grid grid-cols-[1fr_5.5rem_7.5rem] gap-2">
        <Field label="Outgoing (SMTP)">
          <input className="input" value={value.smtpHost} onChange={(e) => set("smtpHost", e.target.value)} placeholder="smtp.example.com" />
        </Field>
        <Field label="Port">
          <input className="input" type="number" value={value.smtpPort} onChange={(e) => set("smtpPort", Number(e.target.value))} />
        </Field>
        <Field label="Security">
          <select className="input" value={value.smtpSecure ? "tls" : "starttls"} onChange={(e) => set("smtpSecure", e.target.value === "tls")}>
            <option value="tls">SSL/TLS</option>
            <option value="starttls">STARTTLS</option>
          </select>
        </Field>
      </div>
    </div>
  );
}
