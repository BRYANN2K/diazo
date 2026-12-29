import { beforeEach, describe, expect, it } from 'vitest'
import type { Page } from 'puppeteer-core'
import { findBrowserPath } from '../server/screenshot'
import { en } from '../src/lib/i18n/en'
import type { Locale } from '../src/lib/i18n/locale'
import { ptBR } from '../src/lib/i18n/pt-BR'
import type { RightList } from '../src/lib/rightTab'
import {
  ACTIVITY,
  ANSWERS,
  ASKED_COMMENTS,
  askLine,
  answerOf,
  anAnswer,
  CANVAS_NAME,
  CARDS,
  COMMENTS,
  FRAMES,
  IMAGE,
  LAUNCHED,
  MEMORY,
  planLine,
  PROJECT,
  QUESTION_LINE,
  ROOM,
  SOME_THREADS,
  TALK,
  theCanvas,
  TYPED,
} from './agentStates'
import { nextFrames, pagePerTest } from './browser'
import { prepareCanvasPage, showCanvasPage } from './canvasPageFixture'
import { cutWords } from './cutWords'
import { installEar } from './fakeEar'

/* Everything the tab Agent may hold, and the three lists that take its place, in the real column, at the two widths it has: 320px,
   and the 268px of a small window with Floating and the rulers. Each state is opened once
   and read at both. No word of ours is cut, and nothing in the column moves sideways but
   a table or a block of code. The same rows over the real server are in
   tests/cutWordsRightBrowser.test.ts. */

const COLUMN = '[data-right-column]'
/** The window, then the column in it. */
const WIDTHS = [
  [1440, 320],
  [901, 268],
] as const
/* a folder to leave a picture of every state in */
const SHOTS = process.env.CUT_SHOTS

type AppState = ReturnType<Window['canvasPageHarness']['get']>
const set = (page: Page, state: Partial<AppState>) =>
  page.evaluate((state) => window.canvasPageHarness.set(state), state)
const press = (page: Page, selector: string) => page.locator(`${COLUMN} ${selector}`).click()
const shown = (page: Page, selector: string) => page.waitForSelector(`${COLUMN} ${selector}`, { visible: true })

/** What scrolls down in the column and would also move sideways. */
const sideways = (page: Page) =>
  page.$eval(COLUMN, (column) =>
    [column, ...column.querySelectorAll('*')]
      .filter((el) => el === column || /auto|scroll/.test(getComputedStyle(el).overflowY))
      /* the placeholder is drawn over the field, and the field's own cannot be seen */
      .filter((el) => el.localName !== 'textarea')
      .filter((el) => el.scrollWidth > el.clientWidth + 1)
      .map((el) => `<${el.localName} class="${el.className}"> moves sideways by ${el.scrollWidth - el.clientWidth}px`),
  )

/** The typed words that end in "…" in the column, with nothing under the pointer that says them whole. */
const untold = (page: Page) =>
  page.$eval(COLUMN, (column) => {
    const contentRight = (el: Element) => {
      const { paddingRight, borderRightWidth } = getComputedStyle(el)
      return el.getBoundingClientRect().right - Number.parseFloat(paddingRight) - Number.parseFloat(borderRightWidth)
    }
    return [...column.querySelectorAll<HTMLElement>('*')]
      .filter((el) => {
        const { textOverflow, webkitLineClamp } = getComputedStyle(el)
        /* to a part of a pixel: scrollWidth is a whole number */
        const words = document.createRange()
        words.selectNodeContents(el)
        const cut = textOverflow === 'ellipsis' && words.getBoundingClientRect().right > contentRight(el) + 1 / 64
        return (cut || (webkitLineClamp !== 'none' && el.scrollHeight > el.clientHeight + 3)) && el.checkVisibility()
      })
      .filter((el) => !el.closest('[title]')?.getAttribute('title')?.includes(el.textContent.trim()))
      .map((el) => `"${el.textContent}" is cut, and nothing says it whole`)
  })

