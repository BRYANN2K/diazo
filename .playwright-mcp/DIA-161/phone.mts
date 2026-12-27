/* Throwaway. A page of three frames that share sliders, at 900 and 390px, with nothing picked, then with two frames
   picked: pictures into OUT, or compared with those of BASE. */
import { mkdirSync, readFileSync } from 'node:fs'
import { browser, call, person, three, wait, WEB } from './kit.mts'

const OUT = process.env.OUT ?? '/tmp/dia-161/phone-now'
mkdirSync(OUT, { recursive: true })
const html = (value: number) =>
  `<!doctype html><html><head>${three(value)}<style>body{margin:0;background:#f3ead8}.c{margin:40px;height:120px;background:var(--colour);border-radius:calc(var(--corners)*1px)}</style></head><body><div class="c"></div></body></html>`
let bad = 0
for (const width of [900, 390]) {
  const page = await person(width)
  const canvas = await call(page, 'POST', '/api/canvases', { name: 'Three' })
  for (const [at, value] of [12, 20, 12].entries())
    await call(page, 'POST', `/api/canvases/${canvas.id}/frames`, { name: `Page ${at + 1}`, x: at * 340, y: 0, width: 300, height: 240, html: html(value) })
  await page.goto(`${WEB}/c/${canvas.id}`)
  await page.waitForSelector('[data-frame-name]')
  await wait(2000)
  for (const what of ['nothing', 'two']) {
    if (what === 'two') {
      const names = await page.$$('[data-frame-name]')
      await names[0]!.click()
      await page.keyboard.down('Shift')
      await names[1]!.click()
      await page.keyboard.up('Shift')
      await wait(1000)
    }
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
    console.log(`${isSame ? 'ok ' : 'NO '} ${width}px, ${what} picked: ${far} values further than 3 of 255`)
  }
}
await browser.close()
process.exitCode = bad ? 1 : 0
