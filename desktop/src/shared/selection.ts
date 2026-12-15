/** Click toggles one id; shift-click adds everything between the last clicked id and this one (like a file manager). */
export function toggleSelection(
  ids: string[],
  selected: ReadonlySet<string>,
  last: string | null,
  id: string,
  shift: boolean
): Set<string> {
  const next = new Set(selected)
  const a = last ? ids.indexOf(last) : -1
  const b = ids.indexOf(id)
  if (shift && a >= 0 && b >= 0) {
    for (const x of ids.slice(Math.min(a, b), Math.max(a, b) + 1)) next.add(x)
  } else if (next.has(id)) next.delete(id)
  else next.add(id)
  return next
}
