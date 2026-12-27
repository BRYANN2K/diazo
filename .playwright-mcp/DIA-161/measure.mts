/* Throwaway. How a pull of many frames goes: twelve heavy live frames, and a page of fifty. On the demo. */
import type { Page } from 'puppeteer-core'
import { browser, chord, draw, person, pull, row, saved, three, wait } from './kit.mts'

/** 300 KB in which every row changes with the slider: a bad case. */
const heavy = (value: number, light = false) => {
  const line = (at: number) => `<div class="r"><b>${at}</b><span>${'A line of a long page, to read or not. '.repeat(3)}</span></div>`
  const filler = light ? `<!-- ${'x'.repeat(290_000)} -->` : ''
  const lines = Array.from({ length: light ? 12 : 1750 }, (_, at) => line(at)).join('')
  return `<!doctype html><html><head>${three(value)}<style>body{margin:0;font:12px system-ui}.r{padding:2px 6px;margin:2px;background:#dde6e0;border-radius:calc(var(--corners)*1px);width:calc(60% + var(--corners)*1%)}</style></head><body>${lines}${filler}</body></html>`
}
const grid = (count: number, html: (at: number) => string) =>
  Array.from({ length: count }, (_, at) => ({ name: `F${at + 1}`, x: (at % 10) * 340, y: Math.floor(at / 10) * 300, html: html(at) }))
const live = (page: Page) => page.$$eval('iframe[data-doop-frame]', (all) => all.length)
const middle = (all: number[]) => [...all].sort((a, b) => a - b)[Math.floor(all.length / 2)] ?? 0

/** Counts, in the page and in each live frame, what is painted. */
async function frames(page: Page) {
  const inside = []
  for (const one of await page.$$('iframe[data-doop-frame]')) inside.push((await one.contentFrame())!)
  return inside
}
const seen = (page: Page) =>
  frames(page).then((all) =>
    Promise.all(
      all.map((one) => one.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue('--corners').trim())),
    ),
  )

async function pullOf(page: Page, title: string) {
  const inside = await frames(page)
  await Promise.all(
    inside.map((one) =>
      one.evaluate(() => {
        const w = window as any
        w.values = []
        const tick = () => {
          const now = getComputedStyle(document.documentElement).getPropertyValue('--corners').trim()
          const box = document.body.offsetHeight
          if (now !== w.last) w.values.push([performance.timeOrigin + performance.now(), now, box])
          w.last = now
          requestAnimationFrame(tick)
        }
        tick()
      }),
    ),
  )
  await pull(page, 0.02, 1)
  await page.evaluate(() => {
    const w = window as any
    w.gaps = []
    let last = performance.now()
    w.on = true
    const tick = (now: number) => {
      w.gaps.push(now - last)
      last = now
      if (w.on) requestAnimationFrame(tick)
    }
    requestAnimationFrame(tick)
  })
  const { x, y, width } = (await (await page.$(row()))!.boundingBox())!
  const start = Date.now()
  /* two seconds, there and back twice */
  let moves = 0
  while (Date.now() - start < 2000) {
    const part = Math.abs((((Date.now() - start) / 500) % 2) - 1)
    await page.mouse.move(x + 60 + part * 0.5 * width, y + 21)
    moves++
    await wait(8)
  }
  await page.mouse.move(x + 60 + 0.3 * width, y + 21)
  const stop = Date.now()
  const wanted = await page.$eval(`${row()} [role="slider"]`, (el) => el.getAttribute('aria-valuenow')!)
  let late = -1
  while (Date.now() - stop < 15_000) {
    if ((await seen(page)).every((one) => one === wanted)) {
      late = Date.now() - stop
      break
    }
    await wait(20)
  }
  const gaps = await page.evaluate(() => {
    const w = window as any
    w.on = false
    return w.gaps as number[]
  })
  const drawn = await Promise.all(inside.map((one) => one.evaluate((from, to) => (window as any).values.filter(([at]: number[]) => at! >= from && at! <= to).length, start, stop)))
  console.log(
    `${title}: ${inside.length} live. The page: ${Math.round(1000 / middle(gaps))} pictures/s at the middle, longest ${Math.round(Math.max(...gaps))} ms, ${moves} moves. The frames: ${drawn.map((n) => (n / 2).toFixed(0)).join(' ')} values/s. The last value is in all ${late} ms after the hand stops.`,
  )
  await page.keyboard.press('Escape')
  await page.mouse.up()
  await wait(300)
}

