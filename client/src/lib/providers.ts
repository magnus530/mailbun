// Provider catalog for the "Add account" wizard: server presets plus the
// exact, click-through instructions each provider needs.

import type { OAuthProvider } from "@mailclient/shared";

export type ProviderKind = "gmail" | "outlook" | "icloud" | "yahoo" | "fastmail" | "proton" | "other";

export interface ServerPreset {
  imapHost: string;
  imapPort: number;
  imapSecure: boolean;
  smtpHost: string;
  smtpPort: number;
  smtpSecure: boolean;
}

export interface GuideStep {
  title: string;
  body: string;
  link?: { href: string; label: string };
}

export interface ProviderInfo {
  kind: ProviderKind;
  name: string;
  tagline: string;
  domains: RegExp | null;
  server: ServerPreset | null;
  oauth?: OAuthProvider;
  // App-password providers: how to get one, step by step.
  passwordLabel?: string;
  passwordSteps?: GuideStep[];
  passwordPlaceholder?: string;
}

export const GMAIL_SERVER: ServerPreset = {
  imapHost: "imap.gmail.com", imapPort: 993, imapSecure: true,
  smtpHost: "smtp.gmail.com", smtpPort: 465, smtpSecure: true,
};

export const PROVIDERS: Record<ProviderKind, ProviderInfo> = {
  gmail: {
    kind: "gmail",
    name: "Gmail",
    tagline: "Gmail & Google Workspace",
    domains: /@(gmail\.com|googlemail\.com)$/i,
    server: GMAIL_SERVER,
    oauth: "google",
  },
  outlook: {
    kind: "outlook",
    name: "Outlook",
    tagline: "Hotmail, Live & Microsoft 365",
    domains: /@(outlook\.[a-z.]+|hotmail\.[a-z.]+|live\.[a-z.]+|msn\.com|passport\.com)$/i,
    server: {
      imapHost: "outlook.office365.com", imapPort: 993, imapSecure: true,
      smtpHost: "smtp.office365.com", smtpPort: 587, smtpSecure: false,
    },
    oauth: "microsoft",
  },
  icloud: {
    kind: "icloud",
    name: "iCloud Mail",
    tagline: "icloud.com & me.com",
    domains: /@(icloud\.com|me\.com|mac\.com)$/i,
    server: {
      imapHost: "imap.mail.me.com", imapPort: 993, imapSecure: true,
      smtpHost: "smtp.mail.me.com", smtpPort: 587, smtpSecure: false,
    },
    passwordLabel: "App-specific password",
    passwordPlaceholder: "xxxx-xxxx-xxxx-xxxx",
    passwordSteps: [
      {
        title: "Open your Apple Account",
        body: "Sign in, then go to Sign-In and Security → App-Specific Passwords. Two-factor authentication must be on.",
        link: { href: "https://account.apple.com/account/manage", label: "Open Apple Account" },
      },
      {
        title: "Generate a password",
        body: "Click +, name it “Mailbun”, and confirm with your Apple Account password.",
      },
    ],
  },
  yahoo: {
    kind: "yahoo",
    name: "Yahoo Mail",
    tagline: "yahoo.com, ymail.com",
    domains: /@(yahoo\.[a-z.]+|ymail\.com|rocketmail\.com)$/i,
    server: {
      imapHost: "imap.mail.yahoo.com", imapPort: 993, imapSecure: true,
      smtpHost: "smtp.mail.yahoo.com", smtpPort: 465, smtpSecure: true,
    },
    passwordLabel: "App password",
    passwordPlaceholder: "16-letter app password",
    passwordSteps: [
      {
        title: "Open Yahoo app passwords",
        body: "Sign in to Yahoo. If asked, verify your identity.",
        link: { href: "https://login.yahoo.com/account/security/app-passwords", label: "Open App passwords" },
      },
      {
        title: "Generate a password",
        body: "Type “Mailbun” as the app name, click Generate password, then copy it.",
      },
    ],
  },
  fastmail: {
    kind: "fastmail",
    name: "Fastmail",
    tagline: "Including custom domains",
    domains: /@(fastmail\.[a-z.]+|fastmail\.fm)$/i,
    server: {
      imapHost: "imap.fastmail.com", imapPort: 993, imapSecure: true,
      smtpHost: "smtp.fastmail.com", smtpPort: 465, smtpSecure: true,
    },
    passwordLabel: "App password",
    passwordPlaceholder: "Fastmail app password",
    passwordSteps: [
      {
        title: "Open Fastmail security settings",
        body: "Go to Settings → Privacy & Security → Manage app passwords and access.",
        link: { href: "https://app.fastmail.com/settings/security", label: "Open Privacy & Security" },
      },
      {
        title: "Create an app password",
        body: "Click New app password, choose “Mail (IMAP/POP/SMTP)” access, name it “Mailbun”, and copy the password.",
      },
    ],
  },
  proton: {
    kind: "proton",
    name: "Proton Mail",
    tagline: "Via Proton Mail Bridge",
    domains: /@(proton\.me|protonmail\.(com|ch)|pm\.me)$/i,
    server: {
      imapHost: "127.0.0.1", imapPort: 1143, imapSecure: false,
      smtpHost: "127.0.0.1", smtpPort: 1025, smtpSecure: false,
    },
    passwordLabel: "Bridge password",
    passwordPlaceholder: "Password shown in Bridge",
    passwordSteps: [
      {
        title: "Install and run Proton Mail Bridge",
        body: "Bridge needs a paid Proton plan. Sign in to Bridge with your Proton account and keep it running.",
        link: { href: "https://proton.me/mail/bridge", label: "Download Bridge" },
      },
      {
        title: "Copy the Bridge password",
        body: "In Bridge, click your account → Mailbox details and copy the password (it's different from your Proton password).",
      },
    ],
  },
  other: {
    kind: "other",
    name: "Other",
    tagline: "Any IMAP / SMTP account",
    domains: null,
    server: null,
    passwordLabel: "Password",
    passwordPlaceholder: "Password or app password",
  },
};

