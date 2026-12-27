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
