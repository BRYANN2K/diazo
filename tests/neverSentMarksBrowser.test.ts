import path from 'node:path'
import { PGlite } from '@electric-sql/pglite'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import type { Page } from 'puppeteer-core'
import { findBrowserPath } from '../server/screenshot.ts'
import { EditorRig, type EditorPerson } from './editorRig.ts'
import { until } from './harness.ts'
import { COMMENTS } from './rightHeadRig.ts'
import { RunBoard } from './runRig.ts'

/* A mark that was never sent, in the editor over the real server: what its author sees
   of it, on the page and in the list, and what they do with it. That nobody else is sent
   it is read on the wire (./neverSentMarks.test.ts). */

const SIZE = { width: 1400, height: 900 }
const WORDS = ['Move the logo', 'Bigger title', 'Stuck one']

const pin = (words: string) => `[data-comment-pin][aria-label*="${words}"]`
const POPOVER = '[data-comment-popover]'
const row = (id: string) => `[data-only-you="${id}"]`
const toast = (page: Page, words: string) =>
  page.waitForFunction(
    (words) => [...document.querySelectorAll('[data-slot="toast"]')].some((el) => el.textContent?.includes(words)),
    {},
    words,
  )

async function openList(page: Page) {
  await page.click(COMMENTS)
  await page.waitForSelector('[data-only-you]')
}

/** What a whole row of the list says: its words and what is under them. */
const rowText = (page: Page, id: string) =>
  page.$eval(row(id), (el) => (el.parentElement as HTMLElement).innerText.replace(/\s+/g, ' '))

