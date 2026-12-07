import { CheckCircle2, Circle, Repeat, Users } from "lucide-react";
import clsx from "clsx";
import type { CalendarItemDto } from "@mailclient/shared";
import { formatTime, formatTimeRange, useItemMutations } from "../../lib/calendar";

/** White or near-black text, whichever reads better on `hex`. */
export function textOn(hex: string): string {
  const m = /^#?([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i.exec(hex);
  if (!m) return "#fff";
  const [r, g, b] = [m[1], m[2], m[3]].map((x) => {
    const c = parseInt(x, 16) / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  const lum = 0.2126 * r + 0.7152 * g + 0.0722 * b;
  return lum > 0.45 ? "#1f2328" : "#ffffff";
}

/** Round toggle for tasks. Stops the click from opening the editor. */
export function TaskCheck({ item, className }: { item: CalendarItemDto; className?: string }) {
  const { update } = useItemMutations();
  const Icon = item.completed ? CheckCircle2 : Circle;
  return (
    <button
      type="button"
      title={item.completed ? "Mark as not done" : "Mark as done"}
      onMouseDown={(e) => e.stopPropagation()}
      onClick={(e) => {
        e.stopPropagation();
        update.mutate({ id: item.id, patch: { completed: !item.completed } });
      }}
      className={clsx("shrink-0 rounded-full hover:opacity-80", className)}
    >
      <Icon className="h-3.5 w-3.5" />
    </button>
  );
}

export function KindIcon({ item }: { item: CalendarItemDto }) {
  if (item.kind === "task") return <TaskCheck item={item} />;
  if (item.kind === "appointment") return <Users className="h-3 w-3 shrink-0 opacity-90" />;
  return null;
}

/** Secondary line for a block: location and/or who an appointment is with. */
export function subtitle(item: CalendarItemDto): string {
  const parts: string[] = [];
  if (item.kind === "appointment" && item.attendees) {
    const first = item.attendees.split(/[,;]/)[0].replace(/<[^>]*>/, "").trim();
    const more = item.attendees.split(/[,;]/).filter((s) => s.trim()).length - 1;
    parts.push(`with ${first}${more > 0 ? ` +${more}` : ""}`);
  }
  if (item.location) parts.push(item.location);
  return parts.join(" | ");
}

/** Filled block used in the day/week hour grid. */
export function TimedBlock({
  item,
  color,
  heightPx,
  onOpen,
}: {
  item: CalendarItemDto;
  color: string;
  heightPx: number;
  onOpen: () => void;
}) {
  const fg = textOn(color);
  const compact = heightPx < 44;
  const sub = subtitle(item);
  return (
    <div
      role="button"
      tabIndex={0}
      onMouseDown={(e) => e.stopPropagation()}
      onClick={onOpen}
      onKeyDown={(e) => e.key === "Enter" && onOpen()}
      title={`${item.title}\n${formatTimeRange(item)}${sub ? `\n${sub}` : ""}`}
      style={{ backgroundColor: color, color: fg }}
      className={clsx(
        "h-full cursor-pointer overflow-hidden rounded-md px-1.5 text-[11px] leading-tight shadow-sm ring-1 ring-black/10 transition hover:brightness-110",
        compact ? "py-0.5" : "py-1",
        item.completed && "opacity-60",
      )}
    >
      {compact ? (
        <div className="flex items-center gap-1 truncate">
          <KindIcon item={item} />
          <span className={clsx("truncate font-semibold", item.completed && "line-through")}>{item.title}</span>
          <span className="shrink-0 opacity-90">{formatTime(new Date(item.start))}</span>
        </div>
      ) : (
        <>
          <div className="truncate opacity-90">{formatTimeRange(item)}</div>
          <div className="flex items-center gap-1">
            <KindIcon item={item} />
            <span className={clsx("truncate font-semibold", item.completed && "line-through")}>{item.title}</span>
            {item.recurrence !== "none" ? <Repeat className="h-3 w-3 shrink-0 opacity-80" /> : null}
          </div>
          {sub && heightPx >= 56 ? <div className="truncate opacity-90">{sub}</div> : null}
        </>
      )}
    </div>
  );
}

/** One-line chip for all-day strips and month cells. */
export function ItemChip({
  item,
  color,
  onOpen,
  filled,
}: {
  item: CalendarItemDto;
  color: string;
  onOpen: () => void;
  /** Filled background (all-day) vs. coloured dot + text (timed). */
  filled: boolean;
}) {
  const fg = textOn(color);
  return (
    <div
      role="button"
      tabIndex={0}
      onMouseDown={(e) => e.stopPropagation()}
      onClick={(e) => {
        e.stopPropagation();
        onOpen();
      }}
      onKeyDown={(e) => e.key === "Enter" && onOpen()}
      title={`${item.title} — ${formatTimeRange(item)}`}
      style={filled ? { backgroundColor: color, color: fg } : undefined}
      className={clsx(
        "flex h-5 cursor-pointer items-center gap-1 truncate rounded px-1.5 text-[11px] leading-5",
        filled ? "hover:brightness-110" : "text-fg hover:bg-bg-hover",
        item.completed && "opacity-60",
      )}
    >
      {!filled && item.kind !== "task" ? (
        <span className="h-2 w-2 shrink-0 rounded-full" style={{ backgroundColor: color }} />
      ) : null}
      {item.kind === "task" ? (
        <span style={!filled ? { color } : undefined} className="flex">
          <TaskCheck item={item} />
        </span>
      ) : item.kind === "appointment" ? (
        <Users className="h-3 w-3 shrink-0" />
      ) : null}
      {!filled ? <span className="shrink-0 text-fg-muted">{formatTime(new Date(item.start))}</span> : null}
      <span className={clsx("truncate font-medium", item.completed && "line-through")}>{item.title}</span>
    </div>
  );
}
