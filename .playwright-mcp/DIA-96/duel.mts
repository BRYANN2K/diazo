/* Throwaway. The duel in Runs, on the demo. The demo has no duel, so the answer of the server
   about duels, and that one alone, is made here, on the canvas's own frames. OUT is a folder. */
import { mkdirSync } from 'node:fs'
import { call, canvas, owner, QUESTION, stop, visit, wait } from './setup.mts'
const OUT = process.env.OUT ?? '/tmp/dia-96/after'
mkdirSync(OUT, { recursive: true })
const page = await owner()
const { id } = await canvas(page, 'Pricing review', 'Make the pricing page lead with one price', QUESTION)
const frames: { id: string }[] = (await call(page, 'GET', `/api/canvases/${id}`)).frames
const entry = (at: number, label: string, status: string, model: string) => ({
  frameId: frames[at % frames.length]!.id, cardId: `card${at}`, runner: { provider: 'anthropic-key', model, effort: 'high' }, label, status, exists: true,
  ...(status === 'done' ? { lintScore: 98 - at, costUsd: 0.42 + at, durationMs: 100_000 * (at + 1) } : {}),
})
const duel = (n: number, entries: object[]) => ({ id: `duel${n}`, canvasId: id, brief: 'Make the pricing page lead with one price', createdBy: 'Ines Duarte', createdAt: Date.now(), entries: [], results: entries })
const DUELS = [
  duel(1, [entry(0, 'Claude · Opus 4.8', 'done', 'a'), entry(1, 'GPT-5', 'done', 'b')]),
  duel(2, [entry(0, 'Claude · Opus 4.8', 'running', 'a'), entry(1, 'Kimi K3', 'queued', 'b')]),
]
await page.setRequestInterception(true)
page.on('request', (request) => {
  if (new URL(request.url()).pathname === `/api/canvases/${id}/duels`) void request.respond({ contentType: 'application/json', body: JSON.stringify(DUELS) })
  else void request.continue()
})
for (const width of [901, 1440])
  for (const theme of ['light', 'dark'] as const)
    for (const locale of ['en', 'pt-BR'] as const) {
      await visit(page, id, { width, height: 1000, locale, theme })
      await page.locator('[data-editor-more]').click()
      await page.locator(`::-p-xpath(//*[@data-editor-menu]//*[starts-with(@role,"menuitem")][starts-with(normalize-space(.),"${locale === 'en' ? 'Runs' : 'Execuções'}")])`).click()
      await page.waitForSelector('[data-right-column] [data-duels]')
      await wait(1500)
      const levels = await page.$$eval('[data-duel-entry]', (all) => all.map((card) => [...card.children].map((el) => Math.round(el.getBoundingClientRect().top * 10) / 10).join(' ')))
      const name = `duel-${width === 901 ? 268 : 320}-${locale}-${theme}`
      await page.screenshot({ path: `${OUT}/${name}.png` as `${string}.png`, captureBeyondViewport: false, clip: { x: width - 340, y: 0, width: 340, height: 1000 } })
      console.log(levels[0] === levels[1] && levels[2] === levels[3] ? 'ok ' : 'NO ', name, levels.join(' | '))
    }
await stop()
process.exit(0)