interface State {
  /** brings it in view, from the one before */
  open: (page: Page) => Promise<unknown>
  /** puts away what must not stay for the next one */
  close?: (page: Page) => Promise<unknown>
}

const PENDING = '[data-run-frame="pending"]'
/** The conversation, on what the agent answered. */
const answered = (key: keyof typeof ANSWERS, ready: string, lines = [QUESTION_LINE]): State => ({
  async open(page) {
    await set(page, { askView: 'ask', ...anAnswer(ANSWERS[key], lines) })
    await shown(page, ready)
  },
})
const oneRun = (key: keyof typeof CARDS, ready = '[data-run-line]'): State => ({
  async open(page) {
    await press(page, `[data-run-row="${CARDS[key].run.id}"]`)
    await shown(page, `[data-run-detail="${CARDS[key].run.state}"]`)
    await shown(page, ready)
  },
  close: (page) => press(page, '[data-run-back]'),
})
const view = (askView: AppState['askView'], ready: string, more: Partial<AppState> = {}): State => ({
  async open(page) {
    await set(page, { askView, ...more })
    await shown(page, ready)
  },
})
/** The lists in the place of the tabs. Both roles are told: each reads its own. No run:
 *  the cards above the bar, which show beside a list, are read elsewhere. */
const list = (of: RightList, ready: string, more: Partial<AppState> = {}): State => ({
  async open(page) {
    await set(page, { rightList: { of, folded: false }, readerShows: 'comments', runs: [], ...more })
    await shown(page, `[data-ask-view="${of}"] ${ready}`)
  },
  close: noList,
})
const noList = (page: Page) => set(page, { rightList: null, readerShows: 'agent' })
const aMenu = (trigger: string): State => ({
  async open(page) {
    await press(page, trigger)
    await page.waitForSelector('[role="menu"], [data-model-menu]')
  },
  async close(page) {
    await page.keyboard.press('Escape')
    await page.waitForSelector('[role="menu"], [data-model-menu]', { hidden: true })
  },
})
const typed = (text: string): State => ({
  async open(page) {
    await press(page, '[data-ask-field] textarea')
    await page.keyboard.type(text)
    await shown(page, '[data-ask-menu]')
  },
  async close(page) {
    await page.keyboard.press('Escape')
    for (const _ of text) await page.keyboard.press('Backspace')
  },
})

const OUTSIDER = { clientId: 'x', name: 'Claude Code', color: '', kind: 'agent' as const }
const firstSteps = (done: Partial<AppState>): State => ({
  open: (page) => set(page, done),
})

/** What was said, and the runs: what every role reads. */
const READING: Record<string, State> = {
  'what people and the agent said': {
    async open(page) {
      await set(page, { askView: 'ask', chat: TALK, runs: [], runEvents: {} })
      await shown(page, '[data-ask-thread]')
    },
  },
  'the past conversations': {
    async open(page) {
      await set(page, { askView: 'past', chat: [...TALK, ...SOME_THREADS] })
      await shown(page, '[data-ask-recent]')
      const runs = Object.values(CARDS).slice(0, SOME_THREADS.length)
      await set(page, { runs: runs.map(({ run }, at) => ({ ...run, id: `t_${at}`, chatMessageId: `t${at}` })) })
    },
  },
  'no past conversation': view('past', '[data-ask-past-empty]', { chat: [], runs: [] }),
  'a question with choices': answered('asks', '[data-run-option]'),
  'an open plan': answered('plans', '[data-ask-plan="proposed"]', [planLine()]),
  'the list of runs': view('runs', '[data-run-row]', ROOM),
  'a run that waits for an answer': oneRun('asks', '[data-run-option]'),
  'a run that failed': oneRun('failed'),
  'the comments': list('comments', '[role="tablist"]', { comments: COMMENTS }),
  'comments an agent is on, was stopped on, and does not come for': list('comments', '[data-ask-stopped]', {
    comments: ASKED_COMMENTS,
    runs: [CARDS.comments, CARDS.commentsStopped, CARDS.notLooked, CARDS.disconnected].map(({ run }) => run),
  }),
}

