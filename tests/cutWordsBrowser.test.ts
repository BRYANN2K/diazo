import { describe, expect, it } from 'vitest'
import { findBrowserPath } from '../server/screenshot.ts'
import { pagePerTest } from './browser.ts'
import { cutWords } from './cutWords.ts'
import { CANVAS, MIDDLE, NARROW, PHONE, WIDE, describeWords } from './cutWordsRig.ts'

/* No word of the interface is cut, and nothing sticks out of its row or of the window,
   on the screens people open every day. Those with the column at the right are in
   tests/cutWordsRightBrowser.test.ts; tests/cutWordsRig.ts opens both. */

const EVERY = [WIDE, MIDDLE, PHONE]

describeWords('the words of the interface', {
  Home: {
    views: EVERY,
    async open(visit) {
      const page = await visit('/')
      await page.waitForSelector(`::-p-text(${CANVAS})`)
      return page
    },
  },
  'the assets of a canvas': {
    views: EVERY,
    async open(visit, words) {
      const page = await words.openCanvas(visit)
      /* a tab of the column on a computer, a view of the sheet on a phone */
      const assets = await page.$('[data-layers-panel] [role="tab"]:nth-of-type(2)')
      if (assets) {
        await assets.click()
        await page.waitForSelector('[data-layers-panel] [role="tabpanel"] [role="tablist"]')
        return page
      }
      await page.keyboard.press('l')
      await page.locator('[data-layers-view]').click()
      await page.locator('[role="menuitemradio"]:nth-of-type(2)').click()
      await page.waitForSelector('[role="menu"]', { hidden: true })
      return page
    },
  },
  /* with nothing picked: on a phone, the sheet of what is picked lies over the menu */
  'the main menu open': {
    views: EVERY,
    focus: true,
    async open(visit, words) {
      const page = await words.openCanvas(visit)
      await page.locator('[data-canvas-title] [aria-haspopup="menu"]').click()
      await page.waitForSelector('[role="menu"]')
      return page
    },
  },
  /* with the longest foot it has while all is well */
  'the window for two words': {
    views: EVERY,
    focus: true,
    async open(visit, words) {
      const page = await words.openCanvas(visit)
      await page.keyboard.press('m')
      await page.locator('[data-frame-title]').click()
      /* in the foot of a phone, the field takes the keyboard when one touches it */
      await page.locator('[data-mark-window] textarea').click()
      await page.waitForSelector('[data-mark-window] textarea:focus')
      await page.keyboard.type('@Diazo ')
      await page.waitForSelector('#mark-window-foot > span:last-child:not([role])')
      return page
    },
  },
  'Settings on General': {
    views: EVERY,
    async open(visit) {
      const page = await visit('/settings?pane=general')
      await page.waitForSelector('[data-slot="settings-card"]')
      return page
    },
  },
  /* at its widest, then at its narrowest, with all it may have to say */
  'the line beside a frame, not sent': {
    views: [WIDE, ...NARROW.slice(-1)],
    focus: true,
    async open(visit, words) {
      const page = await words.openCanvas(visit, `?frame=${words.frameId}`)
      await page.keyboard.press('/')
      await page.waitForSelector('[data-ask-beside][data-side]')
      await page.keyboard.type('Warm')
      await page.evaluate(() => {
        window.fetch = () => Promise.reject(new TypeError('no server'))
      })
      await page.keyboard.press('Enter')
      await page.waitForSelector('[data-ask-beside-problem]')
      return page
    },
  },
  'the line beside a frame, empty': {
    views: NARROW.slice(-1),
    focus: true,
    async open(visit, words) {
      const page = await words.openCanvas(visit, `?frame=${words.frameId}`)
      await page.keyboard.press('/')
      await page.waitForSelector('[data-ask-beside][data-side]')
      return page
    },
  },
  Share: {
    views: EVERY,
    async open(visit, words) {
      const page = await words.openCanvas(visit)
      await page.locator('[data-share]').click()
      await page.waitForSelector('[data-slot="modal"]')
      return page
    },
  },
  Export: {
    views: EVERY,
    async open(visit, words) {
      const page = await words.openCanvas(visit)
      const mod = await page.evaluate(() => (/mac/i.test(navigator.platform) ? 'Meta' : 'Control'))
      await page.keyboard.down(mod)
      await page.keyboard.down('Shift')
      await page.keyboard.press('e')
      await page.keyboard.up('Shift')
      await page.keyboard.up(mod)
      await page.waitForSelector('[data-slot="modal"]')
      return page
    },
  },
})

