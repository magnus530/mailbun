import { useMemo } from "react";
import { addDays, format, isSameDay, isSameMonth } from "date-fns";
import clsx from "clsx";
import type { CalendarDto, CalendarItemDto } from "@mailclient/shared";
import { isAllDayLike, itemColor, itemsOnDay, useCalendarStore } from "../../lib/calendar";
import { ItemChip } from "./ItemBits";

const WEEKDAYS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
const MAX_PER_CELL = 3;

interface Props {
  from: Date;
  to: Date;
  cursor: Date;
  items: CalendarItemDto[];
  calendars: CalendarDto[];
}

export function MonthView({ from, to, cursor, items, calendars }: Props) {
  const openNew = useCalendarStore((s) => s.openNew);
  const openEdit = useCalendarStore((s) => s.openEdit);
  const focusDay = useCalendarStore((s) => s.focusDay);
  const days = useMemo(() => {
    const out: Date[] = [];
    for (let d = from; d < to; d = addDays(d, 1)) out.push(d);
    return out;
  }, [from, to]);
  const weeks = days.length / 7;
  const today = new Date();

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="grid shrink-0 grid-cols-7 border-b border-border">
        {WEEKDAYS.map((d) => (
          <div key={d} className="py-2 text-center text-xs font-medium text-fg-muted">
            {d}
          </div>
        ))}
      </div>
      <div
        className="grid min-h-0 flex-1 grid-cols-7"
        style={{ gridTemplateRows: `repeat(${weeks}, minmax(0, 1fr))` }}
      >
        {days.map((d) => {
          const dayItems = sortForCell(itemsOnDay(items, d));
          const shown = dayItems.slice(0, MAX_PER_CELL);
          const extra = dayItems.length - shown.length;
          const isToday = isSameDay(d, today);
          return (
            <div
              key={d.toISOString()}
              onClick={() => {
                const start = new Date(d);
                start.setHours(9, 0, 0, 0);
                openNew({ start });
              }}
              className={clsx(
                "flex min-h-0 cursor-pointer flex-col gap-0.5 overflow-hidden border-b border-l border-border/60 p-1 hover:bg-bg-hover/30",
                !isSameMonth(d, cursor) && "bg-bg-subtle/60",
              )}
            >
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  focusDay(d, "day");
                }}
                className={clsx(
                  "mx-auto flex h-6 min-w-6 items-center justify-center rounded-full px-1 text-xs",
                  isToday
                    ? "bg-accent font-semibold text-white"
                    : isSameMonth(d, cursor)
                      ? "text-fg hover:bg-bg-hover"
                      : "text-fg-subtle hover:bg-bg-hover",
                )}
              >
                {d.getDate() === 1 ? format(d, "MMM d") : format(d, "d")}
              </button>
              {shown.map((i) => (
                <ItemChip
                  key={i.instanceKey}
                  item={i}
                  color={itemColor(i, calendars)}
                  filled={isAllDayLike(i)}
                  onOpen={() => openEdit(i)}
                />
              ))}
              {extra > 0 ? (
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    focusDay(d, "day");
                  }}
                  className="rounded px-1.5 text-left text-[11px] font-medium text-fg-muted hover:bg-bg-hover hover:text-fg"
                >
                  {extra} more
                </button>
              ) : null}
            </div>
          );
        })}
      </div>
    </div>
  );
}

/** All-day first, then by start time. */
function sortForCell(items: CalendarItemDto[]): CalendarItemDto[] {
  return [...items].sort(
    (a, b) => Number(isAllDayLike(b)) - Number(isAllDayLike(a)) || a.start.localeCompare(b.start),
  );
}