/** What only somebody who can edit has. */
const EDITING: Record<string, State> = {
  'the steps of an agent at work': answered('working', '[data-ask-step="live"]', []),
  'words that are being written': answered('writing', '[data-ask-words]', []),
  'an ask that failed': answered('failed', '[data-ask-failure]', []),
  'an ask that somebody stopped': answered('stopped', '[data-ask-state="stopped"]', []),
  'a question with a free answer': answered('asksFreely', '[data-ask-state="needs_input"]'),
  'a plan being edited': {
    async open(page) {
      await READING['an open plan']!.open(page)
      await press(page, '[data-ask-plan="proposed"] > div:last-child > button:nth-of-type(2)')
      await shown(page, '[data-ask-plan] textarea')
    },
  },
  'a launched plan': {
    async open(page) {
      await set(page, { chat: [planLine(LAUNCHED), askLine()], ...ROOM })
      await shown(page, '[data-ask-plan="launched"] [data-run-option]')
      await shown(page, `[data-ask-plan="launched"] ${PENDING}`)
    },
  },
  'a plan that was replaced, and one that was dropped': {
    async open(page) {
      const old = [planLine({ status: 'revised' }), { ...planLine({ status: 'canceled' }), id: 'plan2' }]
      await set(page, { chat: [...old, askLine()], runs: [], runEvents: {} })
      await shown(page, '[data-ask-plan="canceled"]')
      await press(page, '[data-ask-plan="canceled"] [aria-expanded]')
    },
  },
  'frames to keep or to revert': answered('review', PENDING),
  'the microphone while it listens': {
    async open(page) {
      await set(page, { askView: 'ask', chat: [], runs: [] })
      await press(page, '[data-ask-mic]')
      await shown(page, '[data-ask-mic][aria-pressed="true"]')
    },
    close: (page) => press(page, '[data-ask-mic]'),
  },
  'the field with what it points at': {
    async open(page) {
      await page.evaluate(() => window.canvasPageHarness.get().select('f1'))
      await press(page, '[data-ask-field] textarea')
      await page.keyboard.type('@')
      await page.keyboard.press('ArrowDown')
      await page.keyboard.press('Enter')
      const files = await page.$(`${COLUMN} [data-ask-field] input[type="file"]`)
      await files!.evaluate((el, name) => {
        const held = new DataTransfer()
        const dot = Uint8Array.from(atob('R0lGODlhAQABAAAAACw='), (c) => c.charCodeAt(0))
        for (let at = 0; at < 2; at++) held.items.add(new File([dot], name, { type: 'image/gif' }))
        ;(el as HTMLInputElement).files = held.files
        el.dispatchEvent(new Event('change', { bubbles: true }))
      }, IMAGE)
      await page.waitForFunction(() => document.querySelectorAll('[data-ask-field] [data-ask-chip]').length === 4)
      await set(page, {
        composerSend: { canvasId: 'c', status: 'error', message: 'The server did not answer.', at: 0 },
      })
    },
    close: (page) => set(page, { composerSend: null }),
  },
  'the list of @': typed('@'),
  'the list of /': typed('Warmer /'),
  'the menu of "+"': aMenu('[data-ask-plus]'),
  'the menu of the models': aMenu('[data-model-chip]'),
  'a new thread': {
    async open(page) {
      await set(page, { chat: [...TALK, ...SOME_THREADS], runs: [], runEvents: {} })
      await press(page, '[data-ask-new]')
      await shown(page, '[data-ask-recent]')
      await press(page, '[data-ask-start] [aria-expanded]')
      const asks = Object.entries(CARDS).slice(0, SOME_THREADS.length)
      const runs = asks.map(([, { run }], at) => ({ ...run, id: `t_${at}`, chatMessageId: `t${at}` }))
      await set(page, { runs })
    },
  },
  'the runs with a duel': view('runs', '[data-duels]', ROOM),
  'the menu of the agents': aMenu('[data-run-agent]'),
  'a run in the queue': oneRun('queued'),
  'the menu of who takes it': {
    async open(page) {
      await oneRun('queued').open(page)
      await aMenu('[data-run-route]').open(page)
    },
    async close(page) {
      await aMenu('').close!(page)
      await oneRun('queued').close!(page)
    },
  },
  'a run at work': oneRun('running'),
  'a run that asks for words': oneRun('asksFreely', '[data-run-answer]'),
  'a run whose frames wait': oneRun('reviews', PENDING),
  'a run that is done': {
    ...oneRun('done'),
    async open(page) {
      await oneRun('done').open(page)
      await press(page, '[data-run-line="say"] [aria-expanded]')
    },
  },
  'a run that was stopped': oneRun('stopped'),
  'the run of an outside agent': oneRun('outside'),
  'the run of an ask on comments': oneRun('comments', '[data-run-comments]'),
  'the same when nobody has come for it': {
    async open(page) {
      await set(page, { comments: ASKED_COMMENTS })
      await oneRun('notLooked', '[data-nobody-came="quiet"] [data-give-to-diazo]').open(page)
    },
    close: oneRun('notLooked').close!,
  },
  'the same once its agent was disconnected': oneRun('disconnected', '[data-connect-again]'),
  'the same once somebody stopped it': oneRun('commentsStopped', '[data-run-comments]'),
  'the activity': view('activity', '[data-ask-view="activity"]', { activity: ACTIVITY }),
  'the solved comments': {
    async open(page) {
      await list('comments', '[role="tablist"]', { comments: COMMENTS }).open(page)
      await press(page, '[data-ask-view="comments"] [data-comments-tab="resolved"]')
      await press(page, '[data-ask-view="comments"] [aria-expanded="false"]')
    },
    async close(page) {
      await press(page, '[data-ask-view="comments"] [data-comments-tab="open"]')
      await noList(page)
    },
  },
  'the list of @ in a reply': {
    async open(page) {
      await list('comments', '[role="tablist"]', { comments: COMMENTS }).open(page)
      await press(page, '[data-ask-view="comments"] textarea')
      await page.keyboard.type('@')
      await page.waitForSelector('[role="listbox"]', { visible: true })
    },
    async close(page) {
      await page.keyboard.press('Backspace')
      await noList(page)
    },
  },
  Memory: list('memory', '[data-slot="list-row"]', MEMORY as unknown as Partial<AppState>),
  'Memory with nothing in it': {
    async open(page) {
      const bare = { ...theCanvas('edit'), guidelines: [], skills: [], references: [] }
      await list('memory', 'ul', { canvas: bare, decisions: [], proposals: [] }).open(page)
    },
    async close(page) {
      await set(page, { canvas: theCanvas('edit') })
      await noList(page)
    },
  },
  'a rule being written': {
    async open(page) {
      await list('memory', '[data-slot="list-row"]', MEMORY as unknown as Partial<AppState>).open(page)
      await press(page, '::-p-text(One black button per view.)')
      const edit = '[role="dialog"] [data-slot="button"]:last-of-type'
      await page.waitForSelector(edit)
      await page.$$eval(edit, (all) => (all.at(-1) as HTMLElement).click())
      await page.waitForSelector('[role="dialog"] textarea', { visible: true })
    },
    async close(page) {
      await page.keyboard.press('Escape')
      await page.waitForSelector('[role="dialog"]', { hidden: true })
      await noList(page)
    },
  },
  'the usage': list('usage', '[data-slot="list-row"]'),
  'the usage before any run': {
    async open(page) {
      nothingRan = true
      await list('usage', 'div').open(page)
      await page.waitForFunction(() => !document.querySelector('[data-ask-view="usage"] [data-slot="skeleton"]'))
    },
    async close(page) {
      nothingRan = false
      await noList(page)
    },
  },
  'the wall': {
    async open(page) {
      await set(page, { limitWall: true })
      await page.waitForSelector('[role="dialog"]')
    },
    close: (page) => set(page, { limitWall: false }),
  },
  /* "Getting started", over the start of Agent */
  'the first steps, none done': {
    async open(page) {
      await set(page, { askView: 'ask', chat: [], tasks: [], presences: {}, runs: [] })
      await shown(page, '[data-getting-started]')
    },
  },
  'the first steps, one done': firstSteps({ presences: { x: OUTSIDER } }),
  'the first steps, both done': firstSteps({
    tasks: [{ id: 't', agentName: OUTSIDER.name, color: '', status: '', startedAt: 1 }],
  }),
}

