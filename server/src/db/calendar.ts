import type {
  CalendarDto,
  CalendarItemDto,
  CalendarItemInput,
  CalendarItemKind,
  CalendarSection,
  Recurrence,
} from "@mailclient/shared";
import { db } from "./index.js";

const KINDS: CalendarItemKind[] = ["event", "task", "appointment"];
const RECURRENCES: Recurrence[] = ["none", "daily", "weekly", "monthly", "yearly"];
// Safety valve for expansion: a daily item viewed over a year is 366.
const MAX_OCCURRENCES_PER_ITEM = 1000;

interface CalendarRow {
  id: number;
  name: string;
  color: string;
  is_default: number;
  visible: number;
  section: string;
}

interface ItemRow {
  id: number;
  calendar_id: number;
  kind: string;
  title: string;
  description: string;
  location: string;
  attendees: string;
  start_at: number;
  end_at: number;
  all_day: number;
  completed: number;
  recurrence: string;
  color: string | null;
}

export class CalendarValidationError extends Error {}

function calRowToDto(r: CalendarRow): CalendarDto {
  return {
    id: r.id,
    name: r.name,
    color: r.color,
    isDefault: !!r.is_default,
    visible: !!r.visible,
    section: r.section === "other" ? "other" : "mine",
  };
}

function occurrence(r: ItemRow, start: number, end: number): CalendarItemDto {
  return {
    id: r.id,
    instanceKey: `${r.id}:${start}`,
    calendarId: r.calendar_id,
    kind: (KINDS as string[]).includes(r.kind) ? (r.kind as CalendarItemKind) : "event",
    title: r.title,
    description: r.description,
    location: r.location,
    attendees: r.attendees,
    start: new Date(start).toISOString(),
    end: new Date(end).toISOString(),
    seriesStart: new Date(r.start_at).toISOString(),
    seriesEnd: new Date(r.end_at).toISOString(),
    allDay: !!r.all_day,
    completed: !!r.completed,
    recurrence: (RECURRENCES as string[]).includes(r.recurrence) ? (r.recurrence as Recurrence) : "none",
    color: r.color,
  };
}

/**
 * Start of occurrence `n` of a series beginning at `base`, in local time so
 * "every day at 9" stays at 9 across DST changes. Month/year steps clamp to
 * the last day of the month (Jan 31 → Feb 28/29; Feb 29 → Feb 28).
 */
function nthStart(base: Date, rec: Recurrence, n: number): number {
  const d = new Date(base.getTime());
  switch (rec) {
    case "daily":
      d.setDate(d.getDate() + n);
      return d.getTime();
    case "weekly":
      d.setDate(d.getDate() + 7 * n);
      return d.getTime();
    case "monthly":
    case "yearly": {
      const months = rec === "monthly" ? n : 12 * n;
      const day = base.getDate();
      d.setDate(1);
      d.setMonth(d.getMonth() + months);
      const lastDay = new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate();
      d.setDate(Math.min(day, lastDay));
      return d.getTime();
    }
    default:
      return base.getTime();
  }
}

/** Rough period length in ms, used only to skip ahead to near `from`. */
const APPROX_PERIOD: Record<Exclude<Recurrence, "none">, number> = {
  daily: 86_400_000,
  weekly: 7 * 86_400_000,
  monthly: 28 * 86_400_000,
  yearly: 365 * 86_400_000,
};

function expand(r: ItemRow, from: number, to: number): CalendarItemDto[] {
  const duration = r.end_at - r.start_at;
  const rec = (RECURRENCES as string[]).includes(r.recurrence) ? (r.recurrence as Recurrence) : "none";
  if (rec === "none") {
    return r.start_at < to && overlapsEnd(r.start_at, r.end_at) > from ? [occurrence(r, r.start_at, r.end_at)] : [];
  }
  const base = new Date(r.start_at);
  // Jump close to the window, then back off a couple of periods so the
  // approximate period (months vary, DST shifts) can't skip a hit.
  let n = Math.max(0, Math.floor((from - r.end_at) / APPROX_PERIOD[rec]) - 2);
  const out: CalendarItemDto[] = [];
  for (let guard = 0; guard < MAX_OCCURRENCES_PER_ITEM + 3; guard++, n++) {
    const s = nthStart(base, rec, n);
    if (s >= to) break;
    const e = s + duration;
    if (overlapsEnd(s, e) > from) out.push(occurrence(r, s, e));
    if (out.length >= MAX_OCCURRENCES_PER_ITEM) break;
  }
  return out;
}