export const PICKER_ORDER: ProviderKind[] = ["gmail", "outlook", "icloud", "yahoo", "fastmail", "proton", "other"];

export function kindForEmail(email: string): ProviderKind | null {
  for (const k of PICKER_ORDER) {
    const d = PROVIDERS[k].domains;
    if (d && d.test(email.trim())) return k;
  }
  return null;
}

// Gmail app-password walkthrough. Kept here so the copy is in one place.
export const GMAIL_APP_PASSWORD_STEPS: GuideStep[] = [
  {
    title: "Turn on 2-Step Verification",
    body: "Google only offers app passwords once 2-Step Verification is on. Already on? Skip to step 2.",
    link: { href: "https://myaccount.google.com/signinoptions/twosv", label: "Open 2-Step Verification" },
  },
  {
    title: "Create an app password",
    body: "Type “Mailbun” as the app name and click Create. Google shows a 16-letter password in a yellow box. Copy it.",
    link: { href: "https://myaccount.google.com/apppasswords", label: "Open App passwords" },
  },
];

// Google Cloud walkthrough for "bring your own OAuth client". Every link
// opens the right page in the project that's selected in the console.
export interface CloudStep extends GuideStep {
  id: string;
  details?: { label: string; value: string; copy?: boolean }[];
  note?: string;
}

export const GOOGLE_CLOUD_STEPS: CloudStep[] = [
  {
    id: "project",
    title: "Create a Google Cloud project",
    body: "Name it “Mailbun” and click Create. When it's ready, make sure Mailbun is selected in the project picker at the top of the page.",
    link: { href: "https://console.cloud.google.com/projectcreate", label: "Create project" },
    note: "Free. No billing account or card needed.",
  },
  {
    id: "api",
    title: "Enable the Gmail API",
    body: "Click Enable. This makes the Gmail permission show up in the next steps.",
    link: { href: "https://console.cloud.google.com/apis/library/gmail.googleapis.com", label: "Open Gmail API" },
  },
  {
    id: "branding",
    title: "Set up the consent screen",
    body: "Click Get started and fill in the form, then click Create:",
    link: { href: "https://console.cloud.google.com/auth/overview", label: "Open Google Auth Platform" },
    details: [
      { label: "App name", value: "Mailbun", copy: true },
      { label: "User support email", value: "your Gmail address" },
      { label: "Audience", value: "External" },
      { label: "Contact information", value: "your Gmail address" },
    ],
  },
  {
    id: "scope",
    title: "Add the Gmail permission",
    body: "Click Add or remove scopes. Under “Manually add scopes” at the bottom, paste the scope below, then click Add to table → Update → Save.",
    link: { href: "https://console.cloud.google.com/auth/scopes", label: "Open Data access" },
    details: [{ label: "Scope", value: "https://mail.google.com/", copy: true }],
  },
  {
    id: "publish",
    title: "Publish the app",
    body: "Under Publishing status, click Publish app → Confirm. The status should change to “In production”.",
    link: { href: "https://console.cloud.google.com/auth/audience", label: "Open Audience" },
    note: "Don't skip this: apps left in “Testing” sign you out every 7 days. You don't need to submit for verification.",
  },
  {
    id: "client",
    title: "Create the OAuth client",
    body: "Pick Desktop app as the application type, name it Mailbun, and click Create. Copy the Client ID and Client secret, or click Download JSON.",
    link: { href: "https://console.cloud.google.com/auth/clients/create", label: "Create client" },
    details: [
      { label: "Application type", value: "Desktop app" },
      { label: "Name", value: "Mailbun", copy: true },
    ],
    note: "Google shows the client secret only once. If you closed the dialog, open the client and click Add secret.",
  },
];

export const GOOGLE_CLIENT_ID_RE = /^\d+-[a-z0-9]+\.apps\.googleusercontent\.com$/;
