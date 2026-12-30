import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import type { KeyInput, Page } from 'puppeteer-core'
import { findBrowserPath } from '../server/screenshot'
import { entered, nextFrames, pagePerTest } from './browser'
import { canvasFrame, prepareCanvasPage, showCanvasPage } from './canvasPageFixture'
import { openAgentTab } from './doors'
import { EditorRig, type EditorPerson } from './editorRig'
import { RunBoard } from './runRig'

/* The "+" of the two fields that ask, "Skills" beside it in the line, and the list of `/`
   (DIA-129), in the page of the canvas with a real pointer and real keys. The other keys of
   the lists: tests/askBesideBrowser.test.ts and tests/askField.test.tsx. */

const LINE = '[data-ask-beside]'
const COLUMN = '[data-right-column]'
const AGENT = `${COLUMN} [data-ask-field]`
const PLUS = '[data-ask-plus]'
const MENU = '[data-ask-plus-menu]'
const SKILLS = '[data-ask-beside-skills]'
const LIST = '[data-ask-menu]'
const FOOT = '[data-ask-menu-foot]'
const DIALOG = '[role="dialog"]:not([aria-hidden])'
const USE = 'When somebody asks for a page of prices, a table of plans, or how two of our plans compare with each other'
const SKILL = { name: 'pricing-page', description: USE, markdown: 'Three tiers.', updatedAt: 1, updatedBy: 'Ann' }

async function press(page: Page, key: KeyInput, ...held: KeyInput[]) {
  for (const one of held) await page.keyboard.down(one)
  await page.keyboard.press(key)
  for (const one of held) await page.keyboard.up(one)
  await nextFrames(page)
}
const boxOf = (page: Page, selector: string) =>
  page.$eval(selector, (el) => {
    const { left, top, right, bottom, height } = el.getBoundingClientRect()
    return { left, top, right, bottom, height }
  })
const modOf = (page: Page) => page.evaluate(() => (/mac/i.test(navigator.platform) ? 'Meta' : 'Control'))
const keysOf = async (page: Page) => ((await modOf(page)) === 'Meta' ? '⌘V' : 'Ctrl+V')
const button = (words: string) => `::-p-xpath(//*[@role="dialog"]//button[normalize-space(.)="${words}"])`
const menuRow = (words: string) =>
  `::-p-xpath(//*[@data-ask-plus-menu]//*[@role="menuitem"][starts-with(., "${words}")])`

/** One of the two fields, read and used the same way. */
function fieldOf(page: Page, box: string) {
  const field = `${box} textarea`
  const list = `${box} ${LIST}`
  const self = {
    field,
    list,
    /** The words, with "|" where the caret is; what is around it when the keyboard is elsewhere. */
    words: () =>
      page.$eval(field, (el) => {
        const { value, selectionStart, selectionEnd } = el as HTMLTextAreaElement
        if (document.activeElement !== el) return `${value} (left)`
        return selectionStart === selectionEnd
          ? `${value.slice(0, selectionStart)}|${value.slice(selectionStart)}`
          : `${value.slice(0, selectionStart)}[${value.slice(selectionStart, selectionEnd)}]${value.slice(selectionEnd)}`
      }),
    async write(words: string) {
      await page.focus(field)
      await page.$eval(field, (el) => (el as HTMLTextAreaElement).select())
      await page.keyboard.press('Backspace')
      await page.keyboard.type(words)
      await nextFrames(page)
    },
    /** What is open: the sign of the list, or nothing. */
    kind: () => page.$eval(list, (el) => el.getAttribute('data-ask-menu')).catch(() => null),
    rows: () =>
      page.$$eval(`${list} [role="option"]`, (all) => all.map((el) => (el as HTMLElement).innerText.split('\n'))),
    groups: () =>
      page.$$eval(`${list} [role="presentation"]`, (all) =>
        all.flatMap((el) => {
          const row = el.querySelector('[role="option"]')
          return [...el.children].filter((one) => one !== row).map((one) => one.textContent)
        }),
      ),
    async plus() {
      await page.click(`${box} ${PLUS}`)
      await page.waitForSelector(MENU)
      await nextFrames(page)
    },
    async choose(row: string) {
      await self.plus()
      await page.click(menuRow(row))
      await page.waitForSelector(MENU, { hidden: true })
      await nextFrames(page)
    },
    async closeList() {
      await press(page, 'Escape')
      expect(await self.kind()).toBeNull()
    },
  }
  return self
}

