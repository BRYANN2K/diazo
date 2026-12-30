import type { Page, Viewport } from 'puppeteer-core'
import { Client as McpClient } from '@modelcontextprotocol/sdk/client/index.js'
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js'
import { MIN_LIVE_PX } from '../src/lib/frameLod.ts'
import { LOCALE_STORAGE_KEY, type Locale } from '../src/lib/i18n/locale.ts'
import { nextFrames, openBrowser, serveBuilt, type BuiltServer, type TestBrowser } from './browser.ts'
import { Client, freePort, startServer, type Server } from './harness.ts'
import { RUN_ENV } from './runRig.ts'
import { StubModel } from './stubModel.ts'

/**
 * The real editor in a browser, over the real server and a stub model
 * (./stubModel.ts): what the tests of a whole gesture share. Everybody has a
 * browser context of their own, so two people can be on one canvas at once.
 */
export class EditorRig {
  private readonly people: EditorPerson[] = []

  private constructor(
    readonly stub: StubModel,
    private readonly web: BuiltServer,
    private readonly env: Record<string, string>,
    private server: Server,
  ) {}

  /** `ownTier`: the stub is the server's own model, and each person has this
   *  many tasks on it; without it, people connect the stub to their account.
   *  `env`: what else the server is told. */
  static async start({ ownTier, env: more }: { ownTier?: number; env?: Record<string, string> } = {}) {
    const port = await freePort()
    const stub = await StubModel.start()
    const web = await serveBuilt({
      '/api': { target: `http://localhost:${port}` },
      '/ws': { target: `ws://localhost:${port}`, ws: true },
      '/i': { target: `http://localhost:${port}` },
    })
    const env = {
      ...RUN_ENV,
      ...(ownTier ? { ...stub.tierEnv(), RESIDENT_TASK_LIMIT: String(ownTier) } : {}),
      PORT: String(port),
      BETTER_AUTH_URL: web.origin,
      ...more,
    }
    return new EditorRig(stub, web, env, await startServer(env))
  }

  /** Stop the server and start it again on its data, the pages left open.
   *  `whileDown` gets the data directory in between. */
  async restart(whileDown: (dataDir: string) => Promise<void>): Promise<void> {
    const { dataDir } = this.server
    this.server.stop({ keepData: true })
    await this.server.stopped
    await whileDown(dataDir)
    this.server = await startServer(this.env, dataDir)
  }

  /** Somebody who has a link and no account. */
  async guest(): Promise<EditorPerson> {
    const person = new EditorPerson(new Client(this.server), await openBrowser(), this.web.origin)
    this.people.push(person)
    return person
  }

  async signUp(email: string, name: string): Promise<EditorPerson> {
    const person = await this.guest()
    await person.client.signUp(email, name)
    await person.signIn(email)
    return person
  }

  /** One tool called by an agent from outside, with a key of this person. */
  async callTool(person: EditorPerson, name: string, args: Record<string, unknown>): Promise<void> {
    const secret = await person.agentKey()
    const agent = new McpClient({ name: 'editor-rig', version: '1.0.0' })
    await agent.connect(
      new StreamableHTTPClientTransport(new URL('/mcp', this.server.base), {
        requestInit: { headers: { Authorization: `Bearer ${secret}` } },
      }),
    )
    try {
      const result = await agent.callTool({ name, arguments: args })
      if (result.isError) throw new Error(`${name} failed: ${JSON.stringify(result.content)}`)
    } finally {
      await agent.close()
    }
  }

  /** Close what the test opened: its requests stop with its pages. */
  async closePages(): Promise<void> {
    await Promise.all(this.people.map((person) => person.closePages()))
  }

  async stop(): Promise<void> {
    await Promise.all(this.people.map((person) => person.close()))
    await this.web.close()
    this.server.stop()
    await this.stub.stop()
  }
}

/** Somebody at the canvas, their session over HTTP and in the browser. */
export class EditorPerson {
  private pages: Page[] = []

  constructor(
    readonly client: Client,
    private readonly browser: TestBrowser,
    private readonly origin: string,
  ) {}

  private key?: Promise<string>

  /** The key of this person's outside agent: one for all its calls, as in life. */
  agentKey(): Promise<string> {
    return (this.key ??= this.client
      .post('/api/agent-keys', { name: 'Outside agent' })
      .then(async (key) => ((await key.json()) as { secret: string }).secret))
  }

