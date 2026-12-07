import {
  addDays,
  format,
  isSameDay,
  isSameMonth,
  startOfMonth,
  startOfWeek,
} from "date-fns";
import clsx from "clsx";
import { WEEK_OPTS } from "../../lib/calendar";

const WEEKDAY_INITIALS = ["M", "T", "W", "T", "F", "S", "S"];

export const dayKey = (d: Date) => format(d, "yyyy-MM-dd");

interface Props {
  month: Date;
  onPick: (day: Date) => void;
  /** Highlighted (selected) day, e.g. the main view's cursor. */
  selected?: Date;
  /** Optional span to tint, e.g. the visible week. */
  range?: { from: Date; to: Date };
  /** Days that have something on them (yyyy-MM-dd keys) — shown with a dot. */
  marked?: Set<string>;
}

/** Compact Monday-first month grid used by the sidebar and the year view. */
export function MiniMonth({ month, onPick, selected, range, marked }: Props) {
  const first = startOfWeek(startOfMonth(month), WEEK_OPTS);
  const days = Array.from({ length: 42 }, (_, i) => addDays(first, i));
  const today = new Date();
  return (
    <div className="grid grid-cols-7 gap-y-0.5 text-center text-[11px]">
      {WEEKDAY_INITIALS.map((d, i) => (
        <div key={i} className="py-0.5 font-medium text-fg-subtle">
          {d}
        </div>
      ))}
      {days.map((d) => {
        const inMonth = isSameMonth(d, month);
        const isToday = isSameDay(d, today);
        const isSel = selected && isSameDay(d, selected);
        const inRange = range && d >= range.from && d < range.to;
        const hasItems = marked?.has(dayKey(d));
        return (
          <button
            key={d.toISOString()}
            type="button"
            onClick={() => onPick(d)}
            title={format(d, "EEEE, MMMM d")}
            className={clsx(
              "relative mx-auto flex h-6 w-6 items-center justify-center rounded-full transition",
              !inMonth && "text-fg-subtle/60",
              inMonth && !isToday && "text-fg-muted",
              isToday && "bg-accent font-semibold text-white",
              !isToday && isSel && "bg-accent/25 font-semibold text-accent",
              !isToday && !isSel && inRange && "bg-bg-hover text-fg",
              !isToday && !isSel && "hover:bg-bg-hover",
            )}
          >
            {format(d, "d")}
            {hasItems && !isToday ? (
              <span className="absolute bottom-0 left-1/2 h-1 w-1 -translate-x-1/2 rounded-full bg-accent" />
            ) : null}
          </button>
        );
      })}
    </div>
  );
}
