import { create } from 'zustand'
import { roleByAgentName } from '../../shared/agents'
import { useStore } from './store'

/* The two steps of "Getting started": an agent of one's own on the canvas, then its
   first task. Nobody ticks them: what happens on the canvas does, also while the
   checklist is out of view, so the watching is not the card's. What is done stays done,
   on every canvas of this browser. */

const LS_KEY = 'doop:onboarding'

interface Progress {
  dismissed?: boolean
  connected?: boolean
  tasked?: boolean
}

function load(): Progress {
  try {
    return JSON.parse(localStorage.getItem(LS_KEY) ?? '{}') as Progress
  } catch {
    return {}
  }
}

export const useGettingStarted = create<Progress>(load)

function mark(change: Progress) {
  useGettingStarted.setState(change)
  localStorage.setItem(LS_KEY, JSON.stringify(useGettingStarted.getState()))
}

/** Put away, for good. */
export const dismissGettingStarted = () => mark({ dismissed: true })

/* Diazo and its specialists are there from the start: they are no agent of one's own */
const outside = (name: string) => name !== '' && !roleByAgentName(name)

/** Follows the canvas for as long as it is open; answers what stops it. */
export function watchGettingStarted(): () => void {
  /* another tab may have done a step since */
  useGettingStarted.setState(load(), true)
  const look = () => {
    const { tasks, presences } = useStore.getState()
    const done = useGettingStarted.getState()
    const tasked = done.tasked || tasks.some((task) => outside(task.agentName))
    const here = () => Object.values(presences).some((one) => one.kind === 'agent' && outside(one.name))
    const connected = done.connected || tasked || here()
    if (connected !== !!done.connected || tasked !== !!done.tasked) mark({ connected, tasked })
  }
  look()
  return useStore.subscribe((s, before) => {
    if (s.tasks !== before.tasks || s.presences !== before.presences) look()
  })
}
