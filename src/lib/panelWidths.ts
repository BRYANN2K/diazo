/* The width of the editor's left column: the one a person dragged its edge to,
   kept in this browser, and what the window leaves of it. */

export const COLUMN_W = 292
export const COLUMN_MIN = 264
const COLUMN_MAX = 480
const COLUMN_SHARE = 0.35

const WIDTH_KEY = 'doop:canvas-panel-widths'
/* what every browser saved by itself before the column: nobody chose it */
const OLD_DEFAULT = 252

const clamp = (value: number, min: number, max: number) => Math.max(min, Math.min(max, value))

/** The width somebody chose, or the default. */
export function readColumnWidth(): number {
  try {
    const saved: unknown = JSON.parse(localStorage.getItem(WIDTH_KEY) ?? 'null')
    const width = saved && typeof saved === 'object' && 'layers' in saved ? saved.layers : null
    if (typeof width === 'number' && Number.isFinite(width) && width !== OLD_DEFAULT)
      return clamp(width, COLUMN_MIN, COLUMN_MAX)
  } catch {
    /* unavailable or invalid storage must not prevent opening a canvas */
  }
  return COLUMN_W
}

export function saveColumnWidth(width: number): void {
  try {
    localStorage.setItem(WIDTH_KEY, JSON.stringify({ layers: width }))
  } catch {
    /* the edge can still be dragged when the choice cannot be saved */
  }
}

/** The column in a window where the rest needs `reserved` px: how wide it is,
 *  and how far its edge can be dragged. It never goes under its minimum. */
export function fitColumn(wanted: number, viewport: number, reserved: number): { width: number; max: number } {
  const cap = Math.min(COLUMN_MAX, Math.floor(viewport * COLUMN_SHARE), viewport - reserved)
  const max = Math.max(COLUMN_MIN, cap)
  return { width: clamp(wanted, COLUMN_MIN, max), max }
}
