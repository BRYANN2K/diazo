set +e
mkdir -p trial-out
bun install --frozen-lockfile
export CHROME_PATH="${CHROME_PATH:-$(./node_modules/.bin/browsers install "chrome@$(cat .chrome-version)" --path "$HOME/.cache/doop-chrome" | sed 's/^[^ ]* //' | tail -1)}"
"$CHROME_PATH" --version


demarrer() {
  set -a
  :
  set +a
}
arreter() { pkill -f seed-demo; sleep 1; pkill -9 -f 'seed-demo|vite|server/index' ; sleep 1; }
cat > trial/1-the-files.sh <<'FIN_DU_MORCEAU'
export BASE=$(git merge-base HEAD origin/feat/dia-136-pins-stay 2>/dev/null || echo 4af10cde)
mkdir -p .playwright-mcp/DIA-137
cat > .playwright-mcp/DIA-137/names.sh <<'NAMES'
#!/bin/sh
# Every name that the files taken out gave, looked for in the whole project (tracked files that exist).
for name in \
  NoteColumns noteColumns use-note-camera useNoteCamera NoteCamera NoteCameraSource FrameNoteCounts NoteCountList noteCountWords \
  noteCounts NoteCounts NoteKind countNotes useNoteCounts layoutNotes frameSpan NotePlace PlacedMark NoteFrame ColumnNote NoteLayoutInput \
  NOTE_WIDTH NOTE_EDGE NOTE_GAP NOTE_RISE NOTE_BESIDE NOTE_HEIGHT NOTE_SLACK \
  noKeep noIdea countFix countKeep countIdea countDrawing \
  on-review \
  data-note-column data-mark-note data-note-count data-frame-note-counts ReviewNotes.stories 'Editor/Review notes'
do
  found=$(git ls-files | while read -r f; do [ -f "$f" ] && printf '%s\0' "$f"; done | xargs -0 grep -lwF -- "$name" 2>/dev/null | tr '\n' ' ')
  if [ -z "$found" ]; then echo "ok  $name: nowhere"; else echo "NO  $name: $found"; bad=1; fi
done
exit ${bad:-0}
NAMES
cat > .playwright-mcp/DIA-137/title-fit.mts <<'TITLEFIT'
import * as O from './titleFit.old.ts'
import * as A from '../../src/lib/titleFit.ts'
let seed=137; const r=(n:number)=>{seed=(seed*1103515245+12345)&0x7fffffff;return seed%n}
const shape={full:12,mark:12}
const tally:any={A:{level:0,checks:0}}; const ex:any={A:[],B:[]}
let cases=0
for(let i=0;i<1000;i++){
  const parts:any[]=[]
  if(r(2))parts.push({full:11,mark:11,leaves:3})
  if(r(2))parts.push({full:60+r(40),mark:12,leaves:2})
  if(r(2))parts.push({full:13,mark:13,leaves:2})
  if(r(2))parts.push({full:40+r(150),mark:10})
  parts.push(shape)
  const has=r(2); const s={name:5+r(220),parts,checks:has?90+r(150):0,checksShort:has?45+r(40):0}
  for(let w=10;w<=600;w++){cases++
    const ol=O.titleLevel(s,w), want=ol===6?4:Math.min(ol,3), oc=O.checksFit(s,w)
    for(const [k,M] of [['A',A]] as any){
      const l=M.titleLevel(s,w),c=M.checksFit(s,w)
      if(l!==want){tally[k].level++; if(ex[k].length<3)ex[k].push({w,s,ol,l})}
      if(c!==oc)tally[k].checks++
    }}}
console.log(cases,JSON.stringify(tally)); console.log(JSON.stringify(ex.A[0] ?? "no difference"))
TITLEFIT
cat > .playwright-mcp/DIA-137/titleFit.old.ts <<'OLDFIT'
/**
 * What the title line of a frame shows at a given width. The line is as wide as
 * its frame on the screen, so it folds as one zooms out, in this order: the name
 * is cut, each word becomes its mark, then the marks of a synced and of a GitHub
 * frame leave, the lock, the count of what to keep, the count of the ideas, and
 * last the name. The shape of the status is never part of what leaves.
 */
