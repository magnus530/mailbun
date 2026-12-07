import { useEffect, useMemo, useRef, useState } from "react";
import { addDays, format, startOfDay } from "date-fns";
import { CalendarDays, CheckSquare, Loader2, Repeat, Trash2, Users, X } from "lucide-react";
import clsx from "clsx";
import type { CalendarItemKind, CalendarItemInput, Recurrence } from "@mailclient/shared";
import { ApiError } from "../../lib/api";
import { CAL_COLORS, useCalendars, useCalendarStore, useItemMutations } from "../../lib/calendar";
import { RecipientInput } from "../RecipientInput";

const KIND_META: { kind: CalendarItemKind; label: string; Icon: typeof CalendarDays }[] = [
  { kind: "event", label: "Event", Icon: CalendarDays },
  { kind: "task", label: "Task", Icon: CheckSquare },
  { kind: "appointment", label: "Appointment", Icon: Users },
];

const REPEAT_OPTIONS: { value: Recurrence; label: string }[] = [
  { value: "none", label: "Does not repeat" },
  { value: "daily", label: "Every day" },
  { value: "weekly", label: "Every week" },
  { value: "monthly", label: "Every month" },
  { value: "yearly", label: "Every year" },
];

const dateStr = (d: Date) => format(d, "yyyy-MM-dd");
const timeStr = (d: Date) => format(d, "HH:mm");
const combine = (date: string, time: string) => new Date(`${date}T${time || "00:00"}`);

/** Modal for creating or editing an event, task or appointment. */
export function ItemEditor() {
  const editor = useCalendarStore((s) => s.editor);
  const close = useCalendarStore((s) => s.closeEditor);
  if (!editor) return null;
  // Remount per target so form state never leaks between items.
  const key = editor.mode === "edit" ? `e${editor.item.id}` : `n${editor.draft.start.getTime()}`;
  return <EditorForm key={key} onClose={close} />;
}

