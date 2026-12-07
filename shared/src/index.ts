// Shared DTOs between server and client.
// Database row shapes live in server/src/db; these are the wire types.

export type AuthMethod = "password" | "oauth";
export type OAuthProvider = "google" | "microsoft";

export interface AccountDto {
  id: number;
  email: string;
  displayName: string | null;
  imapHost: string;
  imapPort: number;
  imapSecure: boolean;
  smtpHost: string;
  smtpPort: number;
  smtpSecure: boolean;
  color: string;
  syncedAt: string | null;
  lastError: string | null;
  authMethod: AuthMethod;
  oauthProvider: OAuthProvider | null;
  // True when the stored OAuth grant was rejected (revoked, expired, or the
  // OAuth client was removed). The UI shows a "Reconnect" call to action.
  needsReauth: boolean;
}

export interface OAuthProviderInfo {
  provider: OAuthProvider;
  configured: boolean;
  displayName: string;
  // Where the OAuth client comes from: "user" = pasted by the user in the
  // setup wizard (Google), "builtin" = shipped with the app / env var.
  source: "user" | "builtin" | null;
}

// The user's own Google Cloud OAuth client (Desktop app type). The secret is
// never sent back to the UI — only whether one is stored.
export interface GoogleClientInfo {
  clientId: string | null;
  hasSecret: boolean;
  source: "user" | "builtin" | null;
}

export interface GoogleClientInput {
  clientId: string;
  clientSecret: string;
}

// Result of an MX-based provider lookup for custom domains (Google
// Workspace / Microsoft 365 hosted mail).
export interface ProviderDetectResult {
  provider: OAuthProvider | null;
}

export interface NewAccountInput {
  email: string;
  displayName?: string;
  password: string;
  imapHost: string;
  imapPort: number;
  imapSecure: boolean;
  smtpHost: string;
  smtpPort: number;
  smtpSecure: boolean;
  color?: string;
}

// Patch type for editing an existing account. Anything omitted/undefined is
// left alone. Pass an empty `password` to keep the existing one.
export interface UpdateAccountInput {
  displayName?: string | null;
  password?: string;
  imapHost?: string;
  imapPort?: number;
  imapSecure?: boolean;
  smtpHost?: string;
  smtpPort?: number;
  smtpSecure?: boolean;
  color?: string;
}

export interface FolderDto {
  id: number;
  accountId: number;
  path: string;
  name: string;
  role: FolderRole | null;
  unreadCount: number;
  totalCount: number;
}

export type FolderRole =
  | "inbox"
  | "sent"
  | "drafts"
  | "trash"
  | "spam"
  | "archive"
  | "all";

// Gmail-style inbox sub-tabs. Only meaningful for inbox-role messages.
export type MessageCategory = "primary" | "promotions";

export interface AddressDto {
  name: string | null;
  address: string;
}

// Someone the user has previously sent mail to — powers recipient autocomplete.
export interface ContactDto {
  address: string;
  name: string | null;
  sentCount: number;
  lastSentAt: string;
}

export interface MessageSummaryDto {
  id: number;
  accountId: number;
  threadId: number;
  folderId: number;
  uid: number;
  messageId: string | null;
  inReplyTo: string | null;
  from: AddressDto[];
  to: AddressDto[];
  cc: AddressDto[];
  bcc: AddressDto[];
  subject: string;
  preview: string;
  date: string;
  flags: string[];
  hasAttachments: boolean;
  size: number;
  unread: boolean;
  starred: boolean;
  category: MessageCategory;
}

export interface MessageBodyDto extends MessageSummaryDto {
  bodyText: string | null;
  bodyHtml: string | null;
  attachments: AttachmentDto[];
}

export interface AttachmentDto {
  id: number;
  filename: string;
  contentType: string;
  size: number;
}

export interface ThreadDto {
  id: number;
  subject: string;
  participants: AddressDto[];
  messageCount: number;
  unreadCount: number;
  hasStarred: boolean;
  hasAttachments: boolean;
  lastDate: string;
  preview: string;
  tags: TagDto[];
  accountIds: number[];
  folderRoles: FolderRole[];
}

export interface TagDto {
  id: number;
  name: string;
  color: string;
}

export interface FilterDto {
  id: number;
  name: string;
  enabled: boolean;
  matchType: "all" | "any";
  conditions: FilterCondition[];
  actions: FilterAction[];
}

export interface FilterCondition {
  field: "from" | "to" | "subject" | "body" | "any";
  op: "contains" | "equals" | "startsWith" | "endsWith";
  value: string;
}

export interface FilterAction {
  type: "tag" | "markRead" | "star" | "moveToFolder" | "delete";
  value?: string;
}

export interface ComposeInput {
  accountId: number;
  to: AddressDto[];
  cc?: AddressDto[];
  bcc?: AddressDto[];
  subject: string;
  bodyText?: string;
  bodyHtml?: string;
  inReplyTo?: string | null;
  references?: string[];
  draftId?: number | null;
}

export interface SearchQuery {
  q?: string;
  from?: string;
  to?: string;
  subject?: string;
  hasAttachment?: boolean;
  unread?: boolean;
  starred?: boolean;
  accountId?: number;
  folderRole?: FolderRole;
  tag?: string;
  limit?: number;
  offset?: number;
}

// WebSocket events server -> client
export type ServerEvent =
  | { type: "sync:start"; accountId: number }
  | { type: "sync:progress"; accountId: number; folder: string; done: number; total: number }
  | { type: "sync:done"; accountId: number }
  | { type: "sync:error"; accountId: number; error: string }
  // Browser-based OAuth sign-in finished (the callback runs in the system
  // browser, so the app learns the outcome over the socket).
  | { type: "oauth:done"; accountId: number; email: string; provider: OAuthProvider }
  | { type: "oauth:failed"; provider: OAuthProvider; error: string; detail?: string }
  | { type: "thread:new"; threadId: number }
  | { type: "thread:update"; threadId: number }
  | { type: "thread:delete"; threadId: number }
  | { type: "folder:update"; folderId: number };

// ---------------------------------------------------------------------------
// Calendar
// ---------------------------------------------------------------------------

export type CalendarSection = "mine" | "other";

export interface CalendarDto {
  id: number;
  name: string;
  color: string;
  isDefault: boolean;
  visible: boolean;
  section: CalendarSection;
}

export type CalendarItemKind = "event" | "task" | "appointment";
export type Recurrence = "none" | "daily" | "weekly" | "monthly" | "yearly";

/**
 * One occurrence of a calendar item. Non-repeating items have exactly one
 * occurrence; repeating ones are expanded server-side for the requested
 * range, each sharing the series `id` but with its own `start`/`end`.
 * `seriesStart`/`seriesEnd` are the first occurrence — what the editor edits.
 */
export interface CalendarItemDto {
  id: number;
  instanceKey: string;
  calendarId: number;
  kind: CalendarItemKind;
  title: string;
  description: string;
  location: string;
  /** Appointments: who it's with, as a comma-separated address list. */
  attendees: string;
  start: string;
  end: string;
  seriesStart: string;
  seriesEnd: string;
  /** All-day items span local midnights; `end` is exclusive. */
  allDay: boolean;
  completed: boolean;
  recurrence: Recurrence;
  /** Per-item colour override; null = use the calendar's colour. */
  color: string | null;
}

export interface CalendarItemInput {
  calendarId: number;
  kind: CalendarItemKind;
  title: string;
  description?: string;
  location?: string;
  attendees?: string;
  start: string;
  end: string;
  allDay?: boolean;
  completed?: boolean;
  recurrence?: Recurrence;
  color?: string | null;
}