/** What the two fields do alike: the menu of "+", each of its lines, and the list of `/`. */
async function doesAll(page: Page, box: string) {
  const ask = fieldOf(page, box)
  const paste = await keysOf(page)

  /* the menu: its lines, their keys, and what is between them */
  await ask.write('Warmer')
  await ask.plus()
  expect(
    await page.$$eval(`${MENU} > *`, (all) =>
      all.map((el) => (el.getAttribute('role') === 'separator' ? '-' : (el as HTMLElement).innerText.split('\n'))),
    ),
  ).toEqual([
    ['Attach images', paste],
    ['Point at a frame or a page', '@'],
    ['Use a skill', '/'],
    '-',
    ['Past conversations'],
    ['Compare models'],
    ['Connect an agent'],
  ])
  const menu = await boxOf(page, MENU)
  const window = page.viewport()!
  expect(menu.top).toBeGreaterThanOrEqual(0)
  expect(menu.left).toBeGreaterThanOrEqual(0)
  expect(menu.right).toBeLessThanOrEqual(window.width)
  expect(menu.bottom).toBeLessThanOrEqual(window.height)
  /* Esc closes it alone, and "+" has the keyboard */
  await press(page, 'Escape')
  await page.waitForSelector(MENU, { hidden: true })
  await nextFrames(page)
  expect(await page.$eval(`${box} ${PLUS}`, (el) => el === document.activeElement)).toBe(true)
  expect(await ask.words()).toBe('Warmer (left)')

  /* a sign after a word, after a space, before a word, after what is selected, and once */
  await ask.choose('Point at')
  expect([await ask.words(), await ask.kind()]).toEqual(['Warmer @|', 'point'])
  await ask.closeList()
  expect(await ask.words()).toBe('Warmer @|')
  await ask.choose('Point at')
  expect([await ask.words(), await ask.kind()], 'not twice').toEqual(['Warmer @|', 'point'])
  await page.keyboard.type('Two')
  await press(page, 'Enter')
  expect(await ask.words()).toBe('Warmer |')
  await ask.choose('Use a skill')
  expect([await ask.words(), await ask.kind()]).toEqual(['Warmer /|', 'act'])
  await press(page, 'Enter')
  expect(await ask.words()).toBe('Warmer /pricing-page |')
  await ask.write('Warmer please')
  for (const _ of 'please') await page.keyboard.press('ArrowLeft')
  await ask.choose('Use a skill')
  expect([await ask.words(), await ask.kind()]).toEqual(['Warmer /|please', 'act'])
  await ask.closeList()
  await ask.write('Warmer')
  for (const _ of 'mer') await press(page, 'ArrowLeft', 'Shift')
  expect(await ask.words()).toBe('War[mer]')
  await ask.choose('Use a skill')
  expect(await ask.words()).toBe('Warmer /|')

  /* the keyboard does the same */
  await ask.write('')
  await page.focus(`${box} ${PLUS}`)
  await press(page, 'Enter')
  await page.waitForSelector(MENU)
  await press(page, 'ArrowDown')
  await press(page, 'ArrowDown')
  await press(page, 'Enter')
  await page.waitForSelector(MENU, { hidden: true })
  await nextFrames(page)
  expect([await ask.words(), await ask.kind()]).toEqual(['/|', 'act'])

  /* the list of `/`: its rows, and a skill on two lines */
  expect(await ask.rows()).toEqual([
    ['/pricing-page', USE],
    ['New skill'],
    ['Attach images', paste],
    ['Past conversations'],
    ['Compare models'],
    ['Connect an agent'],
  ])
  expect(await ask.groups()).toEqual(['Skills', 'Actions'])
  const use = await page.$eval(`${ask.list} [title]`, (el) => ({
    title: el.getAttribute('title'),
    lines: Math.round(el.getBoundingClientRect().height / parseFloat(getComputedStyle(el).lineHeight)),
    cut: el.scrollWidth > el.clientWidth && getComputedStyle(el).textOverflow === 'ellipsis',
  }))
  expect(use).toEqual({ title: USE, lines: 1, cut: true })
  /* a letter narrows "New skill" like the others */
  await page.keyboard.type('ne')
  await nextFrames(page)
  expect(await ask.rows()).toEqual([['New skill'], ['Connect an agent']])
  await press(page, 'Backspace')
  await press(page, 'Backspace')

  /* the foot is in sight, and stays there while the rows go under it */
  const foot = async () => {
    const [at, list] = [await boxOf(page, `${ask.list} ${FOOT}`), await boxOf(page, ask.list)]
    expect(at.bottom).toBeLessThanOrEqual(list.bottom)
    expect(at.top).toBeGreaterThan(list.top)
    return at
  }
  expect(await page.$eval(`${ask.list} ${FOOT}`, (el) => el.textContent)).toBe('@ points at a frame or a page.')
  await foot()
  await skills(page, 14)
  expect(await page.$eval(ask.list, (el) => el.scrollHeight > el.clientHeight)).toBe(true)
  await foot()
  for (let row = 0; row < 19; row++) {
    const on = await boxOf(page, `${ask.list} [aria-selected="true"]`)
    expect(on.bottom, `row ${row}`).toBeLessThanOrEqual((await foot()).top + 0.5)
    await press(page, 'ArrowDown')
  }
  await skills(page, 1)
  await press(page, 'Escape')

  /* the files, and the two windows: the words are there after them, and so is the keyboard */
  await ask.write('Warmer')
  const chooser = page.waitForFileChooser()
  await ask.choose('Attach images')
  await (await chooser).cancel()
  expect(await ask.words()).toBe('Warmer|')
  for (const row of ['Compare models', 'Connect an agent']) {
    await ask.choose(row)
    await page.waitForSelector(DIALOG)
    await press(page, 'Escape')
    await page.waitForSelector(DIALOG, { hidden: true })
    await expect.poll(ask.words, { message: row }).toBe('Warmer|')
  }

  /* a new skill given up: the sign is there, and what was typed after it to find the row is not */
  await page.keyboard.type(' /new')
  await press(page, 'Enter')
  await page.waitForSelector(DIALOG)
  await press(page, 'Escape')
  await page.waitForSelector(DIALOG, { hidden: true })
  await expect.poll(ask.words).toBe('Warmer /|')
  expect(await ask.kind()).toBe('act')
  /* on a canvas without a skill it is there alone */
  await skills(page, 0)
  expect((await ask.rows()).slice(0, 2)).toEqual([['New skill'], ['Attach images', paste]])
  await skills(page, 1)
  await ask.closeList()
  await ask.write('')
}

