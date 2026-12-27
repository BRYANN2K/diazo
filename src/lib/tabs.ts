import { nanoid } from 'nanoid'

/**
 * Which tabs of this browser are open. A tab holds a lock with its name for as long as it
 * lives, and the browser lets go of it whatever ends the tab, a crash included. Where there
 * are no locks (a page that is not on https), a tab that does not answer is a closed one.
 */

/** This tab, from its load to its end: a reload is another one. */
export const TAB = nanoid(8)

const ANSWER_MS = 1_500
const lockOf = (tab: string) => `doop:tab:${tab}`
const locks = typeof navigator === 'undefined' ? undefined : navigator.locks

type Call = { kind: 'who'; tab: string } | { kind: 'here'; tab: string } | { kind: 'go' }

const wire = typeof BroadcastChannel === 'undefined' ? null : new BroadcastChannel('doop:tabs')
const heard = new Set<(call: Call) => void>()
wire?.addEventListener('message', (e: MessageEvent<Call>) => {
  if (e.data.kind === 'who' && e.data.tab === TAB) wire.postMessage({ kind: 'here', tab: TAB } satisfies Call)
  for (const hear of heard) hear(e.data)
})

/** Hold the name of this tab. A page the browser put aside (Back and Forward) holds nothing. */
export function holdTab() {
  void locks?.request(lockOf(TAB), { ifAvailable: true }, (lock) => (lock ? new Promise(() => {}) : undefined))
}

/** Run `take` when that tab is closed. Two tabs never run it for the same one at once. */
export async function whenClosed(tab: string, take: () => void): Promise<void> {
  if (tab === TAB) return
  if (locks) return locks.request(lockOf(tab), { ifAvailable: true }, (lock) => (lock ? take() : undefined))
  if (await hasNoAnswer(tab)) take()
}

function hasNoAnswer(tab: string): Promise<boolean> {
  if (!wire || !tab) return Promise.resolve(true)
  return new Promise((resolve) => {
    const settle = (isClosed: boolean) => {
      clearTimeout(timer)
      heard.delete(hear)
      resolve(isClosed)
    }
    const hear = (call: Call) => call.kind === 'here' && call.tab === tab && settle(false)
    const timer = setTimeout(() => settle(true), ANSWER_MS)
    heard.add(hear)
    wire.postMessage({ kind: 'who', tab } satisfies Call)
  })
}

/** Tell the other tabs that the server answers. */
export const callTabs = () => wire?.postMessage({ kind: 'go' } satisfies Call)

export function onCalled(run: () => void) {
  heard.add((call) => call.kind === 'go' && run())
}
