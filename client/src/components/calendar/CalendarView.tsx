import { useEffect, useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { addDays, format } from "date-fns";
import { ChevronLeft, ChevronRight, PanelLeftOpen, Search, X } from "lucide-react";
import clsx from "clsx";
import { api } from "../../lib/api";
import { useAppStore } from "../../lib/store";
import {
  CAL_VIEWS,
  formatTimeRange,
  itemColor,
  rangeFor,
  rangeLabel,
  useCalendarItems,
  useCalendars,
  useCalendarStore,
  type CalView,
} from "../../lib/calendar";
import { TimeGrid } from "./TimeGrid";
import { MonthView } from "./MonthView";
import { YearView } from "./YearView";
import { ItemEditor } from "./ItemEditor";

const VIEW_LABEL: Record<CalView, string> = { day: "Day", week: "Week", month: "Month", year: "Year" };

/** Main calendar pane: toolbar + the active view (+ search results). */
export function CalendarView() {
  const view = useCalendarStore((s) => s.view);
  const cursor = useCalendarStore((s) => s.cursor);
  const search = useCalendarStore((s) => s.search);
  const { from, to } = useMemo(() => rangeFor(view, cursor), [view, cursor]);
  const { items, calendars } = useCalendarItems(from, to);
  const days = useMemo(() => {
    if (view === "day") return [from];
    if (view === "week") return Array.from({ length: 7 }, (_, i) => addDays(from, i));
    return [];
  }, [view, from]);

  return (
    <div className="flex min-h-0 min-w-0 flex-1 flex-col bg-bg">
      <Toolbar />
      {search.trim().length >= 2 ? (
        <SearchResults q={search.trim()} />
      ) : view === "month" ? (
        <MonthView from={from} to={to} cursor={cursor} items={items} calendars={calendars} />
      ) : view === "year" ? (
        <YearView cursor={cursor} items={items} />
      ) : (
        <TimeGrid days={days} items={items} calendars={calendars} />
      )}
      <ItemEditor />
    </div>
  );
}

function Toolbar() {
  const { view, cursor, search, setView, goToday, step, setSearch } = useCalendarStore();
  const sidebarOpen = useAppStore((s) => s.sidebarOpen);
  const toggleSidebar = useAppStore((s) => s.toggleSidebar);
  return (
    <div className="flex h-14 shrink-0 items-center gap-2 border-b border-border px-4">
      {!sidebarOpen ? (
        <button
          onClick={toggleSidebar}
          title="Show sidebar"
          className="rounded-lg p-1.5 text-fg-muted hover:bg-bg-hover hover:text-fg"
        >
          <PanelLeftOpen className="h-4 w-4" />
        </button>
      ) : null}
      <button
        onClick={goToday}
        title="Today (t)"
        className="rounded-lg border border-border bg-bg-subtle px-3 py-1.5 text-sm font-medium text-fg hover:bg-bg-hover"
      >
        Today
      </button>
      <div className="flex">
        <button onClick={() => step(-1)} title="Previous (k)" className="rounded-full p-1.5 text-fg-muted hover:bg-bg-hover hover:text-fg">
          <ChevronLeft className="h-4 w-4" />
        </button>
        <button onClick={() => step(1)} title="Next (j)" className="rounded-full p-1.5 text-fg-muted hover:bg-bg-hover hover:text-fg">
          <ChevronRight className="h-4 w-4" />
        </button>
      </div>
      <h1 className="min-w-0 truncate text-lg font-medium text-fg">{rangeLabel(view, cursor)}</h1>

      <div className="ml-auto flex items-center gap-2">
        <div className="hidden items-center gap-2 rounded-xl bg-bg-subtle px-3 py-1.5 ring-1 ring-transparent focus-within:ring-accent md:flex">
          <Search className="h-4 w-4 text-fg-muted" />
          <input
            id="search-input"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            onKeyDown={(e) => e.key === "Escape" && setSearch("")}
            placeholder="Search events"
            className="w-44 bg-transparent text-sm outline-none placeholder:text-fg-subtle"
          />
          {search ? (
            <button onClick={() => setSearch("")} className="text-fg-muted hover:text-fg">
              <X className="h-4 w-4" />
            </button>
          ) : null}
        </div>
        <div className="flex rounded-lg bg-bg-subtle p-0.5 ring-1 ring-border">
          {CAL_VIEWS.map((v) => (
            <button
              key={v}
              onClick={() => {
                setView(v);
                setSearch("");
              }}
              title={`${VIEW_LABEL[v]} (${v[0]})`}
              className={clsx(
                "rounded-md px-3 py-1 text-sm transition",
                view === v ? "bg-accent/20 font-medium text-accent" : "text-fg-muted hover:text-fg",
              )}
            >
              {VIEW_LABEL[v]}
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}

function SearchResults({ q }: { q: string }) {
  const [debounced, setDebounced] = useState(q);
  useEffect(() => {
    const t = setTimeout(() => setDebounced(q), 200);
    return () => clearTimeout(t);
  }, [q]);
  const results = useQuery({
    queryKey: ["calendar-search", debounced],
    queryFn: () => api.searchCalendar(debounced),
  });
  const calendars = useCalendars();
  const { openEdit, focusDay, setSearch } = useCalendarStore();

  return (
    <div className="min-h-0 flex-1 overflow-y-auto px-4 py-3">
      <div className="mb-2 text-xs font-semibold uppercase tracking-wider text-fg-subtle">
        Results for “{debounced}”
      </div>
      {results.data && results.data.length === 0 ? (
        <p className="py-8 text-center text-sm text-fg-muted">No events, tasks or appointments match.</p>
      ) : null}
      <ul className="divide-y divide-border/60">
        {results.data?.map((i) => (
          <li key={i.instanceKey}>
            <button
              type="button"
              onClick={() => {
                setSearch("");
                focusDay(new Date(i.start), "day");
                openEdit(i);
              }}
              className="flex w-full items-center gap-4 rounded-lg px-2 py-2 text-left hover:bg-bg-hover"
            >
              <span className="w-36 shrink-0 whitespace-nowrap text-sm text-fg-muted">{format(new Date(i.start), "EEE, MMM d yyyy")}</span>
              <span className="w-36 shrink-0 text-xs text-fg-subtle">{formatTimeRange(i)}</span>
              <span className="h-2.5 w-2.5 shrink-0 rounded-full" style={{ backgroundColor: itemColor(i, calendars.data ?? []) }} />
              <span className={clsx("truncate text-sm text-fg", i.completed && "line-through opacity-60")}>{i.title}</span>
              <span className="ml-auto shrink-0 text-xs capitalize text-fg-subtle">{i.kind}</span>
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}