  async signIn(email: string): Promise<void> {
    const page = await this.page()
    await page.goto(this.origin)
    const status = await page.evaluate(async (address) => {
      const res = await fetch('/api/auth/sign-in/email', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: address, password: 'password12345' }),
      })
      return res.status
    }, email)
    if (status !== 200) throw new Error(`could not sign ${email} in: ${status}`)
    await this.closePages()
  }

  /** The canvas in a page of its own, ready for the keyboard: the bar is there
   *  before the canvas, whose name is an ellipsis until it is in. In English,
   *  as the browser keeps the language of the last `visit`. `before` has the page
   *  before anything is loaded in it. */
  async open(
    canvasId: string,
    viewport = { width: 1400, height: 900 },
    before?: (page: Page) => Promise<unknown>,
  ): Promise<Page> {
    const page = await this.visit(`/c/${canvasId}`, viewport, 'en', {}, before)
    await page.waitForSelector('[data-editor-bar]')
    await page.waitForFunction(() => {
      const name = document.querySelector('[data-canvas-title]')?.textContent
      return !!name && !name.includes('…')
    })
    return page
  }

  /** Any address of the app, in the language this browser would have picked. */
  async visit(
    path: string,
    viewport: Viewport,
    locale: Locale,
    /** what this browser keeps beside the language */
    kept: Record<string, string> = {},
    before?: (page: Page) => Promise<unknown>,
  ): Promise<Page> {
    const page = await this.page()
    await page.setViewport(viewport)
    await before?.(page)
    await page.evaluateOnNewDocument(
      (kept) => {
        for (const [key, value] of Object.entries(kept)) localStorage.setItem(key, value)
      },
      { ...kept, [LOCALE_STORAGE_KEY]: locale as string },
    )
    await page.goto(`${this.origin}${path}`)
    return page
  }

  async closePages(): Promise<void> {
    const pages = this.pages
    this.pages = []
    /* a test may have closed one itself */
    await Promise.all(pages.filter((page) => !page.isClosed()).map((page) => page.close()))
  }

  close(): Promise<void> {
    return this.browser.close()
  }

  private async page(): Promise<Page> {
    const page = await this.browser.newPage()
    this.pages.push(page)
    return page
  }
}

/** Opens the tab Agent with its key, the cursor in its field. */
export async function openAgent(page: Page): Promise<void> {
  await page.keyboard.down('Meta')
  await page.keyboard.press('/')
  await page.keyboard.up('Meta')
}

/** Wait until the frame of this name, or the first one, is drawn: its document, or a picture of it when it takes
 *  less than 96px on the screen (src/lib/frameLod.ts). A page that opens may need longer than what one does on it. */
export async function frameDrawn(page: Page, name = ''): Promise<void> {
  await page.waitForFunction(
    (name, least) => {
      const title = [...document.querySelectorAll('[data-frame-title]')].find((el) => el.textContent!.startsWith(name))
      const surface = title?.parentElement?.querySelector('[data-frame-surface]')
      if (!surface) return false
      const { width, height } = surface.getBoundingClientRect()
      return !!surface.querySelector(Math.min(width, height) < least ? 'iframe, img' : 'iframe')
    },
    { timeout: 30_000 },
    name,
    MIN_LIVE_PX,
  )
}

/** Where to press the title of a frame. The view moves first, with the wheel as one does it, when the title
 *  is out of sight or under a column: the box of the canvas cannot be scrolled, so `click()` on the element
 *  would fall beside it. */
export async function showTitle(page: Page, index: number): Promise<{ x: number; y: number }> {
  const look = () =>
    page.$$eval(
      '[data-frame-title]',
      (all, index) => {
        const el = all[index]!
        const { left, top, height } = el.getBoundingClientRect()
        const [x, y] = [left + 12, top + height / 2]
        /* with room to spare: not one px beside a column */
        const isClear = [left + 4, left + 40].every((at) => el.contains(document.elementFromPoint(at, y)))
        return { x, y, isClear }
      },
      index,
    )
  let at = await look()
  if (!at.isClear) {
    await page.mouse.move(700, 450)
    await page.mouse.wheel({ deltaX: at.x - 500, deltaY: at.y - 300 })
  }
  for (let tries = 0; !at.isClear && tries < 200; tries++) {
    await nextFrames(page)
    at = await look()
  }
  if (!at.isClear) throw new Error(`the title of frame ${index} is not in sight at ${at.x}, ${at.y}`)
  return { x: at.x, y: at.y }
}

/** Press the title of a frame, wherever it is. */
export async function clickTitle(page: Page, index: number): Promise<void> {
  const { x, y } = await showTitle(page, index)
  await page.mouse.click(x, y)
}
