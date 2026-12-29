import * as React from 'react'

/* A panel at the side of a computer is a sheet on a phone: at 900px the page takes
   one out and builds the other. A dialog opened from it lives in it, with what was
   typed and the request on its way, and would go with it. So a panel that goes away
   stays built, out of sight, until the last dialog opened from it is closed. The
   dialog itself is drawn in the body of the page, and does not notice.

   `Modal` and `ConfirmDialog` do their part by themselves: a new dialog has
   nothing to do. A menu, a list or a sheet keeps nothing. */

interface Keeper {
  /** the panel is only there for its dialogs */
  aside: boolean
  /** a dialog is open: returns what says that it is gone */
  hold: () => () => void
}

const KeeperContext = React.createContext<Keeper | null>(null)

/** Round what is only there on one side of 900px. `shown` says that this is that side;
 *  what else opens or closes the panel is its own affair, and ends its dialogs as ever.
 *  Whoever draws a column hides it while it is not `shown`; a sheet hides itself.
 *
 *  A column is there again when the window comes back. A sheet is not: it closes when the
 *  window leaves it, and a width never opens one. `onLeft` says that these are sheets, and
 *  closes them (the same function each time). It is called as soon as no dialog needs them,
 *  and before they are drawn again: until then they stay out of sight, on both sides. */
function KeepsDialogs({ shown, onLeft, children }: { shown: boolean; onLeft?: () => void; children: React.ReactNode }) {
  const [open, setOpen] = React.useState(0)
  const [left, setLeft] = React.useState(!shown)
  if (!shown && !left) setLeft(true)
  React.useLayoutEffect(() => {
    if (!left || open) return
    onLeft?.()
    // eslint-disable-next-line react/set-state-in-effect -- only once the store says that the sheets are closed
    if (shown) setLeft(false)
  }, [left, open, shown, onLeft])
  const aside = onLeft ? left : !shown
  const keeper = React.useMemo<Keeper>(
    () => ({
      aside,
      hold: () => {
        setOpen((count) => count + 1)
        return () => setOpen((count) => count - 1)
      },
    }),
    [aside],
  )
  if (aside && !open) return null
  return <KeeperContext value={keeper}>{children}</KeeperContext>
}

/** The panel round this one is only there for its dialogs, and must not be seen. */
const useSetAside = (): boolean => React.useContext(KeeperContext)?.aside ?? false

/** What a dialog was opened from: the button that has the keyboard, or the button of the
 *  menu whose row was chosen, which goes with its menu. */
function openerNow(): HTMLElement | null {
  const focused = document.activeElement
  if (!(focused instanceof HTMLElement)) return null
  const button = focused.closest('[role="menu"]')?.getAttribute('aria-labelledby')
  return button ? document.getElementById(button) : focused
}

/** The first thing in the content of a dialog: there as long as it is, its way out
 *  included. When the panel changed place meanwhile, it gives the keyboard back to the
 *  button that opened the dialog; if that is not on screen any more nothing takes it,
 *  and the canvas has it. */
function HoldsPanel() {
  const keeper = React.useContext(KeeperContext)
  const hold = React.useRef(keeper?.hold)
  const opener = React.useRef<HTMLElement | null>(null)
  const aside = keeper?.aside ?? false
  const before = React.useRef(aside)
  const moved = React.useRef(false)
  React.useLayoutEffect(() => {
    opener.current ??= openerNow()
    return hold.current?.()
  }, [])
  React.useEffect(() => {
    if (aside !== before.current) moved.current = true
  }, [aside])
  React.useEffect(
    () => () => {
      if (!moved.current) return
      /* after the dialog has let go of the keyboard */
      window.setTimeout(() => {
        if (document.activeElement === document.body) opener.current?.focus({ preventScroll: true })
      })
    },
    [],
  )
  return null
}

export { KeepsDialogs, HoldsPanel, useSetAside }
