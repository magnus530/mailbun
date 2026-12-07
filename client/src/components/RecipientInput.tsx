import { useEffect, useMemo, useRef, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import clsx from "clsx";
import type { ContactDto } from "@mailclient/shared";
import { api } from "../lib/api";

const MAX_SUGGESTIONS = 6;

/** Shared, cached list of people the user has emailed before. */
export function useContacts() {
  return useQuery({
    queryKey: ["contacts"],
    queryFn: api.contacts,
    staleTime: 60_000,
  });
}

interface Props {
  value: string;
  onChange: (v: string) => void;
  placeholder?: string;
  autoFocus?: boolean;
  /** Address to never suggest — the account being sent from. */
  selfAddress?: string;
}

/**
 * Comma-separated recipient field with autocomplete from past recipients.
 * Suggestions are for the address token under the caret; Tab / Enter
 * accepts, ↑/↓ moves the selection, Esc dismisses.
 */
export function RecipientInput({ value, onChange, placeholder, autoFocus, selfAddress }: Props) {
  const contacts = useContacts();
  const inputRef = useRef<HTMLInputElement>(null);
  const [caret, setCaret] = useState(0);
  const [focused, setFocused] = useState(false);
  const [dismissed, setDismissed] = useState(false);
  const [active, setActive] = useState(0);
  // Caret position to restore after we programmatically rewrite the value.
  const pendingCaret = useRef<number | null>(null);

  const token = useMemo(() => tokenAt(value, caret), [value, caret]);

  const suggestions = useMemo(() => {
    const q = token.text.trim().toLowerCase();
    if (!q || !contacts.data) return [];
    const already = new Set(
      value
        .split(/[,;]/)
        .map((s) => extractAddress(s).toLowerCase())
        .filter(Boolean),
    );
    if (selfAddress) already.add(selfAddress.toLowerCase());
    return rankMatches(contacts.data, q, already).slice(0, MAX_SUGGESTIONS);
  }, [token.text, contacts.data, value, selfAddress]);

  const open = focused && !dismissed && suggestions.length > 0;

  // Reset highlight whenever the candidate list changes.
  useEffect(() => setActive(0), [token.text]);

  useEffect(() => {
    if (pendingCaret.current != null && inputRef.current) {
      const p = pendingCaret.current;
      pendingCaret.current = null;
      inputRef.current.setSelectionRange(p, p);
      setCaret(p);
    }
  }, [value]);

  function accept(c: ContactDto) {
    const formatted = formatContact(c);
    const before = value.slice(0, token.start);
    const after = value.slice(token.end);
    // Keep the single space after a separator ("a@x.com, |") tidy.
    const lead = before.length > 0 && !/\s$/.test(before) ? " " : "";
    const rest = after.replace(/^\s*[,;]?\s*/, "");
    const head = `${before}${lead}${formatted}, `;
    pendingCaret.current = head.length;
    onChange(head + rest);
    setDismissed(true);
  }

  function onKeyDown(e: React.KeyboardEvent<HTMLInputElement>) {
    if (!open) return;
    switch (e.key) {
      case "Tab":
      case "Enter":
        if (e.shiftKey) return;
        e.preventDefault();
        accept(suggestions[Math.min(active, suggestions.length - 1)]);
        break;
      case "ArrowDown":
        e.preventDefault();
        setActive((i) => (i + 1) % suggestions.length);
        break;
      case "ArrowUp":
        e.preventDefault();
        setActive((i) => (i - 1 + suggestions.length) % suggestions.length);
        break;
      case "Escape":
        // Close the list without letting the global handler blur the field.
        e.preventDefault();
        e.stopPropagation();
        setDismissed(true);
        break;
    }
  }

  const syncCaret = () => setCaret(inputRef.current?.selectionStart ?? value.length);

  return (
    <div className="relative">
      <input
        ref={inputRef}
        className="input"
        value={value}
        placeholder={placeholder}
        autoFocus={autoFocus}
        autoComplete="off"
        spellCheck={false}
        role="combobox"
        aria-expanded={open}
        aria-autocomplete="list"
        onChange={(e) => {
          onChange(e.target.value);
          setCaret(e.target.selectionStart ?? e.target.value.length);
          setDismissed(false);
        }}
        onKeyDown={onKeyDown}
        onKeyUp={syncCaret}
        onClick={syncCaret}
        onSelect={syncCaret}
        onFocus={() => {
          setFocused(true);
          syncCaret();
        }}
        onBlur={() => setFocused(false)}
      />
      {open ? (
        <ul
          role="listbox"
          className="absolute left-0 right-0 top-full z-40 mt-1 overflow-hidden rounded-lg border border-border bg-bg py-1 shadow-xl"
        >
          {suggestions.map((c, i) => (
            <li
              key={c.address}
              role="option"
              aria-selected={i === active}
              // mousedown (not click) so the input doesn't blur first.
              onMouseDown={(e) => {
                e.preventDefault();
                accept(c);
              }}
              onMouseEnter={() => setActive(i)}
              className={clsx(
                "flex cursor-pointer items-baseline gap-2 px-3 py-1.5 text-sm",
                i === active ? "bg-bg-hover" : "",
              )}
            >
              {c.name ? (
                <>
                  <span className="truncate font-medium text-fg">{c.name}</span>
                  <span className="truncate text-xs text-fg-muted">{c.address}</span>
                </>
              ) : (
                <span className="truncate text-fg">{c.address}</span>
              )}
              {i === active ? (
                <kbd className="ml-auto shrink-0 rounded border border-border px-1 text-[10px] text-fg-subtle">
                  Tab
                </kbd>
              ) : null}
            </li>
          ))}
        </ul>
      ) : null}
    </div>
  );
}

/** The comma/semicolon-delimited segment of `value` containing `caret`. */
function tokenAt(value: string, caret: number): { start: number; end: number; text: string } {
  let start = caret;
  while (start > 0 && value[start - 1] !== "," && value[start - 1] !== ";") start--;
  let end = caret;
  while (end < value.length && value[end] !== "," && value[end] !== ";") end++;
  // Skip leading whitespace so replacement keeps the ", " spacing intact.
  while (start < end && /\s/.test(value[start])) start++;
  return { start, end, text: value.slice(start, end) };
}

function extractAddress(s: string): string {
  const m = s.match(/<\s*([^>]+)\s*>/);
  return (m ? m[1] : s).trim();
}

function formatContact(c: ContactDto): string {
  if (!c.name) return c.address;
  // Quote names containing characters that would confuse address parsing.
  const name = /[,;<>"]/.test(c.name) ? `"${c.name.replace(/"/g, "")}"` : c.name;
  return `${name} <${c.address}>`;
}

/**
 * Prefix matches (on the address, its local part, or any word of the name)
 * rank above substring matches; within a tier the server's ordering
 * (frequency + recency) is preserved.
 */
function rankMatches(contacts: ContactDto[], q: string, exclude: Set<string>): ContactDto[] {
  const prefix: ContactDto[] = [];
  const substr: ContactDto[] = [];
  for (const c of contacts) {
    if (exclude.has(c.address)) continue;
    const addr = c.address;
    const name = (c.name ?? "").toLowerCase();
    const isPrefix =
      addr.startsWith(q) ||
      name.startsWith(q) ||
      name.split(/[\s.\-_'"]+/).some((w) => w.startsWith(q)) ||
      addr.split(/[.@\-_+]/).some((w) => w.startsWith(q));
    if (isPrefix) prefix.push(c);
    else if (addr.includes(q) || name.includes(q)) substr.push(c);
  }
  return [...prefix, ...substr];
}