/** The canvas has this many skills. */
async function skills(page: Page, count: number) {
  await page.evaluate(
    (skill, count) => {
      const { canvas } = window.canvasPageHarness.get()
      const all = Array.from({ length: count }, (_, i) => (i ? { ...skill, name: `skill-${i}` } : skill))
      window.canvasPageHarness.set({ canvas: { ...canvas, skills: all } as never })
    },
    SKILL,
    count,
  )
  await nextFrames(page)
}

describe.skipIf(!findBrowserPath())('all that a field can take', { timeout: 60_000 }, () => {
  const pages = pagePerTest()
  let page: Page

  beforeEach(async () => {
    page = await pages.open()
    page.setDefaultTimeout(8_000)
  })

  async function open(width: number, locale = 'en') {
    await page.setViewport({ width, height: 900 })
    await prepareCanvasPage(page)
    await page.evaluateOnNewDocument((locale) => localStorage.setItem('doop-locale', locale), locale)
    const frames = ['One', 'Two'].map((name, i) =>
      canvasFrame({ id: name.toLowerCase(), name, x: i * 400, y: 0, width: 300, height: 200 }),
    )
    page.setDefaultTimeout(30_000)
    await showCanvasPage(page, frames, '', 'stored')
    page.setDefaultTimeout(8_000)
    await page.evaluate(() => window.canvasPageHarness.settled())
    if (width > 900) await openAgentTab(page)
    await skills(page, 1)
  }
  /** Opens the line on the first frame. */
  async function openLine() {
    await page.evaluate(() => (document.activeElement as HTMLElement).blur())
    await page.evaluate(() => window.canvasPageHarness.get().select('one'))
    await nextFrames(page)
    await page.keyboard.press('/')
    await page.waitForSelector(`${LINE}[data-side]:not(.opacity-0)`)
    await entered(page, `${LINE} > div`)
  }

  it('is under "+" and in the list of `/`, in the line and in Agent', async () => {
    await open(1440)
    await doesAll(page, AGENT)
    await openLine()
    await doesAll(page, LINE)

    /* "Skills", right after "+", with one press */
    const line = fieldOf(page, LINE)
    const [plus, word] = [await boxOf(page, `${LINE} ${PLUS}`), await boxOf(page, SKILLS)]
    expect(word.left - plus.right).toBeLessThanOrEqual(8)
    expect(await page.$eval(SKILLS, (el) => el.textContent)).toBe('Skills')
    for (const _ of 'twice') {
      await page.click(SKILLS)
      await nextFrames(page)
      expect([await line.words(), await line.kind()]).toEqual(['/|', 'act'])
    }
    await line.closeList()
    await page.click(SKILLS)
    await nextFrames(page)
    expect([await line.words(), await line.kind()]).toEqual(['/|', 'act'])
    expect(await page.$(`${COLUMN} ${SKILLS}`)).toBeNull()

    /* the tip, where there is a pointer that can stay over a thing */
    if (await page.evaluate(() => matchMedia('(hover: hover)').matches))
      for (const box of [LINE, AGENT]) {
        await page.hover(`${box} ${PLUS}`)
        await page.waitForSelector('[role="tooltip"] ::-p-text(Add something)')
        /* a pointer goes there in several moves, and the tip goes at the second one */
        await page.mouse.move(700, 130, { steps: 5 })
        await page.waitForSelector('[role="tooltip"]', { hidden: true })
      }
  })

  it('is off in Agent while the field sends, and says `/` for skills', async () => {
    await open(1440)
    const said = () => page.$eval(`${AGENT} [data-ask-placeholder]`, (el) => el.textContent)
    expect(await said()).toBe('Ask for a change, or type / for skills')
    const off = () => page.$eval(`${AGENT} ${PLUS}`, (el) => (el as HTMLButtonElement).disabled)
    expect(await off()).toBe(false)
    await page.evaluate(() =>
      window.canvasPageHarness.set({ composerSend: { canvasId: 'c', status: 'busy', at: 0 } as never }),
    )
    await nextFrames(page)
    expect(await off()).toBe(true)
  })

  it('is whole and in Portuguese at 901px', async () => {
    await open(901, 'pt-BR')
    await openLine()
    const words = (box: string, selector: string) =>
      page.$$eval(`${box} ${selector}`, (all) =>
        all.map((el) => ({
          said: (el as HTMLElement).innerText.split('\n')[0],
          cut: [el, ...el.querySelectorAll('*:not([title])')].some((one) => one.scrollWidth > one.clientWidth + 1),
        })),
      )
    const whole = (all: string[]) => all.map((said) => ({ said, cut: false }))
    await fieldOf(page, LINE).plus()
    expect(await words(MENU, '[role="menuitem"]')).toEqual(
      whole([
        'Anexar imagens',
        'Apontar um frame ou uma página',
        'Usar uma skill',
        'Conversas anteriores',
        'Comparar modelos',
        'Conectar um agente',
      ]),
    )
    await press(page, 'Escape')
    await page.click(SKILLS)
    await nextFrames(page)
    expect(await words(LINE, '[role="option"]')).toEqual(
      whole([
        '/pricing-page',
        'Nova skill',
        'Anexar imagens',
        'Conversas anteriores',
        'Comparar modelos',
        'Conectar um agente',
      ]),
    )
    expect(await words(LINE, FOOT)).toEqual(whole(['@ aponta um frame ou uma página.']))
    expect(await words(LINE, SKILLS)).toEqual(whole(['Skills']))
    const [line, skill, model] = [
      await boxOf(page, LINE),
      await boxOf(page, SKILLS),
      await boxOf(page, `${LINE} [data-model-chip]`),
    ]
    expect(model.left).toBeGreaterThanOrEqual(skill.right)
    expect(model.right).toBeLessThanOrEqual(line.right)
  })

  it('is not there for somebody who cannot edit, and a phone keeps its clip and its words', async () => {
    await open(1440)
    const role = async (role: string) => {
      await page.evaluate((role) => {
        const { canvas } = window.canvasPageHarness.get()
        window.canvasPageHarness.set({
          canvas: { ...canvas, role } as never,
          readerColumnOpen: true,
          readerShows: 'agent',
        })
      }, role)
      await nextFrames(page)
    }
    await role('comment')
    await page.waitForSelector(`${AGENT} textarea`)
    await page.click(`${AGENT} textarea`)
    await page.keyboard.type('/')
    await nextFrames(page)
    expect(await page.$(`:is(${PLUS}, ${SKILLS}, ${LIST})`)).toBeNull()
    await page.keyboard.press('Backspace')
    expect(await page.$eval(`${AGENT} [data-ask-placeholder]`, (el) => el.textContent)).toBe('Write to the room')
    await role('view')
    expect(await page.$(`:is(${PLUS}, ${SKILLS}, ${AGENT})`)).toBeNull()

    await role('edit')
    await page.setViewport({ width: 900, height: 900 })
    await page.waitForSelector(COLUMN, { hidden: true })
    await page.evaluate(() => window.canvasPageHarness.set({ askSheetOpen: true }))
    const sheet = '[data-ask-field]'
    await page.waitForSelector(`${sheet} textarea`, { visible: true })
    expect(await page.$(`:is(${PLUS}, ${SKILLS})`)).toBeNull()
    expect(await page.$(`${sheet} button[aria-label="Attach images"]`)).not.toBeNull()
    expect(await page.$eval(`${sheet} [data-ask-placeholder]`, (el) => el.textContent)).toBe(
      'Ask for a change, or type / for actions',
    )
    await page.focus(`${sheet} textarea`)
    await page.keyboard.type('/')
    await page.waitForSelector(`${sheet} ${LIST}`)
    expect(
      await page.$$eval(`${sheet} [role="option"]`, (all) => all.map((el) => (el as HTMLElement).textContent)),
    ).toEqual([`/pricing-page${USE}`, 'Attach images', 'Compare models on this brief', 'Connect AI'])
    expect(await page.$(FOOT)).toBeNull()
  })
})

