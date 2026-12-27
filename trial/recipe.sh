set +e
mkdir -p trial-out
bun install --frozen-lockfile
export CHROME_PATH="${CHROME_PATH:-$(./node_modules/.bin/browsers install "chrome@$(cat .chrome-version)" --path "$HOME/.cache/doop-chrome" | sed 's/^[^ ]* //' | tail -1)}"
"$CHROME_PATH" --version

export DEMO_API_PORT=4538
export DEMO_WEB_PORT=4438

demarrer() {
  set -a
export DEMO_API_PORT=4538 DEMO_WEB_PORT=4438
node_modules/.bin/tsx scripts/seed-demo.ts > /tmp/dia138-demo.log 2>&1 &
DEMO_PID=$!
for i in $(seq 1 60); do grep -q 'demo ready' /tmp/dia138-demo.log && break; sleep 2; done; tail -1 /tmp/dia138-demo.log

  set +a
}
arreter() { pkill -f seed-demo; sleep 1; pkill -9 -f 'seed-demo|vite|server/index' ; sleep 1; }
cat > trial/1-write-the-script-and-run-it.sh <<'FIN_DU_MORCEAU'
mkdir -p .playwright-mcp/DIA-138
cat > .playwright-mcp/DIA-138/check.mts <<'CHECK'
/* Throwaway. What an agent gets of the open comments, from the demo's real server over MCP:
   it makes three comments like those of 291, prints the two texts whole and the size of each
   picture, saves the pictures, then tries what it takes. Demo data only. */
import { mkdirSync, writeFileSync } from 'node:fs'
import sharp from 'sharp'

const API = `http://localhost:${process.env.DEMO_API_PORT ?? 4410}`
const WEB = `http://localhost:${process.env.DEMO_WEB_PORT ?? 4310}`
const OUT = process.env.OUT ?? '.playwright-mcp/DIA-138'
mkdirSync(OUT, { recursive: true })
type Any = Record<string, any>
let bad = 0
const check = (what: string, got: unknown, wanted: unknown) => {
  const right = JSON.stringify(got) === JSON.stringify(wanted)
  if (!right) bad++
  console.log(`${right ? 'ok ' : 'NO '} ${what}: ${JSON.stringify(got)}${right ? '' : `, not ${JSON.stringify(wanted)}`}`)
}

let cookie = ''
async function rest(method: string, url: string, body?: object): Promise<Any> {
  const res = await fetch(API + url, {
    method,
    headers: { 'content-type': 'application/json', origin: WEB, cookie },
    ...(body ? { body: JSON.stringify(body) } : {}),
  })
  const set = res.headers.getSetCookie().map((c) => c.split(';')[0])
  if (set.length) cookie = set.join('; ')
  if (!res.ok) throw new Error(`${method} ${url}: ${res.status} ${await res.text()}`)
  return res.json()
}
await rest('POST', '/api/auth/sign-in/email', { email: 'maya@fieldnote.example', password: 'fieldnote-demo-only' })
const made = await rest('POST', '/api/agent-keys', { name: 'DIA-138 check' })
/* the answer has the start of the key too: the secret is the long one */
const key = [...JSON.stringify(made).matchAll(/dpk_[\w-]+/g)].map((m) => m[0]).sort((a, b) => b.length - a.length)[0]!

type Block = { type: string; text?: string; data?: string }
async function tool(name: string, args: Any): Promise<{ content: Block[]; isError?: boolean }> {
  const res = await fetch(`${API}/mcp`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', authorization: `Bearer ${key}` },
    body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name, arguments: args } }),
  })
  const answer = (await res.json()) as Any
  if (!answer.result) throw new Error(`${name}: ${JSON.stringify(answer)}`)
  return answer.result
}

const page = (body: string) => `<!doctype html>
<html>
<head>
<style>
  body { margin: 0; background: #fbf8f3; color: #221d18; font-family: Geist, Inter, sans-serif; position: relative; height: 640px }
  h1 { position: absolute; left: 64px; top: 120px; width: 700px; margin: 0; font-size: 56px; line-height: 64px }
  .small { position: absolute; left: 64px; top: 280px; margin: 0; font-size: 18px; line-height: 28px }
  .buy { position: absolute; left: 64px; top: 350px; width: 180px; height: 48px; border: 0; background: #221d18; color: #fff; font-size: 16px }
</style>
</head>
<body>
${body}
</body>
</html>`
const canvas = await rest('POST', '/api/canvases', { name: 'DIA-138' })
const pageId = (canvas.pages?.[0]?.id ?? `${canvas.id}:page1`) as string
const frame = (name: string, x: number, body: string) =>
  rest('POST', `/api/canvases/${canvas.id}/frames`, { name, pageId, x, y: 0, width: 960, height: 640, html: page(body) })
