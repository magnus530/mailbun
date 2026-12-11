import type { Database as Db } from "better-sqlite3";
import type { AddressDto } from "@mailclient/shared";
import { categorize } from "../sync/categorize.js";

// A migration is SQL, a function for changes SQL can't express, or both
// (SQL runs first). Each runs once, inside a transaction.
const migrations: { id: number; sql?: string; run?: (db: Db) => void }[] = [
  {
    id: 1,
    sql: `
      CREATE TABLE settings (
        key TEXT PRIMARY KEY,
        value TEXT NOT NULL
      );

      CREATE TABLE accounts (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        email TEXT NOT NULL UNIQUE,
        display_name TEXT,
        imap_host TEXT NOT NULL,
        imap_port INTEGER NOT NULL,
        imap_secure INTEGER NOT NULL,
        smtp_host TEXT NOT NULL,
        smtp_port INTEGER NOT NULL,
        smtp_secure INTEGER NOT NULL,
        encrypted_password BLOB NOT NULL,
        color TEXT NOT NULL DEFAULT '#3b82f6',
        created_at INTEGER NOT NULL,
        synced_at INTEGER,
        last_error TEXT
      );

      CREATE TABLE folders (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        account_id INTEGER NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
        path TEXT NOT NULL,
        name TEXT NOT NULL,
        delimiter TEXT NOT NULL DEFAULT '/',
        role TEXT,
        uidvalidity INTEGER,
        uidnext INTEGER,
        highest_modseq INTEGER,
        unread_count INTEGER NOT NULL DEFAULT 0,
        total_count INTEGER NOT NULL DEFAULT 0,
        UNIQUE(account_id, path)
      );

      CREATE INDEX idx_folders_account ON folders(account_id);
      CREATE INDEX idx_folders_role ON folders(role);

      CREATE TABLE threads (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        subject_normalized TEXT NOT NULL,
        last_date INTEGER NOT NULL,
        message_count INTEGER NOT NULL DEFAULT 0,
        unread_count INTEGER NOT NULL DEFAULT 0,
        has_starred INTEGER NOT NULL DEFAULT 0,
        has_attachments INTEGER NOT NULL DEFAULT 0,
        preview TEXT NOT NULL DEFAULT '',
        participants_json TEXT NOT NULL DEFAULT '[]'
      );

      CREATE INDEX idx_threads_last_date ON threads(last_date DESC);
      CREATE INDEX idx_threads_subject ON threads(subject_normalized);

      CREATE TABLE messages (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        account_id INTEGER NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
        folder_id INTEGER NOT NULL REFERENCES folders(id) ON DELETE CASCADE,
        thread_id INTEGER NOT NULL REFERENCES threads(id) ON DELETE CASCADE,
        uid INTEGER NOT NULL,
        message_id TEXT,
        in_reply_to TEXT,
        references_json TEXT NOT NULL DEFAULT '[]',
        subject TEXT NOT NULL DEFAULT '',
        from_json TEXT NOT NULL DEFAULT '[]',
        to_json TEXT NOT NULL DEFAULT '[]',
        cc_json TEXT NOT NULL DEFAULT '[]',
        bcc_json TEXT NOT NULL DEFAULT '[]',
        date INTEGER NOT NULL,
        flags_json TEXT NOT NULL DEFAULT '[]',
        unread INTEGER NOT NULL DEFAULT 1,
        starred INTEGER NOT NULL DEFAULT 0,
        size INTEGER NOT NULL DEFAULT 0,
        preview TEXT NOT NULL DEFAULT '',
        body_text TEXT,
        body_html TEXT,
        has_attachments INTEGER NOT NULL DEFAULT 0,
        UNIQUE(account_id, folder_id, uid)
      );

      CREATE INDEX idx_messages_thread ON messages(thread_id);
      CREATE INDEX idx_messages_folder ON messages(folder_id);
      CREATE INDEX idx_messages_date ON messages(date DESC);
      CREATE INDEX idx_messages_msgid ON messages(message_id);
      CREATE INDEX idx_messages_unread ON messages(unread);

      CREATE TABLE attachments (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        message_id INTEGER NOT NULL REFERENCES messages(id) ON DELETE CASCADE,
        filename TEXT NOT NULL,
        content_type TEXT NOT NULL,
        size INTEGER NOT NULL,
        content_id TEXT,
        storage_path TEXT NOT NULL
      );

      CREATE INDEX idx_attachments_message ON attachments(message_id);

      CREATE TABLE tags (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        name TEXT NOT NULL UNIQUE,
        color TEXT NOT NULL DEFAULT '#94a3b8'
      );

      CREATE TABLE thread_tags (
        thread_id INTEGER NOT NULL REFERENCES threads(id) ON DELETE CASCADE,
        tag_id INTEGER NOT NULL REFERENCES tags(id) ON DELETE CASCADE,
        PRIMARY KEY (thread_id, tag_id)
      );

      CREATE TABLE filters (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        name TEXT NOT NULL,
        enabled INTEGER NOT NULL DEFAULT 1,
        match_type TEXT NOT NULL DEFAULT 'all',
        conditions_json TEXT NOT NULL DEFAULT '[]',
        actions_json TEXT NOT NULL DEFAULT '[]',
        created_at INTEGER NOT NULL
      );

      CREATE TABLE outbox (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        account_id INTEGER NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
        payload_json TEXT NOT NULL,
        status TEXT NOT NULL DEFAULT 'pending',
        attempts INTEGER NOT NULL DEFAULT 0,
        last_error TEXT,
        created_at INTEGER NOT NULL,
        sent_at INTEGER
      );

      CREATE INDEX idx_outbox_status ON outbox(status);

      CREATE VIRTUAL TABLE messages_fts USING fts5(
        subject,
        body,
        from_addr,
        to_addr,
        content='',
        tokenize='unicode61 remove_diacritics 2'
      );
    `,
  },
  {
    id: 2,
    sql: `
      ALTER TABLE accounts ADD COLUMN auth_method TEXT NOT NULL DEFAULT 'password';
      ALTER TABLE accounts ADD COLUMN oauth_provider TEXT;
      ALTER TABLE accounts ADD COLUMN encrypted_oauth_refresh BLOB;
    `,
  },
  {
    // Two related fixes:
    //
    // 1) The original messages_fts was created with content='' (contentless),
    //    which makes plain `DELETE FROM messages_fts WHERE rowid IN (...)`
    //    fail with "cannot DELETE from contentless fts5 table". Rebuild it
    //    as a regular FTS5 table that owns its own content.
    //
    // 2) An earlier setRead/setStarred bug used `json_set(flags_json, '$',
    //    flags_json)` which re-wraps the JSON column as a string each call.
    //    Heal any rows where flags_json is not a valid JSON array — drop
    //    them back to '[]'. The unread/starred boolean columns are still
    //    correct; the flags array just had its IMAP flag list temporarily
    //    forgotten, which the next sync will refresh.
    id: 3,
    sql: `
      DROP TABLE IF EXISTS messages_fts;

      CREATE VIRTUAL TABLE messages_fts USING fts5(
        subject,
        body,
        from_addr,
        to_addr,
        tokenize='unicode61 remove_diacritics 2'
      );

      INSERT INTO messages_fts (rowid, subject, body, from_addr, to_addr)
      SELECT
        id,
        subject,
        COALESCE(body_text, ''),
        from_json,
        to_json || ' ' || cc_json
      FROM messages;

      UPDATE messages SET flags_json = '[]'
      WHERE json_valid(flags_json) = 0
         OR json_type(flags_json) <> 'array';
    `,
  },
  {
    // Inbox categorization (Gmail-style Primary/Promotions tabs). Each message
    // is tagged 'primary' | 'promotions' at persist time from its headers.
    // Existing rows default to 'primary'; the one-time backfill recategorizes
    // them from sender/subject (raw headers weren't retained for old mail).
    id: 4,
    sql: `
      ALTER TABLE messages ADD COLUMN category TEXT NOT NULL DEFAULT 'primary';
      CREATE INDEX idx_messages_category ON messages(category);
    `,
  },
  {
    // Local calendar: calendars (colour-coded, toggleable) holding events,
    // tasks and appointments. Times are epoch ms; all-day items span local
    // midnights with an exclusive end. Repeating items store the first
    // occurrence and are expanded per requested range (see db/calendar.ts).
    id: 5,
    sql: `
      CREATE TABLE calendars (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        name TEXT NOT NULL,
        color TEXT NOT NULL DEFAULT '#3b82f6',
        is_default INTEGER NOT NULL DEFAULT 0,
        visible INTEGER NOT NULL DEFAULT 1,
        section TEXT NOT NULL DEFAULT 'mine',
        created_at INTEGER NOT NULL
      );

      CREATE TABLE calendar_items (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        calendar_id INTEGER NOT NULL REFERENCES calendars(id) ON DELETE CASCADE,
        kind TEXT NOT NULL DEFAULT 'event',
        title TEXT NOT NULL,
        description TEXT NOT NULL DEFAULT '',
        location TEXT NOT NULL DEFAULT '',
        attendees TEXT NOT NULL DEFAULT '',
        start_at INTEGER NOT NULL,
        end_at INTEGER NOT NULL,
        all_day INTEGER NOT NULL DEFAULT 0,
        completed INTEGER NOT NULL DEFAULT 0,
        recurrence TEXT NOT NULL DEFAULT 'none',
        color TEXT,
        created_at INTEGER NOT NULL,
        updated_at INTEGER NOT NULL
      );

      CREATE INDEX idx_calendar_items_range ON calendar_items(start_at, end_at);
      CREATE INDEX idx_calendar_items_calendar ON calendar_items(calendar_id);

      INSERT INTO calendars (name, color, is_default, section, created_at) VALUES
        ('Email Calendar', '#1e88e5', 1, 'mine', CAST(strftime('%s','now') AS INTEGER) * 1000),
        ('Team Events',    '#f57c00', 0, 'mine', CAST(strftime('%s','now') AS INTEGER) * 1000),
        ('Birthdays',      '#d81b60', 0, 'mine', CAST(strftime('%s','now') AS INTEGER) * 1000);
    `,
  },
  {
    // OAuth accounts remember which OAuth client issued their refresh token
    // (a refresh token only works with the client that minted it). For
    // Google this is the user's own Cloud project; for Microsoft the app's
    // built-in public client. needs_reauth flags grants the provider
    // rejected so the UI can offer a one-click "Reconnect".
    id: 6,
    sql: `
      ALTER TABLE accounts ADD COLUMN oauth_client_id TEXT;
      ALTER TABLE accounts ADD COLUMN encrypted_oauth_client_secret BLOB;
      ALTER TABLE accounts ADD COLUMN needs_reauth INTEGER NOT NULL DEFAULT 0;
    `,
  },
  {
    // Re-score every stored message with the current categorizer, which
    // reads the stored sender, subject and body (raw headers aren't kept).
    // Earlier versions missed most marketing mail (retailers sending from
    // addresses like rei_email@email.rei.com) while filing security alerts
    // and LinkedIn messages as Promotions. Read in pages by id: a
    // better-sqlite3 connection can't run the UPDATE while a SELECT
    // iterator is still open.
    id: 8,
    run: (db) => {
      const page = db.prepare(
        "SELECT id, from_json, subject, body_html, body_text, category FROM messages WHERE id > ? ORDER BY id LIMIT 500",
      );
      const setCategory = db.prepare("UPDATE messages SET category = ? WHERE id = ?");
      let lastId = 0;
      for (;;) {
        const rows = page.all(lastId) as {
          id: number;
          from_json: string;
          subject: string | null;
          body_html: string | null;
          body_text: string | null;
          category: string;
        }[];
        if (rows.length === 0) break;
        for (const r of rows) {
          let from: AddressDto[] = [];
          try {
            const v = JSON.parse(r.from_json);
            if (Array.isArray(v)) from = v;
          } catch { /* treat as no sender */ }
          const category = categorize({
            from,
            subject: r.subject ?? "",
            html: r.body_html,
            text: r.body_text,
            headers: null,
          });
          if (category !== r.category) setCategory.run(category, r.id);
        }
        lastId = rows[rows.length - 1].id;
      }
    },
  },
];

export function applyMigrations(db: Db) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS schema_migrations (
      id INTEGER PRIMARY KEY,
      applied_at INTEGER NOT NULL
    );
  `);
  const applied = new Set(
    db.prepare("SELECT id FROM schema_migrations").all().map((r: any) => r.id),
  );
  const insert = db.prepare(
    "INSERT INTO schema_migrations (id, applied_at) VALUES (?, ?)",
  );
  for (const m of migrations) {
    if (applied.has(m.id)) continue;
    db.transaction(() => {
      if (m.sql) db.exec(m.sql);
      m.run?.(db);
      insert.run(m.id, Date.now());
    })();
  }
}
