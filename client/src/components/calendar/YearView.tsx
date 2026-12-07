import { useMemo } from "react";
import { addDays, addMonths, format, isSameMonth, startOfDay, startOfYear } from "date-fns";
import clsx from "clsx";
import type { CalendarItemDto } from "@mailclient/shared";
import { useCalendarStore } from "../../lib/calendar";
import { MiniMonth, dayKey } from "./MiniMonth";

export function YearView({ cursor, items }: { cursor: Date; items: CalendarItemDto[] }) {
  const focusDay = useCalendarStore((s) => s.focusDay);
  const months = useMemo(
    () => Array.from({ length: 12 }, (_, i) => addMonths(startOfYear(cursor), i)),
    [cursor],
  );

  // Every day touched by an item (multi-day items mark each day they span).
  const marked = useMemo(() => {
    const set = new Set<string>();
    for (const i of items) {
      const end = new Date(Math.max(new Date(i.end).getTime() - 1, new Date(i.start).getTime()));
      for (let d = startOfDay(new Date(i.start)); d <= end && set.size < 5000; d = addDays(d, 1)) {
        set.add(dayKey(d));
      }
    }
    return set;
  }, [items]);

  const now = new Date();
  return (
    <div className="min-h-0 flex-1 overflow-y-auto p-4">
      <div className="grid grid-cols-1 gap-6 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
        {months.map((m) => (
          <div key={m.toISOString()} className="rounded-xl border border-border/60 p-3">
            <button
              type="button"
              onClick={() => focusDay(m, "month")}
              className={clsx(
                "mb-2 rounded px-1 text-sm font-semibold hover:bg-bg-hover",
                isSameMonth(m, now) ? "text-accent" : "text-fg",
              )}
            >
              {format(m, "MMMM")}
            </button>
            <MiniMonth month={m} marked={marked} onPick={(d) => focusDay(d, "day")} />
          </div>
        ))}
      </div>
    </div>
  );
}