function EditorForm({ onClose }: { onClose: () => void }) {
  const editor = useCalendarStore((s) => s.editor)!;
  const calendars = useCalendars();
  const { create, update, remove } = useItemMutations();
  const editing = editor.mode === "edit" ? editor.item : null;

  // Repeating items are edited as a series, from the first occurrence.
  const init = useMemo(() => {
    if (editing) {
      const start = new Date(editing.seriesStart);
      let end = new Date(editing.seriesEnd);
      if (editing.allDay) end = addDays(end, -1); // stored exclusive → shown inclusive
      return { kind: editing.kind, start, end, allDay: editing.allDay };
    }
    const d = editor.mode === "new" ? editor.draft : null!;
    return { kind: d.kind, start: d.start, end: d.allDay ? addDays(d.end, -1) : d.end, allDay: d.allDay };
  }, [editing, editor]);

  const defaultCalendar = calendars.data?.find((c) => c.isDefault) ?? calendars.data?.[0];
  const [kind, setKind] = useState<CalendarItemKind>(init.kind);
  const [title, setTitle] = useState(editing?.title ?? "");
  const [allDay, setAllDay] = useState(init.allDay);
  const [startDate, setStartDate] = useState(dateStr(init.start));
  const [startTime, setStartTime] = useState(timeStr(init.start));
  const [endDate, setEndDate] = useState(dateStr(init.end));
  const [endTime, setEndTime] = useState(timeStr(init.end));
  const [calendarId, setCalendarId] = useState<number | null>(editing?.calendarId ?? null);
  const [color, setColor] = useState<string | null>(editing?.color ?? null);
  const [location, setLocation] = useState(editing?.location ?? "");
  const [attendees, setAttendees] = useState(editing?.attendees ?? "");
  const [description, setDescription] = useState(editing?.description ?? "");
  const [recurrence, setRecurrence] = useState<Recurrence>(editing?.recurrence ?? "none");
  const [completed, setCompleted] = useState(editing?.completed ?? false);
  const [localError, setLocalError] = useState<string | null>(null);
  const titleRef = useRef<HTMLInputElement>(null);

  useEffect(() => titleRef.current?.focus(), []);
  const calId = calendarId ?? defaultCalendar?.id ?? null;
  const calColor = calendars.data?.find((c) => c.id === calId)?.color ?? "#1e88e5";

  /** Moving the start keeps the item's length, like most calendars do. */
  function shiftStart(nextDate: string, nextTime: string) {
    const oldStart = combine(startDate, allDay ? "00:00" : startTime);
    const oldEnd = combine(endDate, allDay ? "00:00" : endTime);
    const dur = Math.max(0, oldEnd.getTime() - oldStart.getTime());
    const ns = combine(nextDate, allDay ? "00:00" : nextTime);
    if (Number.isFinite(ns.getTime())) {
      const ne = new Date(ns.getTime() + dur);
      setEndDate(dateStr(ne));
      if (!allDay) setEndTime(timeStr(ne));
    }
    setStartDate(nextDate);
    setStartTime(nextTime);
  }

  function build(): CalendarItemInput | string {
    if (calId == null) return "No calendar to save to";
    let start: Date;
    let end: Date;
    if (allDay) {
      start = startOfDay(combine(startDate, "00:00"));
      const last = kind === "task" ? start : startOfDay(combine(endDate, "00:00"));
      end = addDays(last, 1);
    } else {
      start = combine(startDate, startTime);
      end = kind === "task" ? start : combine(endDate, endTime);
    }
    if (!Number.isFinite(start.getTime()) || !Number.isFinite(end.getTime())) return "Enter a valid date and time";
    if (end < start) return "The end must be after the start";
    return {
      calendarId: calId,
      kind,
      title: title.trim(),
      description,
      location: kind === "task" ? "" : location,
      attendees: kind === "appointment" ? attendees : "",
      start: start.toISOString(),
      end: end.toISOString(),
      allDay,
      completed: kind === "task" ? completed : false,
      recurrence: kind === "task" ? "none" : recurrence,
      color,
    };
  }

  function save() {
    const input = build();
    if (typeof input === "string") {
      setLocalError(input);
      return;
    }
    setLocalError(null);
    if (editing) update.mutate({ id: editing.id, patch: input }, { onSuccess: onClose });
    else create.mutate(input, { onSuccess: onClose });
  }

  const pending = create.isPending || update.isPending || remove.isPending;
  const err = create.error ?? update.error ?? remove.error;
  const error = localError ?? (err instanceof ApiError ? err.message : err?.message ?? null);
  const kindLabel = KIND_META.find((k) => k.kind === kind)!.label.toLowerCase();

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4 backdrop-blur-sm"
      onMouseDown={onClose}
    >
      <div
        className="flex max-h-full w-full max-w-lg flex-col rounded-2xl border border-border bg-bg shadow-2xl"
        onMouseDown={(e) => e.stopPropagation()}
        onKeyDown={(e) => {
          if (e.key === "Escape") {
            e.stopPropagation();
            onClose();
          }
          if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) {
            e.preventDefault();
            save();
          }
        }}
      >
        <div className="flex items-center justify-between border-b border-border px-5 py-3">
          <div className="flex gap-1 rounded-lg bg-bg-subtle p-1">
            {KIND_META.map(({ kind: k, label, Icon }) => (
              <button
                key={k}
                type="button"
                onClick={() => setKind(k)}
                className={clsx(
                  "flex items-center gap-1.5 rounded-md px-3 py-1 text-sm transition",
                  kind === k ? "bg-bg text-fg shadow-sm" : "text-fg-muted hover:text-fg",
                )}
              >
                <Icon className="h-3.5 w-3.5" />
                {label}
              </button>
            ))}
          </div>
          <button onClick={onClose} className="rounded p-1 text-fg-muted hover:bg-bg-hover" title="Close (Esc)">
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="space-y-3 overflow-y-auto px-5 py-4">
          <input
            ref={titleRef}
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            onKeyDown={(e) => {
              // Ctrl/Cmd+Enter is handled by the dialog; don't save twice.
              if (e.key === "Enter" && !e.metaKey && !e.ctrlKey && !e.nativeEvent.isComposing) save();
            }}
            placeholder={kind === "task" ? "Task title" : kind === "appointment" ? "Appointment title" : "Event title"}
            className="w-full border-b border-border bg-transparent pb-2 text-lg font-medium text-fg outline-none placeholder:text-fg-subtle focus:border-accent"
          />

          {/* When */}
          <div className="space-y-2">
            <div className="grid grid-cols-[3.5rem_1fr_1fr] items-center gap-2">
              <span className="text-xs font-medium text-fg-muted">{kind === "task" ? "Due" : "Starts"}</span>
              <input
                type="date"
                className="input"
                value={startDate}
                onChange={(e) => shiftStart(e.target.value, startTime)}
              />
              {!allDay ? (
                <input
                  type="time"
                  step={300}
                  className="input"
                  value={startTime}
                  onChange={(e) => shiftStart(startDate, e.target.value)}
                />
              ) : <span />}
              {kind !== "task" ? (
                <>
                  <span className="text-xs font-medium text-fg-muted">Ends</span>
                  <input
                    type="date"
                    className="input"
                    value={endDate}
                    onChange={(e) => setEndDate(e.target.value)}
                  />
                  {!allDay ? (
                    <input
                      type="time"
                      step={300}
                      className="input"
                      value={endTime}
                      onChange={(e) => setEndTime(e.target.value)}
                    />
                  ) : <span />}
                </>
              ) : null}
            </div>
            <div className="flex flex-wrap items-center gap-4">
              <label className="flex items-center gap-2 text-sm text-fg-muted">
                <input type="checkbox" checked={allDay} onChange={(e) => setAllDay(e.target.checked)} />
                {kind === "task" ? "No specific time" : "All day"}
              </label>
              {kind === "task" ? (
                editing ? (
                  <label className="flex items-center gap-2 text-sm text-fg-muted">
                    <input type="checkbox" checked={completed} onChange={(e) => setCompleted(e.target.checked)} />
                    Done
                  </label>
                ) : null
              ) : (
                <label className="flex items-center gap-2 text-sm text-fg-muted">
                  <Repeat className="h-3.5 w-3.5" />
                  <select
                    className="rounded-md border border-border bg-bg-subtle px-2 py-1 text-sm text-fg"
                    value={recurrence}
                    onChange={(e) => setRecurrence(e.target.value as Recurrence)}
                  >
                    {REPEAT_OPTIONS.map((o) => (
                      <option key={o.value} value={o.value}>
                        {o.label}
                      </option>
                    ))}
                  </select>
                </label>
              )}
            </div>
          </div>

          {kind === "appointment" ? (
            <Field label="With">
              <RecipientInput value={attendees} onChange={setAttendees} placeholder="Add people" />
            </Field>
          ) : null}

          {kind !== "task" ? (
            <Field label="Location">
              <input
                className="input"
                value={location}
                onChange={(e) => setLocation(e.target.value)}
                placeholder="Add a room, address or link"
              />
            </Field>
          ) : null}

          <Field label="Calendar">
            <div className="flex flex-wrap items-center gap-2">
              <select
                className="input w-auto"
                value={calId ?? ""}
                onChange={(e) => setCalendarId(Number(e.target.value))}
              >
                {calendars.data?.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </select>
              <div className="flex items-center gap-1">
                <Swatch color={calColor} active={color == null} onClick={() => setColor(null)} title="Calendar colour" ring />
                {CAL_COLORS.filter((c) => c !== calColor).map((c) => (
                  <Swatch key={c} color={c} active={color === c} onClick={() => setColor(c)} />
                ))}
              </div>
            </div>
          </Field>

          <Field label="Notes">
            <textarea
              className="input min-h-[5rem] resize-y"
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="Add a description"
            />
          </Field>

          {editing && editing.recurrence !== "none" ? (
            <p className="text-xs text-fg-subtle">
              This {kindLabel} repeats — changes apply to every occurrence.
            </p>
          ) : null}
        </div>

        <div className="flex items-center justify-between gap-2 border-t border-border px-5 py-3">
          <div className="flex min-w-0 items-center gap-2">
            {editing ? (
              <button
                type="button"
                disabled={pending}
                onClick={() => {
                  const what = editing.recurrence !== "none" ? `every occurrence of "${editing.title}"` : `"${editing.title}"`;
                  if (window.confirm(`Delete ${what}?`)) remove.mutate(editing.id, { onSuccess: onClose });
                }}
                className="btn-ghost text-rose-400 hover:text-rose-300"
              >
                <Trash2 className="h-4 w-4" />
                Delete
              </button>
            ) : null}
            {error ? <span className="truncate text-xs text-rose-400">{error}</span> : null}
          </div>
          <div className="flex shrink-0 items-center gap-2">
            <button type="button" onClick={onClose} className="btn-ghost">
              Cancel
            </button>
            <button
              type="button"
              disabled={pending}
              onClick={save}
              className="inline-flex items-center gap-2 rounded-lg bg-accent px-4 py-1.5 text-sm font-medium text-white hover:bg-accent-hover disabled:opacity-50"
              title="Save (Ctrl+Enter)"
            >
              {pending ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
              Save
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="space-y-1">
      <div className="text-xs font-medium text-fg-muted">{label}</div>
      {children}
    </div>
  );
}

function Swatch({
  color,
  active,
  onClick,
  title,
  ring,
}: {
  color: string;
  active: boolean;
  onClick: () => void;
  title?: string;
  ring?: boolean;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      title={title ?? color}
      className={clsx(
        "h-5 w-5 rounded-full transition",
        active ? "ring-2 ring-fg ring-offset-2 ring-offset-bg" : "hover:scale-110",
        ring && !active && "ring-1 ring-border",
      )}
      style={{ backgroundColor: color }}
    />
  );
}
