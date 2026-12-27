/* The bar's shared measures: the tools, the bar of a phone and Review Ink's are
   the same 44px with the same buttons. */

/** A 36px button of the bar, corners of 8 (32px wide on a phone, so the row fits):
 *  the icon at 18px, a tooltip with its key. */
export const barButton =
  'relative z-[1] size-9 min-h-9 min-w-9 rounded-control hover:bg-transparent max-sm:w-8 max-sm:min-w-8 sm:size-9 sm:min-h-9 sm:min-w-9 sm:rounded-control [&_svg]:size-[18px]'

/** Talk and Ask on a phone, 900px and under: 36px with a 16px glyph and a 13px label; under 640px
 *  the glyph alone, on 32px, so the whole bar fits 390px. On, they take fill 2. */
export const askPill =
  'press h-9 flex-none gap-1.5 rounded-control pr-3 pl-2.5 text-body aria-pressed:bg-fill-2 max-sm:size-8 max-sm:justify-center max-sm:px-0 md:h-9 md:rounded-control md:pr-3 md:pl-2.5 [&_svg]:size-4'

const surface = 'glass pointer-events-auto h-11 rounded-bar'

/** The bar of the tools on a computer: what scrolls brings its own 4px of air (ToolStrip). */
export const toolsSurface = `${surface} gap-1 p-0`

/** The bar's surface: 44px with corners of 12, 4px in from its buttons. The page
 *  says how much room the columns leave it (--bar-room); past that it scrolls. */
export const barSurface = `${surface} max-w-[var(--bar-room,calc(100vw-16px))] gap-1 overflow-x-auto max-sm:gap-0.5 overscroll-x-contain p-1 [scrollbar-width:none]`

/** The thin rule between two groups of the bar, 13px with its air (lib/barTools.ts). A
 *  phone gives its margins to the buttons, so "…" is never cut off. */
export function BarSeparator() {
  return <span aria-hidden className="mx-0 h-5 w-px flex-none bg-line sm:mx-1.5" />
}
