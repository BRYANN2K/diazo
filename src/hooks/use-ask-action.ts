import { useState } from 'react'
import { useT } from '../lib/i18n'
import { actionProblem } from '../lib/runActions'

export interface AskAction {
  busy: boolean
  /** why the last press did not go through, in words */
  problem: string | undefined
  /** one press at a time: another while it is on its way does nothing */
  act: (send: () => Promise<unknown>) => void
}

/** What a button of Ask sends, and why it did not go through. The words leave
 *  with the next press, and once there is nothing left to press (`can`). */
export function useAskAction(can: boolean): AskAction {
  const t = useT()
  const [busy, setBusy] = useState(false)
  const [problem, setProblem] = useState<string>()
  if (problem && !can) setProblem(undefined)

  const act = (send: () => Promise<unknown>) => {
    if (busy) return
    setBusy(true)
    setProblem(undefined)
    send()
      .catch((err: unknown) => setProblem(actionProblem(err, t)))
      .finally(() => setBusy(false))
  }
  return { busy, problem, act }
}

/** Several requests of one press: all of them are over before it fails with
 *  the first that did, so the next press sends only what is left. */
export async function sendAll(requests: readonly Promise<unknown>[]): Promise<void> {
  const failed = (await Promise.allSettled(requests)).find((one) => one.status === 'rejected')
  if (failed) throw failed.reason
}
