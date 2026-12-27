import { createServer as createHttp } from 'node:http'
import { createServer as createTcp, type AddressInfo, type Server, type Socket } from 'node:net'

/** One email, as its text reads. */
interface Mail {
  to: string
  subject: string
  text: string
}
interface Delivery {
  type: string
  canvas: { id: string }
  comment?: { id: string; text: string }
}

/** A mailbox and a webhook receiver on this machine, for a test that counts what a server sends. */
export interface Post {
  mails: Mail[]
  events: Delivery[]
  /** where a webhook posts, and what it asks for */
  hook: string
  kinds: string[]
  /** what the server needs to write to them */
  env: Record<string, string>
  close(): Promise<void>
}

const port = (server: Server) => (server.address() as AddressInfo).port
const listen = (server: Server) => new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))

export async function openPost(): Promise<Post> {
  const mails: Mail[] = []
  const events: Delivery[] = []
  const sockets = new Set<Socket>()
  const smtp = createTcp((socket) => {
    sockets.add(socket)
    receive(socket, (mail) => mails.push(mail))
  })
  const http = createHttp((req, res) => {
    let body = ''
    req.on('data', (chunk) => (body += String(chunk)))
    req.on('end', () => {
      events.push(JSON.parse(body) as Delivery)
      res.end('ok')
    })
  })
  await Promise.all([listen(smtp), listen(http)])
  return {
    mails,
    events,
    hook: `http://127.0.0.1:${port(http)}/`,
    kinds: ['comment.created', 'comment.replied', 'comment.resolved'],
    env: { SMTP_HOST: '127.0.0.1', SMTP_PORT: String(port(smtp)), WEBHOOK_ALLOW_PRIVATE_URLS: 'true' },
    async close() {
      for (const socket of sockets) socket.destroy()
      http.closeAllConnections()
      await Promise.all([smtp, http].map((server) => new Promise((resolve) => server.close(resolve))))
    },
  }
}

/** The little of SMTP that a mailer needs to hand over its mail. */
function receive(socket: Socket, keep: (mail: Mail) => void) {
  const say = (line: string) => socket.write(`${line}\r\n`)
  let buffer = ''
  let to = ''
  let reading = false
  socket.on('error', () => {})
  socket.on('data', (chunk) => {
    buffer += chunk.toString('latin1')
    for (;;) {
      const end = reading ? '\r\n.\r\n' : '\r\n'
      const at = buffer.indexOf(end)
      if (at < 0) return
      const part = buffer.slice(0, at)
      buffer = buffer.slice(at + end.length)
      if (reading) {
        keep(readMail(to, part))
        reading = false
        say('250 kept')
      } else if (/^DATA/i.test(part)) {
        reading = true
        say('354 go on')
      } else if (/^QUIT/i.test(part)) {
        say('221 bye')
        socket.end()
      } else {
        to = /^RCPT TO:<([^>]*)>/i.exec(part)?.[1] ?? to
        say('250 ok')
      }
    }
  })
  say('220 mailbox')
}

function readMail(to: string, raw: string): Mail {
  const at = raw.indexOf('\r\n\r\n')
  const head = raw.slice(0, at).replace(/\r\n[ \t]+/g, ' ')
  const body = raw.slice(at + 4)
  const header = (name: string) => new RegExp(`^${name}: (.*)$`, 'im').exec(head)?.[1]?.trim() ?? ''
  const text = /base64/i.test(header('Content-Transfer-Encoding'))
    ? Buffer.from(body, 'base64').toString('utf8')
    : unquote(body.replace(/=\r\n/g, ''))
  return { to, subject: header('Subject'), text }
}

const unquote = (text: string) =>
  Buffer.from(
    text.replace(/=([0-9A-F]{2})/g, (_, hex: string) => String.fromCharCode(parseInt(hex, 16))),
    'latin1',
  ).toString('utf8')
