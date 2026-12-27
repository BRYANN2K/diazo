/* Throwaway. Opens the built desktop app on the demo, uses its View menu as a person does (the menu bar of macOS,
   through System Events) and prints, after each step, what the menu shows and what the page shows. */
import { execFile, execFileSync } from 'node:child_process'
import { appendFileSync, mkdirSync, writeFileSync } from 'node:fs'
const TRIAL = 'http://localhost:4390/__trial'
const OUT = process.env.OUT
const APP = process.env.APP
mkdirSync(OUT, { recursive: true })
const wait = (ms) => new Promise((r) => setTimeout(r, ms))
const say = (line) => { console.log(line); appendFileSync(`${OUT}/result.md`, `${line}\n`) }
const osa = (script, timeout = 40_000) => execFileSync('/usr/bin/osascript', ['-e', script], { encoding: 'utf8', timeout }).trim()
const shot = (name) => execFileSync('/usr/sbin/screencapture', ['-x', `${OUT}/${name}.png`])
const names = () => osa('tell application "System Events" to get name of every process whose background only is false')
const state = async () => (await fetch(`${TRIAL}/state`)).json()
const ask = (what) => fetch(`${TRIAL}/do`, { method: 'POST', body: JSON.stringify(what) })
async function until(what, test, ms = 30_000) {
  const end = Date.now() + ms
  let last
  while (Date.now() < end) {
    try { last = await test(); if (last) return last } catch (error) { last = String(error).slice(0, 300) }
    await wait(250)
  }
  shot(`stuck-${what.replace(/\W+/g, '-')}`)
  throw new Error(`${what}: not within ${ms / 1000} s. Last: ${JSON.stringify(last)}. Page: ${JSON.stringify(await state().catch(() => null))}. Processes: ${names()}`)
}

execFileSync('/usr/bin/open', ['-a', APP, '--stdout', `${OUT}/app.log`, '--stderr', `${OUT}/app.log`])
const NAME = await until('the app is there', () => names().split(', ').find((name) => /diazo|doop/i.test(name)))
const inApp = (body) => osa(`tell application "System Events" to tell process "${NAME}"\n${body}\nend tell`)
const VIEW = 'menu 1 of menu bar item "View" of menu bar 1'
/** Every row of the View menu: its name, whether it has a tick, whether it can be chosen. */
const menu = () =>
  inApp(`set out to ""
repeat with m in menu items of ${VIEW}
  set n to name of m
  if n is not missing value then
    set k to ""
    try
      set k to value of attribute "AXMenuItemMarkChar" of m
      if k is missing value then set k to ""
    end try
    set out to out & n & tab & k & tab & (enabled of m) & linefeed
  end if
end repeat
return out`)
    .split('\n')
    .map((line) => line.split('\t'))
    .map(([name, mark, enabled]) => ({ name, ticked: !!mark, enabled: enabled === 'true' }))
const choose = (name) => inApp(`click menu item "${name}" of ${VIEW}`)
/** The whole screen, with the View menu open. */
async function picture(name) {
  const opener = execFile('/usr/bin/osascript', ['-e', `tell application "System Events" to tell process "${NAME}" to click menu bar item "View" of menu bar 1`], () => {})
  await wait(1500)
  shot(name)
  osa('tell application "System Events" to key code 53')
  await wait(700)
  opener.kill()
}
const wrong = []
/** Writes one step: the page and the two rows, beside what the issue asks. */
async function step(what, want, name) {
  const matches = (page, rows) => page?.right === want.right && page.left === want.left && page.bar === want.bar && rows.Ask === want.ask && (want.layers === undefined || rows['Layers, assets'] === want.layers)
  let page, rows
  const read = async () => {
    page = await state()
    rows = Object.fromEntries(menu().map((row) => [row.name, row.ticked]))
    return matches(page, rows)
  }
  const isRight = await until(what, read, 8_000).catch(() => false)
  if (!isRight) wrong.push(what)
  if (name) await picture(name)
  const tick = (is) => (is === undefined ? 'no such row' : is ? 'ticked' : 'no tick')
  say(`| ${what} | ${page?.right} | ${page?.left ? 'there' : 'away'} | ${tick(rows.Ask)} | ${tick(rows['Layers, assets'])} | ${isRight ? 'yes' : 'NO'} |`)
}

await until('the canvas is on the screen', async () => (await state())?.bar)
inApp('set frontmost to true')
await until('the View menu is the page’s', () => menu().some((row) => row.name === 'Ask' && row.enabled))
await wait(1500)
shot('0-window')
const first = await state()
say(`The app: ${NAME}. The window is ${first.width}px wide inside. The menu bar is built by the page: ${first.appMenu}.`)
say('')
say('The rows of View, from the top:')
say('')
for (const row of menu()) say(`- ${row.name}${row.ticked ? ' (ticked)' : ''}${row.enabled ? '' : ' (cannot be chosen)'}`)
say('')
say('Somebody who can edit:')
say('')
const head = () => { say('| What is done | The right column shows | The left column | Ask in the menu | Layers, assets in the menu | As the issue says |'); say('|---|---|---|---|---|---|') }
head()
const settings = first.right
const S = { bar: true, left: true, layers: true }
await step('The canvas opens, nothing picked', { ...S, right: settings, ask: false }, '1-editor-settings')
choose('Ask')
await step('View > Ask', { ...S, right: 'agent', ask: true }, '2-editor-ask')
choose('Ask')
await step('View > Ask again', { ...S, right: settings, ask: false }, '3-editor-ask-again')
choose('Ask')
await step('View > Ask, once more', { ...S, right: 'agent', ask: true })
await ask({ click: '[data-right-toggle]' })
await step('The right column is folded by its button', { ...S, right: 'closed', ask: false }, '4-editor-folded')
choose('Ask')
await step('View > Ask, from the folded column', { ...S, right: 'agent', ask: true })
choose('Show/Hide UI')
await step('View > Show/Hide UI', { bar: false, left: false, right: 'closed', ask: false }, '5-editor-hidden')
choose('Ask')
await step('View > Ask, with the interface hidden', { ...S, right: 'agent', ask: true }, '6-editor-back')
choose('Layers, assets')
await step('View > Layers, assets', { ...S, left: false, layers: false, right: 'agent', ask: true }, '7-editor-layers')
choose('Layers, assets')
await step('View > Layers, assets again', { ...S, right: 'agent', ask: true })
choose('Ask')
await step('View > Ask, to leave it on the settings', { ...S, right: settings, ask: false })

await ask({ who: 'commenter', reload: true })
await until('the canvas of the commenter is on the screen', async () => (await state())?.right === 'closed' && (await state()).bar)
await wait(1500)
say('')
say('Somebody who can only comment:')
say('')
head()
const C = { bar: true, left: true, layers: true }
await step('The canvas opens', { ...C, right: 'closed', ask: false }, '8-commenter')
choose('Ask')
await step('View > Ask', { ...C, right: 'agent', ask: true }, '9-commenter-ask')
choose('Ask')
await step('View > Ask again: the column closes', { ...C, right: 'closed', ask: false }, '10-commenter-ask-again')
say('')
say(wrong.length ? `**${wrong.length} not as the issue says: ${wrong.join('; ')}.**` : '**Every step is as the issue says.**')
writeFileSync(`${OUT}/done`, '')
try { osa(`tell application "${NAME}" to quit`, 10_000) } catch { /* the runner is thrown away */ }
process.exit(wrong.length ? 1 : 0)
