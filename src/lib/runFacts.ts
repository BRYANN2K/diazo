import { useMemo, useState } from 'react'
import { useShallow } from 'zustand/react/shallow'
import type { Run, RunEvent } from '../../shared/runs'
import { authClient } from './auth'
import { toldBy, type FrameNames, type Reader, type RunTold } from './runWords'
import { canEditOpenCanvas, useStore } from './store'

/* What a run's words take from the canvas around it. The store changes with
   every cursor that moves and every word that streams; these hooks render
   again only when what they say changed. */

/** The canvas's frame names, the same map until one of them changes. */
export function useFrameNames(): FrameNames {
  const named = useStore(useShallow((s) => (s.canvas?.frames ?? []).flatMap((frame) => [frame.id, frame.name])))
  return useMemo(() => {
    const names = new Map<string, string>()
    for (let i = 0; i < named.length; i += 2) names.set(named[i]!, named[i + 1]!)
    return names
  }, [named])
}

const sameTold = (a: RunTold, b: RunTold) =>
  a.moved === b.moved && a.plan === b.plan && a.time?.spent === b.time?.spent && a.time?.since === b.time?.since

/** Reads the events of the runs it is given, each list once, and keeps what it
 *  said of a run for as long as it still holds. */
function teller() {
  const held = new Map<string, { run: Run; events: readonly RunEvent[]; told: RunTold }>()
  return ({ runs, runEvents }: { runs: readonly Run[]; runEvents: Readonly<Record<string, readonly RunEvent[]>> }) => {
    const all: Record<string, RunTold> = {}
    for (const run of runs) {
      const events = runEvents[run.id]
      if (!events) continue
      const was = held.get(run.id)
      if (was?.run === run && was.events === events) {
        all[run.id] = was.told
        continue
      }
      const told = toldBy(run, events)
      all[run.id] = was && sameTold(was.told, told) ? was.told : told
      held.set(run.id, { run, events, told: all[run.id]! })
    }
    return all
  }
}

/** What the events of the runs this browser follows say, by run id. */
export function useRunsTold(): Readonly<Record<string, RunTold>> {
  const [tell] = useState(teller)
  return useStore(useShallow(tell))
}

/** Who reads, the same object until that changes. */
export function useReader(): Reader {
  const { data: session } = authClient.useSession()
  const meId = session?.user.id
  const canEdit = useStore(canEditOpenCanvas)
  return useMemo(() => ({ canEdit, ...(meId ? { meId } : {}) }), [canEdit, meId])
}
