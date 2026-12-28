import type { Page } from 'puppeteer-core'
import { nextFrames } from './browser'

/* A stand-in for the speech recognition of a browser: no test has a microphone. */

interface Ears {
  /** the one that listens now */
  ear: unknown
  /** the last one, which may still give words back after it was told to stop */
  last: { onresult: ((e: unknown) => void) | null; onend: (() => void) | null }
  started: number
}

/** Before the page loads. */
export const installEar = (page: Page) =>
  page.evaluateOnNewDocument(() => {
    class Ear {
      onresult: ((e: unknown) => void) | null = null
      onend: (() => void) | null = null
      onerror = null
      start() {
        const { started = 0 } = window as unknown as Partial<Ears>
        Object.assign(window, { ear: this, last: this, started: started + 1 })
      }
      stop() {
        Object.assign(window, { ear: null })
        this.onend?.()
      }
      abort() {
        Object.assign(window, { ear: null })
      }
    }
    Object.assign(window, { SpeechRecognition: Ear, webkitSpeechRecognition: Ear })
  })

export const listens = (page: Page) => page.evaluate(() => !!(window as unknown as Ears).ear)
export const sessions = (page: Page) => page.evaluate(() => (window as unknown as Ears).started)

/** What the browser heard, also words that come late, once it was told to stop. */
export async function hear(page: Page, words: string) {
  await page.evaluate((transcript) => {
    const { last } = window as unknown as Ears
    last.onresult?.({ resultIndex: 0, results: [Object.assign([{ transcript }], { isFinal: true })] })
  }, words)
  await nextFrames(page)
}

/** A long silence: the browser ends the session by itself. */
export async function fallSilent(page: Page) {
  await page.evaluate(() => {
    const ears = window as unknown as Ears
    ears.ear = null
    ears.last.onend?.()
  })
  await nextFrames(page)
}
