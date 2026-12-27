import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest'
import type { Page } from 'puppeteer-core'
import { findBrowserPath } from '../server/screenshot.ts'
import { en } from '../src/lib/i18n/en/index.ts'
import type { Locale } from '../src/lib/i18n/locale.ts'
import { ptBR } from '../src/lib/i18n/pt-BR/index.ts'
import { nextFrames } from './browser.ts'
import { cutWords } from './cutWords.ts'
import { EditorRig, type EditorPerson } from './editorRig.ts'
import { createFrame, editFrame, isChatTurn, RunBoard, startDesign } from './runRig.ts'

/* What the two files that read the words of the interface share: the canvases, the
   windows, and the reading (tests/cutWords.ts says what counts as cut). The screens
   with the column at the right are in tests/cutWordsRightBrowser.test.ts, the others in
   tests/cutWordsBrowser.test.ts. To cover a new screen, add it to one of the two with
   the windows where it shows something of its own; what the test types into the app
   goes in TYPED. */

const LOCALES: Locale[] = ['en', 'pt-BR']

/** A window, and what this browser keeps about the layout. */
export interface View {
  width: number
  kept?: Record<string, string>
}
export const WIDE: View = { width: 1440 }
/** The two columns are as wide there as at 1440 (tests/editorShell.test.ts): only what
 *  lies between them has less room. */
export const MIDDLE: View = { width: 1024 }
export const PHONE: View = { width: 375 }
/* the column at the right and its head give way in a small window: 317px, 294px,
   then the least there is, 268px */
const FLOATING = { 'doop:panel-layout': 'floating' }
export const NARROW: View[] = [
  { width: 901 },
  { width: 926, kept: FLOATING },
  { width: 901, kept: { ...FLOATING, 'doop:rulers': '1' } },
]

/* a folder to leave a picture of every screen in */
const SHOTS = process.env.CUT_SHOTS

/* what a person or an agent wrote here: a name, a message. It may end in "…" */
export const PERSON = 'Wilhelmina Featherstonehaugh'
export const EMAIL = 'wilhelmina.featherstonehaugh@test.dev'
export const CANVAS = 'Quarterly marketing site for the northern region'
export const FRAME = 'Landing page with the long hero and two calls to action'
const PHONE_FRAME = `${FRAME}, on a phone`
export const QUESTION = 'Make the landing page warmer and keep one call to action'
const ANSWER = 'The landing page is warmer.'
export const ASKING = 'A card that asks'
export const REMARK = 'The button is too close to the title'
/* the page's own name, which gives way first at the head of the column */
const PAGE = 'Page 1'
/* a second canvas, with 99 comments */
export const BUSY = 'Ninety-nine notes'
/* a third canvas: what the settings of an element have to say at their longest */
export const SETTINGS = 'Settings at their longest'
/* a fourth canvas: a rule that a person wrote and a note that an agent kept */
export const REMEMBERED = 'What this canvas remembers'
export const RULE = 'Buttons and calls to action on every page of the northern region'
export const RULE_TEXT = 'One call to action a page, in the warm red, never two of them side by side'
export const AGENT = 'Studio agent on the laptop of the northern region'
export const NOTE = 'Prefer warm tones and rounder corners, because the last round felt cold beside the pictures'
const WRAPPER = 'a-class-name-that-goes-on-and-on'
const TOKEN = 'color-primary-call-to-action-warm'
export const FACES: Record<string, string> = {
  'a text with borders': `<h1 data-doop-id="eltext" data-doop-name="${FRAME}" style="font:800 128px/1.05 Geist;border:100px dashed #aa3311;border-bottom-width:1px;padding:10px 200px 30px 1000px;color:var(--${TOKEN})">Hello</h1>`,
  'an image': `<div class="${WRAPPER}"><img data-doop-id="elpict" data-doop-name="${FRAME}" style="width:1440.55px;height:120px;object-fit:cover;background:rgb(1,2,3)" src="data:image/gif;base64,R0lGODlhAQABAAAAACw="></div>`,
  'a column of boxes': `<div data-doop-id="elflex" style="display:flex;flex-direction:column-reverse;flex-wrap:wrap;gap:1000px 1200px;overflow:hidden"><p>One</p><p>Two</p></div>`,
  'a grid': `<div data-doop-id="elgrid" style="display:grid;grid-template-columns:1fr 1fr;gap:1000px 1200px"><p>One</p><p>Two</p></div>`,
}
const WIRES = [
  { on: 'key:ArrowRight', action: 'scroll-to:#one' },
  { on: 'delay:600000', action: 'overlay:gone', transition: 'push-right', duration: 5000 },
  { on: 'press', action: 'url:https://test.dev' },
  { on: 'hover', action: 'close-overlay' },
]
const LONGEST = `<!doctype html><html><head></head><body style="margin:0;display:flex;flex-direction:column;gap:1000px 20px">${Object.values(FACES).join('')}<a data-doop-id="elwire" data-doop-interactions='${JSON.stringify(WIRES)}'>Wired</a></body></html>`
/* the sentence of a tool's line, the one text of ours that ends in "…" when the room is
   short: its own words alone are let be, so the name, the key and the buttons are not */
