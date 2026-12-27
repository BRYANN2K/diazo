/* Where the tools of the editor's bar are on a computer, and what is seen of them
   where the room is too small: they scroll, and the edge falls in the middle of a
   tool, so that one sees there is more. Px from the start of what scrolls. */

const TOOL = 36
/** between two tools, and round the thin line between two groups */
const GAP = 2
const LINE = 13
/** the air at the two ends: also the room of the ring of the keyboard */
export const TOOLS_AIR = 4

export interface ToolRow {
  /** where each tool starts, in order */
  starts: readonly number[]
  width: number
}

/** The places of the tools, from how many there are in each group. A group with
 *  nothing in it has no line. */
export function toolRow(groups: readonly number[]): ToolRow {
  const starts: number[] = []
  let at = TOOLS_AIR
  for (const count of groups.filter(Boolean)) {
    if (starts.length) at += LINE + GAP
    for (let i = 0; i < count; i++) {
      starts.push(at)
      at += TOOL + GAP
    }
  }
  return { starts, width: at - GAP + TOOLS_AIR }
}

const middles = ({ starts }: ToolRow) => starts.map((start) => start + TOOL / 2)

/** How wide the part that scrolls is: whole where there is room, else the widest that
 *  cuts a tool in half at its right edge at the start, and at its left edge at the end. */
export function toolsWidth(row: ToolRow, room: number): number {
  if (row.width <= room) return row.width
  const cuts = middles(row)
  const fits = cuts.filter((cut) => cut <= room && cuts.includes(row.width - cut))
  return fits.at(-1) ?? Math.max(0, room)
}

/** Where it can stop: at the start, wherever its right edge cuts a tool in half, and at the end. */
export function toolStops(row: ToolRow, width: number): number[] {
  const end = row.width - width
  if (end <= 0) return [0]
  return [
    0,
    ...middles(row)
      .map((cut) => cut - width)
      .filter((stop) => stop > 0 && stop < end),
    end,
  ]
}

/** The stop nearest to `from` where a tool is whole with its ring; `from` itself when it is. */
export function stopWithTool(row: ToolRow, width: number, tool: number, from: number): number {
  const start = row.starts[tool]
  if (start === undefined) return from
  const whole = (stop: number) => stop <= start - TOOLS_AIR && start + TOOL + TOOLS_AIR <= stop + width
  if (whole(from)) return from
  const stops = toolStops(row, width).filter(whole)
  return stops.length ? nearest(stops, from) : start - TOOLS_AIR
}

export const nearest = (stops: readonly number[], from: number): number =>
  stops.reduce((best, stop) => (Math.abs(stop - from) < Math.abs(best - from) ? stop : best))
