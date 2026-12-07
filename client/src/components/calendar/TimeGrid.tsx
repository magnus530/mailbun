import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { addDays, differenceInCalendarDays, format, getISOWeek, isSameDay, startOfDay } from "date-fns";
import clsx from "clsx";
import type { CalendarDto, CalendarItemDto } from "@mailclient/shared";
import {
  formatTime,
  isAllDayLike,
  itemColor,
  layoutDay,
  useCalendarStore,
} from "../../lib/calendar";
import { ItemChip, TimedBlock } from "./ItemBits";

const HOUR_PX = 48;
const DAY_PX = HOUR_PX * 24;
const SNAP_MIN = 15;
const GUTTER = "w-16";

interface Props {
  days: Date[];
  items: CalendarItemDto[];
  calendars: CalendarDto[];
}

/** Hour-grid view shared by Day (1 column) and Week (7 columns). */
export function TimeGrid({ days, items, calendars }: Props) {
  const openNew = useCalendarStore((s) => s.openNew);
  const openEdit = useCalendarStore((s) => s.openEdit);
  const focusDay = useCalendarStore((s) => s.focusDay);
  const view = useCalendarStore((s) => s.view);
  const scrollRef = useRef<HTMLDivElement>(null);
  const now = useNow();

  const allDay = useMemo(() => items.filter(isAllDayLike), [items]);
  const timed = useMemo(() => items.filter((i) => !isAllDayLike(i)), [items]);
  const perDay = useMemo(
    () => days.map((d) => layoutDay(timed.filter((i) => overlapsDay(i, d)), d)),
    [days, timed],
  );
  const lanes = useMemo(() => allDayLanes(allDay, days), [allDay, days]);
  const laneCount = lanes.reduce((m, l) => Math.max(m, l.lane + 1), 0);

  // Open scrolled to the working day (or just above "now" when it's visible).
  const firstDay = days[0]?.getTime();
  useLayoutEffect(() => {
    const el = scrollRef.current;
    if (!el) return;
    const showsToday = days.some((d) => isSameDay(d, new Date()));
    const n = new Date();
    const minutes = showsToday ? Math.max(0, n.getHours() * 60 + n.getMinutes() - 120) : 8 * 60;
    el.scrollTop = (minutes / 60) * HOUR_PX;
    // Only on navigation, not on every data refresh.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [firstDay, days.length]);

  // --- drag (or click) on empty grid to create -----------------------------
  const [drag, setDrag] = useState<{ day: number; a: number; b: number } | null>(null);
  const dragRef = useRef(drag);
  dragRef.current = drag;

  function minutesAt(col: HTMLElement, clientY: number): number {
    const rect = col.getBoundingClientRect();
    // rect is in zoomed pixels when the app zoom is active; scale back.
    const scale = rect.height / DAY_PX || 1;
    const m = ((clientY - rect.top) / scale / HOUR_PX) * 60;
    return Math.max(0, Math.min(1440, Math.floor(m / SNAP_MIN) * SNAP_MIN));
  }

  function onColumnDown(e: React.MouseEvent<HTMLDivElement>, dayIdx: number) {
    if (e.button !== 0) return;
    e.preventDefault();
    const col = e.currentTarget;
    const m = minutesAt(col, e.clientY);
    setDrag({ day: dayIdx, a: m, b: m });
    const move = (ev: MouseEvent) => {
      const cur = dragRef.current;
      if (cur) setDrag({ ...cur, b: minutesAt(col, ev.clientY) });
    };
    const up = () => {
      window.removeEventListener("mousemove", move);
      window.removeEventListener("mouseup", up);
      const cur = dragRef.current;
      setDrag(null);
      if (!cur) return;
      let lo = Math.min(cur.a, cur.b);
      let hi = Math.max(cur.a, cur.b);
      if (hi - lo < SNAP_MIN) {
        // Plain click: one-hour slot starting on the clicked half hour.
        lo = Math.floor(cur.a / 30) * 30;
        hi = Math.min(1440, lo + 60);
      } else {
        hi = Math.min(1440, hi + SNAP_MIN);
      }
      const base = startOfDay(days[cur.day]);
      openNew({
        start: new Date(base.getTime() + lo * 60_000),
        end: new Date(base.getTime() + hi * 60_000),
      });
    };
    window.addEventListener("mousemove", move);
    window.addEventListener("mouseup", up);
  }

  const cols = `repeat(${days.length}, minmax(0, 1fr))`;
  const nowMin = now.getHours() * 60 + now.getMinutes();
  const todayIdx = days.findIndex((d) => isSameDay(d, now));

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      {view === "week" && days.length > 0 ? (
        <div className="shrink-0 px-4 pt-3 text-sm font-medium text-fg">
          Week {getISOWeek(days[0])}{" "}
          <span className="text-fg-muted">
            ({format(days[0], "EEE d")} – {format(days[days.length - 1], "EEE d, MMM yyyy")})
          </span>
        </div>
      ) : null}

      {/* Day headers */}
      <div className="flex shrink-0 border-b border-border pr-[10px]">
        <div className={clsx(GUTTER, "shrink-0")} />
        <div className="grid flex-1" style={{ gridTemplateColumns: cols }}>
          {days.map((d) => {
            const isToday = isSameDay(d, now);
            return (
              <button
                key={d.toISOString()}
                type="button"
                onClick={() => focusDay(d, "day")}
                className="flex flex-col items-center gap-0.5 py-2 hover:bg-bg-hover/50"
                title={`Open ${format(d, "EEEE, MMMM d")}`}
              >
                <span className={clsx("text-xs font-medium", isToday ? "text-accent" : "text-fg-muted")}>
                  {format(d, "EEE")}
                </span>
                <span
                  className={clsx(
                    "flex h-10 w-10 items-center justify-center rounded-full text-2xl",
                    isToday ? "bg-accent font-semibold text-white" : "text-fg",
                  )}
                >
                  {format(d, "d")}
                </span>
              </button>
            );
          })}
        </div>
      </div>

      {/* All-day strip */}
      <div className="flex shrink-0 border-b border-border pr-[10px]">
        <div className={clsx(GUTTER, "flex shrink-0 items-start justify-end pr-2 pt-1 text-[10px] text-fg-subtle")}>
          all-day
        </div>
        <div
          className="relative flex-1"
          style={{ height: Math.max(1, laneCount) * 22 + 6 }}
        >
          <div className="absolute inset-0 grid" style={{ gridTemplateColumns: cols }}>
            {days.map((d) => (
              <div
                key={d.toISOString()}
                className="cursor-pointer border-l border-border/60 hover:bg-bg-hover/40"
                onClick={() => openNew({ start: d, allDay: true })}
                title="Add an all-day item"
              />
            ))}
          </div>
          {lanes.map(({ item, from, to, lane }) => (
            <div
              key={item.instanceKey}
              className="absolute px-0.5"
              style={{
                top: 3 + lane * 22,
                left: `${(from / days.length) * 100}%`,
                width: `${((to - from + 1) / days.length) * 100}%`,
              }}
            >
              <ItemChip item={item} color={itemColor(item, calendars)} filled onOpen={() => openEdit(item)} />
            </div>
          ))}
        </div>
      </div>

      {/* Hour grid */}
      <div ref={scrollRef} className="min-h-0 flex-1 overflow-y-scroll">
        <div className="relative flex" style={{ height: DAY_PX }}>
          <div className={clsx(GUTTER, "relative shrink-0")}>
            {Array.from({ length: 23 }, (_, i) => i + 1).map((h) => (
              <span
                key={h}
                className="absolute right-2 -translate-y-1/2 text-[10px] text-fg-subtle"
                style={{ top: h * HOUR_PX }}
              >
                {formatTime(new Date(2000, 0, 1, h))}
              </span>
            ))}
            {todayIdx >= 0 ? (
              <span
                className="absolute right-1 z-10 -translate-y-1/2 rounded bg-rose-500 px-1 py-px text-[10px] font-semibold text-white"
                style={{ top: (nowMin / 60) * HOUR_PX }}
              >
                {format(now, "h:mm a")}
              </span>
            ) : null}
          </div>

          <div className="relative grid flex-1" style={{ gridTemplateColumns: cols }}>
            {/* hour lines */}
            <div className="pointer-events-none absolute inset-0">
              {Array.from({ length: 24 }, (_, h) => (
                <div key={h} className="border-t border-border/60" style={{ height: HOUR_PX }} />
              ))}
            </div>

            {days.map((d, di) => (
              <div
                key={d.toISOString()}
                className="relative cursor-cell border-l border-border/60"
                onMouseDown={(e) => onColumnDown(e, di)}
              >
                {perDay[di].map((p) => {
                  const height = ((p.bottom - p.top) / 60) * HOUR_PX;
                  return (
                    <div
                      key={p.item.instanceKey}
                      className="absolute z-[1] pb-px pr-1"
                      style={{
                        top: (p.top / 60) * HOUR_PX,
                        height,
                        left: `${(p.col / p.cols) * 100}%`,
                        width: `${100 / p.cols}%`,
                      }}
                    >
                      <TimedBlock
                        item={p.item}
                        color={itemColor(p.item, calendars)}
                        heightPx={height}
                        onOpen={() => openEdit(p.item)}
                      />
                    </div>
                  );
                })}

                {drag && drag.day === di ? (
                  <div
                    className="pointer-events-none absolute left-0 right-1 z-[2] rounded-md border border-accent bg-accent/30 px-1.5 py-0.5 text-[11px] font-medium text-fg"
                    style={{
                      top: (Math.min(drag.a, drag.b) / 60) * HOUR_PX,
                      height: Math.max(SNAP_MIN, Math.abs(drag.b - drag.a) + SNAP_MIN) / 60 * HOUR_PX,
                    }}
                  >
                    {fmtMin(Math.min(drag.a, drag.b))} – {fmtMin(Math.min(1440, Math.max(drag.a, drag.b) + SNAP_MIN))}
                  </div>
                ) : null}

                {di === todayIdx ? (
                  <div
                    className="pointer-events-none absolute left-0 right-0 z-[3] border-t-2 border-rose-500"
                    style={{ top: (nowMin / 60) * HOUR_PX }}
                  >
                    <span className="absolute -left-1.5 -top-[7px] h-3 w-3 rounded-full bg-rose-500" />
                  </div>
                ) : null}
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}

function fmtMin(m: number): string {
  return formatTime(new Date(2000, 0, 1, Math.floor(m / 60), m % 60));
}

function overlapsDay(item: CalendarItemDto, day: Date): boolean {
  const s = startOfDay(day).getTime();
  const e = addDays(startOfDay(day), 1).getTime();
  const is = new Date(item.start).getTime();
  const ie = Math.max(new Date(item.end).getTime(), is + 1);
  return is < e && ie > s;
}

/** Stack all-day/multi-day items into non-overlapping lanes across the visible days. */
function allDayLanes(items: CalendarItemDto[], days: Date[]) {
  if (days.length === 0) return [];
  const first = days[0];
  const placed = items
    .map((item) => {
      const s = new Date(item.start);
      const e = new Date(Math.max(new Date(item.end).getTime() - 1, s.getTime()));
      return {
        item,
        from: Math.max(0, differenceInCalendarDays(s, first)),
        to: Math.min(days.length - 1, differenceInCalendarDays(e, first)),
      };
    })
    .filter((p) => p.to >= 0 && p.from <= days.length - 1)
    .sort((a, b) => a.from - b.from || b.to - b.from - (a.to - a.from));
  const laneEnds: number[] = [];
  return placed.map((p) => {
    let lane = laneEnds.findIndex((end) => end < p.from);
    if (lane === -1) {
      lane = laneEnds.length;
      laneEnds.push(p.to);
    } else {
      laneEnds[lane] = p.to;
    }
    return { ...p, lane };
  });
}

/** Current time, refreshed every 30s for the "now" line. */
function useNow(): Date {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const t = setInterval(() => setNow(new Date()), 30_000);
    return () => clearInterval(t);
  }, []);
  return now;
}
