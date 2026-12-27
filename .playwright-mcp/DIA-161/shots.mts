/* Throwaway. The three pictures of the pull request, on a fresh demo. Demo data only. */
import { mkdirSync } from 'node:fs'
import { browser, call, COLOURS, draw, person, pick, pull, square, three, wait } from './kit.mts'

const OUT = process.env.OUT ?? '.playwright-mcp/DIA-161'
mkdirSync(OUT, { recursive: true })

const LOOK = `<style>
*{box-sizing:border-box}body{margin:0;height:100vh;overflow:hidden;background:#f7f4ec;color:#1b201d;font-family:system-ui,sans-serif;font-size:15px;line-height:22px}
nav{display:flex;align-items:center;gap:28px;height:64px;padding:0 48px;font-size:14px}nav b{margin-right:auto;font-size:16px}
main{padding:48px;display:grid;gap:calc(var(--space)*1px);align-content:start}
h1{margin:0;font-size:46px;line-height:50px;font-weight:650;letter-spacing:-1.2px;max-width:560px}p{margin:0;max-width:460px;color:#57605a}
.go{display:inline-block;padding:11px 20px;background:var(--colour);color:#fff;font-weight:600;border-radius:calc(var(--corners)*.6px);justify-self:start}
.card{background:#fff;border:1px solid #e5dfd0;padding:24px;border-radius:calc(var(--corners)*1px)}.card.on{background:var(--colour);color:#fff;border-color:transparent}.on p{color:#ffffffcc}
.row{display:grid;grid-auto-flow:column;grid-auto-columns:1fr;gap:calc(var(--space)*1px)}h2{margin:0 0 6px;font-size:18px}
.picture{height:270px;border-radius:calc(var(--corners)*1px);background:var(--colour);overflow:hidden}.picture svg{display:block;width:100%;height:100%}
.field{height:44px;border:1px solid #cfc8b6;background:#fff;border-radius:calc(var(--corners)*.6px);padding:10px 14px;color:#8a8f8a;max-width:420px}
</style>`
const site = (corners: number, body: string, more = '') =>
  `<!doctype html><html><head>${three(corners, 18, COLOURS[1], more)}${LOOK}</head><body><nav><b>Fieldnote</b><span>Templates</span><span>Pricing</span><span>Customers</span></nav><main>${body}</main></body></html>`
const card = (title: string, text: string, on = false) => `<div class="card ${on ? 'on' : ''}"><h2>${title}</h2><p>${text}</p></div>`
const HILLS = '<svg viewBox="0 0 800 270" preserveAspectRatio="none"><circle cx="600" cy="80" r="40" fill="#e8c46a"/><path d="M0 230 190 90 330 190 480 70 800 240V270H0Z" fill="#ffffff40"/><path d="M0 270 260 170 460 250 640 160 800 230V270Z" fill="#00000030"/></svg>'
const PAGES = (values: number[], mine = -1) =>
  [
    ['Home', `<h1>Every interview, easy to find again.</h1><p>Fieldnote writes down your calls and tags what people said.</p><span class="go">Start free</span><div class="row">${card('Discovery, Lena', '“It has to work offline.”')}${card('Usability, Sam', '“I copied every row by hand.”')}${card('Churn, Marco', '“An export I can use.”')}</div>`],
    ['Pricing', `<h1>Pricing that grows with you</h1><p>Free for your first ten interviews.</p><div class="row">${card('Starter, €0', 'Ten interviews, one board.')}${card('Team, €24', 'Unlimited interviews and tags.', true)}${card('Company', 'Single sign-on and a contract.')}</div><span class="go">Choose a plan</span>`],
    ['Customers', `<div class="picture">${HILLS}</div><h1>How Brightside runs 40 visits a month</h1><p>Three researchers, one board, no spreadsheet.</p>`],
    ['Sign up', '<h1>Name your workspace</h1><p>Your team will find every interview here.</p><div class="field">Northwind research</div><div class="field">you@northwind.example</div><span class="go">Continue</span>'],
    ['Templates', `<h1>Start from a template</h1><div class="row">${card('Discovery call', 'Twelve questions.')}${card('Usability test', 'Five tasks and notes.', true)}</div><div class="row">${card('Diary study', 'One week, one page a day.')}${card('Exit interview', 'Eight questions.')}</div>`],
  ].map(([name, body], at) => ({
    name: name!,
    x: (at % 3) * 1040,
    y: Math.floor(at / 3) * 800,
    width: 960,
    height: 680,
    html: site(values[at]!, body!, at === mine ? 'data-left="12" data-set-by="ME"' : ''),
  }))

const page = await person()
/* the numbers of the head (who is here) are those of the demo */
const shot = async (name: string) => {
  await page.evaluate(() => document.fonts.ready.then(() => undefined))
  await wait(700)
  await page.screenshot({ path: `${OUT}/${name}.png` })
  console.log(`${name}.png`)
}
const me = (await call(page, 'GET', '/api/auth/get-session')).user.id as string

await draw(
  page,
  'Fieldnote site',
  PAGES([12, 20, 12, 12, 12], 1).map((one) => ({ ...one, html: one.html.replace('"ME"', `"${me}"`) })),
)
await wait(1500)
await pick(page, 3)
await page.mouse.move(700, 760)
await page.waitForSelector(square())
await shot('1-three-picked-light')

const { frames } = await draw(page, 'Fieldnote site', PAGES([12, 12, 12, 12, 12]))
await call(page, 'PUT', `/api/frames/${frames[1]!.id}/approval`, { status: 'ready_for_dev', expectedUpdatedAt: frames[1]!.updatedAt })
await page.waitForSelector(square())
await wait(1500)
for (const theme of ['light', 'dark']) {
  await page.evaluate((theme) => document.documentElement.classList.toggle('dark', theme === 'dark'), theme)
  await pull(page, 0.45)
  await shot(`${theme === 'light' ? 2 : 3}-page-pulled-${theme}`)
  await page.keyboard.press('Escape')
  await page.mouse.up()
  await wait(300)
}
await browser.close()
