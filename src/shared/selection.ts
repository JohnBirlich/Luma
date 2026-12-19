/** Selection state for the library list: a plain set plus the range rules a file manager uses. */
export type Selection = ReadonlySet<string>;

export function toggleSelection(selected: Selection, id: string): Selection {
  const next = new Set(selected);
  if (next.has(id)) next.delete(id);
  else next.add(id);
  return next;
}

/** Shift-click adds the whole span between the anchor and the clicked row, keeping what was chosen before. */
export function selectRange(selected: Selection, ids: readonly string[], from: string | undefined, to: string): Selection {
  const start = from === undefined ? -1 : ids.indexOf(from);
  const end = ids.indexOf(to);
  if (start < 0 || end < 0) return toggleSelection(selected, to);
  const [low, high] = start <= end ? [start, end] : [end, start];
  const next = new Set(selected);
  for (let index = low; index <= high; index++) next.add(ids[index]);
  return next;
}

export function selectEvery(ids: readonly string[]): Selection {
  return new Set(ids);
}

/** Ids that still exist: a track can leave the library while the selection is open. */
export function livingSelection(selected: Selection, ids: readonly string[]): string[] {
  const alive = new Set(ids);
  return [...selected].filter((id) => alive.has(id));
}

export function pruneSelection(selected: Selection, ids: readonly string[]): Selection {
  const alive = new Set(ids);
  if ([...selected].every((id) => alive.has(id))) return selected;
  return new Set([...selected].filter((id) => alive.has(id)));
}

export async function removeLibrarySelection(ids: readonly string[], remove: (id: string) => Promise<boolean>) {
  let removed = 0;
  let failed = 0;
  for (const id of new Set(ids)) {
    try {
      if (await remove(id)) { removed++; continue; }
    } catch { /* Continue with the remaining selection. */ }
    failed++;
  }
  return { removed, failed };
}