export const TITLE_LEVEL = { words: 0, marks: 1, noSource: 2, noLock: 3, noKeep: 4, noIdea: 5, noName: 6 } as const
export type TitleLevel = (typeof TITLE_LEVEL)[keyof typeof TITLE_LEVEL]

/** One thing of the line, measured in screen px. */
export interface TitlePart {
  /** its width with its words */
  full: number
  /** its width once its words are a mark; the same for what has no words */
  mark: number
  /** the level it leaves at; unset, it stays */
  leaves?: TitleLevel
}

export interface TitleSizes {
  name: number
  parts: readonly TitlePart[]
  /** the words of the checks under the pointer, and their short form; 0 for none */
  checks: number
  checksShort: number
}

export type ChecksFit = 'full' | 'short' | 'none'

export const TITLE_GAP = 8
/** The room a `RowMark` takes, its edge included. */
export const ROW_MARK = 10
/* what a cut name keeps: about five letters before a word folds, three before a
   mark leaves, and one before the name itself goes */
const NAME_LEAST = { beforeWords: 44, beforeMarks: 28, last: 16 }
const LEVELS = Object.values(TITLE_LEVEL)

function widthAt({ name, parts }: TitleSizes, level: TitleLevel): number {
  const least =
    level === TITLE_LEVEL.words
      ? NAME_LEAST.beforeWords
      : level < TITLE_LEVEL.noIdea
        ? NAME_LEAST.beforeMarks
        : NAME_LEAST.last
  const widths = [
    ...(level < TITLE_LEVEL.noName ? [Math.min(name, least)] : []),
    ...parts
      .filter((part) => part.leaves === undefined || level < part.leaves)
      .map((part) => (level === TITLE_LEVEL.words ? part.full : part.mark)),
  ]
  return widths.reduce((sum, width) => sum + width, 0) + TITLE_GAP * Math.max(0, widths.length - 1)
}

/** The first level at which everything left fits in `width`. */
export function titleLevel(sizes: TitleSizes, width: number): TitleLevel {
  return LEVELS.find((level) => widthAt(sizes, level) <= width) ?? TITLE_LEVEL.noName
}

/** Whether the words of the checks have room beside everything else, without a cut. */
export function checksFit(sizes: TitleSizes, width: number): ChecksFit {
  if (!sizes.checks) return 'none'
  const room = width - widthAt(sizes, titleLevel(sizes, width)) - TITLE_GAP
  if (sizes.checks <= room) return 'full'
  return sizes.checksShort <= room ? 'short' : 'none'
}
OLDFIT
cat > .playwright-mcp/DIA-137/same-screen.mts <<'SAMESCREEN'
/* Throwaway. The same canvas, with a comment of each kind, in the page from before and in the page
   of now, on one server: compared pixel by pixel at 1440, 900 and 390px. Then what each build weighs.
   OLD_DIST is the build of the commit from before, NEW_DIST the one of now (dist/); WORK keeps the pictures. */
