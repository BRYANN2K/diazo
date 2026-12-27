import type { Page } from 'puppeteer-core'
import {
  ASKING,
  BUSY,
  FACES,
  MIDDLE,
  NARROW,
  PHONE,
  QUESTION,
  REMARK,
  SETTINGS,
  WIDE,
  describeWords,
  type Screen,
  type Visit,
  type Words,
} from './cutWordsRig.ts'
import { openSettings, toRuns } from './doors.ts'
import { openAgent } from './editorRig.ts'
import { RunBoard } from './runRig.ts'

/* No word of the interface is cut on the screens that show the column at the right, or
   its head at its fullest. The others are in tests/cutWordsBrowser.test.ts. */

/** The widths of that column: 320px, which it also has at 1024, then the three it has in
 *  a small window. */
const COLUMN = [WIDE, ...NARROW]

/** The settings of one thing on the canvas of the longest ones, once they have read it. */
async function settingsOf(visit: Visit, words: Words, query: string, ready: string): Promise<Page> {
  const page = await words.openCanvas(visit, `?frame=${words.longestId}${query}`, words.longest, SETTINGS)
  /* a phone has those of a frame alone, in a sheet */
  if (page.viewport()!.width > 900) {
    await openSettings(page)
    await page.waitForSelector(`[data-right-column] ${ready}`)
  }
  return page
}

/** A view of the conversation, or a list in the place of the tabs. On a phone by the last rows of "…", which are
 *  in this order in every language, and on a computer by the first ones of the other "…". */
async function openAgentView(visit: Visit, words: Words, view: string): Promise<Page> {
  const page = await words.openCanvas(visit)
  if (page.viewport()!.width > 900) return openInColumn(page, view)
  await page.locator('[data-editor-more]').click()
  const rows = '[role="menu"] > [role="menuitem"]'
  await page.waitForSelector(rows)
  const last = ['runs', 'activity', 'memory', 'usage', 'comments']
  await (await page.$$(rows)).at(last.indexOf(view) - last.length)!.click()
  await page.waitForSelector('[role="menu"]', { hidden: true })
  await page.waitForSelector(`[data-ask-view="${view}"]`)
  return page
}

async function openInColumn(page: Page, view: string): Promise<Page> {
  const first = ['memory', 'usage', 'activity']
  if (view === 'runs') await toRuns(page)
  else if (view === 'comments') await page.locator('[data-head-comments]').click()
  else {
    await page.locator('[data-column-menu]').click()
    const rows = '[role="menu"] > [role="menuitem"]'
    await page.waitForSelector(rows)
    await (await page.$$(rows))[first.indexOf(view)]!.click()
    await page.waitForSelector('[role="menu"]', { hidden: true })
  }
  await page.waitForSelector(`[data-ask-view="${view}"]`)
  return page
}

