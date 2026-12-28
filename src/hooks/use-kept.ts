import { useContext, useState } from 'react'
import { AskHostContext } from '../components/ask/AskParts'

/* What somebody typed or chose in the comments or in Memory, and did not send or save.
   A list closes as soon as a thing is picked: nothing in it may be lost by a slip of the
   pointer. It lasts as long as the canvas is open, and no browser keeps it. */

const kept = new Map<string, unknown>()

/** Another canvas starts with nothing. */
export const forgetKept = () => kept.clear()

/** The same for what draws nothing by itself: how far a list is scrolled, the line the
 *  keyboard was on. */
export const remember = (name: string, value: unknown) => void kept.set(name, value)
export const recall = <T>(name: string) => kept.get(name) as T | undefined

/** A state that outlives its component in the column at the right, under a name of its
 *  own. In a phone's sheet it is an ordinary one. One component at a time has a name. */
export function useKept<T>(name: string | undefined, first: T): [T, (next: T | ((now: T) => T)) => void] {
  const keeps = useContext(AskHostContext).in === 'column' && name !== undefined
  const read = () => (keeps && kept.has(name) ? (kept.get(name) as T) : first)
  const [value, setValue] = useState<T>(read)
  function change(next: T | ((now: T) => T)) {
    if (!keeps) return setValue(next)
    /* what came back after the list was closed still counts */
    const to = next instanceof Function ? next(read()) : next
    kept.set(name, to)
    setValue(() => to)
  }
  return [value, change]
}