const hero = await frame('Landing Hero', 0, `  <h1 data-doop-name="Title">Your interviews, sorted<br><span>by Monday.</span></h1>
  <p class="small">No card needed. Cancel when you like.</p>
  <button class="buy">Start for free</button>`)
const pricing = await frame('Pricing', 1040, `  <h1>One price</h1>`)
const idOf = async (id: string, re: RegExp) => {
  const text = (await tool('get_frame', { frame_id: id })).content[0]!.text!
  return (JSON.parse(text).html as string).match(re)?.[1]
}

const oval = (cx: number, cy: number, rx: number, ry: number) =>
  Array.from({ length: 40 }, (_, i) => {
    const a = (i / 38) * 2 * Math.PI - 2
    return { x: cx + Math.cos(a) * (rx + i / 8), y: cy + Math.sin(a) * (ry + i / 10) }
  })
const line = (...points: [number, number][]) => points.map(([x, y]) => ({ x, y }))
const pen = (points: { x: number; y: number }[]) => ({ kind: 'pen', points, ground: 'light' })
/* as the window does it: the drawing first, then its words, then that they are finished */
const draw = async ({ words, ...body }: Any) => {
  const drawn = await rest('POST', `/api/canvases/${canvas.id}/marks`, { pageId, done: false, ...body })
  await rest('PATCH', `/api/comments/${drawn.id}/mark`, { ...(words ? { note: words } : {}), done: true })
  return drawn
}
/** A box as a hand draws it: many points, so that its corners stay corners. */
const box = (l: number, t: number, w: number, h: number) => {
  const corners = line([l, t], [l + w, t - 2], [l + w + 2, t + h], [l + 2, t + h + 2], [l, t + 2])
  return corners.slice(1).flatMap((to, i) => {
    const from = corners[i]!
    return Array.from({ length: 12 }, (_, k) => ({
      x: from.x + ((to.x - from.x) * k) / 11 + Math.sin(k) * 1.5,
      y: from.y + ((to.y - from.y) * k) / 11 + Math.cos(k) * 1.5,
    }))
  })
}

/* the words have no id: what the browser finds them by is their path, until something names them */
const one = await draw({
  frameId: hero.id,
  words: 'softer, no promise',
  strokes: [pen(oval(214, 216, 176, 38))],
  targets: [
    { frameId: hero.id, kind: 'element', relation: 'encloses', selector: 'body > h1 > span', tag: 'span', text: 'by Monday.', bbox: { x: 64, y: 184, width: 296, height: 64 } },
  ],
})
const two = await draw({
  frameId: hero.id,
  strokes: [pen(line([58, 296], [140, 290], [250, 298], [386, 291]))],
  targets: [
    { frameId: hero.id, kind: 'element', relation: 'crosses', selector: 'body > p', tag: 'p', text: 'No card needed. Cancel when you like.', bbox: { x: 64, y: 280, width: 316, height: 28 } },
  ],
})
const x = 1040
const three = await draw({
  frameId: pricing.id,
  words: 'Marco’s quote, from the landing page',
  strokes: [
    pen(box(x + 90, 260, 160, 160)),
    pen(line([x + 300, 290], [x + 420, 286], [x + 560, 292])),
    pen(line([x + 300, 330], [x + 380, 334], [x + 480, 328])),
    pen(box(x + 300, 380, 120, 40)),
  ],
})
await rest('POST', `/api/comments/${one.id}/replies`, { text: 'Two ideas are fine.' })

const ids = (texts: Block[]) => (JSON.parse(texts[0]!.text!).marks as Any[]).map((m) => m.commentId)
const read = async (args: Any = {}) => (await tool('get_review', { canvas_id: canvas.id, ...args })).content
const AGENT = { agent_name: 'Claude Code' }

console.log('\n== The answer to get_review, reading ==\n')
const answer = await read()
console.log(JSON.stringify(JSON.parse(answer[0]!.text!), null, 2))
console.log(`\n-- the second text --\n\n${answer[1]!.text}\n\n-- then --\n`)
writeFileSync(`${OUT}/answer-1.json`, JSON.stringify(JSON.parse(answer[0]!.text!), null, 2))
writeFileSync(`${OUT}/answer-2.txt`, `${answer[1]!.text}\n`)
let shot = 0
let caption = ''
for (const block of answer.slice(2)) {
  if (block.type === 'text') caption = block.text!
  else {
    const png = Buffer.from(block.data!, 'base64')
    const { width, height } = await sharp(png).metadata()
    const file = `${OUT}/picture-${++shot}.png`
    writeFileSync(file, png)
    console.log(`${file} ${width}×${height}: ${caption}`)
  }
}

