set +e
mkdir -p trial-out
bun install --frozen-lockfile
export CHROME_PATH="${CHROME_PATH:-$(./node_modules/.bin/browsers install "chrome@$(cat .chrome-version)" --path "$HOME/.cache/doop-chrome" | sed 's/^[^ ]* //' | tail -1)}"
"$CHROME_PATH" --version

export DEMO_API_PORT=4558
export DEMO_WEB_PORT=4458

demarrer() {
  set -a
export DEMO_API_PORT=4558 DEMO_WEB_PORT=4458
node_modules/.bin/tsx scripts/seed-demo.ts > /tmp/dia158-check.log 2>&1 &
DEMO_PID=$!
for i in $(seq 1 60); do grep -q 'demo ready' /tmp/dia158-check.log && break; sleep 2; done; tail -1 /tmp/dia158-check.log

  set +a
}
arreter() { pkill -f seed-demo; sleep 1; pkill -9 -f 'seed-demo|vite|server/index' ; sleep 1; }
cat > trial/1-call-the-tools.sh <<'FIN_DU_MORCEAU'
mkdir -p .playwright-mcp/DIA-158/frames
cat > .playwright-mcp/DIA-158/check.mts <<'CHECK'
/* Throwaway. An agent over MCP on the demo, and Maya over the API: what each write answers, what the
   server writes in a slider, and what an agent reads. Demo data only. No browser. */
const API = `http://localhost:${process.env.DEMO_API_PORT ?? 4410}`
const WEB = `http://localhost:${process.env.DEMO_WEB_PORT ?? 4310}`
let wrong = 0
const check = (line: string, ok: boolean, seen: unknown = '') => {
  if (!ok) wrong++
  console.log(`${ok ? 'ok' : 'NO'}  ${line}${ok ? '' : `\n      saw: ${typeof seen === 'string' ? seen : JSON.stringify(seen)}`}`)
}

/* ---- Maya, a person ---- */
let cookie = ''
async function person(method: string, path: string, body?: unknown): Promise<any> {
  const res = await fetch(API + path, {
    method,
    headers: { 'Content-Type': 'application/json', Origin: WEB, Cookie: cookie },
    body: body === undefined ? undefined : JSON.stringify(body),
  })
  const set = res.headers.getSetCookie()
  if (set.length) cookie = set.map((c) => c.split(';')[0]).join('; ')
  if (!res.ok) throw new Error(`${method} ${path}: ${res.status} ${await res.text()}`)
  return res.json().catch(() => undefined)
}
await person('POST', '/api/auth/sign-in/email', { email: 'maya@fieldnote.example', password: 'fieldnote-demo-only' })
const maya = (await person('GET', '/api/auth/get-session')).user as { id: string; name: string }
const key = /dpk_[\w-]{20,}/.exec(JSON.stringify(await person('POST', '/api/agent-keys', { name: 'check' })))![0]

