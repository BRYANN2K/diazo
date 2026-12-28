import { create } from 'zustand'

/**
 * The comment one points at: its pin or its row is under the pointer, or has the
 * focus of the keyboard. Its ink shows meanwhile (src/components/CanvasInk.tsx).
 */
interface Pointed {
  hovered: string | null
  focused: string | null
}

export const usePointed = create<Pointed>(() => ({ hovered: null, focused: null }))

function leave(by: keyof Pointed, id: string) {
  usePointed.setState((now) => (now[by] === id ? { [by]: null } : now))
}

/** Handlers for whatever stands for a comment: its pin, its row in the list. */
export const pointing = (id: string) => ({
  /* a finger has no hover: it opens the thread, which shows the ink */
  onPointerEnter: (e: { pointerType: string }) => {
    if (e.pointerType !== 'touch') usePointed.setState({ hovered: id })
  },
  onPointerLeave: () => leave('hovered', id),
  onFocus: (e: { currentTarget: Element }) => {
    if (e.currentTarget.matches(':focus-visible')) usePointed.setState({ focused: id })
  },
  onBlur: () => leave('focused', id),
})

/** What stood for it is gone, and no pointer will say that it left. */
export function stopPointing(id: string) {
  leave('hovered', id)
  leave('focused', id)
}