// Zero-length items (e.g. a task due at 09:00) still "occur" at their start.
function overlapsEnd(start: number, end: number): number {
  return end > start ? end : start + 1;
}

function parseTime(v: unknown, field: string): number {
  const t = typeof v === "string" || typeof v === "number" ? new Date(v).getTime() : NaN;
  if (!Number.isFinite(t)) throw new CalendarValidationError(`${field} must be a valid date`);
  return t;
}

function normalizeColor(c: unknown): string | null {
  if (c == null || c === "") return null;
  if (typeof c !== "string" || !/^#[0-9a-fA-F]{6}$/.test(c)) {
    throw new CalendarValidationError("color must be a #rrggbb hex value");
  }
  return c.toLowerCase();
}

export const calendarRepo = {
  // --- Calendars ----------------------------------------------------------
  listCalendars(): CalendarDto[] {
    const rows = db
      .prepare("SELECT * FROM calendars ORDER BY section = 'other', is_default DESC, id")
      .all() as CalendarRow[];
    return rows.map(calRowToDto);
  },

  getCalendar(id: number): CalendarDto | null {
    const r = db.prepare("SELECT * FROM calendars WHERE id = ?").get(id) as CalendarRow | undefined;
    return r ? calRowToDto(r) : null;
  },

  createCalendar(input: { name?: string; color?: string; section?: CalendarSection }): CalendarDto {
    const name = (input.name ?? "").trim();
    if (!name) throw new CalendarValidationError("name required");
    const color = normalizeColor(input.color) ?? "#3b82f6";
    const section: CalendarSection = input.section === "other" ? "other" : "mine";
    const res = db
      .prepare("INSERT INTO calendars (name, color, section, created_at) VALUES (?, ?, ?, ?)")
      .run(name, color, section, Date.now());
    return this.getCalendar(Number(res.lastInsertRowid))!;
  },

  updateCalendar(
    id: number,
    patch: { name?: string; color?: string; visible?: boolean; isDefault?: boolean },
  ): CalendarDto | null {
    const cur = this.getCalendar(id);
    if (!cur) return null;
    const name = patch.name !== undefined ? patch.name.trim() : cur.name;
    if (!name) throw new CalendarValidationError("name required");
    const color = patch.color !== undefined ? normalizeColor(patch.color) ?? cur.color : cur.color;
    const visible = patch.visible ?? cur.visible;
    db.transaction(() => {
      if (patch.isDefault) db.prepare("UPDATE calendars SET is_default = 0").run();
      db.prepare("UPDATE calendars SET name = ?, color = ?, visible = ?, is_default = ? WHERE id = ?").run(
        name,
        color,
        visible ? 1 : 0,
        patch.isDefault || cur.isDefault ? 1 : 0,
        id,
      );
    })();
    return this.getCalendar(id);
  },

  deleteCalendar(id: number): void {
    const cur = this.getCalendar(id);
    if (!cur) return;
    if (cur.isDefault) throw new CalendarValidationError("the default calendar can't be deleted");
    db.prepare("DELETE FROM calendars WHERE id = ?").run(id);
  },

  // --- Items --------------------------------------------------------------
  /** All occurrences overlapping [from, to), repeating items expanded. */
  listItems(from: number, to: number): CalendarItemDto[] {
    const rows = db
      .prepare(
        `SELECT * FROM calendar_items
         WHERE start_at < @to
           AND (recurrence <> 'none' OR MAX(end_at, start_at + 1) > @from)`,
      )
      .all({ from, to }) as ItemRow[];
    const out = rows.flatMap((r) => expand(r, from, to));
    out.sort((a, b) => a.start.localeCompare(b.start) || a.id - b.id);
    return out;
  },

  /** Text search across title/description/location/attendees (series, not expanded). */
  search(q: string, limit = 50): CalendarItemDto[] {
    const like = `%${q.replace(/[\\%_]/g, (c) => `\\${c}`)}%`;
    const rows = db
      .prepare(
        `SELECT * FROM calendar_items
         WHERE title LIKE @like ESCAPE '\\' OR description LIKE @like ESCAPE '\\'
            OR location LIKE @like ESCAPE '\\' OR attendees LIKE @like ESCAPE '\\'
         ORDER BY ABS(start_at - @now) LIMIT @limit`,
      )
      .all({ like, now: Date.now(), limit }) as ItemRow[];
    return rows.map((r) => occurrence(r, r.start_at, r.end_at));
  },

  getItemRow(id: number): ItemRow | undefined {
    return db.prepare("SELECT * FROM calendar_items WHERE id = ?").get(id) as ItemRow | undefined;
  },

  createItem(input: CalendarItemInput): CalendarItemDto {
    const v = validate(input);
    const now = Date.now();
    const res = db
      .prepare(
        `INSERT INTO calendar_items
           (calendar_id, kind, title, description, location, attendees, start_at, end_at,
            all_day, completed, recurrence, color, created_at, updated_at)
         VALUES (@calendar_id, @kind, @title, @description, @location, @attendees, @start_at, @end_at,
            @all_day, @completed, @recurrence, @color, @now, @now)`,
      )
      .run({ ...v, now });
    const row = this.getItemRow(Number(res.lastInsertRowid))!;
    return occurrence(row, row.start_at, row.end_at);
  },

  updateItem(id: number, patch: Partial<CalendarItemInput>): CalendarItemDto | null {
    const cur = this.getItemRow(id);
    if (!cur) return null;
    const merged: CalendarItemInput = {
      calendarId: patch.calendarId ?? cur.calendar_id,
      kind: patch.kind ?? (cur.kind as CalendarItemKind),
      title: patch.title ?? cur.title,
      description: patch.description ?? cur.description,
      location: patch.location ?? cur.location,
      attendees: patch.attendees ?? cur.attendees,
      start: patch.start ?? new Date(cur.start_at).toISOString(),
      end: patch.end ?? new Date(cur.end_at).toISOString(),
      allDay: patch.allDay ?? !!cur.all_day,
      completed: patch.completed ?? !!cur.completed,
      recurrence: patch.recurrence ?? (cur.recurrence as Recurrence),
      color: patch.color !== undefined ? patch.color : cur.color,
    };
    const v = validate(merged);
    db.prepare(
      `UPDATE calendar_items SET
         calendar_id = @calendar_id, kind = @kind, title = @title, description = @description,
         location = @location, attendees = @attendees, start_at = @start_at, end_at = @end_at,
         all_day = @all_day, completed = @completed, recurrence = @recurrence, color = @color,
         updated_at = @now
       WHERE id = @id`,
    ).run({ ...v, now: Date.now(), id });
    const row = this.getItemRow(id)!;
    return occurrence(row, row.start_at, row.end_at);
  },

  deleteItem(id: number): void {
    db.prepare("DELETE FROM calendar_items WHERE id = ?").run(id);
  },
};

