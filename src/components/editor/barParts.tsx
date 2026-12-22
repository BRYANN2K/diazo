/* The bar's shared measures (Abyss, compact): the editor bar and Review
   Ink's bar are the same 44px glass with the same 36px buttons. */

/** A 36px round button of the bar (32px wide on a phone, so the row fits):
 *  the icon at 18px, a tooltip with its key. */
export const barButton =
  'relative z-[1] size-9 min-h-9 min-w-9 rounded-pill text-ink-2 hover:bg-transparent hover:text-ink aria-pressed:text-ink max-sm:w-8 max-sm:min-w-8 sm:size-9 sm:min-h-9 sm:min-w-9 [&_svg]:size-[18px]'

/** Talk and Ask: 36px pills with a 16px glyph and a 13px label; a phone
 *  keeps the glyph only, on a 32px disc, so the whole bar fits 390px. */
export const askPill =
  'press h-9 flex-none gap-1.5 rounded-pill pr-3 pl-2.5 text-body max-sm:size-8 max-sm:justify-center max-sm:px-0 [&_svg]:size-4'

/** The bar's surface: 44px of glass, 4px in from its buttons. */
export const barSurface =
  'glass pointer-events-auto h-11 max-w-[calc(100vw-16px)] gap-1 overflow-x-auto max-sm:gap-0.5 overscroll-x-contain rounded-pill p-1 [scrollbar-width:none]'

/** The thin rule between the bar's groups: Talk and Ask | the tools | "…". A
 *  phone gives its margins to the buttons, so "…" is never cut off. */
export function BarSeparator() {
  return <span aria-hidden className="mx-0 h-5 w-px flex-none bg-line sm:mx-1.5" />
}