describe.skipIf(!findBrowserPath())('a mark that was never sent, for its author', { timeout: 90_000 }, () => {
  let rig: EditorRig
  let ann: EditorPerson
  let ben: EditorPerson
  let canvasId: string

  beforeAll(async () => {
    rig = await EditorRig.start({ ownTier: 5 })
    ann = await rig.signUp('never-ann@test.dev', 'Ann')
    ben = await rig.signUp('never-ben@test.dev', 'Ben')
    const board = await RunBoard.open(ann.client, 'Notes')
    canvasId = board.canvasId
    await ann.client.post(`/api/canvases/${canvasId}/members`, { email: 'never-ben@test.dev' })
    const { user } = (await (await ann.client.get('/api/auth/get-session')).json()) as { user: { id: string } }
    const { pages } = (await (await ann.client.get(`/api/canvases/${canvasId}`)).json()) as { pages: { id: string }[] }

    await rig.restart(async (dataDir) => {
      const db = new PGlite(path.join(dataDir, 'data', 'pg'))
      await db.query(
        `INSERT INTO reviews (id, canvas_id, page_id, status, author_name, author_user_id, created_at)
         VALUES ('old-draft', $1, $2, 'draft', 'Ann', $3, $4)`,
        [canvasId, pages[0]!.id, user.id, Date.now()],
      )
      for (const [i, [id, words]] of [
        ['move-logo', WORDS[0]!],
        ['big-title', WORDS[1]!],
        ['stuck-one', WORDS[2]!],
      ].entries()) {
        const [x, y] = [80 + 160 * i, 120]
        const ink = {
          strokes: [
            {
              kind: 'pen',
              points: [
                { x, y },
                { x: x + 80, y: y + 40 },
              ],
            },
          ],
          color: 'red',
          bbox: { x, y, width: 80, height: 40 },
        }
        await db.query(
          `INSERT INTO comments (id, canvas_id, page_id, x, y, snippet, from_name, from_user_id, text, at, ink,
             intent, targets, refs, review_id)
           VALUES ($1, $2, $3, $4, $5, '', 'Ann', $6, $7, $8, $9, 'fix', '[]', '[]', 'old-draft')`,
          [id, canvasId, pages[0]!.id, x, y, user.id, words, Date.now() + i, JSON.stringify(ink)],
        )
      }
      await db.exec(`
        CREATE FUNCTION refuse_stuck() RETURNS trigger AS $$
          BEGIN
            IF NEW.id = 'stuck-one' THEN RAISE EXCEPTION 'refused'; END IF;
            RETURN NEW;
          END $$ LANGUAGE plpgsql;
        CREATE TRIGGER refuse_stuck BEFORE INSERT OR UPDATE ON comments FOR EACH ROW EXECUTE FUNCTION refuse_stuck();
      `)
      await db.close()
    })
  }, 120_000)

  afterAll(() => rig?.stop())

  it('is on the page and in the list, with what says so, a button to share it and the bin', async () => {
    const [hers, his] = [await ann.open(canvasId, SIZE), await ben.open(canvasId, SIZE)]
    for (const words of WORDS) await hers.waitForSelector(pin(words))
    expect(await his.$$('[data-comment-pin]')).toEqual([])
    expect(await his.$eval(COMMENTS, (el) => el.textContent)).not.toContain('3')

    await openList(hers)
    const said = await rowText(hers, 'move-logo')
    for (const words of [WORDS[0]!, 'Only you see this', 'Share']) expect(said).toContain(words)
    expect(await hers.$(`${row('move-logo')} [data-remove-mark]`)).not.toBeNull()
    /* no answer and no solving: it is nobody else's to see */
    expect(said).not.toContain('Resolve')
    await hers.click('[data-column-close]')

    await hers.click(pin(WORDS[0]!))
    await hers.waitForSelector(`${POPOVER} [data-share-mark]`)
    const thread = await hers.$eval(POPOVER, (el) => (el as HTMLElement).innerText)
    expect(thread).toContain('Only you see this')
    expect(thread).not.toContain('Solve')
    expect(await hers.$(`${POPOVER} textarea`)).toBeNull()
    expect(await hers.$(`${POPOVER} [data-own-words]`)).toBeNull()

    const portuguese = await ann.visit(`/c/${canvasId}`, SIZE, 'pt-BR')
    await portuguese.waitForSelector(pin(WORDS[0]!))
    await portuguese.click(pin(WORDS[0]!))
    await portuguese.waitForSelector(`${POPOVER} [data-share-mark]`)
    expect(await portuguese.$eval(POPOVER, (el) => (el as HTMLElement).innerText)).toContain('Só você vê isto')
  })

  it('stays where it is, and one is told why, when it cannot be shared or deleted', async () => {
    const page = await ann.open(canvasId, SIZE)
    await openList(page)
    await page.click(`${row('stuck-one')} [data-share-mark]`)
    await toast(page, 'It was not shared. The server did not take it.')
    await page.click(`${row('stuck-one')} [data-remove-mark]`)
    await toast(page, 'It was not deleted. The server did not take it.')
    expect(await rowText(page, 'stuck-one')).toContain('Only you see this')
    expect(await page.$(pin(WORDS[2]!))).not.toBeNull()
  })

  it('goes alone with the bin, and Undo brings it back, still private', async () => {
    const [hers, his] = [await ann.open(canvasId, SIZE), await ben.open(canvasId, SIZE)]
    await openList(hers)
    await hers.click(`${row('big-title')} [data-remove-mark]`)
    await hers.waitForSelector(row('big-title'), { hidden: true })
    await hers.waitForSelector(pin(WORDS[1]!), { hidden: true })
    expect(await hers.$(row('move-logo'))).not.toBeNull()
    await toast(hers, 'Drawing deleted.')
    await hers.locator('[data-slot="toast"] button ::-p-text(Undo)').click()
    await hers.waitForSelector(row('big-title'))
    await hers.waitForSelector(pin(WORDS[1]!))
    expect(await his.$$('[data-comment-pin]')).toEqual([])
  })

  it('is everybody’s once shared, without a reload, and the others stay private', async () => {
    const [hers, his] = [await ann.open(canvasId, SIZE), await ben.open(canvasId, SIZE)]
    await openList(hers)
    await hers.click(`${row('move-logo')} [data-share-mark]`)
    await his.waitForSelector(pin(WORDS[0]!))
    await hers.waitForSelector(row('move-logo'), { hidden: true })
    expect(await his.$$('[data-comment-pin]')).toHaveLength(1)
    expect(await hers.$(row('big-title'))).not.toBeNull()
    await until(async () => (await his.$eval(COMMENTS, (el) => el.textContent))?.includes('1'), 'his count')
    await hers.click(pin(WORDS[0]!))
    await hers.waitForSelector(`${POPOVER} textarea`)
    expect(await hers.$eval(POPOVER, (el) => (el as HTMLElement).innerText)).not.toContain('Only you see this')
  })
})
