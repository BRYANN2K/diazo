set +e
mkdir -p trial-out
bun install --frozen-lockfile
export CHROME_PATH="${CHROME_PATH:-$(./node_modules/.bin/browsers install "chrome@$(cat .chrome-version)" --path "$HOME/.cache/doop-chrome" | sed 's/^[^ ]* //' | tail -1)}"
"$CHROME_PATH" --version


demarrer() {
  set -a
npx tsx scripts/seed-demo.ts > /tmp/demo.log 2>&1 &
for i in $(seq 1 90); do grep -q 'demo ready' /tmp/demo.log && break; sleep 2; done; tail -1 /tmp/demo.log

  set +a
}
arreter() { pkill -f seed-demo; sleep 1; pkill -9 -f 'seed-demo|vite|server/index' ; sleep 1; }
cat > trial/1-write-the-script-and-run-it.sh <<'FIN_DU_MORCEAU'
mkdir -p .playwright-mcp/DIA-124
cat > .playwright-mcp/DIA-124/check.mts <<'CHECK'
/* Throwaway. Three settings at a quick pace on one frame of the demo: real pointer,
   real keys, the page the server has, then one undo for each. Demo data only. */
import { Client as Mcp } from '@modelcontextprotocol/sdk/client/index.js'
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js'
import puppeteer, { type Page } from 'puppeteer-core'

const WEB = `http://localhost:${process.env.DEMO_WEB_PORT || 4310}`
const API = `http://localhost:${process.env.DEMO_API_PORT || 4410}`
const wait = (ms: number) => new Promise((done) => setTimeout(done, ms))
let bad = 0
async function check(what: string, read: () => unknown, wanted: unknown) {
  const until = Date.now() + 4000
  let got: unknown
  do {
    got = await Promise.resolve().then(read).catch((error) => String(error).split('\n')[0])
    if (JSON.stringify(got) === JSON.stringify(wanted)) break
    await wait(100)
  } while (Date.now() < until)
  const right = JSON.stringify(got) === JSON.stringify(wanted)
  if (!right) bad++
  console.log(`${right ? 'ok ' : 'NO '} ${what}: ${JSON.stringify(got)}${right ? '' : `, not ${JSON.stringify(wanted)}`}`)
}

