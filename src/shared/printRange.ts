/** Parse an explicit one-based print range into sorted, unique zero-based pages. */
export function parsePrintPageRange(spec: string, pageCount: number): number[] | null {
  if (!Number.isSafeInteger(pageCount) || pageCount < 1) return null
  const out = new Set<number>()
  for (const part of spec.split(',')) {
    const match = part.trim().match(/^(\d+)(?:\s*-\s*(\d+))?$/)
    if (!match) return null
    const first = Number(match[1])
    const last = match[2] ? Number(match[2]) : first
    if (!Number.isSafeInteger(first) || !Number.isSafeInteger(last) ||
        first < 1 || last < first || last > pageCount) return null
    for (let page = first; page <= last; page++) out.add(page - 1)
  }
  return out.size === 0 ? null : [...out].sort((a, b) => a - b)
}