import { spawn, type ChildProcess } from 'node:child_process'
import { mkdirSync, mkdtempSync, openSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { createServer, type AddressInfo } from 'node:net'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { createRequire } from 'node:module'
import { gzipSync } from 'node:zlib'
import puppeteer, { type Page } from 'puppeteer-core'
import { preview } from 'vite'

type Any = Record<string, any>
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')
const OUT = process.env.WORK!
mkdirSync(path.join(OUT, 'shots'), { recursive: true })
const wait = (ms: number) => new Promise((done) => setTimeout(done, ms))
let bad = 0
const is = (what: string, ok: boolean, got: unknown = '') => {
  if (!ok) bad++
  console.log(ok ? `ok  ${what}` : `NO  ${what}: ${JSON.stringify(got)}`)
}
const freePort = () =>
  new Promise<number>((done) => {
    const probe = createServer().listen(0, '127.0.0.1', () => {
      const { port } = probe.address() as AddressInfo
      probe.close(() => done(port))
    })
  })

const dist = { old: process.env.OLD_DIST!, new: process.env.NEW_DIST ?? path.join(ROOT, 'dist') }
function weigh(dir: string) {
  const all = { js: [0, 0], css: [0, 0] }
  let text = ''
  for (const file of readdirSync(path.join(dir, 'assets'))) {
    const kind = file.endsWith('.js') ? 'js' : file.endsWith('.css') ? 'css' : null
    if (!kind) continue
    const bytes = readFileSync(path.join(dir, 'assets', file))
    all[kind][0]! += bytes.length
    all[kind][1]! += gzipSync(bytes).length
    if (kind === 'js') text += bytes.toString()
  }
  return { ...all, words: text.includes('{count} a corrigir') }
}
const weight = { old: weigh(dist.old), new: weigh(dist.new) }
for (const kind of ['js', 'css'] as const)
  console.log(`weight ${kind}: ${weight.old[kind].join(' / ')} before, ${weight.new[kind].join(' / ')} after (bytes / gzip)`)
is('the words of the counts are in the build from before, and not in this one', weight.old.words && !weight.new.words)

const work = mkdtempSync(path.join(tmpdir(), 'dia137-'))
const [api, web] = [await freePort(), await freePort()]
const origin = `http://localhost:${web}`
let server: ChildProcess
const log = openSync(path.join(OUT, 'server.log'), 'w')
async function start() {
  server = spawn(process.execPath, ['--import', pathToFileURL(createRequire(import.meta.url).resolve('tsx')).href, path.join(ROOT, 'server/index.ts')], {
    cwd: work,
    stdio: ['ignore', log, log],
    env: { PATH: process.env.PATH, HOME: work, PORT: String(api), BETTER_AUTH_URL: origin, CHROME_PATH: process.env.CHROME_PATH!, REQUIRE_EMAIL_VERIFICATION: 'false', BETTER_AUTH_SECRET: 'only-for-this-comparison-0123456789' },
  })
  for (let i = 0; !(await fetch(`http://localhost:${api}/healthz`).then((r) => r.ok, () => false)); i++) {
    if (i > 300) throw new Error('the server did not start')
    await wait(200)
  }
}
async function stop() {
  if (server.exitCode !== null || server.signalCode !== null) return
  const old = server
  const gone = new Promise((done) => old.once('exit', done))
  const late = setTimeout(() => old.kill('SIGKILL'), 8000)
  old.kill('SIGTERM')
  await gone
  clearTimeout(late)
}
process.on('exit', () => server?.kill('SIGKILL'))
await start()
const target = { target: `http://localhost:${api}` }
const serve = (outDir: string) =>
  preview({ configFile: false, logLevel: 'error', appType: 'spa', build: { outDir }, preview: { port: web, strictPort: true, proxy: { '/api': target, '/i/': target, '/ws': { target: `ws://localhost:${api}`, ws: true } } } })
let front = await serve(dist.old)

/* repainting only a part of a tile leaves the soft edge of a round shape a little different from one load to the next */
const browser = await puppeteer.launch({ executablePath: process.env.CHROME_PATH!, headless: true, args: ['--no-sandbox', '--disable-partial-raster'] })
async function person(name: string) {
  const page = await (await browser.createBrowserContext()).newPage()
  page.setDefaultTimeout(15_000)
  await page.evaluateOnNewDocument('globalThis.__name = (f) => f')
  await page.goto(origin)
  const call = async (method: string, url: string, body?: object) => {
    const res = (await page.evaluate(
      async (method, url, body) => {
        const res = await fetch(url, { method, headers: { 'content-type': 'application/json' }, body: body && JSON.stringify(body) })
        return { status: res.status, body: await res.json().catch(() => null) }
      },
      method,
      url,
      body as Any | undefined,
    )) as { status: number; body: Any }
    if (res.status >= 300) throw new Error(`${method} ${url}: ${res.status} ${JSON.stringify(res.body)}`)
    return res.body
  }
  await call('POST', '/api/auth/sign-up/email', { email: `${name.toLowerCase()}@dia137.test`, password: 'password12345', name })
  await page.evaluate(() => {
    localStorage.setItem('doop-locale', 'en')
    localStorage.setItem('doop:onboarding', '{"dismissed":true}')
  })
  return { page, call }
}

try {
  const [ann, ben] = [await person('Ann'), await person('Ben')]
  const canvas = await ann.call('POST', '/api/canvases', { name: 'Same screen' })
  const pageId = canvas.pages[0].id as string
  const html = (words: string) => `<body style="margin:0;background:#fff"><h1 style="margin:0;padding:30px;font:700 40px Arial">${words}</h1><button style="margin:30px">Start</button></body>`
  const add = (name: string, x: number, words: string) => ann.call('POST', `/api/canvases/${canvas.id}/frames`, { name, x, y: 0, width: 500, height: 400, html: html(words) })
  const hero = await add('Landing page, hero', 0, 'Notes that write themselves')
  const plans = await add('Pricing', 620, 'Plans for every team')
  await ann.call('PATCH', `/api/frames/${plans.id}`, { locked: true })
  await ann.call('PATCH', `/api/canvases/${canvas.id}`, { linkAccess: 'edit' })
  const draw = async (points: number[][], note: string, frameId?: string) => {
    const strokes = [{ kind: 'arrow', points: points.map(([x, y]) => ({ x, y })) }]
    const { id } = await ann.call('POST', `/api/canvases/${canvas.id}/marks`, { pageId, strokes, ...(frameId ? { frameId } : {}) })
    await ann.call('PATCH', `/api/comments/${id}/mark`, { note })
    return id as string
  }
  const drawn = await draw([[60, 200], [200, 260]], 'Too far left', hero.id)
  await draw([[60, 480], [180, 520]], 'More air here')
  await draw([[430, 300], [700, 330]], 'One line for both', hero.id)
  const clicked = await ben.call('POST', `/api/frames/${hero.id}/comments`, { x: 300, y: 330, text: 'Too small' })
  await ann.call('POST', `/api/comments/${clicked.id}/replies`, { text: 'Twice as big?' }).catch((e) => console.log('note:', e.message))
  await ben.call('POST', `/api/canvases/${canvas.id}/comments`, { pageId, x: 300, y: 500, text: 'A second hero?' })
  const solved = await ben.call('POST', `/api/frames/${plans.id}/comments`, { x: 40, y: 350, text: 'Done already' })
  await ann.call('POST', `/api/comments/${solved.id}/resolve`)

  /* the three marks of a review from before, and one comment of an agent, written as the server
     wrote them then; and everything three days old, so that no clock moves between two pictures */
  await wait(1500)
  await stop()
  {
    process.env.NODE_ENV = 'development' // vite's preview says production, and the schema reads the settings
    const { PGlite } = await import('@electric-sql/pglite')
    const { drizzle } = await import('drizzle-orm/pglite')
    const t = await import(pathToFileURL(path.join(ROOT, 'server/db/schema.ts')).href)
    const client = new PGlite(path.join(work, 'data/pg'))
    const db = drizzle(client)
    const at = Date.now() - 3 * 24 * 3600_000 - 3600_000
    const by = { canvasId: canvas.id, pageId }
    await db.insert(t.reviews).values({ ...by, id: 'old', authorName: 'Ben', authorUserId: null, createdAt: at, status: 'sent', sentAt: at })
    const old = (color: string, intent: string, y: number) => ({
      ...by, id: `old-${intent}`, x: 660, y, snippet: '', fromName: 'Ben', text: `Old ${intent}`, at, intent, targets: [], refs: [], reviewId: 'old',
      ink: { strokes: [{ kind: 'pen', points: [{ x: 660, y }, { x: 800, y: y + 30 }] }], color, bbox: { x: 660, y, width: 140, height: 30 }, frameId: plans.id, frameVersion: 1, localBbox: { x: 40, y, width: 140, height: 30 } },
    })
    await db.insert(t.comments).values([old('red', 'fix', 150), old('green', 'keep', 220), old('blue', 'idea', 290)] as never)
    await db.insert(t.comments).values({ ...by, id: 'agent', frameId: hero.id, x: 440, y: 40, snippet: '', fromName: 'Diazo', text: 'I made it shorter', at } as never)
    await db.update(t.comments).set({ at } as never)
    await client.close()
  }
  await start()

  const views = async (): Promise<Record<string, string>> => {
    const all: Record<string, string> = {}
    for (const width of [1440, 900, 390]) {
      const view = await ann.page.browserContext().newPage()
      view.setDefaultTimeout(8_000)
      await view.setViewport({ width, height: 900 })
      await view.goto(`${origin}/c/${canvas.id}`)
      await view.waitForSelector('[data-comment-pin]').catch(async (e) => {
        await view.screenshot({ path: path.join(OUT, 'failed.png') as `${string}.png` })
        console.log('on the page:', (await view.evaluate(() => document.body.innerText)).slice(0, 400))
        throw e
      })
      await wait(1200)
      /* the cursor of a field blinks by the clock */
      await view.addStyleTag({ content: '* { caret-color: transparent !important }' })
      /* A small frame is a picture that the server draws (src/lib/frameLod.ts), and the first one takes it a
         while: wait until each frame has its document or its picture, and until nothing moves any more. */
      const take = async (name: string) => {
        await wait(450)
        await view.waitForFunction(() => [...document.querySelectorAll('[data-frame-surface]')].every((el) => el.querySelector('iframe, [data-frame-image="ready"] img')), { timeout: 20_000 })
        let last = ''
        for (let i = 0; i < 20; i++) {
          const now = (await view.screenshot({ encoding: 'base64' })) as string
          if (now === last) break
          last = now
          await wait(300)
        }
        all[`${name}, ${width}px`] = last
      }
      all[`pins ${width}`] = String(await view.$$eval('[data-comment-pin]', (pins) => pins.length))
      await take('at rest')
      await view.keyboard.press('m')
      await take('the pen')
      await view.keyboard.press('v')
      await view.focus(`[data-comment-pin="${drawn}"]`)
      await take('a pin looked at, with its ink')
      await view.keyboard.press('Enter')
      await view.waitForSelector('[data-comment-popover]')
      await take('its thread')
      await view.keyboard.press('Escape')
      /* small frames: the line over them folds as far as it goes */
      await view.mouse.move(width / 2, 700)
      await view.keyboard.down('Control')
      for (const step of [1, 2, 3, 4]) {
        for (let i = 0; i < 6; i++) await view.mouse.wheel({ deltaY: 25 })
        await take(`zoomed out, step ${step}`)
      }
      await view.keyboard.up('Control')
      all[`levels ${width}`] = (await view.$$eval('[data-frame-title]', (l) => l.map((el) => (el as HTMLElement).dataset.titleLevel))).join()
      await view.close()
    }
    return all
  }
  const before = await views()
  await front.close()
  front = await serve(dist.new)
  const after = await views()
  for (const name of Object.keys(before)) {
    if (/^(pins|levels) /.test(name)) {
      console.log(`    ${name}: ${before[name]} before, ${after[name]} after`)
      continue
    }
    const { count: off, where } = await ben.page.evaluate(
      async (a, b, width) => {
        const read = async (png: string) => {
          const image = await createImageBitmap(await (await fetch(`data:image/png;base64,${png}`)).blob())
          const on = new OffscreenCanvas(image.width, image.height).getContext('2d')!
          on.drawImage(image, 0, 0)
          return on.getImageData(0, 0, image.width, image.height).data
        }
        const [one, two] = [await read(a), await read(b)]
        let count = one.length === two.length ? 0 : -1
        const [xs, ys]: number[][] = [[], []]
        for (let i = 0; i < one.length; i++)
          if (Math.abs(one[i]! - two[i]!) > 3) {
            count++
            xs!.push((i >> 2) % width)
            ys!.push(Math.floor((i >> 2) / width))
          }
        const span = (all: number[]) => all.reduce(([least, most], v) => [Math.min(least!, v), Math.max(most!, v)], [Infinity, -Infinity]).join(' to ')
        return { count, where: `x ${span(xs!)}, y ${span(ys!)}` }
      },
      before[name]!,
      after[name]!,
      Number(/(\d+)px$/.exec(name)![1]),
    )
    is(`the same pixels: ${name}`, off === 0, off)
    if (off) console.log(`    where: ${where}`)
    /* one that differs is also kept beside this script */
    const slug = name.replaceAll(/[ ,]+/g, '-')
    for (const file of [path.join(OUT, 'shots', slug), ...(off ? [path.join(path.dirname(fileURLToPath(import.meta.url)), `differs-${slug}`)] : [])]) {
      writeFileSync(`${file}-before.png`, before[name]!, 'base64')
      writeFileSync(`${file}-after.png`, after[name]!, 'base64')
    }
  }
  console.log(bad ? `${bad} NOT right` : 'all right')
} catch (error) {
  bad++
  console.error(error)
} finally {
  await browser.close()
  await front.close()
  await stop()
  rmSync(work, { recursive: true, force: true })
  process.exitCode = bad ? 1 : 0
}
SAMESCREEN
FIN_DU_MORCEAU
echo "######## The files"
( time timeout 1200 bash trial/1-the-files.sh ) 2>&1 | tee trial-out/1-the-files.log; echo "code ${PIPESTATUS[0]}" | tee -a trial-out/1-the-files.log
cat > trial/2-the-comparison.sh <<'FIN_DU_MORCEAU'
BASE=$(git merge-base HEAD origin/feat/dia-136-pins-stay 2>/dev/null || echo 4af10cde)
rm -rf /tmp/dia-137-base /tmp/dia-137-old /tmp/dia-137-new /tmp/dia-137-out && mkdir /tmp/dia-137-base
git archive "$BASE" | tar -x -C /tmp/dia-137-base && ln -s "$PWD/node_modules" /tmp/dia-137-base/node_modules
(cd /tmp/dia-137-base && NODE_ENV=production node_modules/.bin/vite build --outDir /tmp/dia-137-old --emptyOutDir)
NODE_ENV=production node_modules/.bin/vite build --outDir /tmp/dia-137-new --emptyOutDir
OLD_DIST=/tmp/dia-137-old NEW_DIST=/tmp/dia-137-new WORK=/tmp/dia-137-out node_modules/.bin/tsx .playwright-mcp/DIA-137/same-screen.mts
FIN_DU_MORCEAU
echo "######## The comparison"
( time timeout 1200 bash trial/2-the-comparison.sh ) 2>&1 | tee trial-out/2-the-comparison.log; echo "code ${PIPESTATUS[0]}" | tee -a trial-out/2-the-comparison.log
mkdir -p trial-out/pictures
find .playwright-mcp /tmp -name '*.png' -path '*ictures*' -newer trial/recipe.sh -exec cp {} trial-out/pictures/ ';' 2>/dev/null
find .playwright-mcp -maxdepth 2 -name '*.png' -newer trial/recipe.sh -exec cp {} trial-out/pictures/ ';' 2>/dev/null
ls trial-out/pictures; grep -c "" /dev/null; true
