import type { ContactDto } from "@mailclient/shared";
import { db } from "./index.js";

// "Address book" derived from mail the user has sent: every To/Cc/Bcc
// recipient of a message whose From is one of the user's own accounts.
// Computed from the messages table rather than stored separately so it
// stays correct across deletes, re-syncs and mail sent from other clients
// (those land in the Sent folder and are synced like anything else).
//
// The user's other accounts are deliberately kept: mailing yourself between
// accounts is common, and the client hides only the current From address.
//
// Each logical message is counted once even if it exists in several
// folders (e.g. Gmail's Sent Mail + All Mail) by grouping on Message-ID.
const recipientsStmt = db.prepare(`
  WITH own AS (
    SELECT lower(email) AS email FROM accounts
  ),
  sent AS (
    SELECT m.id, COALESCE(m.message_id, 'local:' || m.id) AS mid, m.date,
           m.to_json, m.cc_json, m.bcc_json
    FROM messages m
    WHERE EXISTS (
      SELECT 1 FROM json_each(m.from_json) f
      WHERE lower(json_extract(f.value, '$.address')) IN (SELECT email FROM own)
    )
  ),
  rcpt AS (
    SELECT s.mid, s.date, r.value AS v FROM sent s, json_each(s.to_json) r
    UNION ALL
    SELECT s.mid, s.date, r.value FROM sent s, json_each(s.cc_json) r
    UNION ALL
    SELECT s.mid, s.date, r.value FROM sent s, json_each(s.bcc_json) r
  )
  SELECT lower(trim(json_extract(v, '$.address'))) AS address,
         json_extract(v, '$.name') AS name,
         mid,
         date
  FROM rcpt
  WHERE json_extract(v, '$.address') LIKE '%@%'
  ORDER BY date DESC
`);

const MAX_CONTACTS = 2000;
const DAY_MS = 86_400_000;

export const contactsRepo = {
  list(): ContactDto[] {
    const rows = recipientsStmt.all() as {
      address: string;
      name: string | null;
      mid: string;
      date: number;
    }[];

    const byAddr = new Map<string, { name: string | null; mids: Set<string>; last: number }>();
    for (const r of rows) {
      let c = byAddr.get(r.address);
      if (!c) {
        // Rows are newest-first, so the first name seen is the most recent.
        c = { name: null, mids: new Set(), last: r.date };
        byAddr.set(r.address, c);
      }
      if (!c.name && r.name && r.name.trim() && r.name.trim().toLowerCase() !== r.address) {
        c.name = r.name.trim();
      }
      c.mids.add(r.mid);
    }

    const now = Date.now();
    const out: (ContactDto & { score: number })[] = [];
    for (const [address, c] of byAddr) {
      const count = c.mids.size;
      // Frequency with a recency boost: someone emailed this week outranks
      // someone emailed a handful of times years ago.
      const ageDays = Math.max(0, (now - c.last) / DAY_MS);
      const score = Math.log2(1 + count) + 3 / (1 + ageDays / 30);
      out.push({ address, name: c.name, sentCount: count, lastSentAt: new Date(c.last).toISOString(), score });
    }
    out.sort((a, b) => b.score - a.score);
    return out.slice(0, MAX_CONTACTS).map(({ score: _s, ...rest }) => rest);
  },
};
