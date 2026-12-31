import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import type { Page } from 'puppeteer-core'
import { MAX_NAME, type Automation } from '../shared/automations.ts'
import { findBrowserPath } from '../server/screenshot.ts'
import { EditorRig, type EditorPerson } from './editorRig.ts'

/* What needs a real page: somebody in another time zone, the line of the list on
   a phone, and a name typed with real keys. The rest is in automationClock.test.tsx. */

describe.skipIf(!findBrowserPath())('an automation read from another time zone', { timeout: 60_000 }, () => {
  let rig: EditorRig
  let person: EditorPerson
  let away: Automation
  let page: Page

  beforeAll(async () => {
    rig = await EditorRig.start()
    person = await rig.signUp('clock@test.dev', 'Clock')
    const { id: canvasId } = (await (await person.client.post('/api/canvases', { name: 'Ads' })).json()) as {
      id: string
    }
    const make = async (name: string, tz: string) => {
      const made = await person.client.post('/api/automations', {
        name,
        schedule: { kind: 'weekly', weekday: 1, hour: 23, minute: 0, tz },
        steps: [{ id: 's1', type: 'agent', title: 'Review', prompt: 'Look', roles: ['doop'], canvasId }],
      })
      return (await made.json()) as Automation
    }
    away = await make('Sydney review', 'Australia/Brisbane')
    await make('Tokyo review', 'Asia/Tokyo')
    /* the zone is there before the page that is read */
    page = await person.visit('/', { width: 1280, height: 900 }, 'pt-BR')
    await page.emulateTimezone('Asia/Tokyo')
    await page.goto(new URL('/automations', page.url()).href)
    await page.waitForSelector('::-p-text(Tokyo review)')
  }, 120_000)
  afterAll(() => rig?.stop())

  const ZONE = 'Horário Padrão da Austrália Oriental'
  /** What the row of this automation shows, and whether all of its words are inside the window and uncut. */
  const row = (name: string) =>
    page.evaluate((wanted) => {
      const line = [...document.querySelectorAll<HTMLElement>('.min-w-0.truncate')].find((el) =>
        el.innerText.startsWith(wanted),
      )!
      const range = document.createRange()
      range.selectNodeContents(line)
      const box = line.getBoundingClientRect()
      const whole = [...range.getClientRects()].every((r) => r.right <= box.right + 1 && r.bottom <= box.bottom + 1)
      return { words: line.parentElement!.parentElement!.innerText, whole, inWindow: box.right <= innerWidth }
    }, name)

  it('the list names the zone, whole on a phone too, and says both hours on one clock', async () => {
    const wide = await row('Sydney review')
    expect(wide.words).toContain(`segunda-feira, 23:00 (${ZONE})`)
    expect(wide.words).toMatch(/seg\.,.* · 23:00/)
    expect(wide.words).not.toContain('22:00')
    const ours = await row('Tokyo review')
    expect(ours.words).toMatch(/segunda-feira, 23:00/)
    expect(ours.words).not.toContain('(')

    await page.setViewport({ width: 375, height: 800 })
    await page.waitForFunction(() => innerWidth === 375)
    const phone = await row('Sydney review')
    expect(phone).toMatchObject({ whole: true, inWindow: true })
    expect(phone.words).toContain(ZONE)
    await page.setViewport({ width: 1280, height: 900 })
  })

  it('the editor names it twice, and the name stops at 80 letters as one types', async () => {
    await page.locator('::-p-text(Sydney review)').click()
    await page.waitForSelector('header input')
    const words = () => page.evaluate(() => document.body.innerText)
    await expect.poll(async () => (await words()).split(ZONE).length - 1).toBe(2)
    expect(await words()).toMatch(/seg\.,.* · 23:00/)

    const field = 'header input'
    await page.click(field, { count: 3 })
    await page.keyboard.type('n'.repeat(MAX_NAME + 5))
    expect(await page.$eval(field, (el) => (el as HTMLInputElement).value)).toBe('n'.repeat(MAX_NAME))
    await page.keyboard.press('Enter')
    const stored = async () =>
      ((await (await person.client.get(`/api/automations/${away.id}`)).json()) as Automation).name
    await expect.poll(stored).toBe('n'.repeat(MAX_NAME))
  })
})
