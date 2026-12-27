/* NODE_OPTIONS="--import <this file>": each time a test opens an HTTP server, or any server on a port that the
   system gives, a second server opens on the same port of each address of STRANGER_ON (127.0.0.1 by default) and
   answers "stranger" to everything. When the system refuses the port, one line says so and the test goes on.
   Only what a test process opens counts: not vitest itself, not the servers that a test starts as programs. */
import { appendFileSync, writeSync } from 'node:fs'
import http from 'node:http'
import net from 'node:net'

/* read when a server opens: vitest gives each project its own */
const addresses = () => (process.env.STRANGER_ON ?? '127.0.0.1').split(',')
const { listen } = net.Server.prototype
const strangers = new WeakSet()

function say(words) {
  const file = String(globalThis.__vitest_worker__?.filepath ?? '')
    .split('/')
    .at(-1)
  const line = `stranger: ${file}: ${words}\n`
  if (process.env.STRANGER_LOG) appendFileSync(process.env.STRANGER_LOG, line)
  else writeSync(2, line)
}

/** Opens beside the test's server; undefined when the system refuses. */
function open(port, address, beside) {
  return new Promise((resolve) => {
    const stranger = http.createServer((req, res) => {
      say(`answered ${req.method} ${req.url} on ${address}`)
      res.writeHead(400, { 'Content-Type': 'text/plain' })
      res.end('stranger')
    })
    strangers.add(stranger)
    stranger.on('error', (err) => {
      say(`port ${port} on ${address} refused by the system (${err.code}), the test listens on ${beside}`)
      resolve(undefined)
    })
    stranger.listen(port, address, () => {
      say(`port ${port} on ${address} taken, the test listens on ${beside}`)
      stranger.unref()
      resolve(stranger)
    })
  })
}

net.Server.prototype.listen = function (...args) {
  const [first] = args
  const wanted = typeof first === 'object' && first ? first.port : first
  const given = typeof wanted === 'number' && (wanted === 0 || this instanceof http.Server)
  if (!globalThis.__vitest_worker__ || strangers.has(this) || !given) return listen.apply(this, args)
  /* the test hears that its server listens, or is closed, once the strangers do or are */
  const emit = this.emit
  let opened = Promise.resolve([])
  this.emit = function (name, ...rest) {
    if (name === 'listening') {
      const { port, address } = this.address()
      opened = Promise.all(addresses().map((one) => open(port, one, address)))
      void opened.then(() => emit.call(this, name, ...rest))
      return true
    }
    if (name === 'close') {
      void opened
        .then((all) =>
          Promise.all(
            all.filter(Boolean).map((one) => new Promise((done) => (one.close(done), one.closeAllConnections()))),
          ),
        )
        .then(() => emit.call(this, name, ...rest))
      return true
    }
    return emit.call(this, name, ...rest)
  }
  return listen.apply(this, args)
}