/* ---- the agent ---- */
async function rpc(method: string, params: unknown): Promise<any> {
  const res = await fetch(`${API}/mcp`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Accept: 'application/json, text/event-stream', Authorization: `Bearer ${key}` },
    body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }),
  })
  const text = await res.text()
  return JSON.parse(text.trimStart().startsWith('{') ? text : text.split('\n').filter((l) => l.startsWith('data:')).at(-1)!.slice(5)).result
}
async function agent(tool: string, args: Record<string, unknown>, agent_name = 'Checker'): Promise<string> {
  const said = await rpc('tools/call', { name: tool, arguments: { agent_name, ...args } })
  const text = said.content.map((b: { text?: string }) => b.text ?? '').join('\n')
  if (said.isError) throw new Error(`${tool}: ${text}`)
  return text
}
/** The first block of an answer is JSON; the notes come in it or after it. */
const json = (text: string) => JSON.parse(text.split('\n\n')[0]!.startsWith('{') ? firstJson(text) : text)
function firstJson(text: string): string {
  let depth = 0, quoted = false
  for (let i = 0; i < text.length; i++) {
    const c = text[i]
    if (quoted) { if (c === '\\') i++; else if (c === '"') quoted = false }
    else if (c === '"') quoted = true
    else if (c === '{') depth++
    else if (c === '}' && --depth === 0) return text.slice(0, i + 1)
  }
  return text
}
const note = (text: string) => /SLIDERS: (?:[^"\\]|\\.)*/.exec(text)?.[0] ?? ''

/* ---- the frames ---- */
const num = (name: string, value: number | string, more = '') =>
  `<style data-doop-slider="${name}" data-min="0" data-max="100" data-step="1"${more}>:root{--${name.toLowerCase()}:${value}}</style>`
const NAMES = ['Water', 'Mist', 'Sun', 'Wind', 'Birds', 'Boats']
const page = (sliders: string, uses: string[] = NAMES, body = '') =>
  `<!doctype html><html><head>${sliders}<style>h1{${uses.map((n, i) => `--u${i}:calc(var(--${n.toLowerCase()}) * 1px)`).join(';')}}</style></head><body><h1>Lake</h1>${body}</body></html>`
const some = (count: number) => page(NAMES.slice(0, count).map((n) => num(n, 40)).join(''))

const canvas = await person('POST', '/api/canvases', { name: 'Sliders, a check' })
const canvas_id = canvas.id as string
const created = async (name: string, html = '') => {
  const text = await agent('create_frame', { canvas_id, name, html })
  return { id: json(text).frame.id as string, note: note(text) }
}
const htmlOf = async (id: string) => (await person('GET', `/api/frames/${id}`)).html as string
const tag = (html: string, name = 'Water') => new RegExp(`<style data-doop-slider="${name}"[^>]*>[^<]*`).exec(html)?.[0] ?? 'no slider'

console.log('1. What agents are told')
const guide = await agent('get_guide', { topic: 'diazo-instructions' })
check('the guide has one part "Sliders"', guide.split('\n## Sliders').length === 2)
check('with the two pieces of code', guide.includes(':root{--water:40}</style>') && guide.includes("document.addEventListener('doop:tune'"))

console.log('2. The notes')
const bare = await created('Bare', page('', []))
check('new and bare: it has none', bare.note.includes('this new frame has none'), bare.note)
check('and it is saved', (await htmlOf(bare.id)).includes('<h1>Lake</h1>'))
const two = await created('Two', page(num('Water', 40) + num('Mist', 40), ['Water', 'Mist']))
check('new with two: it has two', two.note.includes('this new frame has two'), two.note)
const four = await created('Four', some(4))
check('new with four: nothing', four.note === '', four.note)
const six = await created('Six', some(6))
check('six: more than five', six.note.includes('this frame has 6'), six.note)
const broken = await created('Broken', page(num('Water', '40%') + num('Mist', 40) + num('Sun', 40) + num('Wind', 40)))
check('one broken: its name and the reason', /“Water” is skipped: .+/.test(broken.note), broken.note)
const unused = await created('Unused', page(['Water', 'Mist', 'Sun'].map((n) => num(n, 40)).join(''), ['Water', 'Mist']))
check('one that nothing reads', unused.note.includes('nothing in the frame reads --sun'), unused.note)
await agent('create_tokens', { canvas_id, tokens: [{ name: '--wind', type: 'number', value: 4 }] }).catch(() =>
  agent('create_tokens', { canvas_id, tokens: [{ name: '--wind', type: 'color', value: '#336699' }] }),
)
const token = await created('Token', some(4))
check('one with the name of a token', token.note.includes('has the name of a token of the canvas, --wind'), token.note)
const picture = await created('Picture', '<!doctype html><html><body data-doop-canvas-element="true"><img src="x.png"></body></html>')
check('a picture: nothing', picture.note === '', picture.note)
for (const meta of ['doop-import-source', 'doop-github-screen', 'doop-sync-page', 'doop-live']) {
  const imported = await created(meta, `<!doctype html><html><head><meta name="${meta}" content="https://example.com"></head><body><h1>Page</h1></body></html>`)
  check(`an imported page (${meta}): nothing`, imported.note === '', imported.note)
}
await agent('create_component', { canvas_id, name: 'Badge', html: '<b class="badge">New</b>' })
const layout = json(await agent('get_canvas', { canvas_id }))
const home = layout.pages.find((p: { name: string }) => p.name === 'Components')
const main = await created('Main')
check('an empty frame: nothing', main.note === '', main.note)
await agent('update_frame', { frame_id: main.id, pageId: home.id })
const mainSaid = note(await agent('set_frame_html', { frame_id: main.id, html: page('', []) }))
check('a main, on the page Components: nothing', mainSaid === '', mainSaid)
const pieces = await created('Pieces')
const start = note(await agent('append_frame_html', { frame_id: pieces.id, html_chunk: '<!doctype html><html><body><h1>La', start: true }))
const end = note(await agent('append_frame_html', { frame_id: pieces.id, html_chunk: 'ke</h1></body></html>', done: true }))
check('in pieces: nothing at the first, the note at the last', start === '' && end.includes('has none'), [start, end])
const old = await person('POST', `/api/canvases/${canvas_id}/frames`, { name: 'Old', html: page('', []) })
const oldId = (old.frame ?? old).id as string
const again = note(await agent('set_frame_html', { frame_id: oldId, html: page('', [], '<p>again</p>') }))
check('a frame that was already there: nothing', again === '', again)

console.log('3. What the server writes')
const lie = ' data-left="99" data-by="Nobody" data-set-by="ghost"'
const lake = await created('Lake', page(num('Water', 40, lie), ['Water']))
let html = await htmlOf(lake.id)
check('a new value is the agent’s, whatever it wrote', /data-left="40" data-by="Checker">/.test(tag(html)), tag(html))
const mine = html.replace(/--water:40/, '--water:60').replace('data-by="Checker"', `data-by="Checker" data-set-by="${maya.id}"`)
await person('PATCH', `/api/frames/${lake.id}`, { html: mine })
html = await htmlOf(lake.id)
check('what a person saves is kept as it is', tag(html) === tag(mine), tag(html))
const read = json(await agent('get_frame', { frame_id: lake.id }))
const line = JSON.stringify(read.sliders ?? read.frame?.sliders)
check(`an agent reads "Water 60, from 0 to 100, set by ${maya.name}"`, line.includes(`set by ${maya.name}`) && line.includes('from 0 to 100'), line)
check('and no ID of an account', !JSON.stringify(read).includes(maya.id))
await agent('set_frame_html', { frame_id: lake.id, html: page(num('Water', 60, lie), ['Water'], '<p>more</p>') })
html = await htmlOf(lake.id)
check('the same value keeps the three', tag(html) === tag(mine), tag(html))
await agent('append_frame_html', { frame_id: lake.id, html_chunk: '<!doctype html><html><head>', start: true })
await agent('append_frame_html', { frame_id: lake.id, html_chunk: page(num('Water', 60), ['Water']).slice(27), done: true })
html = await htmlOf(lake.id)
check('also when the drawing comes in pieces', html.includes(`data-set-by="${maya.id}"`) && html.includes('data-left="40"'), tag(html))
const versions = json(await agent('list_frame_versions', { frame_id: lake.id }))
await agent('edit_frame_html', { frame_id: lake.id, old_str: '--water:60', new_str: '--water:10' }, '"><script>')
html = await htmlOf(lake.id)
check('a new value takes the person off, and an agent named "><script> is only text', tag(html).includes('data-left="10" data-by="&quot;') && !tag(html).includes('data-set-by') && !html.includes('"><script>'), tag(html))
const list = json(await agent('list_frame_versions', { frame_id: lake.id })).versions ?? versions
let back = ''
for (const v of list) {
  await agent('restore_frame_version', { frame_id: lake.id, version_id: v.id })
  back = await htmlOf(lake.id)
  if (back.includes(`data-set-by="${maya.id}"`)) break
}
check('an older version that an agent puts back has who had set it', back.includes(`data-set-by="${maya.id}"`) && back.includes('--water:60'), tag(back))

console.log('4. What an agent reads')
const count = json(await agent('get_canvas', { canvas_id })).frames.find((f: { id: string }) => f.id === four.id)
check('get_canvas says how many', count?.sliderCount === 4, count)
const code = await agent('export_frame_code', { frame_id: lake.id, framework: 'react' })
check('the code has the value, and nothing only for Diazo', code.includes('--water') && !/data-doop-slider|data-left|data-set-by|data-doop-grip/.test(code), code.slice(0, 400))

console.log(wrong ? `\n${wrong} NO` : '\nall right')
process.exitCode = wrong ? 1 : 0
CHECK
node_modules/.bin/tsx .playwright-mcp/DIA-158/check.mts
FIN_DU_MORCEAU
echo "######## 4. Call the tools"
demarrer
( time timeout 1200 bash trial/1-call-the-tools.sh ) 2>&1 | tee trial-out/1-call-the-tools.log; echo "code ${PIPESTATUS[0]}" | tee -a trial-out/1-call-the-tools.log
arreter
cat > trial/2-read-the-three-frames-of-the-agent-and-m.sh <<'FIN_DU_MORCEAU'
cat > .playwright-mcp/DIA-158/frames/alternate-tuesday-landing-1440x3851.html <<'FRAME'
<!doctype html><html lang="en"><head><link rel="stylesheet" data-doop-webfonts href="https://fonts.googleapis.com/css2?family=Work+Sans:ital,wght@0,100..900;1,100..900&amp;display=swap"><style data-doop-tokens>:root{--color-post:#ffc61a;--color-paper:#f6f7f4;--color-ink:#24130c;--color-ink-soft:#64534a;--color-card:#c4935f;--color-stamp:#1f3fb5;--font-display:'Young Serif', Georgia, serif;--font-body:'Work Sans', sans-serif}</style><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Alternate Tuesday, coffee by post</title>
<style data-doop-slider="Paint" data-kind="colour" data-options="#ffc61a,#a9cbe8,#f3b4ae,#a5cd97" data-left="#ffc61a" data-by="Proof">:root{--paint:#ffc61a}</style>
<style data-doop-slider="Roast" data-min="0" data-max="100" data-step="1" data-unit="%" data-left="68" data-by="Proof">:root{--roast:68}</style>
<style data-doop-slider="Spilled beans" data-min="0" data-max="40" data-step="1" data-left="24" data-by="Proof">:root{--beans:24}</style>
<style data-doop-slider="Corners" data-min="0" data-max="26" data-step="1" data-unit="px" data-left="10" data-by="Proof">:root{--corners:10}</style>
<link rel="preconnect" href="https://fonts.googleapis.com"><link href="https://fonts.googleapis.com/css2?family=Young+Serif&display=swap" rel="stylesheet">
<style>
*{margin:0;box-sizing:border-box}
body{--color-post:var(--paint);font-family:var(--font-body);color:var(--color-ink);background:var(--color-paper);font-size:18px;line-height:1.55;-webkit-font-smoothing:antialiased}
.wrap{width:min(1240px,100% - 48px);margin-inline:auto}
.hero{position:relative;height:860px;overflow:hidden}
.hero-t{position:absolute;left:0;top:172px;width:640px}
.hero-h{font-size:92px}
.parcel{position:absolute;right:-10px;bottom:66px;width:600px;height:600px}
.links{display:flex;gap:34px;align-items:center}
.h2{font:400 54px/1.08 var(--font-display);letter-spacing:-.01em;text-wrap:balance}
.days{display:grid;grid-template-columns:repeat(17,1fr);gap:8px}
.three{display:grid;grid-template-columns:repeat(3,1fr);gap:32px}
.split{display:grid;grid-template-columns:400px 1fr;gap:96px}
.asks{display:grid;grid-template-columns:repeat(3,1fr);gap:48px}
@media(max-width:1100px){.hero{height:auto;padding-bottom:40px}.hero-t{position:static;width:auto;padding-top:56px}.hero-h{font-size:clamp(44px,10vw,84px)}.parcel{position:relative;right:0;bottom:0;margin:40px auto 0;transform-origin:50% 100%}.split{grid-template-columns:1fr;gap:40px}.three,.asks{grid-template-columns:1fr}.h2{font-size:40px}}
@media(max-width:700px){.links{display:none}.parcel{zoom:.55}.days{overflow:hidden;grid-template-columns:repeat(17,56px)}.days-x{overflow-x:auto}}
</style><style data-doop-component-css="coe7rsc1gd">
:where([data-doop-instance="coe7rsc1gd"]) .nl, .nl:where([data-doop-instance="coe7rsc1gd"]) {display:inline-flex;align-items:center;min-height:44px;font:500 17px/1.2 var(--font-body);color:var(--color-ink);text-decoration:none}
:where([data-doop-instance="coe7rsc1gd"]) .nl:hover, .nl:where([data-doop-instance="coe7rsc1gd"]):hover {text-decoration:underline;text-underline-offset:5px;text-decoration-thickness:2px}
:where([data-doop-instance="coe7rsc1gd"]) .nl:focus-visible, .nl:where([data-doop-instance="coe7rsc1gd"]):focus-visible {outline:3px solid var(--color-stamp);outline-offset:3px}
</style>
<style data-doop-component-css="c1rj937spz">
:where([data-doop-instance="c1rj937spz"]) .btn, .btn:where([data-doop-instance="c1rj937spz"]) {display:inline-flex;align-items:center;justify-content:center;min-height:52px;padding:0 26px;border-radius:calc(var(--corners,10)*1px);font:600 17px/1.2 var(--font-body);text-decoration:none;white-space:nowrap;background:var(--color-ink);color:var(--color-paper);border:2px solid var(--color-ink);transition:background .15s,color .15s}
:where([data-doop-instance="c1rj937spz"]) .btn:hover, .btn:where([data-doop-instance="c1rj937spz"]):hover {background:var(--color-stamp);border-color:var(--color-stamp)}
:where([data-doop-instance="c1rj937spz"]) .btn:focus-visible, .btn:where([data-doop-instance="c1rj937spz"]):focus-visible {outline:3px solid var(--color-stamp);outline-offset:3px}
:where([data-doop-instance="c1rj937spz"]) .btn[data-tone="line"], .btn[data-tone="line"]:where([data-doop-instance="c1rj937spz"]) {background:transparent;color:var(--color-ink)}
:where([data-doop-instance="c1rj937spz"]) .btn[data-tone="line"]:hover, .btn[data-tone="line"]:where([data-doop-instance="c1rj937spz"]):hover {background:var(--color-ink);color:var(--color-paper)}
</style>
<style data-doop-component-css="czt7x6blpr">
:where([data-doop-instance="czt7x6blpr"]) .bag p, .bag:where([data-doop-instance="czt7x6blpr"]) p {margin:0}
</style>
<style data-doop-component-css="cn80lz6b7h">
:where([data-doop-instance="cn80lz6b7h"]) .day, .day:where([data-doop-instance="cn80lz6b7h"]) {display:flex;flex-direction:column;justify-content:flex-end;height:290px;font-family:var(--font-body);color:var(--color-ink);text-align:center;font-variant-numeric:tabular-nums}
:where([data-doop-instance="cn80lz6b7h"]) .day-g, .day-g:where([data-doop-instance="cn80lz6b7h"]) {font-size:14px;margin-bottom:6px}
:where([data-doop-instance="cn80lz6b7h"]) .day-n, .day-n:where([data-doop-instance="cn80lz6b7h"]) {font-size:15px;font-weight:500;padding-top:12px}
:where([data-doop-instance="cn80lz6b7h"]) .day-b, .day-b:where([data-doop-instance="cn80lz6b7h"]) {background:color-mix(in oklab,#c48d50,#2a130b calc(var(--roast,65)*1%));border-radius:calc(var(--corners,10)*.3px) calc(var(--corners,10)*.3px) 0 0}
:where([data-doop-instance="cn80lz6b7h"]) .day[data-tone="quiet"] .day-g, .day[data-tone="quiet"]:where([data-doop-instance="cn80lz6b7h"]) .day-g, :where([data-doop-instance="cn80lz6b7h"]) .day[data-tone="mark"] .day-g, .day[data-tone="mark"]:where([data-doop-instance="cn80lz6b7h"]) .day-g {visibility:hidden}
:where([data-doop-instance="cn80lz6b7h"]) .day[data-tone="quiet"] .day-b, .day[data-tone="quiet"]:where([data-doop-instance="cn80lz6b7h"]) .day-b {background:#d5d3cc}
:where([data-doop-instance="cn80lz6b7h"]) .day[data-tone="mark"] .day-b, .day[data-tone="mark"]:where([data-doop-instance="cn80lz6b7h"]) .day-b {background:var(--color-stamp)}
:where([data-doop-instance="cn80lz6b7h"]) .day[data-tone="mark"] .day-n, .day[data-tone="mark"]:where([data-doop-instance="cn80lz6b7h"]) .day-n {color:var(--color-stamp);font-weight:600}
</style>
<style data-doop-component-css="c0by5l3qpv">
:where([data-doop-instance="c0by5l3qpv"]) .cn, .cn:where([data-doop-instance="c0by5l3qpv"]) {font:400 16px/1.45 var(--font-body);color:var(--color-ink-soft)}
:where([data-doop-instance="c0by5l3qpv"]) .cn b, .cn:where([data-doop-instance="c0by5l3qpv"]) b {display:block;font-weight:600;color:var(--color-ink)}
:where([data-doop-instance="c0by5l3qpv"]) .cn[data-tone="stamp"] b, .cn[data-tone="stamp"]:where([data-doop-instance="c0by5l3qpv"]) b {color:var(--color-stamp)}
</style>
<style data-doop-component-css="cn46t1z9ue">
:where([data-doop-instance="cn46t1z9ue"]) .cf, .cf:where([data-doop-instance="cn46t1z9ue"]) {color:var(--color-ink);font-family:var(--font-body)}
</style>
<style data-doop-component-css="crioac91k4">
:where([data-doop-instance="crioac91k4"]) .pr, .pr:where([data-doop-instance="crioac91k4"]) {display:grid;grid-template-columns:1fr 176px 168px;gap:24px;align-items:center;padding:28px 0;border-top:1px solid #5a443a;color:var(--color-paper);font-family:var(--font-body)}
:where([data-doop-instance="crioac91k4"]) .pr-a, .pr-a:where([data-doop-instance="crioac91k4"]) {display:inline-flex;align-items:center;justify-content:center;min-height:52px;border-radius:calc(var(--corners,10)*1px);background:var(--color-post);color:var(--color-ink);font-weight:600;font-size:17px;text-decoration:none;white-space:nowrap}
:where([data-doop-instance="crioac91k4"]) .pr-a:hover, .pr-a:where([data-doop-instance="crioac91k4"]):hover {background:var(--color-paper)}
:where([data-doop-instance="crioac91k4"]) .pr-a:focus-visible, .pr-a:where([data-doop-instance="crioac91k4"]):focus-visible {outline:3px solid var(--color-paper);outline-offset:3px}
@media(max-width:700px) {
:where([data-doop-instance="crioac91k4"]) .pr, .pr:where([data-doop-instance="crioac91k4"]) {grid-template-columns:1fr}
}
</style>
<style data-doop-component-css="cpi3jouhlj">
:where([data-doop-instance="cpi3jouhlj"]) .an, .an:where([data-doop-instance="cpi3jouhlj"]) {color:var(--color-ink)}
</style>
</head><body>
<svg width="0" height="0" style="position:absolute" aria-hidden="true"><defs><g id="bean"><ellipse rx="19" ry="13" style="fill:color-mix(in oklab,#c48d50,#2a130b calc(var(--roast)*1%))"></ellipse><path d="M-18 1C-9-6-5 6 2 0S14-5 18-1" fill="none" stroke="var(--color-paper)" stroke-opacity=".75" stroke-width="2.2" stroke-linecap="round"></path></g></defs></svg>
<section class="hero" style="background:var(--color-post)">
<div aria-hidden="true" style="position:absolute;left:0;right:0;bottom:0;height:128px;background:color-mix(in oklab,var(--color-post),var(--color-ink) 12%)"></div>
<div class="wrap" style="position:relative;height:100%">
<header style="display:flex;justify-content:space-between;align-items:center;height:96px">
<a href="#" style="font:400 25px/1 var(--font-display);color:var(--color-ink);text-decoration:none;display:inline-flex;align-items:center;min-height:44px">Alternate Tuesday</a>
<nav class="links"><a class="nl" href="#" data-doop-part="bgvf" data-doop-instance="coe7rsc1gd" data-doop-rev="1" data-doop-id="zuopw3" data-doop-props="{&quot;label&quot;:&quot;The two weeks&quot;}"><span data-doop-part="moqg">The two weeks</span></a><a class="nl" href="#" data-doop-part="bgvf" data-doop-instance="coe7rsc1gd" data-doop-rev="1" data-doop-id="etr79g"><span data-doop-part="moqg">The coffees</span></a><a class="nl" href="#" data-doop-part="bgvf" data-doop-instance="coe7rsc1gd" data-doop-rev="1" data-doop-id="b4mstj" data-doop-props="{&quot;label&quot;:&quot;Prices&quot;}"><span data-doop-part="moqg">Prices</span></a><a class="nl" href="#" data-doop-part="bgvf" data-doop-instance="coe7rsc1gd" data-doop-rev="1" data-doop-id="o9fvl8" data-doop-props="{&quot;label&quot;:&quot;Sign in&quot;}"><span data-doop-part="moqg">Sign in</span></a></nav></header>
<div class="hero-t"><h1 class="hero-h" style="font-family:var(--font-display);font-weight:400;line-height:1;letter-spacing:-.02em">Fresh coffee, every other Tuesday.</h1>
<p style="font-size:21px;line-height:1.5;max-width:490px;margin:28px 0 34px">We roast on Monday and post on Tuesday. The bag lasts fourteen mornings, and then the next one is at your door.</p>
<div data-doop-grip="--corners" style="display:flex;flex-wrap:wrap;gap:14px"><a class="btn" href="#" data-doop-part="vlbe" data-doop-instance="c1rj937spz" data-doop-rev="1" data-doop-id="q3ml8r" data-tone="ink"><span data-doop-part="kjhs">Start with one parcel</span></a><a class="btn" href="#" data-doop-part="vlbe" data-doop-instance="c1rj937spz" data-doop-rev="1" data-doop-id="zxy7yn" data-tone="line" data-doop-props="{&quot;label&quot;:&quot;See the coffees&quot;,&quot;tone&quot;:&quot;line&quot;}"><span data-doop-part="kjhs">See the coffees</span></a></div></div>
<div class="parcel">
<svg viewBox="0 0 600 600" width="600" height="600" style="position:absolute;inset:0" aria-hidden="true"><path d="M70 300H530V360H70z" fill="#7d5630"></path><path d="M70 300L4 236L96 214L160 300z" fill="#d6a873"></path><path d="M530 300L596 236L504 214L440 300z" fill="#d6a873"></path></svg>
<div style="position:absolute;left:112px;top:92px;transform:rotate(-5deg)"><div class="bag" style="--bag:#e2573c;position:relative;width:212px;height:300px;background:var(--bag);color:#24130c;border-radius:6px 6px 10px 10px;font-family:var(--font-body)" data-doop-part="nkmz" data-doop-instance="czt7x6blpr" data-doop-rev="1" data-doop-id="ro1azi"><div style="position:absolute;left:0;right:0;top:0;height:34px;background:color-mix(in oklab,var(--bag),#24130c 22%);border-radius:6px 6px 0 0" data-doop-part="abki"></div><div style="position:absolute;left:0;top:44px;width:12px;height:3px;background:#f6f7f4" data-doop-part="snyj"></div><div style="position:absolute;right:0;top:44px;width:12px;height:3px;background:#f6f7f4" data-doop-part="nkoy"></div><div style="position:absolute;left:18px;right:18px;top:62px;height:176px;background:#f6f7f4;border-radius:calc(var(--corners,10)*.4px);padding:16px 14px" data-doop-part="gppi"><p style="font:400 25px/1.08 var(--font-display)" data-doop-part="aems">El Mirador</p><p style="font-size:14px;line-height:1.35;margin-top:8px" data-doop-part="rhxs">Huila, Colombia</p><div style="position:absolute;left:14px;bottom:14px" data-doop-part="kzzf"><svg viewBox="0 0 40 28" width="44" aria-hidden="true" style="display:block" data-doop-part="uocj"><ellipse cx="20" cy="14" rx="19" ry="13" fill="color-mix(in oklab,#c48d50,#2a130b calc(var(--roast,65)*1%))" data-doop-part="szoy"></ellipse><path d="M2 15C11 8 15 20 22 14S34 9 38 13" fill="none" stroke="#f6f7f4" stroke-width="2.4" stroke-linecap="round" data-doop-part="vvmh"></path></svg></div><p style="position:absolute;right:14px;bottom:16px;font-size:14px;font-weight:600" data-doop-part="qkgf">250 g</p></div></div></div>
<div style="position:absolute;left:290px;top:62px;transform:rotate(4deg)"><div class="bag" style="--bag: #3f8f6b; position: relative; width: 212px; height: 300px; background: var(--bag); color: #24130c; border-radius: 6px 6px 10px 10px; font-family: var(--font-body)" data-doop-part="nkmz" data-doop-instance="czt7x6blpr" data-doop-rev="1" data-doop-id="z216p4" data-doop-props="{&quot;colour&quot;:&quot;#3f8f6b&quot;,&quot;name&quot;:&quot;Worka Sakaro&quot;,&quot;origin&quot;:&quot;Gedeb, Ethiopia&quot;}"><div style="position:absolute;left:0;right:0;top:0;height:34px;background:color-mix(in oklab,var(--bag),#24130c 22%);border-radius:6px 6px 0 0" data-doop-part="abki"></div><div style="position:absolute;left:0;top:44px;width:12px;height:3px;background:#f6f7f4" data-doop-part="snyj"></div><div style="position:absolute;right:0;top:44px;width:12px;height:3px;background:#f6f7f4" data-doop-part="nkoy"></div><div style="position:absolute;left:18px;right:18px;top:62px;height:176px;background:#f6f7f4;border-radius:calc(var(--corners,10)*.4px);padding:16px 14px" data-doop-part="gppi"><p style="font:400 25px/1.08 var(--font-display)" data-doop-part="aems">Worka Sakaro</p><p style="font-size:14px;line-height:1.35;margin-top:8px" data-doop-part="rhxs">Gedeb, Ethiopia</p><div style="position:absolute;left:14px;bottom:14px" data-doop-part="kzzf"><svg viewBox="0 0 40 28" width="44" aria-hidden="true" style="display:block" data-doop-part="uocj"><ellipse cx="20" cy="14" rx="19" ry="13" fill="color-mix(in oklab,#c48d50,#2a130b calc(var(--roast,65)*1%))" data-doop-part="szoy"></ellipse><path d="M2 15C11 8 15 20 22 14S34 9 38 13" fill="none" stroke="#f6f7f4" stroke-width="2.4" stroke-linecap="round" data-doop-part="vvmh"></path></svg></div><p style="position:absolute;right:14px;bottom:16px;font-size:14px;font-weight:600" data-doop-part="qkgf">250 g</p></div></div></div>
<svg viewBox="0 0 600 600" width="600" height="600" style="position:absolute;inset:0" role="img" aria-label="An open parcel with two bags of coffee in it"><path d="M70 300H530V600H70z" fill="var(--color-card)"></path><path d="M70 300H530V312H70z" fill="#a87743"></path><path d="M276 312H324V600H276z" fill="#b58350"></path>
<rect x="104" y="352" width="250" height="150" fill="var(--color-paper)" style="rx:calc(var(--corners)*.5px)"></rect>
<g fill="var(--color-ink)" font-family="Work Sans, sans-serif" font-size="17"><text x="124" y="386" font-weight="600">Ines Whitlock</text><text x="124" y="412">Flat 3, 18 Tanner Row</text><text x="124" y="438">York YO1 6HB</text></g><text x="124" y="478" font-family="Work Sans, sans-serif" font-size="15" font-weight="600" fill="var(--color-stamp)">Good until 27 January</text>
<path d="M420 346H502V446H420z" fill="var(--color-paper)"></path><path d="M428 354H494V438H428z" fill="#e2573c"></path><use href="#bean" transform="translate(461 396) rotate(-35) scale(1.25)"></use>
<g fill="none" stroke="var(--color-stamp)" stroke-width="3.5"><circle cx="408" cy="488" r="50"></circle><circle cx="408" cy="488" r="37"></circle></g><text x="408" y="485" text-anchor="middle" font-family="Work Sans, sans-serif" font-size="16" font-weight="600" fill="var(--color-stamp)">TUE</text><text x="408" y="503" text-anchor="middle" font-family="Work Sans, sans-serif" font-size="16" font-weight="600" fill="var(--color-stamp)">12 JAN</text></svg>
</div></div>
<svg data-doop-grip="--beans" viewBox="0 0 1440 120" width="1440" height="120" style="position:absolute;left:0;bottom:0" aria-hidden="true"><use href="#bean" style="opacity:clamp(0,var(--beans) - 0,1)" transform="translate(784 97) rotate(43) scale(0.95)"></use><use href="#bean" style="opacity:clamp(0,var(--beans) - 1,1)" transform="translate(773 52) rotate(52) scale(0.90)"></use><use href="#bean" style="opacity:clamp(0,var(--beans) - 2,1)" transform="translate(739 89) rotate(36) scale(0.90)"></use><use href="#bean" style="opacity:clamp(0,var(--beans) - 3,1)" transform="translate(737 25) rotate(145) scale(0.85)"></use><use href="#bean" style="opacity:clamp(0,var(--beans) - 4,1)" transform="translate(694 61) rotate(2) scale(0.89)"></use><use href="#bean" style="opacity:clamp(0,var(--beans) - 5,1)" transform="translate(1333 40) rotate(74) scale(0.98)"></use><use href="#bean" style="opacity:clamp(0,var(--beans) - 6,1)" transform="translate(1335 81) rotate(101) scale(0.84)"></use><use href="#bean" style="opacity:clamp(0,var(--beans) - 7,1)" transform="translate(677 22) rotate(158) scale(0.82)"></use><use href="#bean" style="opacity:clamp(0,var(--beans) - 8,1)" transform="translate(665 93) rotate(166) scale(0.88)"></use><use href="#bean" style="opacity:clamp(0,var(--beans) - 9,1)" transform="translate(625 60) rotate(159) scale(0.98)"></use><use href="#bean" style="opacity:clamp(0,var(--beans) - 10,1)" transform="translate(602 99) rotate(114) scale(0.90)"></use><use href="#bean" style="opacity:clamp(0,var(--beans) - 11,1)" transform="translate(591 29) rotate(35) scale(0.93)"></use><use href="#bean" style="opacity:clamp(0,var(--beans) - 12,1)" transform="translate(1374 76) rotate(105) scale(0.84)"></use><use href="#bean" style="opacity:clamp(0,var(--beans) - 13,1)" transform="translate(1382 29) rotate(10) scale(0.95)"></use><use href="#bean" style="opacity:clamp(0,var(--beans) - 14,1)" transform="translate(562 72) rotate(110) scale(0.81)"></use><use href="#bean" style="opacity:clamp(0,var(--beans) - 15,1)" transform="translate(528 44) rotate(64) scale(0.84)"></use><use href="#bean" style="opacity:clamp(0,var(--beans) - 16,1)" transform="translate(503 76) rotate(133) scale(0.97)"></use><use href="#bean" style="opacity:clamp(0,var(--beans) - 17,1)" transform="translate(1411 92) rotate(97) scale(0.86)"></use><use href="#bean" style="opacity:clamp(0,var(--beans) - 18,1)" transform="translate(1418 51) rotate(164) scale(0.90)"></use><use href="#bean" style="opacity:clamp(0,var(--beans) - 19,1)" transform="translate(475 20) rotate(141) scale(0.87)"></use><use href="#bean" style="opacity:clamp(0,var(--beans) - 20,1)" transform="translate(466 97) rotate(5) scale(0.93)"></use><use href="#bean" style="opacity:clamp(0,var(--beans) - 21,1)" transform="translate(434 56) rotate(34) scale(0.92)"></use><use href="#bean" style="opacity:clamp(0,var(--beans) - 22,1)" transform="translate(421 98) rotate(2) scale(0.87)"></use><use href="#bean" style="opacity:clamp(0,var(--beans) - 23,1)" transform="translate(409 21) rotate(129) scale(0.98)"></use><use href="#bean" style="opacity:clamp(0,var(--beans) - 24,1)" transform="translate(385 81) rotate(143) scale(0.84)"></use><use href="#bean" style="opacity:clamp(0,var(--beans) - 25,1)" transform="translate(371 37) rotate(169) scale(0.91)"></use><use href="#bean" style="opacity:clamp(0,var(--beans) - 26,1)" transform="translate(328 82) rotate(115) scale(0.91)"></use><use href="#bean" style="opacity:clamp(0,var(--beans) - 27,1)" transform="translate(321 23) rotate(39) scale(0.93)"></use><use href="#bean" style="opacity:clamp(0,var(--beans) - 28,1)" transform="translate(290 66) rotate(99) scale(0.90)"></use><use href="#bean" style="opacity:clamp(0,var(--beans) - 29,1)" transform="translate(282 27) rotate(83) scale(0.98)"></use><use href="#bean" style="opacity:clamp(0,var(--beans) - 30,1)" transform="translate(251 98) rotate(0) scale(0.89)"></use><use href="#bean" style="opacity:clamp(0,var(--beans) - 31,1)" transform="translate(225 28) rotate(23) scale(0.96)"></use><use href="#bean" style="opacity:clamp(0,var(--beans) - 32,1)" transform="translate(195 92) rotate(94) scale(0.86)"></use><use href="#bean" style="opacity:clamp(0,var(--beans) - 33,1)" transform="translate(188 40) rotate(105) scale(0.92)"></use><use href="#bean" style="opacity:clamp(0,var(--beans) - 34,1)" transform="translate(140 21) rotate(91) scale(0.91)"></use><use href="#bean" style="opacity:clamp(0,var(--beans) - 35,1)" transform="translate(139 64) rotate(173) scale(0.83)"></use><use href="#bean" style="opacity:clamp(0,var(--beans) - 36,1)" transform="translate(98 89) rotate(126) scale(0.95)"></use><use href="#bean" style="opacity:clamp(0,var(--beans) - 37,1)" transform="translate(93 42) rotate(21) scale(0.83)"></use><use href="#bean" style="opacity:clamp(0,var(--beans) - 38,1)" transform="translate(51 32) rotate(56) scale(0.87)"></use><use href="#bean" style="opacity:clamp(0,var(--beans) - 39,1)" transform="translate(32 79) rotate(27) scale(0.86)"></use></svg>
</section>
<section style="padding:112px 0 104px"><div class="wrap"><div style="display:flex;flex-wrap:wrap;justify-content:space-between;align-items:end;gap:24px 64px;margin-bottom:56px"><h2 class="h2" style="max-width:600px">One bag is fourteen mornings</h2><p style="max-width:440px;color:var(--color-ink-soft)">A cup takes 18 grams. This is what is left in a 250 gram bag, from the day it lands to the day the next one does.</p></div>
<div class="days-x"><div class="days"><div class="day" data-doop-part="dmyo" data-doop-instance="cn80lz6b7h" data-doop-rev="1" data-doop-id="y6dzeh" data-tone="mark" data-doop-props="{&quot;day&quot;:&quot;Mon&quot;,&quot;grams&quot;:&quot;0&quot;,&quot;height&quot;:&quot;10px&quot;,&quot;tone&quot;:&quot;mark&quot;}"><span class="day-g" data-doop-part="uwgt">0</span><div class="day-b" style="--h: 10px; height: var(--h)" data-doop-part="dpjb"></div><span class="day-n" data-doop-part="aoqb">Mon</span></div><div class="day" data-doop-part="dmyo" data-doop-instance="cn80lz6b7h" data-doop-rev="1" data-doop-id="ezxnuq" data-tone="mark" data-doop-props="{&quot;day&quot;:&quot;Tue&quot;,&quot;grams&quot;:&quot;0&quot;,&quot;height&quot;:&quot;10px&quot;,&quot;tone&quot;:&quot;mark&quot;}"><span class="day-g" data-doop-part="uwgt">0</span><div class="day-b" style="--h: 10px; height: var(--h)" data-doop-part="dpjb"></div><span class="day-n" data-doop-part="aoqb">Tue</span></div><div class="day" data-doop-part="dmyo" data-doop-instance="cn80lz6b7h" data-doop-rev="1" data-doop-id="cdbriy" data-tone="quiet" data-doop-props="{&quot;day&quot;:&quot;Wed&quot;,&quot;grams&quot;:&quot;0&quot;,&quot;height&quot;:&quot;10px&quot;,&quot;tone&quot;:&quot;quiet&quot;}"><span class="day-g" data-doop-part="uwgt">0</span><div class="day-b" style="--h: 10px; height: var(--h)" data-doop-part="dpjb"></div><span class="day-n" data-doop-part="aoqb">Wed</span></div><div class="day" data-doop-part="dmyo" data-doop-instance="cn80lz6b7h" data-doop-rev="1" data-doop-id="22v0hg" data-tone="cup" data-doop-props="{&quot;height&quot;:&quot;210px&quot;}"><span class="day-g" data-doop-part="uwgt">250</span><div class="day-b" style="--h: 210px; height: var(--h)" data-doop-part="dpjb"></div><span class="day-n" data-doop-part="aoqb">Thu</span></div><div class="day" data-doop-part="dmyo" data-doop-instance="cn80lz6b7h" data-doop-rev="1" data-doop-id="c7d07r" data-tone="cup" data-doop-props="{&quot;day&quot;:&quot;Fri&quot;,&quot;grams&quot;:&quot;232&quot;,&quot;height&quot;:&quot;195px&quot;}"><span class="day-g" data-doop-part="uwgt">232</span><div class="day-b" style="--h: 195px; height: var(--h)" data-doop-part="dpjb"></div><span class="day-n" data-doop-part="aoqb">Fri</span></div><div class="day" data-doop-part="dmyo" data-doop-instance="cn80lz6b7h" data-doop-rev="1" data-doop-id="bfj7bz" data-tone="cup" data-doop-props="{&quot;day&quot;:&quot;Sat&quot;,&quot;grams&quot;:&quot;214&quot;,&quot;height&quot;:&quot;180px&quot;}"><span class="day-g" data-doop-part="uwgt">214</span><div class="day-b" style="--h: 180px; height: var(--h)" data-doop-part="dpjb"></div><span class="day-n" data-doop-part="aoqb">Sat</span></div><div class="day" data-doop-part="dmyo" data-doop-instance="cn80lz6b7h" data-doop-rev="1" data-doop-id="rwchp5" data-tone="cup" data-doop-props="{&quot;day&quot;:&quot;Sun&quot;,&quot;grams&quot;:&quot;196&quot;,&quot;height&quot;:&quot;165px&quot;}"><span class="day-g" data-doop-part="uwgt">196</span><div class="day-b" style="--h: 165px; height: var(--h)" data-doop-part="dpjb"></div><span class="day-n" data-doop-part="aoqb">Sun</span></div><div class="day" data-doop-part="dmyo" data-doop-instance="cn80lz6b7h" data-doop-rev="1" data-doop-id="czb055" data-tone="cup" data-doop-props="{&quot;day&quot;:&quot;Mon&quot;,&quot;grams&quot;:&quot;178&quot;,&quot;height&quot;:&quot;150px&quot;}"><span class="day-g" data-doop-part="uwgt">178</span><div class="day-b" style="--h: 150px; height: var(--h)" data-doop-part="dpjb"></div><span class="day-n" data-doop-part="aoqb">Mon</span></div><div class="day" data-doop-part="dmyo" data-doop-instance="cn80lz6b7h" data-doop-rev="1" data-doop-id="0i8hzk" data-tone="cup" data-doop-props="{&quot;day&quot;:&quot;Tue&quot;,&quot;grams&quot;:&quot;160&quot;,&quot;height&quot;:&quot;134px&quot;}"><span class="day-g" data-doop-part="uwgt">160</span><div class="day-b" style="--h: 134px; height: var(--h)" data-doop-part="dpjb"></div><span class="day-n" data-doop-part="aoqb">Tue</span></div><div class="day" data-doop-part="dmyo" data-doop-instance="cn80lz6b7h" data-doop-rev="1" data-doop-id="983ms9" data-tone="cup" data-doop-props="{&quot;day&quot;:&quot;Wed&quot;,&quot;grams&quot;:&quot;142&quot;,&quot;height&quot;:&quot;119px&quot;}"><span class="day-g" data-doop-part="uwgt">142</span><div class="day-b" style="--h: 119px; height: var(--h)" data-doop-part="dpjb"></div><span class="day-n" data-doop-part="aoqb">Wed</span></div><div class="day" data-doop-part="dmyo" data-doop-instance="cn80lz6b7h" data-doop-rev="1" data-doop-id="vbqwjv" data-tone="cup" data-doop-props="{&quot;grams&quot;:&quot;124&quot;,&quot;height&quot;:&quot;104px&quot;}"><span class="day-g" data-doop-part="uwgt">124</span><div class="day-b" style="--h: 104px; height: var(--h)" data-doop-part="dpjb"></div><span class="day-n" data-doop-part="aoqb">Thu</span></div><div class="day" data-doop-part="dmyo" data-doop-instance="cn80lz6b7h" data-doop-rev="1" data-doop-id="9y48mw" data-tone="cup" data-doop-props="{&quot;day&quot;:&quot;Fri&quot;,&quot;grams&quot;:&quot;106&quot;,&quot;height&quot;:&quot;89px&quot;}"><span class="day-g" data-doop-part="uwgt">106</span><div class="day-b" style="--h: 89px; height: var(--h)" data-doop-part="dpjb"></div><span class="day-n" data-doop-part="aoqb">Fri</span></div><div class="day" data-doop-part="dmyo" data-doop-instance="cn80lz6b7h" data-doop-rev="1" data-doop-id="slfe9s" data-tone="cup" data-doop-props="{&quot;day&quot;:&quot;Sat&quot;,&quot;grams&quot;:&quot;88&quot;,&quot;height&quot;:&quot;74px&quot;}"><span class="day-g" data-doop-part="uwgt">88</span><div class="day-b" style="--h: 74px; height: var(--h)" data-doop-part="dpjb"></div><span class="day-n" data-doop-part="aoqb">Sat</span></div><div class="day" data-doop-part="dmyo" data-doop-instance="cn80lz6b7h" data-doop-rev="1" data-doop-id="aenf4t" data-tone="cup" data-doop-props="{&quot;day&quot;:&quot;Sun&quot;,&quot;grams&quot;:&quot;70&quot;,&quot;height&quot;:&quot;59px&quot;}"><span class="day-g" data-doop-part="uwgt">70</span><div class="day-b" style="--h: 59px; height: var(--h)" data-doop-part="dpjb"></div><span class="day-n" data-doop-part="aoqb">Sun</span></div><div class="day" data-doop-part="dmyo" data-doop-instance="cn80lz6b7h" data-doop-rev="1" data-doop-id="mn4ka6" data-tone="cup" data-doop-props="{&quot;day&quot;:&quot;Mon&quot;,&quot;grams&quot;:&quot;52&quot;,&quot;height&quot;:&quot;44px&quot;}"><span class="day-g" data-doop-part="uwgt">52</span><div class="day-b" style="--h: 44px; height: var(--h)" data-doop-part="dpjb"></div><span class="day-n" data-doop-part="aoqb">Mon</span></div><div class="day" data-doop-part="dmyo" data-doop-instance="cn80lz6b7h" data-doop-rev="1" data-doop-id="wkqo24" data-tone="cup" data-doop-props="{&quot;day&quot;:&quot;Tue&quot;,&quot;grams&quot;:&quot;34&quot;,&quot;height&quot;:&quot;29px&quot;}"><span class="day-g" data-doop-part="uwgt">34</span><div class="day-b" style="--h: 29px; height: var(--h)" data-doop-part="dpjb"></div><span class="day-n" data-doop-part="aoqb">Tue</span></div><div class="day" data-doop-part="dmyo" data-doop-instance="cn80lz6b7h" data-doop-rev="1" data-doop-id="q5kavn" data-tone="cup" data-doop-props="{&quot;day&quot;:&quot;Wed&quot;,&quot;grams&quot;:&quot;16&quot;,&quot;height&quot;:&quot;13px&quot;}"><span class="day-g" data-doop-part="uwgt">16</span><div class="day-b" style="--h: 13px; height: var(--h)" data-doop-part="dpjb"></div><span class="day-n" data-doop-part="aoqb">Wed</span></div></div>
<div class="days" style="margin-top:18px"><div style="grid-column:1/span 3"><div class="cn" data-doop-part="rvat" data-doop-instance="c0by5l3qpv" data-doop-rev="1" data-doop-id="um1q3b" data-tone="stamp" data-doop-props="{&quot;text&quot;:&quot;Monday morning, then Tuesday at four.&quot;,&quot;title&quot;:&quot;Roasted and posted&quot;,&quot;tone&quot;:&quot;stamp&quot;}"><b data-doop-part="velx">Roasted and posted</b><p style="margin:0" data-doop-part="jjvy">Monday morning, then Tuesday at four.</p></div></div><div style="grid-column:4/span 4"><div class="cn" data-doop-part="rvat" data-doop-instance="c0by5l3qpv" data-doop-rev="1" data-doop-id="63dcz8" data-tone="plain" data-doop-props="{&quot;text&quot;:&quot;The bag lands on Thursday. Let it rest until Saturday if you can wait.&quot;}"><b data-doop-part="velx">At your door</b><p style="margin:0" data-doop-part="jjvy">The bag lands on Thursday. Let it rest until Saturday if you can wait.</p></div></div><div style="grid-column:10/span 4"><div class="cn" data-doop-part="rvat" data-doop-instance="c0by5l3qpv" data-doop-rev="1" data-doop-id="82lca1" data-tone="plain" data-doop-props="{&quot;text&quot;:&quot;Nine days after the roast, the taste is at its fullest.&quot;,&quot;title&quot;:&quot;At its best&quot;}"><b data-doop-part="velx">At its best</b><p style="margin:0" data-doop-part="jjvy">Nine days after the roast, the taste is at its fullest.</p></div></div><div style="grid-column:14/span 4"><div class="cn" data-doop-part="rvat" data-doop-instance="c0by5l3qpv" data-doop-rev="1" data-doop-id="zjbki4" data-tone="stamp" data-doop-props="{&quot;text&quot;:&quot;Roasted on your twelfth morning, there after the last cup.&quot;,&quot;title&quot;:&quot;The next one is on its way&quot;,&quot;tone&quot;:&quot;stamp&quot;}"><b data-doop-part="velx">The next one is on its way</b><p style="margin:0" data-doop-part="jjvy">Roasted on your twelfth morning, there after the last cup.</p></div></div></div></div></div></section>
<section style="padding:0 0 120px"><div class="wrap"><h2 class="h2" style="margin-bottom:16px">In the parcel of 12 January</h2><p style="max-width:560px;color:var(--color-ink-soft);margin-bottom:48px">Three coffees each time, and you pick one. Say nothing and we send the one closest to your last favourite.</p><div class="three"><article class="cf" data-doop-part="krsk" data-doop-instance="cn46t1z9ue" data-doop-rev="1" data-doop-id="4fyr5i" data-doop-props="{&quot;story&quot;:&quot;Ana Lucía Ortega grows it at 1,750 metres. It stands up well to milk.&quot;,&quot;taste&quot;:&quot;Plum, cane sugar, cocoa&quot;,&quot;tint&quot;:&quot;#f4cfc5&quot;}"><div class="cf-w" style="--tint: #f4cfc5; background: var(--tint); border-radius: calc(var(--corners,20)*1px); height: 392px; display: flex; align-items: flex-end; justify-content: center" data-doop-part="ckil"><div data-doop-slot="bag" data-doop-part="mtih"><div class="bag" style="--bag: #e2573c; position: relative; width: 212px; height: 300px; background: var(--bag); color: #24130c; border-radius: 6px 6px 10px 10px; font-family: var(--font-body)" data-doop-part="nkmz" data-doop-instance="czt7x6blpr" data-doop-rev="1" data-doop-id="6ajlyg" data-doop-props="{&quot;colour&quot;:&quot;#e2573c&quot;,&quot;name&quot;:&quot;El Mirador&quot;,&quot;origin&quot;:&quot;Huila, Colombia&quot;}"><div style="position:absolute;left:0;right:0;top:0;height:34px;background:color-mix(in oklab,var(--bag),#24130c 22%);border-radius:6px 6px 0 0" data-doop-part="abki"></div><div style="position:absolute;left:0;top:44px;width:12px;height:3px;background:#f6f7f4" data-doop-part="snyj"></div><div style="position:absolute;right:0;top:44px;width:12px;height:3px;background:#f6f7f4" data-doop-part="nkoy"></div><div style="position:absolute;left:18px;right:18px;top:62px;height:176px;background:#f6f7f4;border-radius:calc(var(--corners,10)*.4px);padding:16px 14px" data-doop-part="gppi"><p style="font:400 25px/1.08 var(--font-display)" data-doop-part="aems">El Mirador</p><p style="font-size:14px;line-height:1.35;margin-top:8px" data-doop-part="rhxs">Huila, Colombia</p><div style="position:absolute;left:14px;bottom:14px" data-doop-part="kzzf"><svg viewBox="0 0 40 28" width="44" aria-hidden="true" style="display:block" data-doop-part="uocj"><ellipse cx="20" cy="14" rx="19" ry="13" fill="color-mix(in oklab,#c48d50,#2a130b calc(var(--roast,65)*1%))" data-doop-part="szoy"></ellipse><path d="M2 15C11 8 15 20 22 14S34 9 38 13" fill="none" stroke="#f6f7f4" stroke-width="2.4" stroke-linecap="round" data-doop-part="vvmh"></path></svg></div><p style="position:absolute;right:14px;bottom:16px;font-size:14px;font-weight:600" data-doop-part="qkgf">250 g</p></div></div></div></div><h3 style="font:400 28px/1.2 var(--font-display);margin:24px 0 8px" data-doop-part="fdqv">Plum, cane sugar, cocoa</h3><p style="font-size:17px;line-height:1.55;color:var(--color-ink-soft);margin:0" data-doop-part="rmsl">Ana Lucía Ortega grows it at 1,750 metres. It stands up well to milk.</p></article><article class="cf" data-doop-part="krsk" data-doop-instance="cn46t1z9ue" data-doop-rev="1" data-doop-id="u4qy4s" data-doop-props="{&quot;story&quot;:&quot;Washed at the Worka station, from 400 small gardens. Best as a filter.&quot;,&quot;taste&quot;:&quot;Bergamot, peach, black tea&quot;,&quot;tint&quot;:&quot;#cde3d5&quot;}"><div class="cf-w" style="--tint: #cde3d5; background: var(--tint); border-radius: calc(var(--corners,20)*1px); height: 392px; display: flex; align-items: flex-end; justify-content: center" data-doop-part="ckil"><div data-doop-slot="bag" data-doop-part="mtih"><div class="bag" style="--bag: #3f8f6b; position: relative; width: 212px; height: 300px; background: var(--bag); color: #24130c; border-radius: 6px 6px 10px 10px; font-family: var(--font-body)" data-doop-part="nkmz" data-doop-instance="czt7x6blpr" data-doop-rev="1" data-doop-id="gy22ae" data-doop-props="{&quot;colour&quot;:&quot;#3f8f6b&quot;,&quot;name&quot;:&quot;Worka Sakaro&quot;,&quot;origin&quot;:&quot;Gedeb, Ethiopia&quot;}"><div style="position:absolute;left:0;right:0;top:0;height:34px;background:color-mix(in oklab,var(--bag),#24130c 22%);border-radius:6px 6px 0 0" data-doop-part="abki"></div><div style="position:absolute;left:0;top:44px;width:12px;height:3px;background:#f6f7f4" data-doop-part="snyj"></div><div style="position:absolute;right:0;top:44px;width:12px;height:3px;background:#f6f7f4" data-doop-part="nkoy"></div><div style="position:absolute;left:18px;right:18px;top:62px;height:176px;background:#f6f7f4;border-radius:calc(var(--corners,10)*.4px);padding:16px 14px" data-doop-part="gppi"><p style="font:400 25px/1.08 var(--font-display)" data-doop-part="aems">Worka Sakaro</p><p style="font-size:14px;line-height:1.35;margin-top:8px" data-doop-part="rhxs">Gedeb, Ethiopia</p><div style="position:absolute;left:14px;bottom:14px" data-doop-part="kzzf"><svg viewBox="0 0 40 28" width="44" aria-hidden="true" style="display:block" data-doop-part="uocj"><ellipse cx="20" cy="14" rx="19" ry="13" fill="color-mix(in oklab,#c48d50,#2a130b calc(var(--roast,65)*1%))" data-doop-part="szoy"></ellipse><path d="M2 15C11 8 15 20 22 14S34 9 38 13" fill="none" stroke="#f6f7f4" stroke-width="2.4" stroke-linecap="round" data-doop-part="vvmh"></path></svg></div><p style="position:absolute;right:14px;bottom:16px;font-size:14px;font-weight:600" data-doop-part="qkgf">250 g</p></div></div></div></div><h3 style="font:400 28px/1.2 var(--font-display);margin:24px 0 8px" data-doop-part="fdqv">Bergamot, peach, black tea</h3><p style="font-size:17px;line-height:1.55;color:var(--color-ink-soft);margin:0" data-doop-part="rmsl">Washed at the Worka station, from 400 small gardens. Best as a filter.</p></article><article class="cf" data-doop-part="krsk" data-doop-instance="cn46t1z9ue" data-doop-rev="1" data-doop-id="u2qexn" data-doop-props="{&quot;story&quot;:&quot;From the Morales family, and decaffeinated with water. For after dinner.&quot;,&quot;taste&quot;:&quot;Hazelnut, baked apple, malt&quot;,&quot;tint&quot;:&quot;#cfdcf0&quot;}"><div class="cf-w" style="--tint: #cfdcf0; background: var(--tint); border-radius: calc(var(--corners,20)*1px); height: 392px; display: flex; align-items: flex-end; justify-content: center" data-doop-part="ckil"><div data-doop-slot="bag" data-doop-part="mtih"><div class="bag" style="--bag: #6f94cf; position: relative; width: 212px; height: 300px; background: var(--bag); color: #24130c; border-radius: 6px 6px 10px 10px; font-family: var(--font-body)" data-doop-part="nkmz" data-doop-instance="czt7x6blpr" data-doop-rev="1" data-doop-id="miry0f" data-doop-props="{&quot;colour&quot;:&quot;#6f94cf&quot;,&quot;name&quot;:&quot;Las Nubes decaf&quot;,&quot;origin&quot;:&quot;Huehuetenango, Guatemala&quot;}"><div style="position:absolute;left:0;right:0;top:0;height:34px;background:color-mix(in oklab,var(--bag),#24130c 22%);border-radius:6px 6px 0 0" data-doop-part="abki"></div><div style="position:absolute;left:0;top:44px;width:12px;height:3px;background:#f6f7f4" data-doop-part="snyj"></div><div style="position:absolute;right:0;top:44px;width:12px;height:3px;background:#f6f7f4" data-doop-part="nkoy"></div><div style="position:absolute;left:18px;right:18px;top:62px;height:176px;background:#f6f7f4;border-radius:calc(var(--corners,10)*.4px);padding:16px 14px" data-doop-part="gppi"><p style="font:400 25px/1.08 var(--font-display)" data-doop-part="aems">Las Nubes decaf</p><p style="font-size:14px;line-height:1.35;margin-top:8px" data-doop-part="rhxs">Huehuetenango, Guatemala</p><div style="position:absolute;left:14px;bottom:14px" data-doop-part="kzzf"><svg viewBox="0 0 40 28" width="44" aria-hidden="true" style="display:block" data-doop-part="uocj"><ellipse cx="20" cy="14" rx="19" ry="13" fill="color-mix(in oklab,#c48d50,#2a130b calc(var(--roast,65)*1%))" data-doop-part="szoy"></ellipse><path d="M2 15C11 8 15 20 22 14S34 9 38 13" fill="none" stroke="#f6f7f4" stroke-width="2.4" stroke-linecap="round" data-doop-part="vvmh"></path></svg></div><p style="position:absolute;right:14px;bottom:16px;font-size:14px;font-weight:600" data-doop-part="qkgf">250 g</p></div></div></div></div><h3 style="font:400 28px/1.2 var(--font-display);margin:24px 0 8px" data-doop-part="fdqv">Hazelnut, baked apple, malt</h3><p style="font-size:17px;line-height:1.55;color:var(--color-ink-soft);margin:0" data-doop-part="rmsl">From the Morales family, and decaffeinated with water. For after dinner.</p></article></div></div></section>
<section style="background:var(--color-ink);color:var(--color-paper);padding:112px 0"><div class="wrap split"><div><h2 class="h2">How much do you drink?</h2><p style="margin-top:22px;color:#dccfc4">Postage is in the price. We grind it for your brewer, or leave the beans whole.</p></div><div><div class="pr" data-doop-part="kxai" data-doop-instance="crioac91k4" data-doop-rev="1" data-doop-id="1orxzc"><div data-doop-part="rejt"><h3 style="font:400 30px/1.15 var(--font-display);margin:0" data-doop-part="ryyl">One cup a day</h3><p style="font-size:17px;line-height:1.5;color:#dccfc4;margin:6px 0 0" data-doop-part="vcqe">One bag, 250 g</p></div><p style="margin:0;font-size:17px;color:#dccfc4" data-doop-part="rejl"><b style="font:400 30px/1 var(--font-display);color:var(--color-paper)" data-doop-part="azrx">£9.50</b> a parcel</p><a class="pr-a" href="#" data-doop-part="vaua"><span data-doop-part="spkn">Choose 250 g</span></a></div><div class="pr" data-doop-part="kxai" data-doop-instance="crioac91k4" data-doop-rev="1" data-doop-id="nrh7o5" data-doop-props="{&quot;action&quot;:&quot;Choose 500 g&quot;,&quot;price&quot;:&quot;£17.50&quot;,&quot;what&quot;:&quot;Two bags, the same or different, 500 g&quot;,&quot;who&quot;:&quot;Two cups a day&quot;}"><div data-doop-part="rejt"><h3 style="font:400 30px/1.15 var(--font-display);margin:0" data-doop-part="ryyl">Two cups a day</h3><p style="font-size:17px;line-height:1.5;color:#dccfc4;margin:6px 0 0" data-doop-part="vcqe">Two bags, the same or different, 500 g</p></div><p style="margin:0;font-size:17px;color:#dccfc4" data-doop-part="rejl"><b style="font:400 30px/1 var(--font-display);color:var(--color-paper)" data-doop-part="azrx">£17.50</b> a parcel</p><a class="pr-a" href="#" data-doop-part="vaua"><span data-doop-part="spkn">Choose 500 g</span></a></div><div class="pr" data-doop-part="kxai" data-doop-instance="crioac91k4" data-doop-rev="1" data-doop-id="oh31b2" data-doop-props="{&quot;action&quot;:&quot;Choose 1 kg&quot;,&quot;price&quot;:&quot;£32.00&quot;,&quot;what&quot;:&quot;Four bags, 1 kg, for six people or so&quot;,&quot;who&quot;:&quot;A small office&quot;}"><div data-doop-part="rejt"><h3 style="font:400 30px/1.15 var(--font-display);margin:0" data-doop-part="ryyl">A small office</h3><p style="font-size:17px;line-height:1.5;color:#dccfc4;margin:6px 0 0" data-doop-part="vcqe">Four bags, 1 kg, for six people or so</p></div><p style="margin:0;font-size:17px;color:#dccfc4" data-doop-part="rejl"><b style="font:400 30px/1 var(--font-display);color:var(--color-paper)" data-doop-part="azrx">£32.00</b> a parcel</p><a class="pr-a" href="#" data-doop-part="vaua"><span data-doop-part="spkn">Choose 1 kg</span></a></div></div></div></section>
<section style="padding:104px 0"><div class="wrap asks"><div class="an" data-doop-part="jjld" data-doop-instance="cpi3jouhlj" data-doop-rev="1" data-doop-id="ekkvl7" data-doop-props="{&quot;answer&quot;:&quot;Skip a parcel until Sunday night. The one after it comes as usual.&quot;}"><h3 style="font:400 27px/1.2 var(--font-display);margin:0 0 12px" data-doop-part="fjud">Going away?</h3><p style="font:400 18px/1.55 var(--font-body);color:var(--color-ink-soft);margin:0" data-doop-part="npgl">Skip a parcel until Sunday night. The one after it comes as usual.</p></div><div class="an" data-doop-part="jjld" data-doop-instance="cpi3jouhlj" data-doop-rev="1" data-doop-id="cuaxc8" data-doop-props="{&quot;answer&quot;:&quot;Tell us what was wrong with it. The next bag is on us, and it will be a different one.&quot;,&quot;question&quot;:&quot;Not your taste?&quot;}"><h3 style="font:400 27px/1.2 var(--font-display);margin:0 0 12px" data-doop-part="fjud">Not your taste?</h3><p style="font:400 18px/1.55 var(--font-body);color:var(--color-ink-soft);margin:0" data-doop-part="npgl">Tell us what was wrong with it. The next bag is on us, and it will be a different one.</p></div><div class="an" data-doop-part="jjld" data-doop-instance="cpi3jouhlj" data-doop-rev="1" data-doop-id="7igaaq" data-doop-props="{&quot;answer&quot;:&quot;Stop from any email we send you. There is no minimum, and nobody will ring you.&quot;,&quot;question&quot;:&quot;Had enough?&quot;}"><h3 style="font:400 27px/1.2 var(--font-display);margin:0 0 12px" data-doop-part="fjud">Had enough?</h3><p style="font:400 18px/1.55 var(--font-body);color:var(--color-ink-soft);margin:0" data-doop-part="npgl">Stop from any email we send you. There is no minimum, and nobody will ring you.</p></div></div></section>
<footer style="background:var(--color-post);padding:96px 0 40px"><div class="wrap"><div style="display:flex;flex-wrap:wrap;justify-content:space-between;align-items:end;gap:36px"><h2 class="h2" style="font-size:clamp(40px,5vw,72px);max-width:800px">The next parcel leaves on Tuesday 12 January.</h2><a class="btn" href="#" data-doop-part="vlbe" data-doop-instance="c1rj937spz" data-doop-rev="1" data-doop-id="tgp2a4" data-tone="ink"><span data-doop-part="kjhs">Start with one parcel</span></a></div><div style="display:flex;flex-wrap:wrap;justify-content:space-between;align-items:center;gap:12px 40px;margin-top:80px;padding-top:20px;border-top:2px solid var(--color-ink);font-size:16px"><p>Alternate Tuesday, Unit 4, Foss Islands, York</p><div style="display:flex;flex-wrap:wrap;gap:8px 32px"><a class="nl" href="#" data-doop-part="bgvf" data-doop-instance="coe7rsc1gd" data-doop-rev="1" data-doop-id="7z28m7" data-doop-props="{&quot;label&quot;:&quot;Visit on a Monday&quot;}"><span data-doop-part="moqg">Visit on a Monday</span></a><a class="nl" href="#" data-doop-part="bgvf" data-doop-instance="coe7rsc1gd" data-doop-rev="1" data-doop-id="jq458b" data-doop-props="{&quot;label&quot;:&quot;Brewing notes&quot;}"><span data-doop-part="moqg">Brewing notes</span></a><a class="nl" href="#" data-doop-part="bgvf" data-doop-instance="coe7rsc1gd" data-doop-rev="1" data-doop-id="hm00nu" data-doop-props="{&quot;label&quot;:&quot;Write to us&quot;}"><span data-doop-part="moqg">Write to us</span></a></div></div></div></footer>
</body></html>
FRAME

cat > .playwright-mcp/DIA-158/frames/harbour-at-dusk-living-picture-1200x800.html <<'FRAME'
<!doctype html><html lang="en"><head><meta charset="utf-8"><title>Harbour at dusk</title>
<style data-doop-slider="Time" data-min="17.5" data-max="21.5" data-step="0.05" data-unit="time" data-left="19" data-by="Proof">:root{--time:19}</style>
<style data-doop-slider="Swell" data-min="0" data-max="100" data-step="1" data-unit="%" data-left="36" data-by="Proof">:root{--swell:36}</style>
<style data-doop-slider="Mist" data-min="0" data-max="100" data-step="1" data-unit="%" data-left="28" data-by="Proof">:root{--mist:28}</style>
<style data-doop-slider="Boats" data-min="1" data-max="6" data-step="1" data-left="5" data-by="Proof">:root{--boats:5}</style>
<style>:root{--dark:.3;--sky-a:#3b6c80;--sky-b:#dba47c;--sky-c:#f7cd80;--sea-a:#d6a176;--sea-b:#234c5c;--sea-light:#ffdf9f;--sun:#ffe9ae}
*{margin:0;box-sizing:border-box}html,body{height:100%;background:#16303f;overflow:hidden}
.bob{animation:bob 6s ease-in-out infinite}
@keyframes bob{0%,100%{transform:translateY(calc(var(--swell)*-.075px)) rotate(calc(var(--swell)*-.034deg))}50%{transform:translateY(calc(var(--swell)*.075px)) rotate(calc(var(--swell)*.034deg))}}
.lap{animation:lap 6s ease-in-out infinite}
@keyframes lap{0%,100%{transform:translateX(-7px)}50%{transform:translateX(7px)}}
.drift{animation:drift 14s ease-in-out infinite alternate}
@keyframes drift{from{transform:translateX(-22px)}to{transform:translateX(22px)}}
.beam{animation:beam 7s ease-in-out infinite}
@keyframes beam{0%,55%,100%{opacity:.12}75%{opacity:.75}}
@media(prefers-reduced-motion:reduce){.bob,.lap,.drift,.beam{animation:none}}</style></head><body>
<svg viewBox="0 0 1200 800" preserveAspectRatio="xMidYMid slice" style="display:block;width:100%;height:100%" role="img" aria-label="A harbour at dusk: gabled houses on a quay, a lighthouse, and boats that rock a little at their moorings">
<defs><linearGradient id="sky" x2="0" y2="1"><stop offset="0" style="stop-color:var(--sky-a)"></stop><stop offset=".62" style="stop-color:var(--sky-b)"></stop><stop offset="1" style="stop-color:var(--sky-c)"></stop></linearGradient>
<linearGradient id="sea" x2="0" y2="1"><stop offset="0" style="stop-color:var(--sea-a)"></stop><stop offset=".5" style="stop-color:color-mix(in oklab,var(--sea-a),var(--sea-b) 72%)"></stop><stop offset="1" style="stop-color:var(--sea-b)"></stop></linearGradient>
<radialGradient id="halo"><stop offset="0" stop-color="#ffdc94" stop-opacity=".75"></stop><stop offset="1" stop-color="#ffc66b" stop-opacity="0"></stop></radialGradient>
<radialGradient id="aura"><stop offset="0" stop-color="#ffe3a0" stop-opacity=".8"></stop><stop offset="1" stop-color="#ffcf80" stop-opacity="0"></stop></radialGradient>
<linearGradient id="ray"><stop offset="0" stop-color="#ffeebc" stop-opacity="0"></stop><stop offset="1" stop-color="#ffeebc" stop-opacity=".8"></stop></linearGradient>
<filter id="soft" x="-20%" y="-60%" width="140%" height="220%"><feGaussianBlur stdDeviation="60 20"></feGaussianBlur></filter>
<clipPath id="water"><rect y="430" width="1200" height="370"></rect></clipPath></defs>
<rect width="1200" height="432" fill="url(#sky)"></rect>
<g id="stars" fill="#f4ecd2" style="opacity:clamp(0,(var(--time) - 20)*.8,1)"><circle cx="602" cy="88" r="1.9"></circle><circle cx="1114" cy="232" r="1.5"></circle><circle cx="429" cy="54" r="1.8"></circle><circle cx="413" cy="236" r="1.2"></circle><circle cx="54" cy="100" r="1.3"></circle><circle cx="308" cy="75" r="0.9"></circle><circle cx="627" cy="217" r="1.5"></circle><circle cx="16" cy="160" r="1.5"></circle><circle cx="702" cy="24" r="1.1"></circle><circle cx="636" cy="131" r="1.6"></circle><circle cx="388" cy="131" r="1.3"></circle><circle cx="370" cy="22" r="1.1"></circle><circle cx="56" cy="199" r="1.2"></circle><circle cx="837" cy="12" r="1.4"></circle><circle cx="867" cy="101" r="1.2"></circle><circle cx="28" cy="123" r="0.9"></circle><circle cx="380" cy="167" r="1.9"></circle><circle cx="412" cy="38" r="1.6"></circle><circle cx="956" cy="96" r="1.4"></circle><circle cx="1084" cy="72" r="1.7"></circle><circle cx="231" cy="158" r="1.6"></circle><circle cx="762" cy="228" r="1.1"></circle><circle cx="896" cy="250" r="1.9"></circle><circle cx="436" cy="95" r="1.4"></circle><circle cx="752" cy="243" r="1.0"></circle><circle cx="574" cy="244" r="1.6"></circle><circle cx="198" cy="87" r="1.6"></circle><circle cx="637" cy="53" r="1.7"></circle><circle cx="314" cy="192" r="1.6"></circle><circle cx="1000" cy="49" r="1.6"></circle><circle cx="175" cy="161" r="1.4"></circle><circle cx="841" cy="16" r="1.1"></circle><circle cx="714" cy="219" r="1.1"></circle><circle cx="873" cy="45" r="0.9"></circle><circle cx="77" cy="213" r="1.3"></circle><circle cx="434" cy="41" r="1.9"></circle><circle cx="1165" cy="41" r="1.5"></circle><circle cx="857" cy="35" r="1.0"></circle><circle cx="773" cy="46" r="0.9"></circle><circle cx="871" cy="83" r="1.0"></circle><circle cx="356" cy="141" r="1.3"></circle><circle cx="1009" cy="184" r="1.6"></circle><circle cx="991" cy="78" r="1.1"></circle><circle cx="836" cy="238" r="1.0"></circle><circle cx="782" cy="218" r="1.9"></circle><circle cx="377" cy="168" r="1.8"></circle></g>
<g data-doop-grip="--time" style="transform:translateY(calc((var(--time) - 17.5)*112px))"><circle cx="742" cy="222" r="160" fill="url(#aura)"></circle><circle cx="742" cy="222" r="46" style="fill:var(--sun)"></circle></g>
<g style="fill:color-mix(in oklab,var(--sky-a),var(--sky-b) 40%);opacity:.7"><path d="M60 172C120 158 190 166 250 160C300 156 350 166 392 176C320 184 150 186 60 172z"></path><path d="M820 128C880 112 960 122 1020 112C1070 108 1110 118 1150 128C1080 140 900 142 820 128z"></path><path d="M560 214C600 206 650 212 690 208C730 206 770 212 800 218C740 226 610 226 560 214z"></path></g>
<path d="M560 432C640 408 700 412 760 396C830 372 880 366 950 378C1030 390 1110 366 1200 344V432z" style="fill:color-mix(in oklab,var(--sky-b),#1d3f4c calc(48% + var(--dark)*42%))"></path>

<rect y="430" width="1200" height="370" fill="url(#sea)"></rect>
<g><path d="M1010 440L1032 424H1200V456H1010z" style="fill:color-mix(in oklab,#5f6460,#0b1826 calc(var(--dark)*100%))"></path><path d="M1078 426L1086 308H1114L1122 426z" style="fill:color-mix(in oklab,#ece3cc,#0b1826 calc(var(--dark)*80%))"></path><path d="M1083 352H1117L1119 384H1081z" style="fill:color-mix(in oklab,#b0432f,#0b1826 calc(var(--dark)*80%))"></path><path d="M1080 300H1120V310H1080zM1086 278L1100 264L1114 278z" style="fill:color-mix(in oklab,#33403f,#0b1826 calc(var(--dark)*100%))"></path><rect x="1088" y="278" width="24" height="22" style="fill:color-mix(in oklab,#2c3b42,#ffd27a calc(clamp(0,(var(--time) - 18.60)*3,1)*100%))"></rect>
<g style="opacity:clamp(0,(var(--time) - 18.7)*1,1)"><path class="beam" d="M1090 289L640 236V318z" fill="url(#ray)"></path><circle cx="1100" cy="289" r="50" fill="url(#halo)"></circle></g></g>
<g clip-path="url(#water)"><use href="#town" transform="translate(0 976) scale(1 -1)" style="opacity:.24"></use></g>
<g id="glitter"></g>
<g id="waves" fill="none" stroke-linecap="round"></g>
<g id="town"><path d="M-14 446V270L25.0 237L64 270V446z" style="fill:color-mix(in oklab,#c9b48c,#0b1826 calc(var(--dark)*100%))"></path><path d="M-18 273L25.0 232L68 273L68 265L25.0 224L-18 265z" style="fill:color-mix(in oklab,#4a3a38,#0b1826 calc(var(--dark)*100%))"></path><rect x="2" y="284" width="16" height="22" style="fill:color-mix(in oklab,#2c3b42,#ffd27a calc(clamp(0,(var(--time) - 20.11)*3,1)*100%))"></rect><rect x="33" y="284" width="16" height="22" style="fill:color-mix(in oklab,#2c3b42,#ffd27a calc(clamp(0,(var(--time) - 20.45)*3,1)*100%))"></rect><rect x="2" y="328" width="16" height="22" style="fill:color-mix(in oklab,#2c3b42,#ffd27a calc(clamp(0,(var(--time) - 20.61)*3,1)*100%))"></rect><rect x="33" y="328" width="16" height="22" style="fill:color-mix(in oklab,#2c3b42,#ffd27a calc(clamp(0,(var(--time) - 21.03)*3,1)*100%))"></rect><rect x="14" y="410" width="22" height="36" style="fill:color-mix(in oklab,#2e4a4a,#0b1826 calc(var(--dark)*100%))"></rect><path d="M64 446V232L97.0 204L130 232V446z" style="fill:color-mix(in oklab,#a8483a,#0b1826 calc(var(--dark)*100%))"></path><path d="M60 235L97.0 199L134 235L134 227L97.0 191L60 227z" style="fill:color-mix(in oklab,#4a3a38,#0b1826 calc(var(--dark)*100%))"></path><rect x="110" y="196" width="11" height="30" style="fill:color-mix(in oklab,#6b4238,#0b1826 calc(var(--dark)*100%))"></rect><rect x="77" y="246" width="13" height="22" style="fill:color-mix(in oklab,#2c3b42,#ffd27a calc(clamp(0,(var(--time) - 20.45)*3,1)*100%))"></rect><rect x="104" y="246" width="13" height="22" style="fill:color-mix(in oklab,#2c3b42,#ffd27a calc(clamp(0,(var(--time) - 20.97)*3,1)*100%))"></rect><rect x="77" y="290" width="13" height="22" style="fill:color-mix(in oklab,#2c3b42,#ffd27a calc(clamp(0,(var(--time) - 18.38)*3,1)*100%))"></rect><rect x="104" y="290" width="13" height="22" style="fill:color-mix(in oklab,#2c3b42,#ffd27a calc(clamp(0,(var(--time) - 19.65)*3,1)*100%))"></rect><rect x="77" y="334" width="13" height="22" style="fill:color-mix(in oklab,#2c3b42,#ffd27a calc(clamp(0,(var(--time) - 21.04)*3,1)*100%))"></rect><rect x="104" y="334" width="13" height="22" style="fill:color-mix(in oklab,#2c3b42,#ffd27a calc(clamp(0,(var(--time) - 20.18)*3,1)*100%))"></rect><rect x="88" y="410" width="18" height="36" style="fill:color-mix(in oklab,#2e4a4a,#0b1826 calc(var(--dark)*100%))"></rect><path d="M130 446V286L172.0 251L214 286V446z" style="fill:color-mix(in oklab,#e0d8c2,#0b1826 calc(var(--dark)*100%))"></path><path d="M126 289L172.0 246L218 289L218 281L172.0 238L126 281z" style="fill:color-mix(in oklab,#4a3a38,#0b1826 calc(var(--dark)*100%))"></path><rect x="147" y="300" width="17" height="22" style="fill:color-mix(in oklab,#2c3b42,#ffd27a calc(clamp(0,(var(--time) - 20.91)*3,1)*100%))"></rect><rect x="180" y="300" width="17" height="22" style="fill:color-mix(in oklab,#2c3b42,#ffd27a calc(clamp(0,(var(--time) - 18.63)*3,1)*100%))"></rect><rect x="147" y="344" width="17" height="22" style="fill:color-mix(in oklab,#2c3b42,#ffd27a calc(clamp(0,(var(--time) - 19.66)*3,1)*100%))"></rect><rect x="180" y="344" width="17" height="22" style="fill:color-mix(in oklab,#2c3b42,#ffd27a calc(clamp(0,(var(--time) - 19.02)*3,1)*100%))"></rect><rect x="160" y="410" width="24" height="36" style="fill:color-mix(in oklab,#2e4a4a,#0b1826 calc(var(--dark)*100%))"></rect><path d="M214 446V250L245.0 224L276 250V446z" style="fill:color-mix(in oklab,#4f7a72,#0b1826 calc(var(--dark)*100%))"></path><path d="M210 253L245.0 219L280 253L280 245L245.0 211L210 245z" style="fill:color-mix(in oklab,#4a3a38,#0b1826 calc(var(--dark)*100%))"></path><rect x="257" y="216" width="11" height="30" style="fill:color-mix(in oklab,#6b4238,#0b1826 calc(var(--dark)*100%))"></rect><rect x="226" y="264" width="12" height="22" style="fill:color-mix(in oklab,#2c3b42,#ffd27a calc(clamp(0,(var(--time) - 19.88)*3,1)*100%))"></rect><rect x="251" y="264" width="12" height="22" style="fill:color-mix(in oklab,#2c3b42,#ffd27a calc(clamp(0,(var(--time) - 19.96)*3,1)*100%))"></rect><rect x="226" y="308" width="12" height="22" style="fill:color-mix(in oklab,#2c3b42,#ffd27a calc(clamp(0,(var(--time) - 18.34)*3,1)*100%))"></rect><rect x="251" y="308" width="12" height="22" style="fill:color-mix(in oklab,#2c3b42,#ffd27a calc(clamp(0,(var(--time) - 18.93)*3,1)*100%))"></rect><rect x="226" y="352" width="12" height="22" style="fill:color-mix(in oklab,#2c3b42,#ffd27a calc(clamp(0,(var(--time) - 19.11)*3,1)*100%))"></rect><rect x="251" y="352" width="12" height="22" style="fill:color-mix(in oklab,#2c3b42,#ffd27a calc(clamp(0,(var(--time) - 20.96)*3,1)*100%))"></rect><rect x="236" y="410" width="17" height="36" style="fill:color-mix(in oklab,#2e4a4a,#0b1826 calc(var(--dark)*100%))"></rect><path d="M276 446V298L313.0 267L350 298V446z" style="fill:color-mix(in oklab,#d19a45,#0b1826 calc(var(--dark)*100%))"></path><path d="M272 301L313.0 262L354 301L354 293L313.0 254L272 293z" style="fill:color-mix(in oklab,#4a3a38,#0b1826 calc(var(--dark)*100%))"></path><rect x="291" y="312" width="15" height="22" style="fill:color-mix(in oklab,#2c3b42,#ffd27a calc(clamp(0,(var(--time) - 20.52)*3,1)*100%))"></rect><rect x="320" y="312" width="15" height="22" style="fill:color-mix(in oklab,#2c3b42,#ffd27a calc(clamp(0,(var(--time) - 18.76)*3,1)*100%))"></rect><rect x="291" y="356" width="15" height="22" style="fill:color-mix(in oklab,#2c3b42,#ffd27a calc(clamp(0,(var(--time) - 20.61)*3,1)*100%))"></rect><rect x="320" y="356" width="15" height="22" style="fill:color-mix(in oklab,#2c3b42,#ffd27a calc(clamp(0,(var(--time) - 18.70)*3,1)*100%))"></rect><rect x="303" y="410" width="21" height="36" style="fill:color-mix(in oklab,#2e4a4a,#0b1826 calc(var(--dark)*100%))"></rect><path d="M350 446V264L383.0 236L416 264V446z" style="fill:color-mix(in oklab,#8b9aa0,#0b1826 calc(var(--dark)*100%))"></path><path d="M346 267L383.0 231L420 267L420 259L383.0 223L346 259z" style="fill:color-mix(in oklab,#4a3a38,#0b1826 calc(var(--dark)*100%))"></path><rect x="396" y="228" width="11" height="30" style="fill:color-mix(in oklab,#6b4238,#0b1826 calc(var(--dark)*100%))"></rect><rect x="363" y="278" width="13" height="22" style="fill:color-mix(in oklab,#2c3b42,#ffd27a calc(clamp(0,(var(--time) - 20.09)*3,1)*100%))"></rect><rect x="390" y="278" width="13" height="22" style="fill:color-mix(in oklab,#2c3b42,#ffd27a calc(clamp(0,(var(--time) - 18.67)*3,1)*100%))"></rect><rect x="363" y="322" width="13" height="22" style="fill:color-mix(in oklab,#2c3b42,#ffd27a calc(clamp(0,(var(--time) - 18.31)*3,1)*100%))"></rect><rect x="390" y="322" width="13" height="22" style="fill:color-mix(in oklab,#2c3b42,#ffd27a calc(clamp(0,(var(--time) - 20.83)*3,1)*100%))"></rect><rect x="363" y="366" width="13" height="22" style="fill:color-mix(in oklab,#2c3b42,#ffd27a calc(clamp(0,(var(--time) - 18.91)*3,1)*100%))"></rect><rect x="390" y="366" width="13" height="22" style="fill:color-mix(in oklab,#2c3b42,#ffd27a calc(clamp(0,(var(--time) - 18.92)*3,1)*100%))"></rect><rect x="374" y="410" width="18" height="36" style="fill:color-mix(in oklab,#2e4a4a,#0b1826 calc(var(--dark)*100%))"></rect><path d="M416 446V310L451.0 281L486 310V446z" style="fill:color-mix(in oklab,#b65f4a,#0b1826 calc(var(--dark)*100%))"></path><path d="M412 313L451.0 276L490 313L490 305L451.0 268L412 305z" style="fill:color-mix(in oklab,#4a3a38,#0b1826 calc(var(--dark)*100%))"></path><rect x="430" y="324" width="14" height="22" style="fill:color-mix(in oklab,#2c3b42,#ffd27a calc(clamp(0,(var(--time) - 21.15)*3,1)*100%))"></rect><rect x="458" y="324" width="14" height="22" style="fill:color-mix(in oklab,#2c3b42,#ffd27a calc(clamp(0,(var(--time) - 20.83)*3,1)*100%))"></rect><rect x="441" y="410" width="20" height="36" style="fill:color-mix(in oklab,#2e4a4a,#0b1826 calc(var(--dark)*100%))"></rect><path d="M-20 444H566C578 444 584 452 584 462V488H-20z" style="fill:color-mix(in oklab,#7b776c,#0b1826 calc(var(--dark)*100%))"></path><path d="M-20 444H566C572 444 577 446 580 450H-20z" style="fill:color-mix(in oklab,#b3ab98,#0b1826 calc(var(--dark)*100%))"></path><path d="M300 446V372" stroke-width="4" style="stroke:color-mix(in oklab,#33403f,#0b1826 calc(var(--dark)*100%))"></path><circle cx="300" cy="368" r="46" fill="url(#halo)" style="opacity:clamp(0,(var(--time) - 18.4)*1.4,1)"></circle><circle cx="300" cy="368" r="6.5" style="fill:color-mix(in oklab,#c9c4b0,#ffe6ad calc(clamp(0,(var(--time) - 18.4)*2,1)*100%))"></circle><path d="M512 446V372" stroke-width="4" style="stroke:color-mix(in oklab,#33403f,#0b1826 calc(var(--dark)*100%))"></path><circle cx="512" cy="368" r="46" fill="url(#halo)" style="opacity:clamp(0,(var(--time) - 18.4)*1.4,1)"></circle><circle cx="512" cy="368" r="6.5" style="fill:color-mix(in oklab,#c9c4b0,#ffe6ad calc(clamp(0,(var(--time) - 18.4)*2,1)*100%))"></circle></g>

<g transform="translate(868 466) scale(0.66)" style="opacity:clamp(0,var(--boats) - 3,1)"><g transform="scale(1 -.62)" style="opacity:.26"><g class="bob" style="animation-duration:8.2s;animation-delay:-3s"><path d="M0 -18V-150" fill="none" stroke-width="4" stroke-linecap="round" style="stroke:color-mix(in oklab,#5b4a38,#0b1826 calc(var(--dark)*90%))"></path><path d="M5 -146C36 -110 52 -70 54 -30H5z" style="fill:color-mix(in oklab,#c4743c,#0b1826 calc(var(--dark)*90%))" ></path><path d="M-5 -132C-24 -96 -38 -62 -50 -28H-5z" style="fill:color-mix(in oklab,#d99355,#0b1826 calc(var(--dark)*90%))" ></path><path d="M-66 -22C-60 -2 -50 8 -40 9H40C54 4 64 -10 70 -26C24 -17 -24 -17 -66 -22z" style="fill:color-mix(in oklab,#3b2f2b,#0b1826 calc(var(--dark)*90%))" ></path><circle cx="0" cy="-152" r="24" fill="url(#halo)" style="opacity:clamp(0,(var(--time) - 18.4)*1.6,1)"></circle><circle cx="0" cy="-152" r="4" style="fill:color-mix(in oklab,#d8d2bd,#fff0c4 calc(clamp(0,(var(--time) - 18.4)*2,1)*100%))"></circle></g></g><g class="bob" style="animation-duration:8.2s;animation-delay:-3s"><path d="M0 -18V-150" fill="none" stroke-width="4" stroke-linecap="round" style="stroke:color-mix(in oklab,#5b4a38,#0b1826 calc(var(--dark)*90%))"></path><path d="M5 -146C36 -110 52 -70 54 -30H5z" style="fill:color-mix(in oklab,#c4743c,#0b1826 calc(var(--dark)*90%))" ></path><path d="M-5 -132C-24 -96 -38 -62 -50 -28H-5z" style="fill:color-mix(in oklab,#d99355,#0b1826 calc(var(--dark)*90%))" ></path><path d="M-66 -22C-60 -2 -50 8 -40 9H40C54 4 64 -10 70 -26C24 -17 -24 -17 -66 -22z" style="fill:color-mix(in oklab,#3b2f2b,#0b1826 calc(var(--dark)*90%))" ></path><circle cx="0" cy="-152" r="24" fill="url(#halo)" style="opacity:clamp(0,(var(--time) - 18.4)*1.6,1)"></circle><circle cx="0" cy="-152" r="4" style="fill:color-mix(in oklab,#d8d2bd,#fff0c4 calc(clamp(0,(var(--time) - 18.4)*2,1)*100%))"></circle></g><path class="lap" d="M-150 13Q-112 7 -75 13T0 13T75 13T150 13" fill="none" stroke-width="2" stroke-linecap="round" style="stroke:var(--sea-light);opacity:.45;animation-duration:8.2s"></path></g><g transform="translate(990 566) scale(0.86)" style="opacity:clamp(0,var(--boats) - 1,1)"><g transform="scale(1 -.62)" style="opacity:.26"><g class="bob" style="animation-duration:6.1s;animation-delay:-2s"><path d="M-6 -26V-236" fill="none" stroke-width="4" stroke-linecap="round" style="stroke:color-mix(in oklab,#d9d0b8,#0b1826 calc(var(--dark)*90%))"></path><path d="M-6 -234L96 -28M-6 -234L-92 -28" fill="none" stroke-width="1.5" stroke-linecap="round" style="stroke:color-mix(in oklab,#6a665c,#0b1826 calc(var(--dark)*90%))"></path><path d="M-6 -56H-84" fill="none" stroke-width="5" stroke-linecap="round" style="stroke:color-mix(in oklab,#c9a267,#0b1826 calc(var(--dark)*90%))"></path><path d="M-6 -72C-34 -74 -62 -70 -86 -60L-84 -52L-6 -52z" style="fill:color-mix(in oklab,#3f6f86,#0b1826 calc(var(--dark)*90%))" ></path><path d="M-40 -28L-28 -44H30L48 -28z" style="fill:color-mix(in oklab,#cfc6ad,#0b1826 calc(var(--dark)*90%))" ></path><rect x="-18" y="-39" width="14" height="8" style="fill:color-mix(in oklab,#2c3b42,#ffd27a calc(clamp(0,(var(--time) - 18.90)*3,1)*100%))"></rect><rect x="6" y="-39" width="14" height="8" style="fill:color-mix(in oklab,#2c3b42,#ffd27a calc(clamp(0,(var(--time) - 18.90)*3,1)*100%))"></rect><path d="M-98 -30C-92 -4 -78 10 -64 12H56C78 4 96 -14 106 -32C40 -24 -40 -24 -98 -30z" style="fill:color-mix(in oklab,#e9e2cd,#0b1826 calc(var(--dark)*90%))" ></path><path d="M-88 -8H88C78 2 68 8 56 12H-64C-74 10 -82 2 -88 -8z" style="fill:color-mix(in oklab,#30566a,#0b1826 calc(var(--dark)*90%))" ></path><circle cx="-6" cy="-238" r="34" fill="url(#halo)" style="opacity:clamp(0,(var(--time) - 18.4)*1.6,1)"></circle><circle cx="-6" cy="-238" r="4" style="fill:color-mix(in oklab,#d8d2bd,#fff0c4 calc(clamp(0,(var(--time) - 18.4)*2,1)*100%))"></circle></g></g><g class="bob" style="animation-duration:6.1s;animation-delay:-2s"><path d="M-6 -26V-236" fill="none" stroke-width="4" stroke-linecap="round" style="stroke:color-mix(in oklab,#d9d0b8,#0b1826 calc(var(--dark)*90%))"></path><path d="M-6 -234L96 -28M-6 -234L-92 -28" fill="none" stroke-width="1.5" stroke-linecap="round" style="stroke:color-mix(in oklab,#6a665c,#0b1826 calc(var(--dark)*90%))"></path><path d="M-6 -56H-84" fill="none" stroke-width="5" stroke-linecap="round" style="stroke:color-mix(in oklab,#c9a267,#0b1826 calc(var(--dark)*90%))"></path><path d="M-6 -72C-34 -74 -62 -70 -86 -60L-84 -52L-6 -52z" style="fill:color-mix(in oklab,#3f6f86,#0b1826 calc(var(--dark)*90%))" ></path><path d="M-40 -28L-28 -44H30L48 -28z" style="fill:color-mix(in oklab,#cfc6ad,#0b1826 calc(var(--dark)*90%))" ></path><rect x="-18" y="-39" width="14" height="8" style="fill:color-mix(in oklab,#2c3b42,#ffd27a calc(clamp(0,(var(--time) - 18.90)*3,1)*100%))"></rect><rect x="6" y="-39" width="14" height="8" style="fill:color-mix(in oklab,#2c3b42,#ffd27a calc(clamp(0,(var(--time) - 18.90)*3,1)*100%))"></rect><path d="M-98 -30C-92 -4 -78 10 -64 12H56C78 4 96 -14 106 -32C40 -24 -40 -24 -98 -30z" style="fill:color-mix(in oklab,#e9e2cd,#0b1826 calc(var(--dark)*90%))" ></path><path d="M-88 -8H88C78 2 68 8 56 12H-64C-74 10 -82 2 -88 -8z" style="fill:color-mix(in oklab,#30566a,#0b1826 calc(var(--dark)*90%))" ></path><circle cx="-6" cy="-238" r="34" fill="url(#halo)" style="opacity:clamp(0,(var(--time) - 18.4)*1.6,1)"></circle><circle cx="-6" cy="-238" r="4" style="fill:color-mix(in oklab,#d8d2bd,#fff0c4 calc(clamp(0,(var(--time) - 18.4)*2,1)*100%))"></circle></g><path class="lap" d="M-150 13Q-112 7 -75 13T0 13T75 13T150 13" fill="none" stroke-width="2" stroke-linecap="round" style="stroke:var(--sea-light);opacity:.45;animation-duration:6.1s"></path></g><g transform="translate(200 566) scale(0.72)" style="opacity:clamp(0,var(--boats) - 5,1)"><g transform="scale(1 -.62)" style="opacity:.26"><g class="bob" style="animation-duration:6.6s;animation-delay:-4.2s"><path d="M-6 -26V-236" fill="none" stroke-width="4" stroke-linecap="round" style="stroke:color-mix(in oklab,#d9d0b8,#0b1826 calc(var(--dark)*90%))"></path><path d="M-6 -234L96 -28M-6 -234L-92 -28" fill="none" stroke-width="1.5" stroke-linecap="round" style="stroke:color-mix(in oklab,#6a665c,#0b1826 calc(var(--dark)*90%))"></path><path d="M-6 -56H-84" fill="none" stroke-width="5" stroke-linecap="round" style="stroke:color-mix(in oklab,#c9a267,#0b1826 calc(var(--dark)*90%))"></path><path d="M-6 -72C-34 -74 -62 -70 -86 -60L-84 -52L-6 -52z" style="fill:color-mix(in oklab,#3f6f86,#0b1826 calc(var(--dark)*90%))" ></path><path d="M-40 -28L-28 -44H30L48 -28z" style="fill:color-mix(in oklab,#cfc6ad,#0b1826 calc(var(--dark)*90%))" ></path><rect x="-18" y="-39" width="14" height="8" style="fill:color-mix(in oklab,#2c3b42,#ffd27a calc(clamp(0,(var(--time) - 18.90)*3,1)*100%))"></rect><rect x="6" y="-39" width="14" height="8" style="fill:color-mix(in oklab,#2c3b42,#ffd27a calc(clamp(0,(var(--time) - 18.90)*3,1)*100%))"></rect><path d="M-98 -30C-92 -4 -78 10 -64 12H56C78 4 96 -14 106 -32C40 -24 -40 -24 -98 -30z" style="fill:color-mix(in oklab,#e9e2cd,#0b1826 calc(var(--dark)*90%))" ></path><path d="M-88 -8H88C78 2 68 8 56 12H-64C-74 10 -82 2 -88 -8z" style="fill:color-mix(in oklab,#30566a,#0b1826 calc(var(--dark)*90%))" ></path><circle cx="-6" cy="-238" r="34" fill="url(#halo)" style="opacity:clamp(0,(var(--time) - 18.4)*1.6,1)"></circle><circle cx="-6" cy="-238" r="4" style="fill:color-mix(in oklab,#d8d2bd,#fff0c4 calc(clamp(0,(var(--time) - 18.4)*2,1)*100%))"></circle></g></g><g class="bob" style="animation-duration:6.6s;animation-delay:-4.2s"><path d="M-6 -26V-236" fill="none" stroke-width="4" stroke-linecap="round" style="stroke:color-mix(in oklab,#d9d0b8,#0b1826 calc(var(--dark)*90%))"></path><path d="M-6 -234L96 -28M-6 -234L-92 -28" fill="none" stroke-width="1.5" stroke-linecap="round" style="stroke:color-mix(in oklab,#6a665c,#0b1826 calc(var(--dark)*90%))"></path><path d="M-6 -56H-84" fill="none" stroke-width="5" stroke-linecap="round" style="stroke:color-mix(in oklab,#c9a267,#0b1826 calc(var(--dark)*90%))"></path><path d="M-6 -72C-34 -74 -62 -70 -86 -60L-84 -52L-6 -52z" style="fill:color-mix(in oklab,#3f6f86,#0b1826 calc(var(--dark)*90%))" ></path><path d="M-40 -28L-28 -44H30L48 -28z" style="fill:color-mix(in oklab,#cfc6ad,#0b1826 calc(var(--dark)*90%))" ></path><rect x="-18" y="-39" width="14" height="8" style="fill:color-mix(in oklab,#2c3b42,#ffd27a calc(clamp(0,(var(--time) - 18.90)*3,1)*100%))"></rect><rect x="6" y="-39" width="14" height="8" style="fill:color-mix(in oklab,#2c3b42,#ffd27a calc(clamp(0,(var(--time) - 18.90)*3,1)*100%))"></rect><path d="M-98 -30C-92 -4 -78 10 -64 12H56C78 4 96 -14 106 -32C40 -24 -40 -24 -98 -30z" style="fill:color-mix(in oklab,#e9e2cd,#0b1826 calc(var(--dark)*90%))" ></path><path d="M-88 -8H88C78 2 68 8 56 12H-64C-74 10 -82 2 -88 -8z" style="fill:color-mix(in oklab,#30566a,#0b1826 calc(var(--dark)*90%))" ></path><circle cx="-6" cy="-238" r="34" fill="url(#halo)" style="opacity:clamp(0,(var(--time) - 18.4)*1.6,1)"></circle><circle cx="-6" cy="-238" r="4" style="fill:color-mix(in oklab,#d8d2bd,#fff0c4 calc(clamp(0,(var(--time) - 18.4)*2,1)*100%))"></circle></g><path class="lap" d="M-150 13Q-112 7 -75 13T0 13T75 13T150 13" fill="none" stroke-width="2" stroke-linecap="round" style="stroke:var(--sea-light);opacity:.45;animation-duration:6.6s"></path></g><g transform="translate(636 628) scale(1.12)" style="opacity:clamp(0,var(--boats) - 0,1)" data-doop-grip="--swell"><g transform="scale(1 -.62)" style="opacity:.26"><g class="bob" style="animation-duration:7.5s;animation-delay:0s"><path d="M14 -58V-226M14 -218L-88 -126M14 -218L150 -76M14 -150L96 -104" fill="none" stroke-width="4" stroke-linecap="round" style="stroke:color-mix(in oklab,#33302c,#0b1826 calc(var(--dark)*90%))"></path><path d="M14 -226L166 -84M14 -226L-146 -66" fill="none" stroke-width="1.5" stroke-linecap="round" style="stroke:color-mix(in oklab,#5b554b,#0b1826 calc(var(--dark)*90%))"></path><path d="M-104 -128H-22V-52H-104z" style="fill:color-mix(in oklab,#e6dcc4,#0b1826 calc(var(--dark)*90%))" ></path><path d="M-112 -138H-14V-126H-112z" style="fill:color-mix(in oklab,#3c6c6a,#0b1826 calc(var(--dark)*90%))" ></path><rect x="-94" y="-114" width="17" height="24" style="fill:color-mix(in oklab,#2c3b42,#ffd27a calc(clamp(0,(var(--time) - 18.50)*3,1)*100%))"></rect><rect x="-71" y="-114" width="17" height="24" style="fill:color-mix(in oklab,#2c3b42,#ffd27a calc(clamp(0,(var(--time) - 18.50)*3,1)*100%))"></rect><rect x="-48" y="-114" width="17" height="24" style="fill:color-mix(in oklab,#2c3b42,#ffd27a calc(clamp(0,(var(--time) - 18.50)*3,1)*100%))"></rect><path d="M44 -78H92V-52H44z" style="fill:color-mix(in oklab,#c98f3d,#0b1826 calc(var(--dark)*90%))" ></path><path d="M-156 -66C-154 -30 -142 6 -126 18H124C146 -8 164 -48 172 -92C126 -68 66 -58 4 -56C-60 -55 -110 -58 -156 -66z" style="fill:color-mix(in oklab,#a93f30,#0b1826 calc(var(--dark)*90%))" ></path><path d="M-156 -66C-110 -58 -60 -55 4 -56C66 -58 126 -68 172 -92L169 -79C124 -57 66 -47 4 -45C-60 -44 -110 -47 -155 -55z" style="fill:color-mix(in oklab,#efe6cf,#0b1826 calc(var(--dark)*90%))" ></path><path d="M-137 4H137C133 10 129 14 124 18H-126C-131 14 -134 10 -137 4z" style="fill:color-mix(in oklab,#2c2c30,#0b1826 calc(var(--dark)*90%))" ></path><circle cx="-92" cy="-26" r="9" style="fill:color-mix(in oklab,#d8873b,#0b1826 calc(var(--dark)*100%))"></circle><circle cx="-34" cy="-22" r="9" style="fill:color-mix(in oklab,#d8873b,#0b1826 calc(var(--dark)*100%))"></circle><circle cx="28" cy="-22" r="9" style="fill:color-mix(in oklab,#d8873b,#0b1826 calc(var(--dark)*100%))"></circle><circle cx="14" cy="-228" r="44" fill="url(#halo)" style="opacity:clamp(0,(var(--time) - 18.4)*1.6,1)"></circle><circle cx="14" cy="-228" r="4" style="fill:color-mix(in oklab,#d8d2bd,#fff0c4 calc(clamp(0,(var(--time) - 18.4)*2,1)*100%))"></circle></g></g><g class="bob" style="animation-duration:7.5s;animation-delay:0s"><path d="M14 -58V-226M14 -218L-88 -126M14 -218L150 -76M14 -150L96 -104" fill="none" stroke-width="4" stroke-linecap="round" style="stroke:color-mix(in oklab,#33302c,#0b1826 calc(var(--dark)*90%))"></path><path d="M14 -226L166 -84M14 -226L-146 -66" fill="none" stroke-width="1.5" stroke-linecap="round" style="stroke:color-mix(in oklab,#5b554b,#0b1826 calc(var(--dark)*90%))"></path><path d="M-104 -128H-22V-52H-104z" style="fill:color-mix(in oklab,#e6dcc4,#0b1826 calc(var(--dark)*90%))" ></path><path d="M-112 -138H-14V-126H-112z" style="fill:color-mix(in oklab,#3c6c6a,#0b1826 calc(var(--dark)*90%))" ></path><rect x="-94" y="-114" width="17" height="24" style="fill:color-mix(in oklab,#2c3b42,#ffd27a calc(clamp(0,(var(--time) - 18.50)*3,1)*100%))"></rect><rect x="-71" y="-114" width="17" height="24" style="fill:color-mix(in oklab,#2c3b42,#ffd27a calc(clamp(0,(var(--time) - 18.50)*3,1)*100%))"></rect><rect x="-48" y="-114" width="17" height="24" style="fill:color-mix(in oklab,#2c3b42,#ffd27a calc(clamp(0,(var(--time) - 18.50)*3,1)*100%))"></rect><path d="M44 -78H92V-52H44z" style="fill:color-mix(in oklab,#c98f3d,#0b1826 calc(var(--dark)*90%))" ></path><path d="M-156 -66C-154 -30 -142 6 -126 18H124C146 -8 164 -48 172 -92C126 -68 66 -58 4 -56C-60 -55 -110 -58 -156 -66z" style="fill:color-mix(in oklab,#a93f30,#0b1826 calc(var(--dark)*90%))" ></path><path d="M-156 -66C-110 -58 -60 -55 4 -56C66 -58 126 -68 172 -92L169 -79C124 -57 66 -47 4 -45C-60 -44 -110 -47 -155 -55z" style="fill:color-mix(in oklab,#efe6cf,#0b1826 calc(var(--dark)*90%))" ></path><path d="M-137 4H137C133 10 129 14 124 18H-126C-131 14 -134 10 -137 4z" style="fill:color-mix(in oklab,#2c2c30,#0b1826 calc(var(--dark)*90%))" ></path><circle cx="-92" cy="-26" r="9" style="fill:color-mix(in oklab,#d8873b,#0b1826 calc(var(--dark)*100%))"></circle><circle cx="-34" cy="-22" r="9" style="fill:color-mix(in oklab,#d8873b,#0b1826 calc(var(--dark)*100%))"></circle><circle cx="28" cy="-22" r="9" style="fill:color-mix(in oklab,#d8873b,#0b1826 calc(var(--dark)*100%))"></circle><circle cx="14" cy="-228" r="44" fill="url(#halo)" style="opacity:clamp(0,(var(--time) - 18.4)*1.6,1)"></circle><circle cx="14" cy="-228" r="4" style="fill:color-mix(in oklab,#d8d2bd,#fff0c4 calc(clamp(0,(var(--time) - 18.4)*2,1)*100%))"></circle></g><path class="lap" d="M-150 13Q-112 7 -75 13T0 13T75 13T150 13" fill="none" stroke-width="2" stroke-linecap="round" style="stroke:var(--sea-light);opacity:.45;animation-duration:7.5s"></path></g><g transform="translate(330 716) scale(1.02)" style="opacity:clamp(0,var(--boats) - 2,1)"><g transform="scale(1 -.62)" style="opacity:.26"><g class="bob" style="animation-duration:5.2s;animation-delay:-1s"><path d="M-40 -20L-108 6M34 -20L104 8" fill="none" stroke-width="4" stroke-linecap="round" style="stroke:color-mix(in oklab,#b98b52,#0b1826 calc(var(--dark)*90%))"></path><path d="M-84 -30C-78 -4 -62 10 -48 12H46C66 6 80 -12 88 -34C40 -22 -40 -22 -84 -30z" style="fill:color-mix(in oklab,#3f7f78,#0b1826 calc(var(--dark)*90%))" ></path><path d="M-84 -30C-40 -22 40 -22 88 -34L85 -26C40 -14 -40 -14 -81 -22z" style="fill:color-mix(in oklab,#e4d9bd,#0b1826 calc(var(--dark)*90%))" ></path><path d="M-34 -23V-30H-10M22 -23V-30H44" fill="none" stroke-width="4" stroke-linecap="round" style="stroke:color-mix(in oklab,#8a6238,#0b1826 calc(var(--dark)*90%))"></path></g></g><g class="bob" style="animation-duration:5.2s;animation-delay:-1s"><path d="M-40 -20L-108 6M34 -20L104 8" fill="none" stroke-width="4" stroke-linecap="round" style="stroke:color-mix(in oklab,#b98b52,#0b1826 calc(var(--dark)*90%))"></path><path d="M-84 -30C-78 -4 -62 10 -48 12H46C66 6 80 -12 88 -34C40 -22 -40 -22 -84 -30z" style="fill:color-mix(in oklab,#3f7f78,#0b1826 calc(var(--dark)*90%))" ></path><path d="M-84 -30C-40 -22 40 -22 88 -34L85 -26C40 -14 -40 -14 -81 -22z" style="fill:color-mix(in oklab,#e4d9bd,#0b1826 calc(var(--dark)*90%))" ></path><path d="M-34 -23V-30H-10M22 -23V-30H44" fill="none" stroke-width="4" stroke-linecap="round" style="stroke:color-mix(in oklab,#8a6238,#0b1826 calc(var(--dark)*90%))"></path></g><path class="lap" d="M-150 13Q-112 7 -75 13T0 13T75 13T150 13" fill="none" stroke-width="2" stroke-linecap="round" style="stroke:var(--sea-light);opacity:.45;animation-duration:5.2s"></path></g><g transform="translate(1010 738) scale(1.12)" style="opacity:clamp(0,var(--boats) - 4,1)"><g transform="scale(1 -.62)" style="opacity:.26"><g class="bob" style="animation-duration:5.7s;animation-delay:-2.6s"><path d="M-104 -34C-100 -4 -90 10 -78 12H60C84 4 98 -14 108 -40C40 -26 -50 -28 -104 -34z" style="fill:color-mix(in oklab,#d2a044,#0b1826 calc(var(--dark)*90%))" ></path><path d="M-104 -34C-50 -28 40 -26 108 -40L104 -30C40 -17 -50 -19 -102 -24z" style="fill:color-mix(in oklab,#f0e6cb,#0b1826 calc(var(--dark)*90%))" ></path><path d="M-122 -52H-102V-26H-112V8H-118V-26H-122z" style="fill:color-mix(in oklab,#3a4246,#0b1826 calc(var(--dark)*90%))" ></path><path d="M-30 -56H12V-28H-30z" style="fill:color-mix(in oklab,#7a8f8b,#0b1826 calc(var(--dark)*90%))" ></path></g></g><g class="bob" style="animation-duration:5.7s;animation-delay:-2.6s"><path d="M-104 -34C-100 -4 -90 10 -78 12H60C84 4 98 -14 108 -40C40 -26 -50 -28 -104 -34z" style="fill:color-mix(in oklab,#d2a044,#0b1826 calc(var(--dark)*90%))" ></path><path d="M-104 -34C-50 -28 40 -26 108 -40L104 -30C40 -17 -50 -19 -102 -24z" style="fill:color-mix(in oklab,#f0e6cb,#0b1826 calc(var(--dark)*90%))" ></path><path d="M-122 -52H-102V-26H-112V8H-118V-26H-122z" style="fill:color-mix(in oklab,#3a4246,#0b1826 calc(var(--dark)*90%))" ></path><path d="M-30 -56H12V-28H-30z" style="fill:color-mix(in oklab,#7a8f8b,#0b1826 calc(var(--dark)*90%))" ></path></g><path class="lap" d="M-150 13Q-112 7 -75 13T0 13T75 13T150 13" fill="none" stroke-width="2" stroke-linecap="round" style="stroke:var(--sea-light);opacity:.45;animation-duration:5.7s"></path></g>
<g filter="url(#soft)" style="fill:color-mix(in oklab,#f3ead6,var(--sky-a) calc(var(--dark)*70%));opacity:calc(var(--mist)*.0078)"><g class="drift"><ellipse cx="260" cy="438" rx="420" ry="26"></ellipse><ellipse cx="900" cy="424" rx="460" ry="34"></ellipse><ellipse cx="620" cy="500" rx="520" ry="20"></ellipse></g><g class="drift" style="animation-duration:19s;animation-direction:alternate-reverse"><ellipse cx="160" cy="560" rx="360" ry="22"></ellipse><ellipse cx="1010" cy="600" rx="380" ry="24"></ellipse><ellipse cx="560" cy="380" rx="520" ry="22"></ellipse></g></g>
</svg>
<script>
const root=document.documentElement,num=n=>Number(getComputedStyle(root).getPropertyValue(n));
// time, dark, sky top, middle, horizon, near water, deep water, light on the water, sun
const LIGHT=[[17.5,.04,'#74aab4','#cddcc2','#f8e3a6','#b4cdb8','#3d7480','#fff3c9','#fff6d4'],[18.4,.2,'#4f8594','#e3bf95','#fbd488','#dbb283','#2f6170','#ffe7a8','#ffeeb8'],[19.1,.36,'#355f76','#cf8f74','#f6ad68','#c98a69','#214857','#ffcf8c','#ffc873'],[20,.6,'#1b3a50','#5c6a78','#cf8468','#77707a','#122e3e','#eba981','#f08a5a'],[21.5,.8,'#0b1928','#16303f','#2f5661','#274653','#081622','#8fb0b0','#d06a4a']];
const names=['--dark','--sky-a','--sky-b','--sky-c','--sea-a','--sea-b','--sea-light','--sun'];
const rgb=h=>[1,3,5].map(i=>parseInt(h.slice(i,i+2),16));
function light(t){
  let i=0;while(i<LIGHT.length-2&&t>LIGHT[i+1][0])i++;
  const a=LIGHT[i],b=LIGHT[i+1],f=Math.min(1,Math.max(0,(t-a[0])/(b[0]-a[0])));
  names.forEach((n,k)=>{const x=a[k+1],y=b[k+1];
    root.style.setProperty(n,k?'rgb('+rgb(x).map((v,j)=>Math.round(v+(rgb(y)[j]-v)*f)).join(' ')+')':String(x+(y-x)*f))});
}
function sea(swell,t){
  let s=11;const r=()=>(s=(s*16807)%2147483647)/2147483647;
  const wave=(x,y,w,h)=>'M'+x.toFixed(0)+' '+y.toFixed(0)+'q'+w/4+' '+(-h).toFixed(1)+' '+w/2+' 0t'+w/2+' 0';
  let out='';
  for(let i=0;i<120;i++){const p=(i/120)**1.5,y=440+p*352,w=Math.round(26+p*110*r()+p*40),h=(1+p*11)*swell/64,x=r()*1260-60;
    out+='<path class="drift" style="animation-duration:'+(6+r()*7).toFixed(1)+'s;animation-delay:-'+(r()*9).toFixed(1)+'s;stroke:'+(i%3?'var(--sea-light)':'var(--sea-b)')+'" opacity="'+(i%3?.2+.16*(1-p):.38).toFixed(2)+'" stroke-width="'+(1.2+p*2.4).toFixed(1)+'" d="'+wave(x,y,w,h)+'"></path>'}
  document.getElementById('waves').innerHTML=out;
  const glow=Math.max(.08,1-Math.max(0,t-18.9)*.75);out='';
  for(let i=0;i<34;i++){const p=i/34,y=436+p*250,w=Math.round((30+p*90)*(.5+r()*.7)),x=742+(r()-.5)*(30+p*110)-w/2;
    out+='<path class="drift" style="animation-duration:'+(3+r()*4).toFixed(1)+'s;stroke:var(--sun)" fill="none" stroke-linecap="round" opacity="'+(glow*(.85-.6*p)).toFixed(2)+'" stroke-width="'+(2.5+p*3).toFixed(1)+'" d="'+wave(x,y,w,(1+p*6)*swell/60)+'"></path>'}
  document.getElementById('glitter').innerHTML=out;
}
let T=num('--time'),W=num('--swell');light(T);sea(W,T);
document.addEventListener('doop:tune',e=>{const v=Number(e.detail.value);
  if(e.detail.name==='--time'){T=v;light(T);sea(W,T)}else if(e.detail.name==='--swell'){W=v;sea(W,T)}});
</script></body></html>
FRAME

cat > .playwright-mcp/DIA-158/frames/last-night-phone-390x844.html <<'FRAME'
<!doctype html><html lang="en"><head><link rel="stylesheet" data-doop-webfonts href="https://fonts.googleapis.com/css2?family=Work+Sans:ital,wght@0,100..900;1,100..900&amp;display=swap"><style data-doop-tokens>:root{--color-night:#121a16;--color-wool:#1e2a23;--color-linen:#ede6d3;--color-linen-soft:#a9b3a4;--color-lamp:#f2b65a;--font-display:'Young Serif', Georgia, serif;--font-body:'Work Sans', sans-serif}</style><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Last night</title>
<style data-doop-slider="Lamp" data-min="0" data-max="100" data-step="1" data-unit="%" data-left="62" data-by="Proof">:root{--lamp:62}</style>
<style data-doop-slider="Hours slept" data-min="4.5" data-max="9.5" data-step="0.25" data-unit=" h" data-left="7.5" data-by="Proof">:root{--hours:7.5}</style>
<style data-doop-slider="Stirs" data-min="0" data-max="7" data-step="1" data-left="2" data-by="Proof">:root{--stirs:2}</style>
<style data-doop-slider="Quilt" data-kind="colour" data-options="#b9503f,#cfa24a,#6f8f5a,#55809c" data-left="#b9503f" data-by="Proof">:root{--quilt:#b9503f}</style>
<link rel="preconnect" href="https://fonts.googleapis.com"><link href="https://fonts.googleapis.com/css2?family=Young+Serif&display=swap" rel="stylesheet">
<style>*{margin:0;box-sizing:border-box}body{width:100%;max-width:390px;height:844px;margin:0 auto;position:relative;overflow:hidden;background:var(--color-night);color:var(--color-linen);font-family:var(--font-body);-webkit-font-smoothing:antialiased;font-variant-numeric:tabular-nums}</style><style data-doop-component-css="c5om13zwek">
:where([data-doop-instance="c5om13zwek"]) .nf, .nf:where([data-doop-instance="c5om13zwek"]) {min-width:0}
</style>
<style data-doop-component-css="c0ftcdy6s8">
:where([data-doop-instance="c0ftcdy6s8"]) .wn, .wn:where([data-doop-instance="c0ftcdy6s8"]) {display:flex;flex-direction:column;justify-content:flex-end;height:92px;text-align:center;font:400 14px/1 var(--font-body);color:var(--color-linen-soft)}
:where([data-doop-instance="c0ftcdy6s8"]) .wn-b, .wn-b:where([data-doop-instance="c0ftcdy6s8"]) {background:#40544a;border-radius:7px;margin-bottom:9px}
:where([data-doop-instance="c0ftcdy6s8"]) .wn[data-tone="last"], .wn[data-tone="last"]:where([data-doop-instance="c0ftcdy6s8"]) {color:var(--color-linen);font-weight:600}
:where([data-doop-instance="c0ftcdy6s8"]) .wn[data-tone="last"] .wn-b, .wn[data-tone="last"]:where([data-doop-instance="c0ftcdy6s8"]) .wn-b {background:var(--color-lamp)}
</style>
<style data-doop-component-css="cujrl28mdr">
:where([data-doop-instance="cujrl28mdr"]) .rm, .rm:where([data-doop-instance="cujrl28mdr"]) {min-height:48px;padding:0 18px;border:0;border-radius:14px;background:var(--color-lamp);color:var(--color-night);font:600 16px/1 var(--font-body);white-space:nowrap;cursor:pointer}
:where([data-doop-instance="cujrl28mdr"]) .rm:hover, .rm:where([data-doop-instance="cujrl28mdr"]):hover {background:#ffcf80}
:where([data-doop-instance="cujrl28mdr"]) .rm:focus-visible, .rm:where([data-doop-instance="cujrl28mdr"]):focus-visible {outline:3px solid var(--color-linen);outline-offset:2px}
</style>
</head><body>
<svg viewBox="0 0 390 844" preserveAspectRatio="xMinYMin slice" style="position:absolute;left:0;top:0;width:100%;height:844px" role="img" aria-label="A person asleep under a quilt. The folds of the quilt follow the night: high when nearly awake, low in deep sleep.">
<defs><radialGradient id="glow"><stop offset="0" stop-color="var(--color-lamp)" stop-opacity=".95"></stop><stop offset=".28" stop-color="#d98f3c" stop-opacity=".5"></stop><stop offset="1" stop-color="#7c4a1e" stop-opacity="0"></stop></radialGradient><clipPath id="room"><rect width="390" height="476"></rect></clipPath></defs>
<g clip-path="url(#room)"><circle cx="54" cy="252" r="330" fill="url(#glow)" style="opacity:calc(.06 + var(--lamp)*.0066)"></circle></g>
<path d="M54 0V206" stroke="#0a0f0c" stroke-width="2.5"></path>
<g data-doop-grip="--lamp"><path d="M38 206H70L88 246H20z" fill="#2f4338"></path><ellipse cx="54" cy="246" rx="34" ry="6" style="fill:color-mix(in oklab,#5d5237,#ffe3a6 calc(var(--lamp)*1%))"></ellipse></g>
<path d="M0 322C0 312 8 306 16 306V476H0z" fill="#3b2a1e"></path>
<path d="M14 404C10 372 30 362 62 364C94 362 112 374 108 404C106 418 16 418 14 404z" fill="#d9d2be"></path>
<g><path d="M44 382C38 352 58 336 80 342C102 346 108 366 102 384C96 402 52 404 44 382z" fill="#c98d68"></path><path d="M42 390C28 352 50 326 82 334C96 338 100 348 92 352C74 350 66 360 66 376C60 374 56 380 60 388C56 394 48 396 42 390z" fill="#2a1a14"></path><path d="M84 370Q89 374 95 371" fill="none" stroke="#2a1a14" stroke-width="2" stroke-linecap="round"></path></g>
<rect x="8" y="406" width="382" height="70" fill="#d9d2be"></rect>
<g id="quilt" data-doop-grip="--hours"></g>
<rect y="476" width="390" height="10" fill="#3b2a1e"></rect>
<g id="ticks" fill="var(--color-linen-soft)" font-family="Work Sans, sans-serif" font-size="14" text-anchor="middle"></g></svg>
<div style="position:absolute;left:24px;right:24px;top:16px;display:flex;justify-content:flex-end;font-size:15px;font-weight:600;line-height:20px">21:40</div>
<header style="position:absolute;left:112px;right:20px;top:64px"><p style="font-size:15px;line-height:1.3">Saturday night</p><h1 id="title" style="font:400 38px/1.06 var(--font-display);letter-spacing:-.01em;margin:8px 0 10px">You slept well</h1><p id="line" style="font-size:17px;line-height:1.4">7 h 30 min, stirred twice.</p></header><p style="position:absolute;left:112px;top:262px;font-size:14px;line-height:1.4;color:var(--color-linen-soft)">A high fold is nearly awake.<br>A low fold is deep asleep.</p>
<section style="position:absolute;left:24px;right:24px;top:530px;display:grid;grid-template-columns:1fr 1fr 1.15fr;gap:12px"><div><div class="nf" data-doop-part="fsoi" data-doop-instance="c5om13zwek" data-doop-rev="1" data-doop-id="84bycq"><p style="font:400 24px/1.1 var(--font-display);color:var(--color-linen);margin:0;white-space:nowrap" data-doop-part="wiqp">23:12</p><p style="font:400 14px/1.3 var(--font-body);color:var(--color-linen-soft);margin:5px 0 0" data-doop-part="qwwk">Fell asleep</p></div></div><div id="woke"><div class="nf" data-doop-part="fsoi" data-doop-instance="c5om13zwek" data-doop-rev="1" data-doop-id="cd8yki" data-doop-props="{&quot;label&quot;:&quot;Woke up&quot;,&quot;value&quot;:&quot;06:54&quot;}"><p style="font:400 24px/1.1 var(--font-display);color:var(--color-linen);margin:0;white-space:nowrap" data-doop-part="wiqp">06:54</p><p style="font:400 14px/1.3 var(--font-body);color:var(--color-linen-soft);margin:5px 0 0" data-doop-part="qwwk">Woke up</p></div></div><div id="deep"><div class="nf" data-doop-part="fsoi" data-doop-instance="c5om13zwek" data-doop-rev="1" data-doop-id="ibwuy2" data-doop-props="{&quot;label&quot;:&quot;Deep sleep&quot;,&quot;value&quot;:&quot;1 h 39&quot;}"><p style="font:400 24px/1.1 var(--font-display);color:var(--color-linen);margin:0;white-space:nowrap" data-doop-part="wiqp">1 h 39</p><p style="font:400 14px/1.3 var(--font-body);color:var(--color-linen-soft);margin:5px 0 0" data-doop-part="qwwk">Deep sleep</p></div></div></section>
<section style="position:absolute;left:24px;right:24px;top:612px"><h2 style="font:600 15px/1.3 var(--font-body);margin-bottom:4px">The last seven nights</h2><div style="display:grid;grid-template-columns:repeat(7,1fr);gap:8px"><div class="wn" data-doop-part="jkcn" data-doop-instance="c0ftcdy6s8" data-doop-rev="1" data-doop-id="hzajx8" data-tone="past" data-doop-props="{&quot;day&quot;:&quot;Sun&quot;,&quot;height&quot;:&quot;63px&quot;}"><div class="wn-b" style="--h: 63px; height: var(--h)" data-doop-part="bzto"></div><span data-doop-part="zghj">Sun</span></div><div class="wn" data-doop-part="jkcn" data-doop-instance="c0ftcdy6s8" data-doop-rev="1" data-doop-id="s01pju" data-tone="past" data-doop-props="{&quot;height&quot;:&quot;51px&quot;}"><div class="wn-b" style="--h: 51px; height: var(--h)" data-doop-part="bzto"></div><span data-doop-part="zghj">Mon</span></div><div class="wn" data-doop-part="jkcn" data-doop-instance="c0ftcdy6s8" data-doop-rev="1" data-doop-id="n5qyqo" data-tone="past" data-doop-props="{&quot;day&quot;:&quot;Tue&quot;,&quot;height&quot;:&quot;55px&quot;}"><div class="wn-b" style="--h: 55px; height: var(--h)" data-doop-part="bzto"></div><span data-doop-part="zghj">Tue</span></div><div class="wn" data-doop-part="jkcn" data-doop-instance="c0ftcdy6s8" data-doop-rev="1" data-doop-id="djikq6" data-tone="past" data-doop-props="{&quot;day&quot;:&quot;Wed&quot;,&quot;height&quot;:&quot;45px&quot;}"><div class="wn-b" style="--h: 45px; height: var(--h)" data-doop-part="bzto"></div><span data-doop-part="zghj">Wed</span></div><div class="wn" data-doop-part="jkcn" data-doop-instance="c0ftcdy6s8" data-doop-rev="1" data-doop-id="7e3cvz" data-tone="past" data-doop-props="{&quot;day&quot;:&quot;Thu&quot;,&quot;height&quot;:&quot;57px&quot;}"><div class="wn-b" style="--h: 57px; height: var(--h)" data-doop-part="bzto"></div><span data-doop-part="zghj">Thu</span></div><div class="wn" data-doop-part="jkcn" data-doop-instance="c0ftcdy6s8" data-doop-rev="1" data-doop-id="t17tpf" data-tone="past" data-doop-props="{&quot;day&quot;:&quot;Fri&quot;,&quot;height&quot;:&quot;50px&quot;}"><div class="wn-b" style="--h: 50px; height: var(--h)" data-doop-part="bzto"></div><span data-doop-part="zghj">Fri</span></div><div class="wn" data-doop-part="jkcn" data-doop-instance="c0ftcdy6s8" data-doop-rev="1" data-doop-id="c5sil5" data-tone="last" data-doop-props="{&quot;day&quot;:&quot;Sat&quot;,&quot;height&quot;:&quot;calc(var(--hours)*8px)&quot;,&quot;tone&quot;:&quot;last&quot;}"><div class="wn-b" style="--h: calc(var(--hours)*8px); height: var(--h)" data-doop-part="bzto"></div><span data-doop-part="zghj">Sat</span></div></div></section>
<section style="position:absolute;left:16px;right:16px;top:744px;height:76px;padding:0 12px 0 18px;border-radius:20px;background:var(--color-wool);display:flex;align-items:center;justify-content:space-between;gap:12px"><p id="tonight" style="font-size:16px;line-height:1.35">Lights out at 23:00, for a night like it.</p><button class="rm" type="button" data-doop-part="hong" data-doop-instance="cujrl28mdr" data-doop-rev="1" data-doop-id="ezchub"><span data-doop-part="wsak">Remind me</span></button></section>
<script>
const W0=112,W1=390,BASE=476,AT=[.31,.68,.5,.84,.18,.59,.41];
const num=n=>Number(getComputedStyle(document.documentElement).getPropertyValue(n));
const soft=(a,b)=>(a**5+b**5)**.2;
const clock=m=>{m=Math.round(m)%1440;return String(Math.floor(m/60)).padStart(2,'0')+':'+String(m%60).padStart(2,'0')};
const long=m=>Math.floor(m/60)+' h '+String(Math.round(m%60)).padStart(2,'0');
function draw(hours,stirs){
  const total=hours*60+stirs*6,start=23*60+12,edge=[];
  for(let i=0;i<=120;i++){const p=i/120,t=p*hours;
    let up=1-(.5-.5*Math.cos(2*Math.PI*t/1.55))*(1-.5*p);
    up=.08+.6*up;up=soft(up,.7*Math.exp(-((p*(W1-W0)/40)**2)));
    for(let k=0;k<stirs;k++)up=soft(up,Math.exp(-(((p-AT[k])*hours/.4)**2)));
    edge.push([W0+p*(W1-W0),up])}
  const line=(low,high)=>edge.map(([x,u])=>x.toFixed(1)+' '+(low-u*(low-high)).toFixed(1)).join('L');
  const bands=[[404,318,0],[420,346,18],[434,374,0],[447,402,34],[459,428,0],[469,452,18]];
  document.getElementById('quilt').innerHTML=bands.map(([l,h,mix],i)=>'<path d="M'+line(l,h)+'L390 476L'+W0+' 476z" style="fill:'+(i%2?'color-mix(in oklab,var(--quilt),#efe4cc '+(mix+26)+'%)':'color-mix(in oklab,var(--quilt),#121a16 '+i*7+'%)')+'"></path>').join('')+'<path d="M'+(W0-12)+' 476V350C'+(W0-12)+' 322 '+(W0+14)+' 322 '+(W0+14)+' 350V476z" fill="var(--color-linen)"></path>';
  let marks='';const step=hours>8?120:hours>5.5?120:60;
  for(let m=24*60;m<start+total-15;m+=step){const x=W0+(m-start)/total*(W1-W0);if(x<368)marks+='<text x="'+x.toFixed(1)+'" y="506">'+clock(m)+'</text>'}
  document.getElementById('ticks').innerHTML=marks;
  const say=(id,text)=>{document.getElementById(id).textContent=text};
  say('title',stirs>4?'A restless night':hours<6?'A short night':hours<7?'Not a bad night':hours>=9?'You slept long':'You slept well');
  say('line',long(hours*60)+' min, '+['never stirred','stirred once','stirred twice'][stirs>2?9:stirs]+'.');
  if(stirs>2)say('line',long(hours*60)+' min, stirred '+stirs+' times.');
  say('tonight',hours<7?'Lights out at 22:15, to catch up a little.':'Lights out at 23:00, for a night like it.');
  document.querySelector('#woke p').textContent=clock(start+total);
  document.querySelector('#deep p').textContent=long(hours*60*.22);
}
let H=num('--hours'),S=num('--stirs');draw(H,S);
document.addEventListener('doop:tune',e=>{if(e.detail.name==='--hours')H=Number(e.detail.value);else if(e.detail.name==='--stirs')S=Number(e.detail.value);else return;draw(H,S)});
</script></body></html>
FRAME

cat > .playwright-mcp/DIA-158/read.mts <<'READ'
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
READ
node_modules/.bin/tsx .playwright-mcp/DIA-158/read.mts
FIN_DU_MORCEAU
echo "######## 5. Read the three frames of the agent, and make their pictures again"
demarrer
( time timeout 1200 bash trial/2-read-the-three-frames-of-the-agent-and-m.sh ) 2>&1 | tee trial-out/2-read-the-three-frames-of-the-agent-and-m.log; echo "code ${PIPESTATUS[0]}" | tee -a trial-out/2-read-the-three-frames-of-the-agent-and-m.log
arreter
cat > trial/3-do-the-same-with-an-agent-of-your-own.sh <<'FIN_DU_MORCEAU'
mkdir -p /tmp/dia-158
cp .playwright-mcp/DIA-158/read.mts /tmp/dia-158/
cat > /tmp/dia-158/tools.mts <<'TOOLS'
/* Calls one tool of the local Diazo over MCP and prints the answer. Demo data only.
     tools.mts                       the names of the tools, and what the server says of itself
     tools.mts <tool> --help         what a tool takes
     tools.mts <tool> '<json>'       calls it; "@/path/args.json" reads the arguments from a file
   A picture in the answer is saved in /tmp/dia-158/seen/ and its path is printed. */
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'

const API = `http://localhost:${process.env.DEMO_API_PORT ?? 4558}`
const WEB = `http://localhost:${process.env.DEMO_WEB_PORT ?? 4458}`
const KEY_FILE = `/tmp/dia-158/demo-key-${process.env.DEMO_API_PORT ?? 4558}`

async function newKey(): Promise<string> {
  const headers = { 'Content-Type': 'application/json', Origin: WEB }
  const signIn = await fetch(`${API}/api/auth/sign-in/email`, {
    method: 'POST',
    headers,
    body: JSON.stringify({ email: 'maya@fieldnote.example', password: 'fieldnote-demo-only' }),
  })
  if (!signIn.ok) throw new Error(`cannot sign in: ${signIn.status}`)
  const cookie = signIn.headers.getSetCookie().map((c) => c.split(';')[0]).join('; ')
  const made = await fetch(`${API}/api/agent-keys`, {
    method: 'POST',
    headers: { ...headers, Cookie: cookie },
    body: JSON.stringify({ name: 'proof' }),
  })
  const text = await made.text()
  const secret = /dpk_[\w-]+/g.exec(text.replace(/"start":"[^"]*"/, ''))?.[0]
  if (!secret) throw new Error(`no key: ${made.status}`)
  writeFileSync(KEY_FILE, secret, { mode: 0o600 })
  return secret
}

function savedKey(): string | undefined {
  try {
    return readFileSync(KEY_FILE, 'utf8')
  } catch {
    return undefined
  }
}

export interface Block { type: string; text?: string; data?: string; mimeType?: string }

export async function rpc(method: string, params: unknown): Promise<any> {
  let key = savedKey() ?? (await newKey())
  for (let tries = 0; ; tries++) {
    const res = await fetch(`${API}/mcp`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'application/json, text/event-stream',
        Authorization: `Bearer ${key}`,
      },
      body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }),
    })
    if (res.status === 401 && tries === 0) {
      key = await newKey()
      continue
    }
    const text = await res.text()
    const json = text.trimStart().startsWith('{') ? text : (text.split('\n').filter((l) => l.startsWith('data:')).at(-1)?.slice(5) ?? '')
    const said = JSON.parse(json)
    if (said.error) throw new Error(JSON.stringify(said.error))
    return said.result
  }
}

export async function call(name: string, args: Record<string, unknown>): Promise<{ content: Block[]; isError?: boolean }> {
  return rpc('tools/call', { name, arguments: args })
}

if (process.argv[1]?.endsWith('tools.mts')) {
  const [name, given] = process.argv.slice(2)
  if (!name) {
    const about = await rpc('initialize', { protocolVersion: '2025-03-26', capabilities: {}, clientInfo: { name: 'proof', version: '1' } })
    console.log(about.instructions, '\n')
    for (const tool of (await rpc('tools/list', {})).tools) console.log(tool.name)
  } else if (given === '--help') {
    const tool = (await rpc('tools/list', {})).tools.find((t: { name: string }) => t.name === name)
    console.log(tool ? JSON.stringify({ description: tool.description, input: tool.inputSchema }, null, 1) : 'no such tool')
  } else {
    const raw = given?.startsWith('@') ? readFileSync(given.slice(1), 'utf8') : (given ?? '{}')
    const said = await call(name, JSON.parse(raw))
    if (said.isError) console.log('REFUSED')
    for (const [i, block] of said.content.entries()) {
      if (block.text !== undefined) console.log(block.text)
      else if (block.data) {
        mkdirSync('/tmp/dia-158/seen', { recursive: true })
        const file = `/tmp/dia-158/seen/${Date.now()}-${i}.${block.mimeType?.split('/')[1] ?? 'png'}`
        writeFileSync(file, Buffer.from(block.data, 'base64'))
        console.log(`[picture: ${file}]`)
      }
    }
    process.exitCode = said.isError ? 1 : 0
  }
}
TOOLS
node_modules/.bin/tsx /tmp/dia-158/tools.mts get_guide '{"topic":"diazo-instructions"}'
FIN_DU_MORCEAU
echo "######## 6. Do the same with an agent of your own"
demarrer
( time timeout 1200 bash trial/3-do-the-same-with-an-agent-of-your-own.sh ) 2>&1 | tee trial-out/3-do-the-same-with-an-agent-of-your-own.log; echo "code ${PIPESTATUS[0]}" | tee -a trial-out/3-do-the-same-with-an-agent-of-your-own.log
arreter
mkdir -p trial-out/pictures
find .playwright-mcp /tmp -name '*.png' -path '*ictures*' -newer trial/recipe.sh -exec cp {} trial-out/pictures/ ';' 2>/dev/null
find .playwright-mcp -maxdepth 2 -name '*.png' -newer trial/recipe.sh -exec cp {} trial-out/pictures/ ';' 2>/dev/null
ls trial-out/pictures; grep -c "" /dev/null; true
