/* Throwaway. Stands between the desktop app and the demo: it signs in for the app, opens the automation of the
   step, and adds one script to the page (page.js) that says what is on the screen. Nothing else is changed. */
import http from 'node:http'
import net from 'node:net'
import { readFileSync } from 'node:fs'
const WEB_PORT = Number(process.env.DEMO_WEB_PORT || 4310)
const PORT = Number(process.env.PROXY_PORT || 4390)
const HOST = `localhost:${WEB_PORT}`
const WEB = `http://${HOST}`
const json = { 'content-type': 'application/json', origin: WEB }
const signIn = await fetch(`${WEB}/api/auth/sign-in/email`, {
  method: 'POST',
  headers: json,
  body: JSON.stringify({ email: 'maya@fieldnote.example', password: 'fieldnote-demo-only' }),
})
if (!signIn.ok) throw new Error(`sign in: ${signIn.status} ${await signIn.text()}`)
const cookie = signIn.headers.getSetCookie().map((c) => c.split(';')[0]).join('; ')
const api = async (method, path, body) => {
  const res = await fetch(`${WEB}/api${path}`, { method, headers: { ...json, cookie }, body: body && JSON.stringify(body), signal: AbortSignal.timeout(10_000) })
  if (!res.ok) throw new Error(`${method} ${path}: ${res.status} ${await res.text()}`)
  return res.json()
}
const canvasId = (await api('POST', '/canvases', { name: 'Automations to try' })).id

/** The automation that the app opens. */
let target = ''
/** What the page last said, and the most questions it ever showed at once since the last start or `forget`. */
let state = null
let most = 0
let command = null
const script = readFileSync(new URL('./page.js', import.meta.url))
const bodyOf = async (req) => { const parts = []; for await (const part of req) parts.push(part); return Buffer.concat(parts).toString() }

async function trial(req, url, say) {
  const sent = req.method === 'POST' ? JSON.parse((await bodyOf(req)) || 'null') : null
  switch (url.pathname.slice('/__trial/'.length)) {
    case 'page.js': return say(script, 'text/javascript')
    case 'state':
      /* a page that is closing may still speak: only the one that is open counts */
      if (sent && sent.path === `/automations/${target}`) { state = { ...sent, at: Date.now() }; most = Math.max(most, sent.questions) }
      return say(JSON.stringify({ page: state, most }))
    case 'next': { const next = command; command = null; return say(JSON.stringify(next)) }
    case 'do': command = sent; return say('{}')
    case 'forget': most = 0; return say('{}')
    /* the app opens this automation at its next start: a new one, or one that is there */
    case 'open': {
      const schedule = { kind: 'daily', hour: 9, minute: 0, tz: 'UTC' }
      const steps = [{ id: 's1', type: 'agent', title: 'Review', prompt: 'Look', roles: ['doop'], canvasId }]
      target = sent.id ?? (await api('POST', '/automations', { name: sent.name, schedule, steps })).id
      state = command = null
      most = 0
      return say(JSON.stringify({ id: target }))
    }
    case 'kept': return say(JSON.stringify((await api('GET', `/automations/${target}`)).steps[0].prompt))
    default: return say('null')
  }
}

const server = http.createServer((req, res) => {
  const url = new URL(req.url, WEB)
  if (url.pathname.startsWith('/__trial/')) {
    const say = (body, type = 'application/json') => res.writeHead(200, { 'content-type': type, 'cache-control': 'no-store' }).end(body)
    trial(req, url, say).catch((error) => res.writeHead(500).end(String(error)))
    return
  }
  if (req.method === 'GET' && (url.pathname === '/' || url.pathname === '/auth')) return void res.writeHead(302, { location: `/automations/${target}`, 'cache-control': 'no-store' }).end()
  const headers = { ...req.headers, host: HOST, cookie, 'accept-encoding': 'identity' }
  if (headers.origin) headers.origin = WEB
  if (headers.referer) headers.referer = headers.referer.replace(/^http:\/\/localhost:\d+/, WEB)
  const up = http.request({ host: 'localhost', port: WEB_PORT, method: req.method, path: req.url, headers }, (answer) => {
    const isPage = req.method === 'GET' && String(answer.headers['content-type']).startsWith('text/html') && url.pathname.startsWith('/automations/')
    if (!isPage) { res.writeHead(answer.statusCode, answer.headers); return void answer.pipe(res) }
    const parts = []
    answer.on('data', (part) => parts.push(part)).on('end', () => {
      const html = Buffer.concat(parts).toString().replace(/<head>/i, '<head><script src="/__trial/page.js"></script>')
      const { 'content-length': _, 'content-security-policy': __, ...rest } = answer.headers
      res.writeHead(answer.statusCode, rest).end(html)
    })
  })
  up.on('error', (error) => { if (!res.headersSent) res.writeHead(502); res.end(String(error)) })
  req.pipe(up)
})
server.on('upgrade', (req, socket, head) => {
  const up = net.connect({ port: WEB_PORT, host: 'localhost' }, () => {
    const headers = { ...req.headers, host: HOST, origin: WEB, cookie }
    up.write(`GET ${req.url} HTTP/1.1\r\n${Object.entries(headers).map(([k, v]) => `${k}: ${v}`).join('\r\n')}\r\n\r\n`)
    if (head.length) up.write(head)
    socket.pipe(up).pipe(socket)
  })
  up.on('error', () => socket.destroy())
  socket.on('error', () => up.destroy())
})
server.listen(PORT, 'localhost', () => console.log(`proxy ready on ${PORT}`))