const SCREENS: Record<string, Screen> = {
  'a canvas with a frame picked': {
    views: [WIDE, MIDDLE, PHONE, ...NARROW],
    async open(visit, words) {
      const page = await words.openCanvas(visit, `?frame=${words.frameId}`)
      if (page.viewport()!.width > 900) await openSettings(page)
      await page.waitForSelector('[data-frame-touched]')
      return page
    },
  },
  /* on a canvas of its own each time: "just now" is longer than a minute later */
  'the card of a run that asks': {
    views: COLUMN,
    async open(visit, words) {
      const board = await RunBoard.open(words.person.client, ASKING)
      words.rig.stub.says(() => ({ text: REMARK }))
      await board.runOf(await board.queueCard(QUESTION), 'needs_input')
      const page = await words.openCanvas(visit, '', board, ASKING)
      await openSettings(page)
      await page.waitForSelector('[data-run-card="needs_input"]')
      return page
    },
  },
  /* the head at the top right with all it may have to say */
  '1600% with 99 comments': {
    views: [...COLUMN, PHONE],
    focus: true,
    async open(visit, words) {
      const page = await words.openCanvas(visit, '', words.busy, BUSY)
      await page.waitForFunction(() => {
        const comments = document.querySelector('[data-head-comments]')
        return !comments || comments.textContent === '99'
      })
      await page.locator('[data-zoom-controls] [aria-haspopup="menu"]').click()
      const level = await page.waitForSelector('[role="menu"] input')
      await level!.click({ count: 3 })
      await page.keyboard.type('1600')
      await page.keyboard.press('Enter')
      await page.waitForSelector('[role="menu"]', { hidden: true })
      await page.waitForFunction(() =>
        [...document.querySelectorAll('[data-zoom-controls] span')].some(
          (el) => el.textContent === '1600%' && el.checkVisibility({ visibilityProperty: true }),
        ),
      )
      return page
    },
  },
  'Agent on a thread': {
    views: [...COLUMN, PHONE],
    async open(visit, words) {
      const page = await words.openCanvas(visit)
      if (page.viewport()!.width > 900) await openAgent(page)
      else await page.locator('[data-ask]').click()
      /* it opens on the thread this browser had, or on the list of the recent ones */
      const at = await page.waitForSelector('[data-ask-thread], [data-ask-recent]')
      if (await at!.evaluate((el) => el.hasAttribute('data-ask-recent'))) await at!.click()
      await page.waitForSelector('[data-ask-thread] [data-ask-state]')
      return page
    },
  },
  'Agent on its runs': {
    views: [...COLUMN, PHONE],
    async open(visit, words) {
      const page = await openAgentView(visit, words, 'runs')
      await page.waitForSelector('[data-run-row]')
      return page
    },
  },
  'Agent on one run': {
    views: COLUMN,
    async open(visit, words) {
      const page = await openAgentView(visit, words, 'runs')
      await page.locator('[data-run-row]').click()
      await page.waitForSelector('[data-run-detail]')
      return page
    },
  },
  'Agent on the activity': {
    views: [...COLUMN, PHONE],
    async open(visit, words) {
      return openAgentView(visit, words, 'activity')
    },
  },
  'the list of Memory': {
    views: [...COLUMN, PHONE],
    async open(visit, words) {
      return openAgentView(visit, words, 'memory')
    },
  },
  'the usage': {
    views: [...COLUMN, PHONE],
    async open(visit, words) {
      return openAgentView(visit, words, 'usage')
    },
  },
  'the comments': {
    views: COLUMN,
    async open(visit, words) {
      const page = await openAgentView(visit, words, 'comments')
      await page.waitForSelector('[data-ask-view="comments"] input')
      return page
    },
  },
  'the settings of a frame': {
    views: [...COLUMN, PHONE],
    async open(visit, words) {
      const page = await settingsOf(visit, words, '', '[data-frame-touched]')
      await page.locator('[data-quality-summary]').click()
      return page
    },
  },
  ...Object.fromEntries(
    Object.entries(FACES).map(([face, html]) => [
      `the settings of ${face}`,
      {
        views: COLUMN,
        open: (visit: Visit, words: Words) =>
          settingsOf(visit, words, `&element=${/data-doop-id="([^"]+)"/.exec(html)![1]}`, 'select'),
      },
    ]),
  ),
  'the prototype of an element': {
    views: COLUMN,
    async open(visit, words) {
      const page = await settingsOf(visit, words, '&element=elwire', '[role="tab"]:nth-of-type(3)')
      await page.locator('[data-right-column] [role="tab"]:nth-of-type(3)').click()
      await page.waitForSelector('[data-interactions]')
      return page
    },
  },
  'the settings of the page': {
    views: COLUMN,
    async open(visit, words) {
      const page = await words.openCanvas(visit, '', words.longest, SETTINGS)
      await page.locator('[data-layers-panel] [role="tab"]:nth-of-type(1)').click()
      await page.locator('[data-page-id] > [aria-current="page"]').click()
      await openSettings(page)
      await page.waitForSelector('[data-right-column="page"]')
      return page
    },
  },
  'several frames picked': {
    views: COLUMN,
    async open(visit, words) {
      const page = await words.openCanvas(visit)
      await openSettings(page)
      await page.waitForSelector('[data-right-column="page"]')
      const mod = await page.evaluate(() => (/mac/i.test(navigator.platform) ? 'Meta' : 'Control'))
      await page.keyboard.down(mod)
      await page.keyboard.press('a')
      await page.keyboard.up(mod)
      await page.waitForSelector('[data-right-column="frames"]')
      return page
    },
  },
  /* on a computer a frame is picked: its settings are beside it */
  'a path being drawn': {
    views: [WIDE, MIDDLE, PHONE],
    async open(visit, words) {
      const page = await words.openCanvas(visit)
      if (page.viewport()!.width > 900) {
        await openSettings(page)
        await page.locator('[data-frame-title]').click()
        await page.waitForSelector('[data-frame-touched]')
      }
      await page.keyboard.press('p')
      const middle = await page.$eval('[data-editor-bar]', (el) => {
        const { left, right } = el.getBoundingClientRect()
        return (left + right) / 2
      })
      await page.mouse.click(middle - 30, 200)
      await page.mouse.click(middle + 30, 240)
      await page.waitForSelector('[data-tool-line] button:enabled, [data-drawing-hint] button:enabled')
      return page
    },
  },
  'the hint of a review, columns open': {
    views: [MIDDLE, ...COLUMN],
    async open(visit, words) {
      const page = await words.openCanvas(visit)
      await page.keyboard.press('m')
      await page.waitForSelector('[data-review-hint]')
      return page
    },
  },
}

describeWords('the words beside the column at the right', SCREENS, ({ busy }) =>
  Promise.all(Array.from({ length: 99 }, (_, at) => busy.comment(`${QUESTION} ${at}`))),
)
