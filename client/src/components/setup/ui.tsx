import { useEffect, useRef, useState, type ReactNode } from "react";
import clsx from "clsx";
import { Check, ChevronDown, Copy, ExternalLink as ExternalIcon, Eye, EyeOff } from "lucide-react";
import type { ProviderKind } from "../../lib/providers";

// ---------------------------------------------------------------------------
// Logos. Google "G" and Microsoft squares are the standard sign-in marks;
// the rest are neutral monograms so we don't ship other companies' logos.
// ---------------------------------------------------------------------------

export function GoogleMark({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" className={className} aria-hidden>
      <path fill="#4285F4" d="M22 12.2c0-.7-.1-1.4-.2-2H12v3.8h5.6c-.2 1.3-1 2.4-2.1 3.1v2.6h3.4c2-1.8 3.1-4.5 3.1-7.5z" />
      <path fill="#34A853" d="M12 22c2.8 0 5.2-.9 6.9-2.5l-3.4-2.6c-.9.6-2.1 1-3.5 1-2.7 0-4.9-1.8-5.7-4.2H2.8v2.7C4.5 19.9 8 22 12 22z" />
      <path fill="#FBBC05" d="M6.3 13.7c-.2-.6-.3-1.2-.3-1.7s.1-1.1.3-1.7V7.6H2.8C2.3 8.9 2 10.4 2 12s.3 3.1.8 4.4l3.5-2.7z" />
      <path fill="#EA4335" d="M12 5.7c1.5 0 2.9.5 3.9 1.5l3-3C17.2 2.6 14.8 1.5 12 1.5 8 1.5 4.5 3.6 2.8 6.7l3.5 2.7c.8-2.4 3-4.2 5.7-4.2z" />
    </svg>
  );
}

export function MicrosoftMark({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" className={className} aria-hidden>
      <path fill="#F25022" d="M3 3h8.5v8.5H3z" />
      <path fill="#7FBA00" d="M12.5 3H21v8.5h-8.5z" />
      <path fill="#00A4EF" d="M3 12.5h8.5V21H3z" />
      <path fill="#FFB900" d="M12.5 12.5H21V21h-8.5z" />
    </svg>
  );
}

const MONOGRAMS: Record<Exclude<ProviderKind, "gmail" | "outlook">, { text: string; bg: string }> = {
  icloud: { text: "iC", bg: "linear-gradient(135deg,#5ac8fa,#0a84ff)" },
  yahoo: { text: "Y!", bg: "linear-gradient(135deg,#7b2fd0,#5f01d1)" },
  fastmail: { text: "F", bg: "linear-gradient(135deg,#2b6de8,#0b3fa8)" },
  proton: { text: "P", bg: "linear-gradient(135deg,#8a6cff,#6d4aff)" },
  other: { text: "@", bg: "linear-gradient(135deg,#64748b,#475569)" },
};

export function ProviderLogo({ kind, size = "md" }: { kind: ProviderKind; size?: "sm" | "md" | "lg" }) {
  const box = size === "lg" ? "h-14 w-14 rounded-2xl" : size === "md" ? "h-10 w-10 rounded-xl" : "h-7 w-7 rounded-lg";
  const glyph = size === "lg" ? "h-7 w-7" : size === "md" ? "h-5 w-5" : "h-4 w-4";
  if (kind === "gmail" || kind === "outlook") {
    return (
      <span className={clsx("grid shrink-0 place-items-center border border-border bg-white shadow-sm", box)}>
        {kind === "gmail" ? <GoogleMark className={glyph} /> : <MicrosoftMark className={glyph} />}
      </span>
    );
  }
  const m = MONOGRAMS[kind];
  return (
    <span
      className={clsx(
        "grid shrink-0 place-items-center font-semibold text-white shadow-sm",
        box,
        size === "lg" ? "text-lg" : size === "md" ? "text-sm" : "text-[11px]",
      )}
      style={{ background: m.bg }}
    >
      {m.text}
    </span>
  );
}

// ---------------------------------------------------------------------------
// Links & copy
// ---------------------------------------------------------------------------