function validate(input: CalendarItemInput) {
  if (!input || typeof input !== "object") throw new CalendarValidationError("body required");
  const kind = input.kind ?? "event";
  if (!KINDS.includes(kind)) throw new CalendarValidationError(`kind must be one of ${KINDS.join(", ")}`);
  const calendarId = Number(input.calendarId);
  if (!calendarRepo.getCalendar(calendarId)) throw new CalendarValidationError("calendar not found");
  const start = parseTime(input.start, "start");
  const end = parseTime(input.end, "end");
  if (end < start) throw new CalendarValidationError("end must not be before start");
  const recurrence = input.recurrence ?? "none";
  if (!RECURRENCES.includes(recurrence)) {
    throw new CalendarValidationError(`recurrence must be one of ${RECURRENCES.join(", ")}`);
  }
  return {
    calendar_id: calendarId,
    kind,
    title: String(input.title ?? "").trim() || "(No title)",
    description: String(input.description ?? ""),
    location: String(input.location ?? "").trim(),
    attendees: String(input.attendees ?? "").trim(),
    start_at: start,
    end_at: end,
    all_day: input.allDay ? 1 : 0,
    completed: input.completed ? 1 : 0,
    // Completing a repeating task would tick off every occurrence at once.
    recurrence: kind === "task" ? "none" : recurrence,
    color: normalizeColor(input.color),
  };
}
