/* Throwaway. A page with a frame that has sliders and one that has none, at 900 and 390px: nothing picked, the one
   without picked, which opens its settings, two picked. Pictures into OUT, or compared with those of BASE. */
import { mkdirSync, readFileSync } from 'node:fs'
import { call, person, script, three, wait, WEB } from './kit.mts'

const OUT = process.env.OUT ?? '/tmp/dia-162/phone-now'
mkdirSync(OUT, { recursive: true })
const html = (head: string) =>
  `<!doctype html><html><head>${head}<style>body{margin:0;background:#f3ead8}.c{margin:40px;height:120px;background:var(--colour,#1f5c43);border-radius:calc(var(--corners,8)*1px)}</style></head><body><div class="c"></div></body></html>`
let bad = 0
async function one(width: number) {
  const page = await person(width)
  const canvas = await call(page, 'POST', '/api/canvases', { name: 'Two' })
  for (const [at, head] of [three(12), ''].entries())
    await call(page, 'POST', `/api/canvases/${canvas.id}/frames`, { name: `Page ${at + 1}`, x: at * 340, y: 0, width: 300, height: 240, html: html(head) })
  await page.goto(`${WEB}/c/${canvas.id}`)
  await page.waitForSelector('[data-frame-name]')
  await wait(2000)
  for (const what of ['nothing', 'one', 'two']) {
    const names = await page.$$('[data-frame-name]')
    if (what === 'one') await names[1]!.click()
    if (what === 'two') {
      await page.keyboard.press('Escape')
      await wait(600)
      await names[0]!.click()
      await page.keyboard.down('Shift')
      await names[1]!.click()
      await page.keyboard.up('Shift')
    }
    await wait(900)
    /* the picture is of the settings, not of the moment when the checks of the frame end */
    if (what === 'one')
      await page.waitForFunction(() => !/not checked yet|checking/i.test(document.querySelector('[data-quality-summary]')?.textContent ?? ''), { timeout: 15_000 })
    /* on a phone the second click may fall in a field of the sheet that the first one opened */
    await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur())
    await wait(200)
    const name = `${width}-${what}.png`
    await page.screenshot({ path: `${OUT}/${name}` })
    if (!process.env.BASE) continue
    const urls = [`${process.env.BASE}/${name}`, `${OUT}/${name}`].map((file) => `data:image/png;base64,${readFileSync(file).toString('base64')}`)
    const { far, size } = await page.evaluate(async (urls) => {
      const [a, b] = await Promise.all(
        urls.map(async (url) => {
          const image = new Image()
          image.src = url
          await image.decode()
          const canvas = Object.assign(document.createElement('canvas'), { width: image.width, height: image.height })
          const pen = canvas.getContext('2d')!
          pen.drawImage(image, 0, 0)
          return pen.getImageData(0, 0, image.width, image.height).data
        }),
      )
      let far = 0
      for (let at = 0; at < a!.length; at++) if (Math.abs(a![at]! - b![at]!) > 3) far++
      return { far, size: [a!.length, b!.length] }
    }, urls)
    const isSame = !far && size[0] === size[1]
    if (!isSame) bad++
    console.log(`${isSame ? 'ok ' : 'NO '} ${width}px, ${what}: ${far} values further than 3 of 255`)
  }
}
await script(async () => {
  for (const width of [900, 390]) await one(width)
  return !bad
})
