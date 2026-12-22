/** The wide sheet of a library's panels (an item, the settings, the inbox).
 *  Its width goes on the same `data-[side]` variant the Sheet sizes itself
 *  with, or the Sheet's own three quarters and 24rem cap win. On a phone it
 *  fills the screen, so it has no corner to round. */
export const LIBRARY_SHEET =
  'overflow-y-auto p-4 sm:p-5 data-[side=right]:sm:max-w-none max-sm:data-[side=right]:rounded-none'
