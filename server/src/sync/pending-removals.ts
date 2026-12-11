// UIDs the user has removed locally (delete / archive) whose server-side
// MOVE or EXPUNGE is still queued in mutations.ts. Until that round-trip
// finishes the message still exists on the server, so a sync that re-scans
// a folder for missing UIDs would otherwise download it straight back.
// Counted per UID so overlapping holds on the same message nest correctly.
const held = new Map<number, Map<number, number>>(); // folderId -> uid -> holds

export function holdRemovals(folderId: number, uids: number[]): () => void {
  let perFolder = held.get(folderId);
  if (!perFolder) held.set(folderId, (perFolder = new Map()));
  for (const uid of uids) perFolder.set(uid, (perFolder.get(uid) ?? 0) + 1);

  let released = false;
  return () => {
    if (released) return;
    released = true;
    const m = held.get(folderId);
    if (!m) return;
    for (const uid of uids) {
      const n = (m.get(uid) ?? 0) - 1;
      if (n > 0) m.set(uid, n);
      else m.delete(uid);
    }
    if (m.size === 0) held.delete(folderId);
  };
}

export function heldRemovals(folderId: number): ReadonlySet<number> {
  return new Set(held.get(folderId)?.keys() ?? []);
}
