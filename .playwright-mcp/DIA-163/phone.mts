/* Throwaway. A frame whose slider was set by hand and has a question waiting, picked at 900 and 390px, with the
   layers open too: pictures into OUT, or compared with those of BASE. */
import { mkdirSync, readFileSync } from 'node:fs'
import { setByHand, tool, wish } from './ask.mts'
import { browser, draw, person, wait } from './kit.mts'

const OUT = process.env.OUT ?? '/tmp/dia-163/phone-now'
mkdirSync(OUT, { recursive: true })
const HTML = `<!doctype html><html><head><style data-doop-slider="Time" data-min="5" data-max="21" data-step="0.25" data-unit="time" data-left="13" data-by="Claude Code">:root{--time:13}</style>
<style>body{margin:0;background:#f3ead8}.sun{margin:80px;width:60px;height:60px;border-radius:50%;background:#e0a030}</style></head><body><div class="sun" data-doop-grip="--time"></div></body></html>`
let bad = 0
for (const width of [900, 390]) {
  const page = await person(width)
  const frame = await draw(page, 'Sun', HTML, { width: 400, height: 300 })
  await setByHand(page, frame, '--time', '18.75')
  if (process.env.ASK) await wish(page, frame, '--time', '16', 'Winter light looks better at 16:00.')
  /* the agent is among who is here in both pictures */
  await tool(page, 'set_status', { canvas_id: frame.canvasId, status: '' })
  await page.waitForSelector('[data-frame-selection]')
  await wait(1800)
  await page.screenshot({ path: `${OUT}/${width}.png` })
  if (process.env.BASE) {
    const urls = [`${process.env.BASE}/${width}.png`, `${OUT}/${width}.png`].map((file) => `data:image/png;base64,${readFileSync(file).toString('base64')}`)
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
    if (far || size[0] !== size[1]) bad++
    console.log(`${far || size[0] !== size[1] ? 'NO ' : 'ok '} ${width}px: ${far} values further than 3 of 255`)
  }
}
await browser.close()
process.exitCode = bad ? 1 : 0
