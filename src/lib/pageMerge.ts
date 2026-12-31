/** The one stretch of `base` that `next` writes differently. */
function change(base: string, next: string) {
  const room = Math.min(base.length, next.length)
  let start = 0
  while (start < room && base[start] === next[start]) start++
  let same = 0
  while (same < room - start && base[base.length - 1 - same] === next[next.length - 1 - same]) same++
  return { start, end: base.length - same, text: next.slice(start, next.length - same) }
}

/** The page with both changes made to `base`, or null when they touch the same
 *  place: a value, an attribute or a tag has to end between the two. */
export function withBothChanges(base: string, mine: string, theirs: string): string | null {
  const [a, b] = [change(base, mine), change(base, theirs)].sort((x, y) => x.start - y.start || x.end - y.end)
  const between = base.slice(a!.end, b!.start)
  if (!/[;"<>]/.test(between)) return null
  return base.slice(0, a!.start) + a!.text + between + b!.text + base.slice(b!.end)
}
