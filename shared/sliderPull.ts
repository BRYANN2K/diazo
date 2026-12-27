import { isSliderVariable } from './sliders.ts'

/**
 * What somebody who pulls sliders tells the room: each value that shows on their
 * screen and is not saved yet. It is presence, like a cursor, and one message
 * holds the whole hand, so one that is lost is made up for by the next.
 */
export interface PulledSlider {
  frameId: string
  /** the custom property, with its two hyphens */
  variable: string
  /** the text of the variable */
  text: string
  /** the hand has let go of it, and its save is on the way */
  kept?: true
}

export const MAX_PULL_FRAMES = 20
/** Twenty frames under the hand, and the twenty it has just let go of. */
export const MAX_PULLS = 40
const MAX_CHARS = 200

function readPulled(value: unknown): PulledSlider | null {
  if (!value || typeof value !== 'object') return null
  const { frameId, variable, text, kept } = value as Record<string, unknown>
  if (typeof frameId !== 'string' || typeof variable !== 'string' || typeof text !== 'string') return null
  if (variable.length > MAX_CHARS || text.length > MAX_CHARS || !isSliderVariable(variable)) return null
  return { frameId, variable, text, ...(kept === true ? { kept } : {}) }
}

/** What a client says it pulls, once checked: only what can be a slider of a frame that `isFrame`
 *  knows. Null when the message is not one, or has too much in it. */
export function readPulledSliders(value: unknown, isFrame: (id: string) => boolean): PulledSlider[] | null {
  if (!Array.isArray(value) || value.length > MAX_PULLS) return null
  const pulls = value.map(readPulled).filter((pulled) => pulled !== null && isFrame(pulled.frameId)) as PulledSlider[]
  return new Set(pulls.map((pulled) => pulled.frameId)).size > MAX_PULL_FRAMES ? null : pulls
}
