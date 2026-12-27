/* What the sliders of a frame do. From the root of the repository, with CHROME_PATH set:
     tsx read.mts                          reads the frames saved in OUT, <name>-<width>x<height>.html
     tsx read.mts <canvas id> [frame id …] takes them from the demo first (needs tools.mts beside it)
   Each slider is drawn at both ends (each option, on and off, two words) and the pixels are compared, with
   the pictures one after the other. "By itself" is what differs between two pictures of the same frame. */
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import path from 'node:path'
import { pathToFileURL } from 'node:url'

const req = createRequire(path.join(process.cwd(), 'package.json'))
const puppeteer = req('puppeteer-core')
const sharp = req('sharp')
const { readSliders, writeSlider } = (await import(pathToFileURL(path.resolve('shared/sliders.ts')).href)) as any
const OUT = process.env.OUT ?? '.playwright-mcp/DIA-158/frames'
const HOST = `http://localhost:${process.env.DEMO_API_PORT ?? 4558}`
const slug = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'x'
mkdirSync(OUT, { recursive: true })

const [canvasId, ...only] = process.argv.slice(2)
if (canvasId) {
  const { call } = (await import('./tools.mts')) as any
  const ask = async (tool: string, args: unknown) => JSON.parse((await call(tool, args)).content[0].text)
  for (const f of (await ask('get_canvas', { canvas_id: canvasId })).frames) {
    if (only.length && !only.includes(f.id)) continue
    const got = await ask('get_frame', { frame_id: f.id, expand_components: true })
    console.log(`${f.name} (${f.id}) as an agent reads it: ${JSON.stringify(got.sliders ?? [])}`)
    writeFileSync(`${OUT}/${slug(f.name)}-${Math.round(f.width)}x${Math.round(f.height)}.html`, got.html)
  }
}

const browser = await puppeteer.launch({ executablePath: process.env.CHROME_PATH, headless: true, args: ['--no-sandbox', '--hide-scrollbars'] })
async function picture(html: string, width: number, height: number): Promise<Buffer> {
  const page = await browser.newPage()
  try {
    await page.setViewport({ width, height })
    /* a real page at the address of the demo, so its images (/a/…) load when it is open */
    const at = `${HOST}/frame-to-read`
    await page.setRequestInterception(true)
    page.on('request', (r: any) =>
      r.url() === at ? r.respond({ status: 200, contentType: 'text/html; charset=utf-8', body: html }) : r.continue(),
    )
    await page.emulateMediaFeatures([{ name: 'prefers-color-scheme', value: 'light' }])
    await page.goto(at, { waitUntil: 'load', timeout: 30_000 })
    await page.evaluate(() => document.fonts.ready.then(() => undefined))
    await new Promise((r) => setTimeout(r, 1000))
    return Buffer.from(await page.screenshot({ type: 'png' }))
  } finally {
    await page.close()
  }
}
/** The part of the pixels, in %, where a colour moves by more than 12 of 255. */
async function differ(a: Buffer, b: Buffer): Promise<number> {
  const [x, y] = await Promise.all([a, b].map((p) => sharp(p).removeAlpha().raw().toBuffer()))
  let n = 0
  for (let i = 0; i < x.length; i += 3)
    if (Math.max(Math.abs(x[i] - y[i]), Math.abs(x[i + 1] - y[i + 1]), Math.abs(x[i + 2] - y[i + 2])) > 12) n++
  return (n / (x.length / 3)) * 100
}
function ends(s: any): string[] {
  if (s.kind === 'number') return [String(s.min), String(s.max)]
  if (s.kind === 'switch') return ['on', 'off']
  if (s.kind === 'word') return ['"Diazo"', '"A longer word"']
  return s.kind === 'choice' ? s.options.map((o: string) => o.trim().toLowerCase().replace(/ +/g, '-')) : s.options
}

let wrong = 0
try {
  for (const file of readdirSync(OUT).filter((f) => /-\d+x\d+\.html$/.test(f)).sort()) {
    const [, name, w, h] = /^(.*)-(\d+)x(\d+)\.html$/.exec(file)!
    const html = readFileSync(`${OUT}/${file}`, 'utf8')
    const { sliders, skipped } = readSliders(html)
    const now = await picture(html, +w!, +h!)
    writeFileSync(`${OUT}/${name}.png`, now)
    const alone = await differ(now, await picture(html, +w!, +h!))
    const good = sliders.length >= 3 && sliders.length <= 5 && !skipped.length
    if (!good) wrong++
    console.log(`\n${good ? 'ok' : 'NO'}  ${name}, ${w} x ${h}: ${sliders.length} sliders, ${skipped.length} broken. By itself ${alone.toFixed(1)}%`)
    for (const s of skipped) console.log(`    broken: ${s.name}: ${s.reason}`)
    for (const s of sliders) {
      const shots: Buffer[] = []
      for (const [i, end] of ends(s).entries()) {
        const drawn = writeSlider(html, s.variable, end)
        if (!drawn) throw new Error(`${s.variable} does not take ${end}`)
        shots.push(await picture(drawn, +w!, +h!))
        writeFileSync(`${OUT}/${name}--${slug(s.name)}-${i}.png`, shots[i]!)
      }
      const change = await differ(shots[0]!, shots.at(-1)!)
      const ok = change > alone + 0.05
      if (!ok) wrong++
      const grip = new RegExp(`data-doop-grip\\s*=\\s*["']?${s.variable}["'\\s>]`).test(html) ? ', with a grip' : ''
      console.log(`${ok ? 'ok' : 'NO'}  ${s.name}, ${s.kind}${grip}: ${ends(s).join(' / ')}${s.unit ? ` (${s.unit})` : ''}, now ${s.text}, left ${s.left} by ${s.by}. ${change.toFixed(1)}% of the pixels change`)
    }
  }
} finally {
  await browser.close()
}
console.log(wrong ? `\n${wrong} NO` : '\nall right')
process.exitCode = wrong ? 1 : 0
