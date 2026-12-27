/* Throwaway. Stands between the desktop app and the demo: it signs in for the app, opens the first canvas,
   and adds one script to the page (page.js) that says what is on the screen. Nothing else is changed. */
import http from 'node:http'
import net from 'node:net'
import { readFileSync } from 'node:fs'
const WEB = 'http://localhost:4310'
const HOST = 'localhost:4310'
const PORT = 4390
const json = { 'content-type': 'application/json', origin: WEB }
const cookieOf = (res) => res.headers.getSetCookie().map((c) => c.split(';')[0]).join('; ')
const auth = async (path, body) => {
  const res = await fetch(`${WEB}/api/auth/${path}`, { method: 'POST', headers: json, body: JSON.stringify(body) })
  if (!res.ok) throw new Error(`${path}: ${res.status} ${await res.text()}`)
  return cookieOf(res)
}
const cookies = { editor: await auth('sign-in/email', { email: 'maya@fieldnote.example', password: 'fieldnote-demo-only' }) }
const canvases = await (await fetch(`${WEB}/api/canvases`, { headers: { cookie: cookies.editor } })).json()
const canvas = canvases.find((c) => c.name.startsWith('Fieldnote — Web')).id
await fetch(`${WEB}/api/canvases/${canvas}`, { method: 'PATCH', headers: { ...json, cookie: cookies.editor }, body: '{"linkAccess":"comment"}' })
cookies.commenter = await auth('sign-up/email', { email: 'kim@fieldnote.example', password: 'fieldnote-demo-only', name: 'Kim Reyes' })

let who = 'editor'
let state = null
let command = null
const script = readFileSync(new URL('./page.js', import.meta.url))
const bodyOf = async (req) => { const parts = []; for await (const part of req) parts.push(part); return Buffer.concat(parts).toString() }

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, WEB)
  const say = (body, type = 'application/json') => res.writeHead(200, { 'content-type': type, 'cache-control': 'no-store' }).end(body)
  if (url.pathname === '/__trial/page.js') return say(script, 'text/javascript')
  if (url.pathname === '/__trial/state') {
    if (req.method === 'POST') state = { ...JSON.parse(await bodyOf(req)), at: Date.now() }
    return say(JSON.stringify(state))
  }
  if (url.pathname === '/__trial/next') { const next = command; command = null; return say(JSON.stringify(next)) }
  if (url.pathname === '/__trial/do') { command = JSON.parse(await bodyOf(req)); if (command.who) who = command.who; state = null; return say('{}') }
  if (req.method === 'GET' && (url.pathname === '/' || url.pathname === '/auth')) return res.writeHead(302, { location: `/c/${canvas}` }).end()
  const headers = { ...req.headers, host: HOST, cookie: cookies[who], 'accept-encoding': 'identity' }
  if (headers.origin) headers.origin = WEB
  if (headers.referer) headers.referer = headers.referer.replace(/^http:\/\/localhost:\d+/, WEB)
  const up = http.request({ host: 'localhost', port: 4310, method: req.method, path: req.url, headers }, (answer) => {
    const isPage = req.method === 'GET' && String(answer.headers['content-type']).startsWith('text/html') && url.pathname.startsWith('/c/')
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
  const up = net.connect({ port: 4310, host: 'localhost' }, () => {
    const headers = { ...req.headers, host: HOST, origin: WEB, cookie: cookies[who] }
    up.write(`GET ${req.url} HTTP/1.1\r\n${Object.entries(headers).map(([k, v]) => `${k}: ${v}`).join('\r\n')}\r\n\r\n`)
    if (head.length) up.write(head)
    socket.pipe(up).pipe(socket)
  })
  up.on('error', () => socket.destroy())
  socket.on('error', () => up.destroy())
})
server.listen(PORT, 'localhost', () => console.log(`proxy ready on ${PORT}, canvas ${canvas}`))