// Opens in the system browser (Electron's window-open handler routes
// target=_blank there; in web mode it's a new tab).
export function ExternalLink({
  href, children, variant = "button",
}: { href: string; children: ReactNode; variant?: "button" | "inline" }) {
  if (variant === "inline") {
    return (
      <a href={href} target="_blank" rel="noreferrer" className="font-medium text-accent hover:underline">
        {children}
      </a>
    );
  }
  return (
    <a
      href={href}
      target="_blank"
      rel="noreferrer"
      className="group inline-flex items-center gap-1.5 rounded-lg border border-accent/30 bg-accent/10 px-3 py-1.5 text-xs font-medium text-accent transition hover:border-accent/60 hover:bg-accent/15"
    >
      {children}
      <ExternalIcon className="h-3.5 w-3.5 transition group-hover:translate-x-0.5 group-hover:-translate-y-0.5" />
    </a>
  );
}

export function CopyButton({ value, label = "Copy" }: { value: string; label?: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <button
      type="button"
      onClick={() => {
        void navigator.clipboard.writeText(value).then(() => {
          setCopied(true);
          setTimeout(() => setCopied(false), 1400);
        });
      }}
      className={clsx(
        "inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 text-[11px] font-medium transition",
        copied ? "text-emerald-400" : "text-fg-muted hover:bg-bg-hover hover:text-fg",
      )}
      title={`Copy ${value}`}
    >
      {copied ? <Check className="h-3 w-3" /> : <Copy className="h-3 w-3" />}
      {copied ? "Copied" : label}
    </button>
  );
}

// ---------------------------------------------------------------------------
// Steps
// ---------------------------------------------------------------------------

export function StepList({ children }: { children: ReactNode }) {
  return <ol className="relative space-y-0">{children}</ol>;
}

export function Step({
  n, title, children, done = false, last = false, active = true, onToggleDone,
}: {
  n: number;
  title: ReactNode;
  children?: ReactNode;
  done?: boolean;
  last?: boolean;
  active?: boolean;
  onToggleDone?: () => void;
}) {
  return (
    <li className="relative flex gap-3.5 pb-5 last:pb-0">
      {!last ? (
        <span
          className={clsx(
            "absolute left-[13px] top-8 bottom-1 w-px",
            done ? "bg-emerald-500/50" : "bg-border",
          )}
          aria-hidden
        />
      ) : null}
      <button
        type="button"
        disabled={!onToggleDone}
        onClick={onToggleDone}
        title={onToggleDone ? (done ? "Mark as not done" : "Mark as done") : undefined}
        className={clsx(
          "relative z-10 grid h-7 w-7 shrink-0 place-items-center rounded-full text-xs font-semibold transition",
          done
            ? "bg-emerald-500 text-white"
            : active
              ? "border border-accent/50 bg-accent/15 text-accent"
              : "border border-border bg-bg-subtle text-fg-subtle",
          onToggleDone && "cursor-pointer hover:ring-2 hover:ring-accent/30",
        )}
      >
        {done ? <Check className="h-3.5 w-3.5" strokeWidth={3} /> : n}
      </button>
      <div className={clsx("min-w-0 flex-1 pt-0.5 transition", done && "opacity-60")}>
        <p className="text-sm font-medium text-fg">{title}</p>
        {children ? <div className="mt-1 space-y-2 text-[13px] leading-relaxed text-fg-muted">{children}</div> : null}
      </div>
    </li>
  );
}

// Label/value table used for "type exactly this" instructions.
export function DetailTable({ rows }: { rows: { label: string; value: string; copy?: boolean }[] }) {
  return (
    <dl className="divide-y divide-border overflow-hidden rounded-lg border border-border bg-bg-subtle text-xs">
      {rows.map((r) => (
        <div key={r.label} className="flex items-center gap-3 px-3 py-1.5">
          <dt className="w-32 shrink-0 text-fg-subtle">{r.label}</dt>
          <dd className="min-w-0 flex-1 truncate font-medium text-fg">
            {r.copy ? <code className="font-mono text-[11.5px]">{r.value}</code> : r.value}
          </dd>
          {r.copy ? <CopyButton value={r.value} /> : null}
        </div>
      ))}
    </dl>
  );
}

// ---------------------------------------------------------------------------
// Containers
// ---------------------------------------------------------------------------