const browser = await puppeteer.launch({ executablePath: process.env.CHROME_PATH!, headless: true, args: ['--no-sandbox'] })
try {
  const page: Page = await browser.newPage()
  page.setDefaultTimeout(8000)
  await page.setViewport({ width: 1440, height: 1000 })
  /* the words of the room can be made late, and every page the frame is sent is kept */
  await page.evaluateOnNewDocument(() => {
    const w = window as any
    w.roomDelay = 0
    const Real = window.WebSocket
    w.WebSocket = class extends Real {
      set onmessage(hear: any) {
        super.onmessage = (event) => (w.roomDelay ? setTimeout(() => hear(event), w.roomDelay) : hear(event))
      }
    }
  })
  await page.goto(WEB)
  await page.evaluate(() => {
    localStorage.setItem('doop-locale', 'en')
    localStorage.setItem('doop:onboarding', '{"dismissed":true}')
  })
  const call = (method: string, url: string, data?: object): Promise<any> =>
    page.evaluate(async (m, u, d) => {
      const res = await fetch(u, { method: m, headers: { 'content-type': 'application/json' }, ...(d ? { body: JSON.stringify(d) } : {}) })
      if (!res.ok) throw new Error(`${m} ${u}: ${res.status}`)
      return res.json()
    }, method, url, data)
  await call('POST', '/api/auth/sign-in/email', { email: 'maya@fieldnote.example', password: 'fieldnote-demo-only' })
  const { secret } = await call('POST', '/api/agent-keys', { name: 'Between' })
  const agent = new Mcp({ name: 'check', version: '1' })
  await agent.connect(new StreamableHTTPClientTransport(new URL(`${API}/mcp`), { requestInit: { headers: { Authorization: `Bearer ${secret}` } } }))

  /* every save of a page, when it left; `slow` holds the second one, `refuse` says no to it */
  let saves: number[] = []
  let second: 'as it is' | 'slow' | 'refused' = 'as it is'
  await page.setRequestInterception(true)
  page.on('request', (request) => {
    if (request.method() !== 'PATCH' || !request.postData()?.includes('"html"')) return void request.continue()
    saves.push(Date.now())
    if (saves.length !== 2 || second === 'as it is') return void request.continue()
    if (second === 'refused') return void request.respond({ status: 500, body: 'no' })
    setTimeout(() => void request.continue(), 900)
  })

  const box = '<div data-doop-id="box" style="width: 200px; height: 100px; opacity: 0.5; background: #ddd">Box</div>'
  let frameId = ''
  const NAMES = ['width', 'height', 'opacity']
  const read = (html: string) => {
    const style = /data-doop-id="box"[^>]*style="([^"]*)"|style="([^"]*)"[^>]*data-doop-id="box"/.exec(html)
    const text = style?.[1] ?? style?.[2] ?? ''
    return NAMES.map((name) => new RegExp(`(?:^|; ?)${name}: ?([^;]*)`).exec(text)?.[1])
  }
  const stored = async () => (await call('GET', `/api/frames/${frameId}`)).html as string
  const server = async () => read(await stored())
  const shown = async () => {
    for (const frame of page.frames()) {
      const values = await frame.$eval('[data-doop-id="box"]', (el, names) => names.map((n) => (el as HTMLElement).style.getPropertyValue(n)), NAMES).catch(() => null)
      if (values) return values
    }
    return null
  }
  const both = async () => [await shown(), await server()]
  const twice = (v: string[]) => [v, v]
  async function open() {
    /* a canvas of its own, so the one box there is the one we read */
    const canvas = await call('POST', '/api/canvases', { name: 'Three settings' })
    const frame = await call('POST', `/api/canvases/${canvas.id}/frames`, {
      name: 'Settings', x: 0, y: 0, width: 500, height: 300,
      html: `<!doctype html>\n<html><head></head><body>${box}<p>Before</p></body></html>`,
    })
    frameId = frame.id
    await page.goto(`${WEB}/c/${canvas.id}?frame=${frameId}`)
    await page.waitForFunction(() => document.querySelector<HTMLInputElement>('input[aria-label="Width"]')?.value === '500')
    for (const frame of page.frames())
      if (await frame.$('[data-doop-id="box"]').catch(() => null)) {
        const at = (await (await frame.$('[data-doop-id="box"]'))!.boundingBox())!
        await page.mouse.click(at.x + at.width / 2, at.y + at.height / 2)
      }
    await page.waitForFunction(() => document.querySelector<HTMLInputElement>('input[aria-label="Width"]')?.value === '200')
    await wait(400)
    saves = []
  }
  const grips = async (labels: string[]) => {
    const at = []
    for (const label of labels) {
      const b = (await (await page.$(`label:has(input[aria-label="${label}"]) [data-scrub]`))!.boundingBox())!
      at.push({ x: b.x + b.width / 2, y: b.y + b.height / 2 })
    }
    return at
  }
  const pull = async ({ x, y }: { x: number; y: number }, by: number) => {
    await page.mouse.move(x, y)
    await page.mouse.down()
    await page.mouse.move(x + by, y)
    await page.mouse.up()
  }
  const LABELS = ['Width', 'Height', 'Element opacity']
  const three = async () => {
    const at = await grips(LABELS)
    for (const [i, by] of [20, 10, 20].entries()) await pull(at[i]!, by)
  }
  const mod = (await page.evaluate(() => navigator.platform)).startsWith('Mac') ? 'Meta' : 'Control'
  const press = async (redo = false) => {
    await page.keyboard.down(mod)
    if (redo) await page.keyboard.down('Shift')
    await page.keyboard.press('KeyZ')
    if (redo) await page.keyboard.up('Shift')
    await page.keyboard.up(mod)
  }
  const S0 = ['200px', '100px', '0.5']
  const S1 = ['220px', '100px', '0.5']
  const S2 = ['220px', '110px', '0.5']
  const S3 = ['220px', '110px', '0.7']

  for (const [n, name, setUp] of [
    [1, 'quick', async () => {}],
    [2, 'the room is 400 ms late', () => page.evaluate(() => void ((window as any).roomDelay = 400))],
    [3, 'the second save is 900 ms late', async () => void (second = 'slow')],
    [4, 'the second save is refused', async () => void (second = 'refused')],
  ] as const) {
    await open()
    await setUp()
    await three()
    await wait(1200)
    console.log(`   ${n}. ${name}: saves left at ${saves.map((t) => t - saves[0]!).join(', ')} ms`)
    await check(`${n}. ${name}: the frame and the server have the three`, both, twice(S3))
    second = 'as it is'
    for (const [i, want] of [S2, S1, S0].entries()) {
      await press()
      await check(`${n}. undo ${i + 1}`, both, twice(want))
    }
    for (const [i, want] of [S1, S2, S3].entries()) {
      await press(true)
      await check(`${n}. redo ${i + 1}`, both, twice(want))
    }
  }

  await open()
  await three()
  for (let i = 0; i < 3; i++) await press()
  await check('5. three undos at once, right after', both, twice(S0))

  await open()
  await page.click('input[aria-label="Width"]', { count: 3 })
  await page.keyboard.type('240')
  await page.keyboard.press('Enter')
  await page.click('input[aria-label="Height"]', { count: 3 })
  await page.keyboard.type('130')
  await page.keyboard.press('Enter')
  await pull((await grips(['Element opacity']))[0]!, 20)
  await check('6. two numbers typed with Enter, then a pull', both, twice(['240px', '130px', '0.7']))
  await page.click('input[aria-label="Width"]')
  for (let i = 0; i < 5; i++) await page.keyboard.press('ArrowUp')
  await pull((await grips(['Height']))[0]!, 10)
  await check('7. arrows on a number, then a pull', both, twice(['245px', '140px', '0.7']))

  await open()
  const at = await grips(LABELS)
  await pull(at[0]!, 20)
  /* the first has landed: an agent that writes while it travels is not covered */
  await check('8. the first setting has landed', server, S1)
  await wait(300)
  const writes = agent.callTool({ name: 'edit_frame_html', arguments: { frame_id: frameId, agent_name: 'Between', old_str: '<p>Before</p>', new_str: '<p>Agent</p>' } })
  await page.click('input[aria-label="Height"]', { count: 3 })
  await page.keyboard.type('110')
  await page.keyboard.press('Enter')
  const answer = (await writes) as any
  if (answer.isError) console.log('   the agent was refused:', JSON.stringify(answer.content).slice(0, 300))
  await wait(400)
  await pull(at[2]!, 20)
  await check('8. an agent writes between two settings: mine', both, twice(S3))
  await check('8. an agent writes between two settings: its own', async () => (await stored()).includes('<p>Agent</p>'), true)
  await agent.close()
} catch (error) {
  bad++
  console.log('NO  the script stopped:', error)
  const [, page] = await browser.pages()
  await page?.screenshot({ path: '/tmp/dia-124-stopped.png' })
} finally {
  await browser.close()
}
console.log(bad ? `${bad} wrong` : 'all right')
process.exitCode = bad ? 1 : 0
CHECK
npx tsx .playwright-mcp/DIA-124/check.mts
FIN_DU_MORCEAU
echo "######## 4. Write the script and run it"
demarrer
( time timeout 1200 bash trial/1-write-the-script-and-run-it.sh ) 2>&1 | tee trial-out/1-write-the-script-and-run-it.log; echo "code ${PIPESTATUS[0]}" | tee -a trial-out/1-write-the-script-and-run-it.log
arreter
mkdir -p trial-out/pictures
find .playwright-mcp /tmp -name '*.png' -path '*ictures*' -newer trial/recipe.sh -exec cp {} trial-out/pictures/ ';' 2>/dev/null
find .playwright-mcp -maxdepth 2 -name '*.png' -newer trial/recipe.sh -exec cp {} trial-out/pictures/ ';' 2>/dev/null
ls trial-out/pictures; grep -c "" /dev/null; true