/* the measure itself: what it catches, and what it lets be */
describe.skipIf(!findBrowserPath())('what counts as a cut word', () => {
  const pages = pagePerTest()
  const ELLIPSIS = 'overflow:hidden;white-space:nowrap;text-overflow:ellipsis'

  async function read(body: string) {
    const page = await pages.open()
    await page.setViewport({ width: 600, height: 400 })
    await page.setContent(`<body style="margin:0;font:13px/18px sans-serif">${body}</body>`)
    return cutWords(page, ['Wilhelmina'])
  }

  it.each([
    ['a word that ends in an ellipsis', `<p style="width:40px;${ELLIPSIS}">Appearance settings</p>`],
    [
      'a word that an ellipsis cuts for a part of a pixel',
      `<div style="width:max-content"><p style="width:calc(100% - 0.4px);${ELLIPSIS}">Appearance settings</p></div>`,
    ],
    ['a word a box hides', '<p style="width:40px;overflow:hidden;white-space:nowrap">Appearance settings</p>'],
    ['a typed name with no ellipsis', '<p style="width:30px;overflow:hidden">Wilhelmina</p>'],
    [
      'a word of ours cut beside a typed name',
      `<button style="display:block;width:150px;${ELLIPSIS}">Wilhelmina <span>Appearance settings</span></button>`,
    ],
    ['a word of ours cut after a typed name', `<p style="width:90px;${ELLIPSIS}">Wilhelmina, who can edit</p>`],
    ['a word of ours cut before a typed name', `<p style="width:40px;${ELLIPSIS}">Everyone in Wilhelmina</p>`],
    ['a word out of its row', '<p style="width:40px;white-space:nowrap">Appearance settings</p>'],
    ['a button out of its row', '<div style="width:40px"><button style="width:90px">Save</button></div>'],
    ['two lines in a row made for one', '<p style="width:70px;height:18px">Appearance settings</p>'],
    ['a menu out of the window', '<p style="position:fixed;left:560px;white-space:nowrap">Appearance settings</p>'],
    [
      'a list that also scrolls sideways',
      '<div style="width:60px;height:80px;overflow:auto"><p style="white-space:nowrap">Appearance settings</p></div>',
    ],
    ['a placeholder', '<input style="width:40px" placeholder="Search your canvases" />'],
    ['the choice of a select', '<select style="width:40px"><option>Portuguese, Brazil</option></select>'],
  ])('reports %s', async (_what, body) => {
    expect(await read(body)).not.toEqual([])
  })

  it.each([
    ['a word with room', '<p style="width:200px">Appearance settings</p>'],
    ['a word in a box made for it', `<p style="width:max-content;padding:0 3.3px;${ELLIPSIS}">Appearance settings</p>`],
    ['a typed name that ends in an ellipsis', `<p style="width:40px;${ELLIPSIS}">Wilhelmina</p>`],
    ['a typed name cut after a word of ours', `<p style="width:110px;${ELLIPSIS}">Everyone in Wilhelmina</p>`],
    [
      'a typed name that comes as a node for each letter',
      `<p style="width:40px;${ELLIPSIS}"><span>Wilhel</span><span>mina</span></p>`,
    ],
    ['a list that scrolls down', '<div style="height:40px;overflow-y:auto"><p>One</p><p>Two</p><p>Three</p></div>'],
    [
      'a row that scrolls sideways on purpose',
      '<div style="width:60px;overflow-x:auto;scrollbar-width:none"><span style="white-space:nowrap">Appearance settings</span></div>',
    ],
    [
      'words for a screen reader',
      '<p style="position:absolute;width:1px;height:1px;overflow:hidden;white-space:nowrap">Appearance</p>',
    ],
  ])('lets be %s', async (_what, body) => {
    const problems = await read(body)
    expect(problems, problems.join('\n')).toEqual([])
  })
})