if (process.env.ONLY === 'pictures') process.exit(0)

console.log('\n== What it takes ==\n')
const holder = async (id: string) =>
  (JSON.parse((await tool('get_comments', { canvas_id: canvas.id })).content[0]!.text!) as Any[]).find((c) => c.id === id)
    ?.claimedBy ?? null
const words = answer[1]!.text!
check('oldest first', ids(answer), [one.id, two.id, three.id])
check('review is null, reviews is there', [JSON.parse(answer[0]!.text!).review, JSON.parse(answer[0]!.text!).reviews], [null, []])
check('reading took nothing', [await holder(one.id), await holder(three.id)], [null, null])
check('"me" is the person of the key', ids(await read({ author: 'me', include_images: false })).length, 3)
check('another name has none', ids(await read({ author: 'Ann', include_images: false })), [])
const bare = await read({ claim: true, include_images: false, ...AGENT })
check('a bare claim says so first', bare[1]!.text!.startsWith('Nothing was taken.'), true)
check('and took nothing', await holder(one.id), null)
const onFrame = await read({ frame_id: hero.id, claim: true, include_images: false, ...AGENT })
check('claim on Landing Hero', ids(onFrame), [one.id, two.id])
check('takes those, not the one on Pricing', [await holder(one.id), await holder(two.id), await holder(three.id)], ['Claude Code', 'Claude Code', null])
const other = await read({ include_images: false, agent_name: 'Cursor' })
check('another agent sees who has them', [ids(other), other[1]!.text!.includes('“Claude Code”')], [[three.id], true])

console.log('\n== The code, handed to edit_frame_html as it is ==\n')
for (const [i, code] of [...words.matchAll(/```html\n([\s\S]*?)\n```/g)].map((m) => m[1]!).entries()) {
  const got = await tool('edit_frame_html', { frame_id: hero.id, old_str: code, new_str: code.replace(/>([^<]+)</, '>$1 <'), ...AGENT })
  check(`code ${i + 1}`, Boolean(got.isError), false)
}
check('the title has its id', Boolean(await idOf(hero.id, /<h1[^>]*data-doop-name="(Title)"/)), true)

console.log('\n== Twenty-one comments on seven frames ==\n')
const big = await rest('POST', '/api/canvases', { name: 'DIA-138 many' })
for (let f = 0; f < 7; f++) {
  const held = await rest('POST', `/api/canvases/${big.id}/frames`, { name: `Screen ${f + 1}`, x: f * 1040, y: 0, width: 960, height: 640, html: page('<h1>One price</h1><p class="small">Small line</p>') })
  for (let c = 0; c < 3; c++) await rest('POST', `/api/frames/${held.id}/comments`, { text: `Note ${f * 3 + c + 1}`, x: 100 + c * 200, y: 150 })
}
for (const include_images of [false, true]) {
  const from = performance.now()
  const { content } = await tool('get_review', { canvas_id: big.id, include_images })
  const took = Math.round(performance.now() - from)
  const images = content.filter((b) => b.type === 'image')
  const size = Math.round(images.reduce((n, b) => n + b.data!.length, 0) / 1024)
  console.log(`${include_images ? 'with' : 'without'} pictures: ${took} ms, ${images.length} pictures, ${size} KB`)
  if (include_images) check('twenty comments, 6 frames, a close-up of each on them', [ids(content).length, images.length], [20, 6 + 18])
}
console.log('\n== A click on a thing, on a whole frame, on the canvas, and a drawing off every frame ==\n')
const odd = await rest('POST', '/api/canvases', { name: 'DIA-138 clicks' })
const oddPage = (odd.pages?.[0]?.id ?? `${odd.id}:page1`) as string
const held = await rest('POST', `/api/canvases/${odd.id}/frames`, { name: 'Screen', x: 0, y: 0, width: 960, height: 640, html: page('<h1>One price</h1><button class="buy">Start for free</button>') })
await rest('POST', `/api/frames/${held.id}/comments`, { selector: 'body > button', text: 'Make it a link', x: 150, y: 372, elementOrigin: { x: 64, y: 350 } })
await rest('POST', `/api/frames/${held.id}/comments`, { text: 'Warmer', x: 700, y: 500 })
await rest('POST', `/api/canvases/${odd.id}/comments`, { pageId: oddPage, text: 'One more screen here', x: 1100, y: 200 })
await rest('POST', `/api/canvases/${odd.id}/marks`, { pageId: oddPage, strokes: [{ kind: 'arrow', points: line([1020, 420], [1240, 460]) }] })
const clicks = (await tool('get_review', { canvas_id: odd.id })).content
console.log(clicks[1]!.text)
mkdirSync('/tmp/dia-138', { recursive: true })
for (const [i, block] of clicks.filter((b) => b.type === 'image').entries())
  writeFileSync(`/tmp/dia-138/click-${i + 1}.png`, Buffer.from(block.data!, 'base64'))