const TOOL_SENTENCES = [
  en.stage.howPathDrawn,
  ptBR.stage.howPathDrawn,
  ...[en, ptBR].map(({ tune }) => tune.askHow.replace('{name}', 'Diazo')),
]
/* what an agent may call its sliders, and an option as long as one may be */
export const SLIDERS = [
  'Height of the water at the foot of the mountain',
  'Zeit',
  'Colour of the water in the evening',
  'Name on the sign over the door',
]
export const WEATHERS = ['Snow on the mountain top', 'Clear sky']
/* what one may type to ask for a slider, and what the agent says when none came */
export const WANTED = 'the colour of the evening sky over the mountain, and the sea'
export const REFUSAL =
  'There is no sky on this page: the picture ends at the top of the mountain, and I left it as it is until you say more.'
const TYPED = [
  WANTED,
  REFUSAL,
  ...SLIDERS,
  ...WEATHERS,
  ...TOOL_SENTENCES,
  SETTINGS,
  WRAPPER,
  TOKEN,
  PAGE,
  BUSY,
  ASKING,
  REMEMBERED,
  RULE,
  RULE_TEXT,
  AGENT,
  NOTE,
  PERSON,
  'Wilhelmina',
  EMAIL,
  CANVAS,
  PHONE_FRAME,
  /* the same, as Layers shortens it for the name of an element */
  `${FRAME}, …`,
  FRAME,
  QUESTION,
  ANSWER,
  REMARK,
  /* the name of the agent on a card above the bar, with its dot: it gives way before the time and the state */
  'Diazo ·',
]

/** `kept`: what this browser has besides the layout. */
export type Visit = (path: string, kept?: Record<string, string>) => Promise<Page>

export interface Screen {
  open: (visit: Visit, words: Words) => Promise<Page>
  /** the windows where it shows something that no other screen, and no other window, shows */
  views: View[]
  /** a menu closes when its page loses the focus, and a page that opens takes it: read one at a time */
  focus?: boolean
}

/** The canvases that the screens show, and the ways to them. */
export class Words {
  private constructor(
    readonly rig: EditorRig,
    readonly person: EditorPerson,
    readonly board: RunBoard,
    readonly frameId: string,
    readonly runId: string,
    readonly busy: RunBoard,
    readonly longest: RunBoard,
    readonly longestId: string,
    readonly remembered: RunBoard,
  ) {}

  static async start(): Promise<Words> {
    const rig = await EditorRig.start()
    const person = await rig.signUp(EMAIL, PERSON)
    await rig.stub.connect(person.client)
    const board = await RunBoard.open(person.client, CANVAS)
    const frameId = (await board.addFrame(FRAME)).id
    const busy = await RunBoard.open(person.client, BUSY)
    const longest = await RunBoard.open(person.client, SETTINGS)
    const remembered = await RunBoard.open(person.client, REMEMBERED)
    const frames = `/api/canvases/${longest.canvasId}/frames`
    const made = await person.client.post(frames, { name: FRAME, width: 1440, height: 900, html: LONGEST })
    const longestId = ((await made.json()) as { id: string }).id
    await person.client.post(`/api/canvases/${longest.canvasId}/tokens`, {
      tokens: [{ name: TOKEN, type: 'color', value: '#aa3311' }],
    })
    rig.stub.says((turn) => {
      if (isChatTurn(turn)) return { calls: [startDesign(QUESTION, [frameId])] }
      return turn.since.length === 0
        ? { calls: [editFrame(frameId, `<h1>${FRAME}</h1>`, `<h1>Warmer</h1>`), createFrame(PHONE_FRAME)] }
        : { text: ANSWER }
    })
    const runId = (await board.runOf(await board.ask(QUESTION), 'needs_review', 'done')).id
    await board.comment(REMARK)
    return new Words(rig, person, board, frameId, runId, busy, longest, longestId, remembered)
  }

