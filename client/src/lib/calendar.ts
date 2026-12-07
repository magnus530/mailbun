import { create } from "zustand";
import { useMemo } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  addDays,
  addMonths,
  addWeeks,
  addYears,
  endOfMonth,
  endOfWeek,
  format,
  isSameMonth,
  isSameYear,
  startOfDay,
  startOfMonth,
  startOfWeek,
  startOfYear,
} from "date-fns";
import type { CalendarDto, CalendarItemDto, CalendarItemInput, CalendarItemKind } from "@mailclient/shared";
import { api } from "./api";

export type CalView = "day" | "week" | "month" | "year";
export const CAL_VIEWS: CalView[] = ["day", "week", "month", "year"];

/** Weeks start on Monday throughout the calendar (matches the week view). */
export const WEEK_OPTS = { weekStartsOn: 1 as const };

/** Colours offered for calendars and per-item overrides. */
export const CAL_COLORS = [
  "#1e88e5", "#8e24aa", "#d81b60", "#e53935", "#f57c00",
  "#f6bf26", "#33b679", "#0b8043", "#039be5", "#616161",
];

/** What the editor opens with when creating something new. */
export interface ItemDraft {
  kind: CalendarItemKind;
  start: Date;
  end: Date;
  allDay: boolean;
}

type EditorState =
  | null
  | { mode: "new"; draft: ItemDraft }
  | { mode: "edit"; item: CalendarItemDto };

const VIEW_KEY = "mailbun.calendarView";

function readSavedView(): CalView {
  try {
    const v = window.localStorage.getItem(VIEW_KEY);
    return (CAL_VIEWS as string[]).includes(v ?? "") ? (v as CalView) : "week";
  } catch {
    return "week";
  }
}

interface CalendarState {
  view: CalView;
  cursor: Date;
  editor: EditorState;
  search: string;
  setView: (v: CalView) => void;
  setCursor: (d: Date) => void;
  goToday: () => void;
  step: (dir: 1 | -1) => void;
  /** Jump to a specific day in the given view (e.g. a click in year view). */
  focusDay: (d: Date, view?: CalView) => void;
  openNew: (draft?: Partial<ItemDraft>) => void;
  openEdit: (item: CalendarItemDto) => void;
  closeEditor: () => void;
  setSearch: (q: string) => void;
}

/** Next half hour from now, for "Create" without a clicked slot. */
function nextSlot(): Date {
  const d = new Date();
  d.setSeconds(0, 0);
  d.setMinutes(d.getMinutes() < 30 ? 30 : 60);
  return d;
}

export const useCalendarStore = create<CalendarState>((set, get) => ({
  view: readSavedView(),
  cursor: startOfDay(new Date()),
  editor: null,
  search: "",
  setView: (view) => {
    try {
      window.localStorage.setItem(VIEW_KEY, view);
    } catch {
      /* private mode etc. — view just won't persist */
    }
    set({ view });
  },
  setCursor: (d) => set({ cursor: startOfDay(d) }),
  goToday: () => set({ cursor: startOfDay(new Date()) }),
  step: (dir) => {
    const { view, cursor } = get();
    const next =
      view === "day" ? addDays(cursor, dir)
      : view === "week" ? addWeeks(cursor, dir)
      : view === "month" ? addMonths(cursor, dir)
      : addYears(cursor, dir);
    set({ cursor: next });
  },
  focusDay: (d, view) => {
    if (view) get().setView(view);
    set({ cursor: startOfDay(d) });
  },
  openNew: (draft = {}) => {
    const kind = draft.kind ?? "event";
    const allDay = draft.allDay ?? false;
    let start = draft.start ?? nextSlot();
    if (!draft.start && get().cursor.getTime() !== startOfDay(new Date()).getTime()) {
      // Creating while looking at another day: default to 9am that day.
      start = new Date(get().cursor);
      start.setHours(9, 0, 0, 0);
    }
    const end =
      draft.end ??
      (allDay ? addDays(startOfDay(start), 1) : kind === "task" ? start : new Date(start.getTime() + 3_600_000));
    set({ editor: { mode: "new", draft: { kind, start: allDay ? startOfDay(start) : start, end, allDay } } });
  },
  openEdit: (item) => set({ editor: { mode: "edit", item } }),
  closeEditor: () => set({ editor: null }),
  setSearch: (search) => set({ search }),
}));

/** The [from, to) window a view displays — also what we fetch. */
export function rangeFor(view: CalView, cursor: Date): { from: Date; to: Date } {
  switch (view) {
    case "day":
      return { from: startOfDay(cursor), to: addDays(startOfDay(cursor), 1) };
    case "week": {
      const from = startOfWeek(cursor, WEEK_OPTS);
      return { from, to: addDays(from, 7) };
    }
    case "month": {
      const from = startOfWeek(startOfMonth(cursor), WEEK_OPTS);
      const to = addDays(endOfWeek(endOfMonth(cursor), WEEK_OPTS), 1);
      return { from: startOfDay(from), to: startOfDay(to) };
    }
    case "year": {
      const from = startOfYear(cursor);
      return { from, to: addYears(from, 1) };
    }
  }
}

