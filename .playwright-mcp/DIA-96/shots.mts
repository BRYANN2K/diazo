/* Throwaway. The twelve pictures of the pull request, on a fresh demo. The right of the window:
   a piece of the canvas, then the column, always the same way. */
import { mkdirSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { canvas, owner, PLAN, QUESTION, stop, visit, wait } from './setup.mts'
const OUT = fileURLToPath(new URL('./pictures/', import.meta.url))
mkdirSync(OUT, { recursive: true })
const page = await owner()
const id = { plan: (await canvas(page, 'Plan of the page', 'Plan the pricing page', PLAN)).id, question: (await canvas(page, 'Pricing review', 'Make the pricing page lead with one price', QUESTION)).id }
const READY = { plan: '[data-ask-plan="proposed"]', question: '[data-run-option]' }
const HEIGHT = 1000
async function shoot(name: string, width: number) {
  await page.mouse.move(width / 2, 100)
  await wait(500)
  await page.screenshot({ path: `${OUT}${name}.png` as `${string}.png`, captureBeyondViewport: false, clip: { x: width - 640, y: 0, width: 640, height: HEIGHT } })
  console.log(name)
}
/** One frame, drawn, right beside the column. */
const aim = async () => {
  await page.locator('::-p-xpath(//*[@data-layers-panel]//*[@role="treeitem"][.//*[normalize-space(.)="Pricing"]])').click()
  await page.keyboard.down('Shift')
  await page.keyboard.press('2')
  await page.keyboard.up('Shift')
  await wait(500)
  /* let go of it */
  await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur())
  await page.keyboard.press('Escape')
  await wait(1500)
}
for (const what of ['plan', 'question'] as const) {
  const looks = (['en', 'pt-BR'] as const).flatMap((locale) => [901, 1440].map((width) => ({ locale, width, theme: 'light' as const })))
  for (const look of [...looks, { locale: 'en' as const, width: 1440, theme: 'dark' as const }]) {
    await visit(page, id[what], { ...look, height: HEIGHT })
    await page.waitForSelector(`[data-right-column] ${READY[what]}`)
    await aim()
    await shoot(`${what}-${look.width === 901 ? 268 : 320}-${look.locale}-${look.theme}`, look.width)
  }
}
for (const theme of ['light', 'dark'] as const) {
  await visit(page, id.plan, { width: 1440, height: HEIGHT, theme, tab: 'settings', steps: '{}' })
  await page.waitForSelector('[data-getting-started]')
  await aim()
  await shoot(`getting-started-${theme}`, 1440)
}
await stop()
process.exit(0)