/** The server has no run to tell, for the state that asks for it. */
let nothingRan = false
const NO_RUN = { canvasId: 'c', runs: [], byModel: [], total: {}, members: [], agents: [] }

const LOCALES: Locale[] = ['en', 'pt-BR']
const COMMENT_SENTENCES = [en.canvas.commentLineHow, ptBR.canvas.commentLineHow]
type Role = 'edit' | 'comment' | 'view'

describe.skipIf(!findBrowserPath())('the tab Agent in its narrow column', { timeout: 120_000 }, () => {
  const pages = pagePerTest()
  let page: Page

  beforeEach(async () => {
    page = await pages.open()
    page.setDefaultTimeout(10_000)
  })

  async function openAs(role: Role, locale: Locale) {
    await page.setViewport({ width: WIDTHS[0][0], height: 900 })
    await page.evaluateOnNewDocument((locale) => {
      const kept = {
        'doop-locale': locale,
        'doop:panel-layout': 'floating',
        'doop:rulers': '1',
        'doop:onboarding': '{}',
      }
      for (const [key, value] of Object.entries(kept)) localStorage.setItem(key, value)
    }, locale)
    await installEar(page)
    await prepareCanvasPage(page, undefined, (path) =>
      nothingRan && path.endsWith('/usage') ? NO_RUN : answerOf(path),
    )
    /* the fixture's own canvas has no pages to put a frame on */
    await showCanvasPage(
      page,
      FRAMES.map(({ pageId: _, ...frame }) => frame),
      '',
      'stored',
    )
    await set(page, { chat: TALK, canvas: theCanvas(role), activePageId: 'p', connected: true })
    await nextFrames(page)
    await set(page, { readerColumnOpen: true, readerShows: 'agent', rightTab: 'agent' })
    /* a column that was there before the log is on its list of threads */
    const first = await shown(page, ':is([data-ask-recent], [data-ask-thread])')
    if (await first!.evaluate((el) => el.matches('[data-ask-recent]'))) await first!.click()
  }

  async function problemsOf(states: Record<string, State>, name: string, typed = [...TYPED, PROJECT]) {
    const problems: string[] = []
    const widths = [...WIDTHS].reverse()
    for (const [at, state] of Object.entries(states)) {
      try {
        await state.open(page)
        /* from the width the last one was read at, then the other */
        widths.reverse()
        for (const [width, column] of widths) {
          await page.setViewport({ width, height: 900 })
          await page.waitForFunction(
            ({ selector, column }) => document.querySelector(selector)?.getBoundingClientRect().width === column,
            {},
            { selector: COLUMN, column },
          )
          await settled(page)
          if (SHOTS) await page.screenshot({ path: `${SHOTS}/${name} ${at.replace('/', 'slash')} ${column}.png` })
          const found = [...(await cutWords(page, typed)), ...(await sideways(page)), ...(await untold(page))]
          /* the head at the left has tests of its own, in cutWordsRightBrowser */
          const here = found.filter((problem) => !problem.startsWith(`"${CANVAS_NAME}"`))
          problems.push(...here.map((problem) => `${at}, ${column}px: ${problem}`))
        }
        await state.close?.(page)
      } catch (error) {
        /* the next ones open all the same */
        problems.push(`${at} did not open: ${String(error)}`)
        await page.keyboard.press('Escape')
      }
    }
    return problems
  }

  it.each(LOCALES)('holds everything an editor may see, in %s', async (locale) => {
    await openAs('edit', locale)
    const problems = await problemsOf({ ...READING, ...EDITING }, locale)
    expect(problems, problems.join('\n')).toEqual([])
  })

  it.each(LOCALES.flatMap((locale) => (['comment', 'view'] as const).map((role) => ({ role, locale }))))(
    'holds what somebody whose link says "$role" may read, in $locale',
    async ({ role, locale }) => {
      await openAs(role, locale)
      /* the line above the bar: its sentence alone ends in "…" when the room is short */
      const typed = [...TYPED, PROJECT, ...(role === 'comment' ? COMMENT_SENTENCES : [])]
      const problems = await problemsOf(READING, `${role} ${locale}`, typed)
      expect(problems, problems.join('\n')).toEqual([])
    },
  )

  it('moves a table and a block of code with the arrows, and never what is picked', async () => {
    await openAs('edit', 'en')
    await set(page, { chat: TALK })
    await page.setViewport({ width: 901, height: 900 })
    await page.evaluate(() => window.canvasPageHarness.get().select('f1'))
    /* not the whole frame: what the checks found may land at any time */
    const drawn = () =>
      page.evaluate(() => {
        const { selectedId, selectedIds, selectedElement } = window.canvasPageHarness.get()
        const frames = window.canvasPageHarness
          .frames()
          .map(({ id, x, y, width, height }) => ({ id, x, y, width, height }))
        return { frames, selectedId, selectedIds, selectedElement }
      })
    const before = await drawn()
    const boxes = await page.$$(`${COLUMN} [data-ask-box]`)
    expect(await Promise.all(boxes.map((box) => box.evaluate((el) => el.getAttribute('aria-label'))))).toEqual(
      expect.arrayContaining(['Table', 'Block of code']),
    )
    for (const box of boxes) {
      await box.scrollIntoView()
      await box.focus()
      expect(await box.evaluate((el) => el === document.activeElement && el.scrollWidth > el.clientWidth)).toBe(true)
      await page.keyboard.press('ArrowRight')
      await expect.poll(() => box.evaluate((el) => el.scrollLeft)).toBeGreaterThan(0)
    }
    expect(await drawn()).toEqual(before)
  })

  it('keeps the cards of a duel level when one name takes two lines and the other one', async () => {
    await openAs('edit', 'en')
    await page.setViewport({ width: 901, height: 900 })
    await EDITING['the runs with a duel']!.open(page)
    await settled(page)
    /* the top of the picture, the name, the figures, and the button or the state */
    const cards = await page.$$eval(`${COLUMN} [data-duel-entry]`, (all) =>
      all.map((card) => ({
        tops: [...card.children].map((el) => el.getBoundingClientRect().top),
        picture: card.children[0]!.getBoundingClientRect().height,
        name: card.children[1]!.getBoundingClientRect().height,
      })),
    )
    expect(cards).toHaveLength(4)
    for (const [left, right] of [cards.slice(0, 2), cards.slice(2)]) {
      expect(left!.name).toBeGreaterThan(right!.name * 1.5)
      expect(left!.tops).toHaveLength(4)
      expect(left!.tops).toEqual(right!.tops)
      expect(left!.picture).toBe(right!.picture)
    }
  })
})

/** What enters is in its place, and the page holds still. */
async function settled(page: Page): Promise<void> {
  await nextFrames(page)
  await page.evaluate(() => {
    for (const one of document.getAnimations())
      if (Number.isFinite(one.effect?.getComputedTiming().endTime ?? Infinity)) one.finish()
  })
  await nextFrames(page)
}
