/* Throwaway. The three pictures of the pull request, on a fresh demo. Demo data only. */
import { mkdirSync } from 'node:fs'
process.env.ACCOUNT ??= 'lena'
const { call, COLOURS, connect, does, draw, person, script, StubRefusal, three, wait } = await import('./kit.mts')

const OUT = process.env.OUT ?? '.playwright-mcp/DIA-162'
mkdirSync(OUT, { recursive: true })
const LOOK = `<style>
*{box-sizing:border-box}body{margin:0;height:100vh;overflow:hidden;background:#f7f4ec;color:#1b201d;font-family:system-ui,sans-serif;font-size:15px;line-height:22px}
nav{display:flex;align-items:center;gap:28px;height:64px;padding:0 48px;font-size:14px}nav b{margin-right:auto;font-size:16px}
main{padding:48px;display:grid;gap:calc(var(--space)*1px);align-content:start}
h1{margin:0;font-size:46px;line-height:50px;font-weight:650;letter-spacing:-1.2px;max-width:560px}p{margin:0;max-width:460px;color:#57605a}
.picture{height:300px;border-radius:calc(var(--corners)*1px);background:var(--colour);overflow:hidden}.picture svg{display:block;width:100%;height:100%}
</style>`
const HILLS = '<svg viewBox="0 0 800 270" preserveAspectRatio="none"><circle cx="600" cy="80" r="40" fill="#e8c46a"/><path d="M0 230 190 90 330 190 480 70 800 240V270H0Z" fill="#ffffff40"/><path d="M0 270 260 170 460 250 640 160 800 230V270Z" fill="#00000030"/></svg>'
const site = `<!doctype html><html><head>${three(12, 18, COLOURS[1])}${LOOK}</head><body><nav><b>Fieldnote</b><span>Templates</span><span>Pricing</span><span>Customers</span></nav><main><div class="picture">${HILLS}</div><h1>How Brightside runs 40 visits a month</h1><p>Three researchers, one board, no spreadsheet.</p></main></body></html>`

await script(async () => {
const page = await person()
await connect(page)
const shot = async (name: string) => {
  await page.evaluate(() => document.fonts.ready.then(() => undefined))
  await wait(700)
  await page.screenshot({ path: `${OUT}/${name}.png` })
  console.log(`${name}.png`)
}
let tries = 0
does({
  clouds: { chats: { text: 'The hills are one drawing, and the clouds have no shape of their own in it yet.' } },
  /* it fails the first time, and works on it once it is tried again */
  birds: { draws: () => { if (++tries === 1) throw new StubRefusal(400); return new Promise(() => {}) } },
})
const { id } = await draw(page, 'Fieldnote site', [{ name: 'Customers', x: 0, width: 960, height: 680, html: site }])
await wait(1200)
await page.click('[data-frame-name]')
await page.waitForSelector('[data-tune-plus]')
const ask = async (words: string) => {
  await page.click('[data-tune-plus]')
  await page.waitForSelector('[data-tune-field] input')
  await page.keyboard.type(words)
}
await ask('birds')
await page.mouse.move(700, 760)
await shot('1-field-light')
await page.keyboard.press('Enter')
await page.waitForSelector('[data-tune-ask-why]')
await ask('the clouds')
await page.keyboard.press('Enter')
await page.waitForFunction(() => document.querySelectorAll('[data-tune-ask-why]').length === 2)
/* one run at a time: the first one waits above the second one once it is tried again, as with Retry in Agent */
const runs = (await call(page, 'GET', `/api/canvases/${id}/runs`)) as { chatMessageId: string; state: string }[]
await call(page, 'POST', `/api/chat/${runs.find(({ state }) => state === 'failed')!.chatMessageId}/retry`)
await page.waitForSelector('[data-tune-wait="making"]')
await page.mouse.move(700, 760)
for (const theme of ['light', 'dark']) {
  await page.evaluate((theme) => document.documentElement.classList.toggle('dark', theme === 'dark'), theme)
  await shot(`${theme === 'light' ? 2 : 3}-rows-${theme}`)
}
return true
})
