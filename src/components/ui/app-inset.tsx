import { createContext, useContext, type CSSProperties, type ReactNode } from 'react'

/* What lies across the top of the window, over every page: the tabs of the desktop
   app, or the banner of somebody signed in as another person. A page starts under it
   by `--app-inset`; a menu is in the body, out of reach of that variable, and asks here. */

const Inset = createContext(0)

/** The page under a strip of this height, in px. The only place that says it. */
export function UnderStrip({ height, children }: { height: number; children: ReactNode }) {
  return (
    <Inset.Provider value={height}>
      <div
        className="h-dvh overflow-auto"
        style={{ paddingTop: height, '--app-inset': `${height}px` } as CSSProperties}
      >
        {children}
      </div>
    </Inset.Provider>
  )
}

/** How tall the strip over the page is, 0 with none. */
export const useStripHeight = () => useContext(Inset)

/** The `collisionPadding` of what floats over a page: `air` px from the edges of the
 *  window, and from the strip where there is one. */
export function useStripPadding(air: number) {
  return { top: useStripHeight() + air, right: air, bottom: air, left: air }
}