describe.skipIf(!findBrowserPath())('a skill made from a field', { timeout: 60_000 }, () => {
  let rig: EditorRig
  let person: EditorPerson

  beforeAll(async () => {
    rig = await EditorRig.start()
    person = await rig.signUp('plus@test.dev', 'Pia')
  }, 120_000)
  afterEach(() => rig?.closePages())
  afterAll(() => rig?.stop())

  it('is in the list once it is saved, and the words are there', async () => {
    const board = await RunBoard.open(person.client, 'Skills')
    const page = await person.open(board.canvasId, { width: 1440, height: 900 })
    await openAgentTab(page)
    await page.waitForSelector(`${AGENT} textarea`, { timeout: 30_000 })
    page.setDefaultTimeout(8_000)
    const make = async (ask: ReturnType<typeof fieldOf>, name: string) => {
      await page.waitForSelector(ask.list)
      expect((await ask.rows()).some(([row]) => row === `/${name}`)).toBe(false)
      await page.click('::-p-xpath(//*[@role="option"][.="New skill"])')
      await page.waitForSelector(`${DIALOG} input`)
      await page.type(`${DIALOG} input`, name)
      await page.type(`${DIALOG} input:not([maxlength="64"])`, 'Tone')
      await page.type(`${DIALOG} textarea`, 'Warm words.')
      await page.click(button('Save'))
      await page.waitForSelector(DIALOG, { hidden: true })
      await expect.poll(ask.words).toBe('Warmer /|')
      await expect.poll(ask.rows).toContainEqual([`/${name}`, 'Tone'])
    }
    const agent = fieldOf(page, AGENT)
    await agent.write('Warmer /')
    await make(agent, 'house-style')
    await agent.closeList()

    await page.evaluate(() => (document.activeElement as HTMLElement).blur())
    await page.keyboard.press('/')
    await page.waitForSelector(`${LINE}[data-side]:not(.opacity-0)`)
    const line = fieldOf(page, LINE)
    await line.write('Warmer')
    await page.click(SKILLS)
    await make(line, 'contrast')
    await page.keyboard.type('contr')
    await press(page, 'Enter')
    expect(await line.words()).toBe('Warmer /contrast |')
  })
})