console.log(clicks.slice(2).flatMap((b) => (b.type === 'text' ? [b.text] : [])).join('\n'))
check('one of the frame, one close-up of each', clicks.filter((b) => b.type === 'image').length, 1 + 4)

console.log('\n== The same once the frame was moved, turned and sent to another page ==\n')
/* a drawing on the button, then the frame goes; what an agent reads is in the px of the frame */
await rest('POST', `/api/canvases/${odd.id}/marks`, { pageId: oddPage, frameId: held.id, strokes: [pen(line([60, 440], [150, 436], [250, 442]))] })
const boxes = async () => {
  const { content } = await tool('get_review', { canvas_id: odd.id, frame_id: held.id })
  const marks = JSON.parse(content[0]!.text!).marks as Any[]
  return { content, boxes: marks.map((m) => m.bbox), changed: marks.map((m) => Boolean(m.frameChanged)) }
}
const here = await boxes()
check('the click on the button is on its point', here.boxes[0], { x: 150, y: 372, width: 0, height: 0 })
const later = 'later-page'
await rest('PUT', `/api/canvases/${odd.id}/pages`, { expectedPages: [{ id: oddPage, name: 'Page 1' }], pages: [{ id: oddPage, name: 'Page 1' }, { id: later, name: 'Later' }] })
await rest('PATCH', `/api/frames/${held.id}`, { x: 3000, y: -200, rotation: 30, pageId: later })
const there = await boxes()
check('the same numbers', there.boxes, here.boxes)
check('and no word of a change', there.changed, [false, false, false])
check('by page', [
  ids(await (await tool('get_review', { canvas_id: odd.id, page_id: later, include_images: false })).content).length,
  ids(await (await tool('get_review', { canvas_id: odd.id, page_id: oddPage, include_images: false })).content).length,
], [3, 2])
const shots = (from: Block[]) => from.filter((b) => b.type === 'image').map((b) => Buffer.from(b.data!, 'base64'))
check('the same pictures', shots(there.content).map((b, i) => b.equals(shots(here.content)[i]!)), [true, true, true, true])
writeFileSync('/tmp/dia-138/turned.png', shots(there.content)[0]!)

console.log(bad ? `\n${bad} wrong` : '\nall right')
process.exit(bad ? 1 : 0)
CHECK
node_modules/.bin/tsx .playwright-mcp/DIA-138/check.mts
FIN_DU_MORCEAU
echo "######## 4. Write the script and run it"
demarrer
( time timeout 1200 bash trial/1-write-the-script-and-run-it.sh ) 2>&1 | tee trial-out/1-write-the-script-and-run-it.log; echo "code ${PIPESTATUS[0]}" | tee -a trial-out/1-write-the-script-and-run-it.log
arreter
cat > trial/2-the-pictures-alone.sh <<'FIN_DU_MORCEAU'
ONLY=pictures OUT=/tmp/dia138-pictures node_modules/.bin/tsx .playwright-mcp/DIA-138/check.mts
ls -l /tmp/dia138-pictures
FIN_DU_MORCEAU
echo "######## 5. The pictures alone"
demarrer
( time timeout 1200 bash trial/2-the-pictures-alone.sh ) 2>&1 | tee trial-out/2-the-pictures-alone.log; echo "code ${PIPESTATUS[0]}" | tee -a trial-out/2-the-pictures-alone.log
arreter
mkdir -p trial-out/pictures
find .playwright-mcp /tmp -name '*.png' -path '*ictures*' -newer trial/recipe.sh -exec cp {} trial-out/pictures/ ';' 2>/dev/null
find .playwright-mcp -maxdepth 2 -name '*.png' -newer trial/recipe.sh -exec cp {} trial-out/pictures/ ';' 2>/dev/null
ls trial-out/pictures; grep -c "" /dev/null; true
