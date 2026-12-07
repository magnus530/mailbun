import { useEffect, useMemo, useRef, useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { addMonths, format, startOfMonth } from "date-fns";
import {
  ArrowLeft, CalendarDays, Check, CheckSquare, ChevronDown, ChevronLeft, ChevronRight,
  MoreVertical, Plus, Users,
} from "lucide-react";
import clsx from "clsx";
import type { CalendarDto, CalendarItemKind, CalendarSection } from "@mailclient/shared";
import { api, ApiError } from "../../lib/api";
import { useAppStore } from "../../lib/store";
import { CAL_COLORS, rangeFor, useCalendars, useCalendarStore } from "../../lib/calendar";
import { MiniMonth } from "./MiniMonth";

/** Sidebar body shown while the calendar is open (replaces the mailbox nav). */
export function CalendarPanel() {
  const setAppView = useAppStore((s) => s.setAppView);
  const { view, cursor, setCursor } = useCalendarStore();
  const calendars = useCalendars();
  const [month, setMonth] = useState(() => startOfMonth(cursor));
  // Follow the main view when it navigates to another month.
  useEffect(() => setMonth(startOfMonth(cursor)), [cursor]);
  const range = useMemo(() => (view === "day" || view === "week" ? rangeFor(view, cursor) : undefined), [view, cursor]);

  const mine = calendars.data?.filter((c) => c.section === "mine") ?? [];
  const other = calendars.data?.filter((c) => c.section === "other") ?? [];

  return (
    <>
      <div className="mx-3 mb-3 flex items-center gap-2">
        <CreateButton />
      </div>

      <div className="flex-1 overflow-y-auto px-3 pb-4">
        <div className="mb-4">
          <div className="mb-1 flex items-center justify-between px-1">
            <span className="text-sm font-medium text-fg">{format(month, "MMM yyyy")}</span>
            <div className="flex">
              <button
                onClick={() => setMonth((m) => addMonths(m, -1))}
                className="rounded-full p-1 text-fg-muted hover:bg-bg-hover"
                title="Previous month"
              >
                <ChevronLeft className="h-3.5 w-3.5" />
              </button>
              <button
                onClick={() => setMonth((m) => addMonths(m, 1))}
                className="rounded-full p-1 text-fg-muted hover:bg-bg-hover"
                title="Next month"
              >
                <ChevronRight className="h-3.5 w-3.5" />
              </button>
            </div>
          </div>
          <MiniMonth month={month} selected={cursor} range={range} onPick={setCursor} />
        </div>

        <CalendarGroup title="My calendars" section="mine" calendars={mine} />
        <CalendarGroup title="Other calendars" section="other" calendars={other} />

        <button
          onClick={() => setAppView("mail")}
          className="mt-2 flex w-full items-center gap-3 rounded-md px-2 py-1.5 text-sm text-fg-muted hover:bg-bg-hover hover:text-fg"
        >
          <ArrowLeft className="h-4 w-4" />
          Back to mail
        </button>
      </div>
    </>
  );
}

const CREATE_OPTIONS: { kind: CalendarItemKind; label: string; Icon: typeof CalendarDays }[] = [
  { kind: "event", label: "Event", Icon: CalendarDays },
  { kind: "task", label: "Task", Icon: CheckSquare },
  { kind: "appointment", label: "Appointment", Icon: Users },
];

function CreateButton() {
  const openNew = useCalendarStore((s) => s.openNew);
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useClickOutside(ref, () => setOpen(false), open);
  return (
    <div ref={ref} className="relative">
      <button
        onClick={() => setOpen((o) => !o)}
        className="flex items-center gap-2 rounded-2xl bg-accent/15 py-3 pl-4 pr-3 text-sm font-medium text-fg shadow-sm ring-1 ring-accent/20 hover:bg-accent/25"
      >
        <Plus className="h-5 w-5 text-accent" />
        Create
        <ChevronDown className="h-4 w-4 text-fg-muted" />
      </button>
      {open ? (
        <div className="absolute left-0 top-full z-40 mt-1 w-48 overflow-hidden rounded-lg border border-border bg-bg py-1 shadow-xl">
          {CREATE_OPTIONS.map(({ kind, label, Icon }) => (
            <button
              key={kind}
              onClick={() => {
                setOpen(false);
                openNew({ kind });
              }}
              className="flex w-full items-center gap-3 px-3 py-2 text-sm text-fg hover:bg-bg-hover"
            >
              <Icon className="h-4 w-4 text-fg-muted" />
              {label}
            </button>
          ))}
        </div>
      ) : null}
    </div>
  );
}

function CalendarGroup({
  title,
  section,
  calendars,
}: {
  title: string;
  section: CalendarSection;
  calendars: CalendarDto[];
}) {
  const [collapsed, setCollapsed] = useState(false);
  const [adding, setAdding] = useState(false);
  return (
    <div className="mb-3">
      <div className="flex items-center justify-between px-1">
        <button
          onClick={() => setCollapsed((c) => !c)}
          className="flex items-center gap-1 py-1 text-sm font-medium text-fg hover:text-fg"
        >
          {title}
        </button>
        <div className="flex items-center">
          <button
            onClick={() => {
              setAdding(true);
              setCollapsed(false);
            }}
            className="rounded-full p-1 text-fg-muted hover:bg-bg-hover"
            title={`Add to ${title.toLowerCase()}`}
          >
            <Plus className="h-3.5 w-3.5" />
          </button>
          <button
            onClick={() => setCollapsed((c) => !c)}
            className="rounded-full p-1 text-fg-muted hover:bg-bg-hover"
            title={collapsed ? "Expand" : "Collapse"}
          >
            <ChevronDown className={clsx("h-3.5 w-3.5 transition", !collapsed && "rotate-180")} />
          </button>
        </div>
      </div>
      {!collapsed ? (
        <div className="space-y-0.5">
          {calendars.map((c) => (
            <CalendarRow key={c.id} cal={c} />
          ))}
          {adding ? <NewCalendarForm section={section} onDone={() => setAdding(false)} /> : null}
        </div>
      ) : null}
    </div>
  );
}

function CalendarRow({ cal }: { cal: CalendarDto }) {
  const qc = useQueryClient();
  const [menu, setMenu] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useClickOutside(ref, () => setMenu(false), menu);
  const refresh = () => {
    qc.invalidateQueries({ queryKey: ["calendars"] });
    qc.invalidateQueries({ queryKey: ["calendar-items"] });
  };
  const patch = useMutation({
    mutationFn: (p: Parameters<typeof api.updateCalendar>[1]) => api.updateCalendar(cal.id, p),
    // Toggle visibility instantly; the server write follows.
    onMutate: (p) => {
      qc.setQueryData<CalendarDto[]>(["calendars"], (prev) =>
        prev?.map((c) => (c.id === cal.id ? { ...c, ...p } : p.isDefault ? { ...c, isDefault: false } : c)),
      );
    },
    onSettled: refresh,
  });
  const del = useMutation({ mutationFn: () => api.deleteCalendar(cal.id), onSuccess: refresh });

  return (
    <div ref={ref} className="group relative flex items-center gap-2 rounded-md px-1 py-1 hover:bg-bg-hover">
      <button
        onClick={() => patch.mutate({ visible: !cal.visible })}
        className="flex min-w-0 flex-1 items-center gap-2 text-left text-sm"
        title={cal.visible ? "Hide from view" : "Show in view"}
      >
        <span
          className="flex h-4 w-4 shrink-0 items-center justify-center rounded-[4px] border-2"
          style={{ borderColor: cal.color, backgroundColor: cal.visible ? cal.color : "transparent" }}
        >
          {cal.visible ? <Check className="h-3 w-3 text-white" strokeWidth={3} /> : null}
        </span>
        <span className="truncate text-fg-muted group-hover:text-fg">
          {cal.name}
          {cal.isDefault ? <span className="ml-1 text-fg-subtle">[Default]</span> : null}
        </span>
      </button>
      <button
        onClick={() => setMenu((m) => !m)}
        className="rounded p-0.5 text-fg-muted opacity-0 hover:bg-bg-subtle group-hover:opacity-100"
        title="Options"
      >
        <MoreVertical className="h-3.5 w-3.5" />
      </button>
      {menu ? (
        <div className="absolute right-0 top-full z-40 mt-1 w-52 rounded-lg border border-border bg-bg p-2 shadow-xl">
          <div className="mb-2 grid grid-cols-5 gap-1.5">
            {CAL_COLORS.map((c) => (
              <button
                key={c}
                onClick={() => patch.mutate({ color: c })}
                className={clsx(
                  "h-6 w-6 rounded-full",
                  cal.color === c ? "ring-2 ring-fg ring-offset-2 ring-offset-bg" : "hover:scale-110",
                )}
                style={{ backgroundColor: c }}
                title={c}
              />
            ))}
          </div>
          <MenuItem
            onClick={() => {
              const name = window.prompt("Rename calendar", cal.name)?.trim();
              if (name) patch.mutate({ name });
              setMenu(false);
            }}
          >
            Rename
          </MenuItem>
          {!cal.isDefault ? (
            <>
              <MenuItem
                onClick={() => {
                  patch.mutate({ isDefault: true });
                  setMenu(false);
                }}
              >
                Make default
              </MenuItem>
              <MenuItem
                danger
                onClick={() => {
                  if (window.confirm(`Delete "${cal.name}" and everything in it?`)) del.mutate();
                  setMenu(false);
                }}
              >
                Delete
              </MenuItem>
            </>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}

function MenuItem({ children, onClick, danger }: { children: React.ReactNode; onClick: () => void; danger?: boolean }) {
  return (
    <button
      onClick={onClick}
      className={clsx(
        "block w-full rounded px-2 py-1.5 text-left text-sm hover:bg-bg-hover",
        danger ? "text-rose-400" : "text-fg",
      )}
    >
      {children}
    </button>
  );
}

function NewCalendarForm({ section, onDone }: { section: CalendarSection; onDone: () => void }) {
  const qc = useQueryClient();
  const [name, setName] = useState("");
  const [color, setColor] = useState(CAL_COLORS[Math.floor(Math.random() * CAL_COLORS.length)]);
  const create = useMutation({
    mutationFn: () => api.createCalendar({ name: name.trim(), color, section }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["calendars"] });
      onDone();
    },
  });
  const error = create.error instanceof ApiError ? create.error.message : create.error?.message;
  return (
    <form
      className="space-y-2 rounded-md border border-border p-2"
      onSubmit={(e) => {
        e.preventDefault();
        if (name.trim()) create.mutate();
      }}
    >
      <input
        autoFocus
        className="input py-1.5"
        placeholder="Calendar name"
        value={name}
        onChange={(e) => setName(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Escape") {
            e.stopPropagation();
            onDone();
          }
        }}
      />
      <div className="flex flex-wrap gap-1">
        {CAL_COLORS.map((c) => (
          <button
            key={c}
            type="button"
            onClick={() => setColor(c)}
            className={clsx("h-4 w-4 rounded-full", color === c && "ring-2 ring-fg ring-offset-1 ring-offset-bg")}
            style={{ backgroundColor: c }}
          />
        ))}
      </div>
      {error ? <p className="text-xs text-rose-400">{error}</p> : null}
      <div className="flex justify-end gap-1">
        <button type="button" onClick={onDone} className="btn-ghost px-2 py-1 text-xs">
          Cancel
        </button>
        <button
          type="submit"
          disabled={!name.trim() || create.isPending}
          className="rounded-md bg-accent px-2 py-1 text-xs font-medium text-white disabled:opacity-50"
        >
          Add
        </button>
      </div>
    </form>
  );
}

function useClickOutside(ref: React.RefObject<HTMLElement>, onOutside: () => void, active: boolean) {
  useEffect(() => {
    if (!active) return;
    const h = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) onOutside();
    };
    document.addEventListener("mousedown", h);
    return () => document.removeEventListener("mousedown", h);
  }, [ref, onOutside, active]);
}
