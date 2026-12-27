import { execFileSync, spawn } from 'node:child_process'
import { mkdtempSync, rmSync } from 'node:fs'
import { createServer, type Server as TcpServer } from 'node:net'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { describe, expect, it } from 'vitest'
import { findBrowserPath } from '../server/screenshot.ts'
import { Client, isFree, startServer, TSX, until } from './harness.ts'
import { page } from './runRig.ts'

/**
 * The rig itself (./harness.ts): what it does about a port that somebody else
 * has for a moment, and what a crashed server leaves behind. A fault here turns
 * other tests red with nothing broken.
 */

/** Another program on this port, on every address or on one. */
const takePort = (port: number, host?: string) =>
  new Promise<TcpServer>((resolve, reject) => {
    const other = createServer()
    other.once('error', reject)
    other.listen(port, host, () => resolve(other))
  })

/** The processes that work in this directory, browsers above all. */
const processesOn = (dir: string) =>
  execFileSync('ps', ['-A', '-ww', '-o', 'command='], { encoding: 'utf8' })
    .split('\n')
    .filter((command) => command.includes(dir))

describe('a port that is taken', () => {
  it('is waited for by a server that starts again on it', async () => {
    const first = await startServer()
    first.stop({ keepData: true })
    await first.stopped
    const other = await takePort(first.port)
    /* longer than a server takes to come up and find the port taken */
    setTimeout(() => other.close(), 4_000)
    const again = await startServer({}, first.dataDir)
    try {
      expect(other.listening).toBe(false)
      expect(again.port).toBe(first.port)
      expect((await fetch(`${again.base}/healthz`)).status).toBe(200)
    } finally {
      again.stop()
    }
  }, 60_000)

  it('is not free when it is taken on 127.0.0.1 alone', async () => {
    const other = await takePort(0, '127.0.0.1')
    const { port } = other.address() as { port: number }
    expect(await isFree(port)).toBe(false)
    await new Promise((resolve) => other.close(resolve))
    expect(await isFree(port)).toBe(true)
  })
})

describe('a server that crashes', () => {
  it.runIf(findBrowserPath())(
    'leaves no browser open',
    async () => {
      /* its browser keeps its profile in here, so its processes can be told from any other's */
      const temp = mkdtempSync(path.join(tmpdir(), 'doop-test-crash-'))
      const server = await startServer({ TMPDIR: temp })
      try {
        const owner = await new Client(server).signUp('crash@test.dev', 'Owner')
        const { id } = await (await owner.post('/api/canvases', { name: 'Crash' })).json()
        const frame = await (
          await owner.post(`/api/canvases/${id}/frames`, { name: 'Home', width: 800, height: 600, html: page('Home') })
        ).json()
        expect((await owner.post(`/api/frames/${frame.id}/checks`)).status).toBe(200)
        expect(processesOn(temp)).not.toEqual([])

        await server.crash()
        await until(() => processesOn(temp).length === 0, 'the browser to be gone', 1_000)
      } finally {
        server.stop()
        rmSync(temp, { recursive: true, force: true })
      }
    },
    60_000,
  )
})

describe('a test process that ends', () => {
  it.runIf(findBrowserPath())(
    'takes the browser it had open with it',
    async () => {
      const temp = mkdtempSync(path.join(tmpdir(), 'doop-test-end-'))
      /* as a test file whose server code draws in the background: ./setup.ts, then a
         browser. Nothing but the signal may end it, not even a launch cut short */
      const code = `await import('./tests/setup.ts')
        const { launchBrowser } = await import('./server/screenshot.ts')
        setInterval(() => {}, 1_000)
        launchBrowser().catch(() => {})`
      const child = spawn(process.execPath, ['--import', TSX, '--input-type=module', '-e', code], {
        env: { ...process.env, TMPDIR: temp },
        stdio: 'ignore',
      })
      try {
        await until(() => processesOn(temp).length > 0, 'the browser to start')
        child.kill('SIGTERM')
        await until(() => child.exitCode !== null, 'the process to end by itself', 5_000)
        await until(() => processesOn(temp).length === 0, 'the browser to be gone', 1_000)
      } finally {
        child.kill('SIGKILL')
        rmSync(temp, { recursive: true, force: true })
      }
    },
    30_000,
  )
})
