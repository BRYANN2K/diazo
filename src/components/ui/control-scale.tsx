import * as React from 'react'

/* The two heights of a button and of a field (docs/design/interface.md, Shape,
   space and depth): 36px on a page and in a dialog, 28px in the editor. The
   canvas page says that it is the editor, and a dialog opened over it says that
   it is not: a context goes through a portal, where a class on an ancestor
   would stop. A piece that is always small (`size="sm"`, a chip, a glyph) does
   not read it. */
type Scale = 'page' | 'editor'

const ScaleContext = React.createContext<Scale>('page')

function ControlScale({ scale, children }: { scale: Scale; children: React.ReactNode }) {
  return <ScaleContext.Provider value={scale}>{children}</ScaleContext.Provider>
}

const useControlScale = (): Scale => React.useContext(ScaleContext)

/* A tall control by scale, from 900px up. Under it, a control keeps the height
   its own `h-*` gives it, with corners of 8 above 30px. */
const TALL: Record<Scale, string> = {
  page: 'rounded-control md:h-9',
  editor: 'rounded-control md:h-7 md:rounded-row',
}

export { ControlScale, useControlScale, TALL, type Scale }
