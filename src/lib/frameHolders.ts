import { useMemo } from 'react'
import type { Presence } from '../../shared/types'
import { frameNote, type FrameNote } from './frameRuns'
import { useMyself, whoIs, type Myself, type Who } from './presence'
import { useStore } from './store'

/** Somebody who holds a frame: an agent that draws it, or a person who picked it. */
export interface Holder {
  key: string
  who: Who
  name: string
  /** you, in this tab: the only one whose squares can be pulled */
  here?: boolean
}

/* the first one gives the squares of the frame their colour */
const HOLDING_ORDER: readonly Who[] = ['agent', 'you', 'others']

interface HeldFrame {
  frameId: string
  presences: Readonly<Record<string, Presence>>
  /** what the agents' runs say of it: the agent it names draws it now, or is done with it */
  note: FrameNote | undefined
  /** the frame itself is what you picked in this tab, not something in it */
  picked: boolean
  me: Myself
}

/** Everybody who holds a frame, once each: the agents, you, then the others. */
export function frameHolders({ frameId, presences, note, picked, me }: HeldFrame): Holder[] {
  const holders = new Map<string, Holder>()
  const add = (holder: Holder) => {
    if (!holders.has(holder.key)) holders.set(holder.key, holder)
  }
  if (note?.kind === 'drafting') add({ key: `agent:${note.agent}`, who: 'agent', name: note.agent })
  if (picked) add({ key: me.userId ?? me.clientId, who: 'you', name: me.name, here: true })
  for (const p of Object.values(presences)) {
    if (p.activeFrameId !== frameId || p.clientId === me.clientId) continue
    const who = whoIs(p, me)
    if (who === 'agent') {
      /* its presence stays on the last frame it wrote, even once it left it to be reviewed */
      if (p.name !== note?.agent) add({ key: `agent:${p.name}`, who, name: p.name })
    } else add({ key: p.userId ?? p.clientId, who, name: p.name })
  }
  return [...holders.values()].sort((a, b) => HOLDING_ORDER.indexOf(a.who) - HOLDING_ORDER.indexOf(b.who))
}

export function useFrameHolders(frameId: string, picked: boolean): Holder[] {
  const me = useMyself()
  const presences = useStore((s) => s.presences)
  const note = useStore((s) => frameNote(s, frameId))
  return useMemo(() => frameHolders({ frameId, presences, note, picked, me }), [frameId, presences, note, picked, me])
}
