import { create } from 'zustand'

/**
 * Whether there is a network, as far as this tab can tell. The browser says when it has
 * lost its own, and not when the server is out of reach: so the last request of a comment
 * counts too, and the room of the open canvas once it was joined.
 */
interface Connection {
  browser: boolean
  /** the last request got an answer, whatever it said */
  server: boolean
  /** false once the open canvas lost its room (ws.ts) */
  room: boolean
}

export const useConnection = create<Connection>(() => ({
  browser: typeof navigator === 'undefined' || navigator.onLine !== false,
  server: true,
  room: true,
}))

const isLost = ({ browser, server, room }: Connection) => !browser || !server || !room

export const hasNoConnection = () => isLost(useConnection.getState())
export const useNoConnection = () => useConnection(isLost)

/** What was just learned. Nothing is said twice. */
export function setConnection(now: Partial<Connection>) {
  const before = useConnection.getState()
  if (Object.entries(now).some(([part, is]) => before[part as keyof Connection] !== is)) useConnection.setState(now)
}

window.addEventListener('online', () => setConnection({ browser: true }))
window.addEventListener('offline', () => setConnection({ browser: false }))
