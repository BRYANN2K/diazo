/* Throwaway. The two pictures of the pull request, on a fresh demo. Demo data only. */
import { mkdirSync } from 'node:fs'
import { setByHand, wish } from './ask.mts'
import { browser, draw, person, slider, wait } from './kit.mts'

const OUT = process.env.OUT ?? '.playwright-mcp/DIA-163'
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

const page = await person()
const frame = await draw(page, 'Lake', LAKE, { width: 760, height: 560 })
await setByHand(page, frame, '--time', '18.75')
await wish(page, frame, '--time', '16', 'Winter light looks better at 16:00, with the sun over the ridge.')
await page.waitForSelector('[data-tune-question]')
await page.waitForSelector('[data-grip-wish]')
await page.mouse.move(340, 760)
for (const theme of ['light', 'dark']) {
  await page.evaluate((theme) => document.documentElement.classList.toggle('dark', theme === 'dark'), theme)
  await page.evaluate(() => document.fonts.ready.then(() => undefined))
  await wait(1200)
  const name = `${theme === 'light' ? 1 : 2}-question-${theme}`
  await page.screenshot({ path: `${OUT}/${name}.png` })
  console.log(`${name}.png`)
}
await browser.close()