const what = process.env.WHAT ?? 'heavy fifty'
if (what.includes('heavy')) {
  for (const [count, isLight] of [[5, false], [12, false], [12, true]] as const) {
    const page = await person()
    await draw(page, 'Heavy', grid(count, () => heavy(12, isLight)).map((one, at) => ({ ...one, x: (at % 4) * 340, y: Math.floor(at / 4) * 300 })))
    await page.waitForSelector(row())
    await chord(page, '1')
    await wait(3000)
    await pullOf(page, `${count} frames of 300 KB, ${isLight ? 'few lines' : 'every line changes'}`)
    await page.close()
  }
}
if (what.includes('fifty')) {
  const page = await person()
  const { id } = await draw(page, 'Fifty', grid(50, (at) => heavy(at ? 12 : 20, true)))
  /* open it again, and watch when the group comes, all at once or not */
  await page.evaluateOnNewDocument(() => {
    const w = window as any
    w.long = []
    w.came = []
    new PerformanceObserver((list) => {
      for (const one of list.getEntries()) w.long.push([Math.round(one.startTime), Math.round(one.duration)])
    }).observe({ type: 'longtask', buffered: true })
    const look = () => {
      const count = document.querySelectorAll('[data-tune="shared"] [data-tune-row]').length
      if (w.came.at(-1)?.[1] !== count) w.came.push([Math.round(performance.now()), count])
      requestAnimationFrame(look)
    }
    look()
  })
  await page.reload()
  await page.waitForSelector('[data-page-frames]')
  const head = await page.evaluate(() => Math.round(performance.now()))
  await page.waitForSelector(row())
  console.log(`50 frames of 300 KB: the panel is there after ${head} ms or less; [ms, rows]: ${JSON.stringify(await page.evaluate(() => (window as any).came))}`)
  await wait(2500)
  console.log(`live documents, all in view: ${await live(page)}`)
  /* a click on the empty canvas, with and without a frame picked before */
  for (let again = 0; again < 3; again++) {
    await (await page.$$('[data-frame-name]'))[0]!.click()
    await page.waitForSelector('[data-right-column="frame"]')
    await wait(400)
    await page.evaluate(() => ((window as any).long = []))
    /* from the press to the rows on the screen */
    await page.evaluate(() => {
      document.addEventListener(
        'pointerdown',
        () => {
          const from = performance.now()
          const look = () => {
            if (!document.querySelector('[data-tune="shared"] [data-tune-row]')) requestAnimationFrame(look)
            else (window as any).took = Math.round(performance.now() - from)
          }
          look()
        },
        { once: true, capture: true },
      )
    })
    await page.mouse.click(700, 60)
    await page.waitForSelector(row())
    await wait(300)
    const { took, long } = await page.evaluate(() => ({ took: (window as any).took, long: (window as any).long.map((one: number[]) => one[1]) }))
    console.log(`a click on the empty canvas: the rows are there ${took} ms after the press, long tasks ${JSON.stringify(long)}`)
  }
  await pullOf(page, 'the page of fifty, all in view')
  await chord(page, '0')
  await wait(3000)
  console.log(`live documents at 100%: ${await live(page)}`)
  await pullOf(page, 'the page of fifty, at 100%')
  await page.evaluate(() => ((window as any).long = []))
  await pull(page, 0.2)
  console.log(`live documents while one pulls: ${await live(page)}`)
  const from = Date.now()
  await page.mouse.up()
  while (new Set(await saved(page, id)).size > 1 && Date.now() - from < 60_000) await wait(100)
  const all = Date.now() - from
  const long = await page.evaluate(() => (window as any).long.map((one: number[]) => one[1]) as number[])
  console.log(`50 frames of 300 KB saved in ${all} ms, long tasks of the page: ${long.length}, the longest ${Math.max(0, ...long)} ms`)
}
await browser.close()