  async openCanvas(visit: Visit, query = '', on = this.board, name = CANVAS, asked = {}): Promise<Page> {
    const page = await visit(`/c/${on.canvasId}${query}`, asked)
    await page.waitForSelector('[data-editor-bar]')
    await page.waitForFunction(
      (name) => document.querySelector('[data-canvas-title]')?.textContent?.includes(name),
      {},
      name,
    )
    return page
  }

  /** What is wrong with a screen in one window, each line with its width before it. */
  async problemsAt({ width, kept }: View, name: string, screen: Screen, locale: Locale): Promise<string[]> {
    const viewport = { width, height: width === PHONE.width ? 812 : 900 }
    const page = await screen.open(async (path, more) => {
      const opened = await this.person.visit(path, viewport, locale, { ...kept, ...more })
      opened.setDefaultTimeout(15_000)
      return opened
    }, this)
    await settled(page)
    if (SHOTS) await page.screenshot({ path: `${SHOTS}/${name} ${locale} ${width}${kept ? ' floating' : ''}.png` })
    const names = [...TYPED, this.runId, `${FRAME}, ${PHONE_FRAME}`, `${PHONE_FRAME}, ${FRAME}`]
    return [...(await cutWords(page, names)), ...(await cutFigures(page))].map((problem) => `${width}px: ${problem}`)
  }
}

/** The faces are in, what enters has entered, and the page holds still. */
async function settled(page: Page): Promise<void> {
  await page.waitForNetworkIdle({ idleTime: 300, concurrency: 2 })
  await page.evaluate(async () => {
    await document.fonts.ready
    const entrances = document
      .getAnimations()
      .filter((one) => Number.isFinite(one.effect?.getComputedTiming().endTime ?? Infinity))
    await Promise.allSettled(entrances.map((one) => one.finished))
  })
  await nextFrames(page)
}

/** The figures of the settings that their field hides: a name or an address may be longer than its field. */
const cutFigures = (page: Page) =>
  page.$$eval('[data-right-column] input:not([type="color"])', (all) =>
    (all as HTMLInputElement[])
      .filter((el) => /^[-#\d.]/.test(el.value) && el.scrollWidth > el.clientWidth + 1)
      .map((el) => `"${el.value}" is cut in ${el.getAttribute('aria-label')}`),
  )

/** No word of the interface is cut on these screens, and nothing sticks out of its row or
 *  of the window, in both languages. */
export function describeWords(
  title: string,
  screens: Record<string, Screen>,
  prepare: (words: Words) => Promise<unknown> = async () => {},
): void {
  describe.skipIf(!findBrowserPath())(title, { timeout: 60_000 }, () => {
    let words: Words

    beforeAll(async () => {
      words = await Words.start()
      await prepare(words)
    }, 120_000)
    afterEach(() => words?.rig.closePages())
    afterAll(() => words?.rig.stop())

    const cases = LOCALES.flatMap((locale) => Object.keys(screens).map((screen) => ({ screen, locale })))
    it.each(cases)('are whole on $screen, in $locale', async ({ screen, locale }) => {
      const one = screens[screen]!
      const read = (view: View) => words.problemsAt(view, screen, one, locale)
      const problems: string[] = []
      if (one.focus) for (const view of one.views) problems.push(...(await read(view)))
      else problems.push(...(await Promise.all(one.views.map(read))).flat())
      expect(problems, problems.join('\n')).toEqual([])
    })
  })
}
