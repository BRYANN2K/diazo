import { isSliderVariable } from './sliders.ts'

/**
 * What somebody who pulls sliders tells the room: each value that shows on their
 * screen and is not saved yet, with the frames that show it. It is presence, like a
 * cursor, and one message holds the whole hand, so one that is lost is made up for
 * by the next.
 */
export interface PulledSlider {
  /** the custom property, with its two hyphens */
  variable: string
  /** the text of the variable */
  text: string
  /** every frame that shows it: a value that goes to fifty is said once */
  frameIds: string[]
  /** the hand has let go of it, and its save is on the way */
  kept?: true
}

/** The frames of one message, over all its values. Those past it are seen once they are saved. */
export const MAX_PULL_FRAMES = 500
export const MAX_PULLS = 40
const MAX_CHARS = 200

function readPulled(value: unknown, isFrame: (id: unknown) => boolean): PulledSlider | null {
  if (!value || typeof value !== 'object') return null
  const { variable, text, frameIds, kept } = value as Record<string, unknown>
  if (typeof variable !== 'string' || typeof text !== 'string' || !Array.isArray(frameIds)) return null
  if (variable.length > MAX_CHARS || text.length > MAX_CHARS || !isSliderVariable(variable)) return null
  if (frameIds.length > MAX_PULL_FRAMES) return null
  const known = [...new Set(frameIds as unknown[])].filter(isFrame) as string[]
  return known.length ? { variable, text, frameIds: known, ...(kept === true ? { kept } : {}) } : null
}

/** What a client says it pulls, once checked: only what can be a slider of the frames in `frameIds`.
 *  Null when the message is not one, or has too much in it. */
export function readPulledSliders(value: unknown, frameIds: ReadonlySet<string>): PulledSlider[] | null {
  if (!Array.isArray(value) || value.length > MAX_PULLS) return null
  const pulls = value
    .map((one) => readPulled(one, (id) => frameIds.has(id as string)))
    .filter((pulled) => pulled !== null)
  return pulls.reduce((sum, pulled) => sum + pulled.frameIds.length, 0) > MAX_PULL_FRAMES ? null : pulls
}
