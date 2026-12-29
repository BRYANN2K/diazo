import { useEffect } from 'react'
import { askEnded, askNotice, hasJustEnded } from '../lib/askNotice'
import { t } from '../lib/i18n'
import { useStore } from '../lib/store'

/** Say once, in each open tab of the person who asked, what an ask ended with. A run that was
 *  over when the page opened says nothing. */
export function useAskNotice(account: string | undefined) {
  useEffect(() => {
    if (!account) return
    const told = new Set<string>()
    return useStore.subscribe((s, prev) => {
      if (s.runs === prev.runs || s.canvas?.id !== prev.canvas?.id) return
      for (const run of s.runs) {
        const before = prev.runs.find((r) => r.id === run.id)
        if (!hasJustEnded(run, before)) continue
        const ended = askEnded(run, s.comments, { me: account, reviews: s.reviews, told })
        if (!ended) continue
        ended.told.forEach((one) => told.add(one))
        s.pushNotice(askNotice(ended, t), { long: true, undo: ended.undo })
      }
    })
  }, [account])
}