/** Toolbar heading, e.g. "November 18 – 24, 2024". */
export function rangeLabel(view: CalView, cursor: Date): string {
  if (view === "day") return format(cursor, "EEEE, MMMM d, yyyy");
  if (view === "month") return format(cursor, "MMMM yyyy");
  if (view === "year") return format(cursor, "yyyy");
  const from = startOfWeek(cursor, WEEK_OPTS);
  const to = addDays(from, 6);
  if (isSameMonth(from, to)) return `${format(from, "MMMM d")} – ${format(to, "d, yyyy")}`;
  if (isSameYear(from, to)) return `${format(from, "MMMM d")} – ${format(to, "MMMM d, yyyy")}`;
  return `${format(from, "MMM d, yyyy")} – ${format(to, "MMM d, yyyy")}`;
}

/** "9:30 AM", or "9 AM" on the hour. */
export function formatTime(d: Date): string {
  return format(d, d.getMinutes() === 0 ? "h a" : "h:mm a");
}

export function formatTimeRange(item: CalendarItemDto): string {
  if (item.allDay) return "All day";
  const s = new Date(item.start);
  const e = new Date(item.end);
  if (item.kind === "task" || s.getTime() === e.getTime()) return `Due ${formatTime(s)}`;
  return `${format(s, "h:mm a")} – ${format(e, "h:mm a")}`;
}

// --- Data hooks -------------------------------------------------------------

export function useCalendars() {
  return useQuery({ queryKey: ["calendars"], queryFn: api.calendars });
}

/** Occurrences in [from, to) restricted to calendars that are toggled on. */
export function useCalendarItems(from: Date, to: Date) {
  const calendars = useCalendars();
  const items = useQuery({
    queryKey: ["calendar-items", from.toISOString(), to.toISOString()],
    queryFn: () => api.calendarItems(from, to),
    placeholderData: (prev) => prev,
  });
  const visible = useMemo(() => {
    const on = new Set((calendars.data ?? []).filter((c) => c.visible).map((c) => c.id));
    return (items.data ?? []).filter((i) => on.has(i.calendarId));
  }, [items.data, calendars.data]);
  return { items: visible, isLoading: items.isLoading, calendars: calendars.data ?? [] };
}

export function useItemMutations() {
  const qc = useQueryClient();
  const refresh = () => {
    qc.invalidateQueries({ queryKey: ["calendar-items"] });
    qc.invalidateQueries({ queryKey: ["calendar-search"] });
  };
  return {
    create: useMutation({ mutationFn: (i: CalendarItemInput) => api.createCalendarItem(i), onSuccess: refresh }),
    update: useMutation({
      mutationFn: ({ id, patch }: { id: number; patch: Partial<CalendarItemInput> }) =>
        api.updateCalendarItem(id, patch),
      onSuccess: refresh,
    }),
    remove: useMutation({ mutationFn: (id: number) => api.deleteCalendarItem(id), onSuccess: refresh }),
  };
}

export function itemColor(item: CalendarItemDto, calendars: CalendarDto[]): string {
  return item.color ?? calendars.find((c) => c.id === item.calendarId)?.color ?? "#1e88e5";
}

/** Timed items in the hour grid; all-day and ≥24h items go in the top strip. */
export function isAllDayLike(item: CalendarItemDto): boolean {
  if (item.allDay) return true;
  return new Date(item.end).getTime() - new Date(item.start).getTime() >= 86_400_000;
}

// --- Layout -----------------------------------------------------------------

export interface PlacedItem {
  item: CalendarItemDto;
  /** Minutes from the day's midnight, clipped to the day. */
  top: number;
  bottom: number;
  col: number;
  cols: number;
}

/** Minimum visual height (minutes) so short items and tasks stay legible. */
const MIN_MINUTES = 30;

/**
 * Side-by-side layout for one day's timed items: overlapping items form a
 * cluster, each gets the first free column, and every item in the cluster
 * shares the cluster's column count.
 */
export function layoutDay(items: CalendarItemDto[], day: Date): PlacedItem[] {
  const dayStart = startOfDay(day).getTime();
  const dayEnd = addDays(startOfDay(day), 1).getTime();
  const spans = items
    .map((item) => {
      const s = Math.max(new Date(item.start).getTime(), dayStart);
      const e = Math.min(new Date(item.end).getTime(), dayEnd);
      const top = (s - dayStart) / 60_000;
      const bottom = Math.min(1440, Math.max((e - dayStart) / 60_000, top + MIN_MINUTES));
      return { item, top, bottom: bottom <= top ? Math.min(1440, top + MIN_MINUTES) : bottom };
    })
    .sort((a, b) => a.top - b.top || b.bottom - a.bottom);

  const out: PlacedItem[] = [];
  let cluster: PlacedItem[] = [];
  let colEnds: number[] = [];
  let clusterEnd = -1;
  const flush = () => {
    for (const p of cluster) p.cols = colEnds.length;
    out.push(...cluster);
    cluster = [];
    colEnds = [];
  };
  for (const s of spans) {
    if (s.top >= clusterEnd) flush();
    let col = colEnds.findIndex((end) => end <= s.top);
    if (col === -1) {
      col = colEnds.length;
      colEnds.push(s.bottom);
    } else {
      colEnds[col] = s.bottom;
    }
    cluster.push({ ...s, col, cols: 0 });
    clusterEnd = Math.max(clusterEnd, s.bottom);
  }
  flush();
  return out;
}

/** Items overlapping a given calendar day (any part of it). */
export function itemsOnDay(items: CalendarItemDto[], day: Date): CalendarItemDto[] {
  const s = startOfDay(day).getTime();
  const e = addDays(startOfDay(day), 1).getTime();
  return items.filter((i) => {
    const is = new Date(i.start).getTime();
    const ie = Math.max(new Date(i.end).getTime(), is + 1);
    return is < e && ie > s;
  });
}
