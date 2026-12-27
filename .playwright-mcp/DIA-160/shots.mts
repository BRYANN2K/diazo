/* Throwaway. The three pictures of the pull request, on a fresh demo. Demo data only. */
import { mkdirSync } from 'node:fs'
import { browser, draw, middle, person, slider, wait } from './kit.mts'

const OUT = process.env.OUT ?? '.playwright-mcp/DIA-160'
mkdirSync(OUT, { recursive: true })
const PART = 'data-min="0" data-max="100" data-step="1" data-unit="%"'
const LAKE = `<!doctype html><html><head><title>Lake</title>
${slider('Time', 13, 'data-min="5" data-max="21" data-step="0.25" data-unit="time"')}
${slider('Water', 32, PART)}${slider('Mist', 28, PART)}${slider('Wind', 12, 'data-min="0" data-max="40" data-step="1" data-unit=" km/h"')}
<style>
:root{--late:clamp(0,calc((var(--time) - 13)/7),1);--turn:calc((var(--time) - 5)/16*180deg)}
body{margin:0;height:100vh;overflow:hidden;position:relative;background:linear-gradient(color-mix(in srgb,#7a6aa8 calc(var(--late)*100%),#9fc9e8),color-mix(in srgb,#f2a65a calc(var(--late)*100%),#eaf4f6) 62%)}
.sun{position:absolute;width:84px;height:84px;margin:-42px;border-radius:50%;background:color-mix(in srgb,#ff9a4d calc(var(--late)*100%),#fff1b8);left:calc(380px - cos(var(--turn))*310px);top:calc(330px - sin(var(--turn))*250px)}
svg{position:absolute;inset:0;width:100%;height:100%}
.water{position:absolute;inset:auto 0 0;height:calc(var(--water)*1%);background:linear-gradient(#2f7f86,#123f52)}
.water u{position:absolute;left:0;width:100%;height:2px;background:#ffffff40}
.water i{position:absolute;top:0;left:24%}
.mist{position:absolute;left:0;right:0;top:44%;height:32%;background:linear-gradient(transparent,#fff,transparent);opacity:calc(var(--mist)/100)}
.reed{position:absolute;bottom:0;width:5px;background:#1c3a2c;border-radius:3px;transform-origin:bottom;transform:rotate(calc(var(--wind)*1deg))}
</style></head><body><div class="sun" data-doop-grip="--time"></div>
<svg viewBox="0 0 760 560" preserveAspectRatio="none"><path d="M0 390 L130 270 L240 350 L370 230 L540 370 L650 290 L760 370 V560 H0Z" fill="#5d7390"/><path d="M0 420 L180 340 L330 400 L510 330 L760 410 V560 H0Z" fill="#35525c"/></svg>
<div class="water"><u style="top:22%"></u><u style="top:48%"></u><u style="top:74%"></u><i data-doop-grip="--water"></i></div><div class="mist"></div>
<div class="reed" style="left:56px;height:170px"></div><div class="reed" style="left:78px;height:130px"></div><div class="reed" style="left:104px;height:190px"></div></body></html>`
const card = (name: string, price: number, lines: string[], more = '') =>
  `<article ${more ? 'class="on"' : ''}>${more}<h2>${name}</h2><p class="price">€${price}<small> a month</small></p><ul>${lines.map((line) => `<li>${line}</li>`).join('')}</ul><a>Choose ${name}</a></article>`
const PRICES = `<!doctype html><html><head><title>Prices</title>
${slider('Corners', 24, 'data-min="0" data-max="64" data-step="1" data-unit="px"')}
${slider('Space', 20, 'data-min="0" data-max="48" data-step="1" data-unit="px"')}
<style>
body{margin:0;height:100vh;display:grid;align-content:center;background:#f7f5f0;font-family:system-ui,sans-serif;color:#22211e}
h1{margin:0 0 28px;text-align:center;font-size:32px;font-weight:600}
main{position:relative;display:flex;justify-content:center;gap:calc(var(--space)*1px)}
article{position:relative;box-sizing:border-box;width:212px;padding:28px 22px;background:#fff;border:1px solid #e3dfd5;border-radius:calc(var(--corners)*1px)}
article.on{background:#1f3d36;color:#f4f1e8;border-color:#1f3d36}
article>i{position:absolute;left:calc(var(--corners)*.293px);top:calc(var(--corners)*.293px)}
main>i{position:absolute;left:calc(50% - 106px - var(--space)*.5px);top:50%}
h2{margin:0;font-size:16px;font-weight:600}.price{margin:10px 0 16px;font-size:30px}small{font-size:13px;opacity:.7}
ul{margin:0 0 20px;padding:0;list-style:none;font-size:13px;line-height:24px}a{display:block;padding:9px;text-align:center;font-size:13px;border-radius:8px;background:#00000010}.on a{background:#f4f1e8;color:#1f3d36}
</style></head><body><h1>Pick a boat</h1><main>
${card('Rower', 12, ['One boat', 'Weekdays', 'Life jackets'])}
${card('Crew', 28, ['Three boats', 'Every day', 'A locker'], '<i data-doop-grip="--corners"></i>')}
${card('Harbour', 64, ['Ten boats', 'Every day', 'A place at the pier'])}<i data-doop-grip="--space"></i></main></body></html>`

const page = await person()
const shot = async (name: string) => {
  await page.evaluate(() => document.fonts.ready.then(() => undefined))
  await wait(500)
  await page.screenshot({ path: `${OUT}/${name}.png` })
  console.log(`${name}.png`)
}
await draw(page, 'Lake', LAKE, { width: 760, height: 560 })
await page.waitForSelector('[data-grip="--time"]')
await wait(1200)
for (const theme of ['light', 'dark']) {
  await page.evaluate((theme) => document.documentElement.classList.toggle('dark', theme === 'dark'), theme)
  const zoom = await page.$eval('.world', (el) => Number((el as HTMLElement).style.getPropertyValue('--zoom')))
  const from = await middle(page, '--time')
  const turn = (18 - 5) / 16 * Math.PI
  await page.mouse.move(from.x, from.y)
  await page.mouse.down()
  await page.mouse.move(from.x - Math.cos(turn) * 310 * zoom, from.y + (1 - Math.sin(turn)) * 250 * zoom, { steps: 12 })
  await shot(`${theme === 'light' ? 1 : 2}-sun-${theme}`)
  await page.keyboard.press('Escape')
  await page.mouse.up()
  await wait(300)
}
await page.evaluate(() => document.documentElement.classList.remove('dark'))
await draw(page, 'Prices', PRICES, { width: 760, height: 520 })
await page.waitForSelector('[data-grip="--corners"]')
await wait(1200)
const corner = await middle(page, '--corners')
await page.mouse.move(corner.x + 2, corner.y + 2)
await shot('3-corner-light')
await browser.close()