export function Callout({
  tone = "info", icon, title, children,
}: { tone?: "info" | "warn" | "error" | "success"; icon?: ReactNode; title?: ReactNode; children?: ReactNode }) {
  const tones = {
    info: "border-accent/25 bg-accent/[0.07] text-fg-muted",
    warn: "border-amber-500/30 bg-amber-500/[0.08] text-amber-200/90 [.theme-light_&]:text-amber-800",
    error: "border-rose-500/30 bg-rose-500/[0.08] text-rose-200/90 [.theme-light_&]:text-rose-800",
    success: "border-emerald-500/30 bg-emerald-500/[0.08] text-emerald-200/90 [.theme-light_&]:text-emerald-800",
  };
  return (
    <div className={clsx("flex gap-2.5 rounded-xl border px-3.5 py-3 text-[13px] leading-relaxed", tones[tone])}>
      {icon ? <span className="mt-0.5 shrink-0">{icon}</span> : null}
      <div className="min-w-0 space-y-1">
        {title ? <p className="font-medium text-fg">{title}</p> : null}
        {children}
      </div>
    </div>
  );
}

export function Disclosure({ title, children, defaultOpen = false }: { title: ReactNode; children: ReactNode; defaultOpen?: boolean }) {
  const [open, setOpen] = useState(defaultOpen);
  return (
    <div className="rounded-xl border border-border">
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        className="flex w-full items-center justify-between gap-2 px-3.5 py-2.5 text-left text-[13px] font-medium text-fg-muted hover:text-fg"
        aria-expanded={open}
      >
        {title}
        <ChevronDown className={clsx("h-4 w-4 shrink-0 transition", open && "rotate-180")} />
      </button>
      {open ? <div className="space-y-2 border-t border-border px-3.5 py-3 text-[13px] leading-relaxed text-fg-muted">{children}</div> : null}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Form bits
// ---------------------------------------------------------------------------

export function Field({ label, hint, children, optional }: { label: string; hint?: ReactNode; children: ReactNode; optional?: boolean }) {
  return (
    <label className="block space-y-1.5">
      <span className="flex items-baseline justify-between text-xs font-medium text-fg-muted">
        {label}
        {optional ? <span className="font-normal text-fg-subtle">Optional</span> : null}
      </span>
      {children}
      {hint ? <span className="block text-[11.5px] text-fg-subtle">{hint}</span> : null}
    </label>
  );
}

export function SecretInput({
  value, onChange, placeholder, mono = true, autoFocus,
}: { value: string; onChange: (v: string) => void; placeholder?: string; mono?: boolean; autoFocus?: boolean }) {
  const [show, setShow] = useState(false);
  return (
    <div className="relative">
      <input
        className={clsx("input pr-10", mono && value && "font-mono tracking-wide")}
        type={show ? "text" : "password"}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder={placeholder}
        autoComplete="off"
        spellCheck={false}
        autoFocus={autoFocus}
      />
      <button
        type="button"
        onClick={() => setShow((s) => !s)}
        className="absolute inset-y-0 right-0 grid w-10 place-items-center text-fg-subtle hover:text-fg"
        title={show ? "Hide" : "Show"}
        tabIndex={-1}
      >
        {show ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
      </button>
    </div>
  );
}

export function Spinner({ className }: { className?: string }) {
  return (
    <svg className={clsx("animate-spin", className)} viewBox="0 0 24 24" fill="none" aria-hidden>
      <circle cx="12" cy="12" r="9.5" stroke="currentColor" strokeOpacity="0.2" strokeWidth="2.5" />
      <path d="M21.5 12a9.5 9.5 0 0 0-9.5-9.5" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" />
    </svg>
  );
}

export function Badge({ children, tone = "accent" }: { children: ReactNode; tone?: "accent" | "success" | "muted" }) {
  return (
    <span
      className={clsx(
        "inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10.5px] font-semibold uppercase tracking-wide",
        tone === "accent" && "bg-accent/15 text-accent",
        tone === "success" && "bg-emerald-500/15 text-emerald-400",
        tone === "muted" && "bg-bg-hover text-fg-muted",
      )}
    >
      {children}
    </span>
  );
}

// Scrolls itself into view when it mounts — for errors that appear below
// the fold after pressing the footer button.
export function RevealOnMount({ children }: { children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => { ref.current?.scrollIntoView({ behavior: "smooth", block: "nearest" }); }, []);
  return <div ref={ref}>{children}</div>;
}
