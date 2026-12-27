/* Throwaway. Opens the built desktop app on the demo and leaves it as a person does: keys, the red button, the menu
   bar and the Dock, through System Events. After each step it writes what the page shows, whether the app still
   runs, and what the server keeps. The answers of the question are pressed inside the page. */
import { execFileSync } from 'node:child_process'
import { appendFileSync, mkdirSync, writeFileSync } from 'node:fs'
const TRIAL = `http://localhost:${process.env.PROXY_PORT || 4390}/__trial`
const OUT = process.env.OUT
const APP = process.env.APP
mkdirSync(OUT, { recursive: true })
writeFileSync(`${OUT}/result.md`, '')
const wait = (ms) => new Promise((r) => setTimeout(r, ms))
const say = (line) => { console.log(line); appendFileSync(`${OUT}/result.md`, `${line}\n`) }
/** Words for one cell of the table: one line, and no folder of the machine. */
const cell = (words) => String(words).replaceAll(APP, 'the app').replaceAll(OUT, 'the results').replace(/\/(Users|private|var|tmp)\/\S*/g, '(a folder)').replace(/\s+/g, ' ').replaceAll('|', '/').slice(0, 400)

/* ---- the Mac ---- */
if (process.env.GITHUB_ACTIONS !== 'true') throw new Error('only on a runner of GitHub')
const run = (file, args, timeout = 20_000) => {
  try {
    return execFileSync(file, args, { encoding: 'utf8', timeout, killSignal: 'SIGKILL', stdio: ['ignore', 'pipe', 'pipe'] }).trim()
  } catch (error) {
    throw new Error(`${file.split('/').pop()}: ${error.code === 'ETIMEDOUT' ? `no answer in ${timeout / 1000} s` : String(error.stderr || error.message).trim().split('\n').pop()}`)
  }
}
const osa = (script, timeout) => run('/usr/bin/osascript', ['-e', script], timeout)
const events = (body, timeout) => osa(`tell application "System Events"\n${body}\nend tell`, timeout)
/** The app itself, not its helpers, which live in other folders of the bundle. */
const pids = () =>
  run('/bin/ps', ['-axwwo', 'pid=,command='])
    .split('\n')
    .map((line) => line.trim().match(/^(\d+)\s+(.*)$/))
    .filter((found) => found?.[2].startsWith(`${APP}/Contents/MacOS/`))
    .map((found) => Number(found[1]))
const inApp = (body, timeout) => {
  const [pid] = pids()
  if (!pid) throw new Error('the app does not run')
  return events(`tell (first process whose unix id is ${pid})\n${body}\nend tell`, timeout)
}
let starts = 0
const mac = {
  start: () => run('/usr/bin/open', ['-a', APP, '--stdout', `${OUT}/app-${++starts}.log`, '--stderr', `${OUT}/app-${starts}.log`]),
  runs: () => pids().length > 0,
  which: () => pids().join(),
  stop: () => pids().forEach((pid) => { try { process.kill(pid, 'SIGKILL') } catch { /* it has just ended */ } }),
  windows: () => (pids().length ? Number(inApp('return count of windows')) : 0),
  front: () => inApp('set frontmost to true\ndelay 0.3\nif not frontmost then error "the app does not come to the front"'),
  type: (words) => events(`keystroke "${words}"`),
  quitKey: () => events('keystroke "q" using command down'),
  redButton: () => inApp('click (first button of window 1 whose subrole is "AXCloseButton")'),
  /** Every row of the app's own menu, the one after the apple: its name, its key, the other keys held with it. */
  menu: () =>
    inApp(`set out to ""
repeat with m in menu items of menu 1 of menu bar item 2 of menu bar 1
  set n to name of m
  if n is not missing value then
    set k to ""
    set h to ""
    try
      set k to value of attribute "AXMenuItemCmdChar" of m
      if k is missing value then set k to ""
      set h to value of attribute "AXMenuItemCmdModifiers" of m
      if h is missing value then set h to ""
    end try
    set out to out & n & tab & k & tab & h & linefeed
  end if
end repeat
return out`)
      .split('\n')
      .map((line) => line.split('\t')),
  menuQuit: (name) => inApp(`click menu item "${name}" of menu 1 of menu bar item 2 of menu bar 1`),
  dockQuit: () =>
    events(`tell process "Dock"
  set tile to first UI element of list 1 whose name is "Diazo"
  perform action "AXShowMenu" of tile
  delay 1
  click menu item "Quit" of menu 1 of tile
end tell`),
  /** What the Dock sends, without its menu. */
  systemQuit: () => osa(`ignoring application responses\ntell application "${APP}" to quit\nend ignoring`),
  escape: () => events('key code 53'),
  shot: (name) => run('/usr/sbin/screencapture', ['-x', `${OUT}/${name}.png`]),
}
/* ---- end of the Mac ---- */

const trial = async (what, body) => {
  const res = await fetch(`${TRIAL}/${what}`, { method: body ? 'POST' : 'GET', body: body && JSON.stringify(body), signal: AbortSignal.timeout(12_000) })
  if (!res.ok) throw new Error(`${what}: ${await res.text()}`)
  return res.json()
}
/** What the page shows now. It speaks every second: one that is silent is gone, and its last words are not news. */
const page = async () => {
  const { page: now } = await trial('state')
  if (now && Date.now() - now.at > 5000) throw new Error('the page says nothing any more')
  return now
}
const kept = () => trial('kept')
const press = (words, within) => trial('do', { press: words, within })
const shot = (name) => { try { mac.shot(name) } catch (error) { console.log(cell(error)) } }
/** Reads until it is true, and gives what it read. Throws when the time is over. */
async function until(what, read, ms = 10_000) {
  const end = Date.now() + ms
  let last
  do {
    try { last = await read(); if (last) return last } catch (error) { last = error.message }
    await wait(200)
  } while (Date.now() < end)
  throw new Error(`${what}: not within ${ms / 1000} s${typeof last === 'string' ? ` (${last})` : ''}`)
}
const within = (what, read, ms) => until(what, read, ms).then(() => true, () => false)

/** Starts the app on an automation, a new one or the one of before, and waits for its page. */
async function start(open) {
  mac.stop()
  await until('the app of the step before is stopped', () => !mac.runs())
  await wait(1000)
  const { id } = await trial('open', open)
  /* macOS may refuse to open an app that was stopped a moment ago: up to three tries */
  for (let tries = 0; tries < 3; tries++) {
    try { mac.start() } catch (error) { console.log(cell(error.message)) }
    if (await within('the app runs', () => mac.runs(), 8000)) break
  }
  await until('the automation is on the screen', async () => (await page())?.words != null, 90_000)
  await wait(1500)
  return id
}
/** A new automation, whose task says "Look", then " twice" typed with the keys and not saved. */
async function unsaved(name) {
  const id = await start({ name })
  mac.front()
  await trial('do', { focus: true })
  await until('the caret is in the task', async () => (await page()).typing)
  mac.type(' twice')
  await until('the word is typed and Save is lit', async () => { const p = await page(); return p.words === 'Look twice' && p.saveLit })
  await wait(700)
  return id
}
const asks = async (ms = 5000) => (await within('the question', async () => (await page())?.questions === 1, ms), (await page().catch(() => null))?.questions ?? 0)
const ended = async (ms = 12_000) => {
  const from = Date.now()
  await within('the app ends', () => !mac.runs(), ms)
  return mac.runs() ? 'still runs' : `ended, after ${((Date.now() - from) / 1000).toFixed(1)} s`
}
/** What the server keeps, and what the app shows once it is started again on the same automation. */
async function again(id, see, wanted) {
  see('the server keeps', await kept(), wanted)
  await start({ id })
  see('after a new start the task says', (await page()).words, wanted)
}

let wrong = 0
/** One row of the table. `see` notes one thing: what it is, what came, and what was wanted when that matters. */
async function step(number, done, want, play) {
  const came = []
  let right = true
  const see = (what, got, ...wanted) => {
    const isRight = !wanted.length || (wanted[0] instanceof RegExp ? wanted[0].test(got) : JSON.stringify(got) === JSON.stringify(wanted[0]))
    if (!isRight) right = false
    came.push(`${what}: ${typeof got === 'string' ? got : JSON.stringify(got)}${isRight ? '' : ' (**not as wanted**)'}`)
  }
  try {
    await play(see)
  } catch (error) {
    right = false
    came.push(`**stopped**: ${error.message}`)
    shot(`${number}-stopped`)
    try { mac.escape() } catch { /* nothing was open */ }
  }
  if (!right) wrong++
  say(`| ${number} | ${done} | ${want} | ${came.map(cell).join('; ')} | ${right ? 'yes' : 'NO'} |`)
}
/* the longest it may take, whatever happens: what is done by then is in the table */
const from = Date.now()
setTimeout(() => {
  say('')
  say('**Stopped: more than 12 minutes. The steps that are not in the table were not played.**')
  process.exit(1)
}, 12 * 60_000).unref()

const ANSWERS = ['Save and leave', 'Leave without', 'Cancel']
/** The question is there, whole, and still there once the shell has waited its five seconds for the page. */
async function asked(see, name) {
  see('questions', await asks(), 1)
  see('its answers', (await page()).answers, ANSWERS)
  await wait(6500)
  see('6 s later the app', mac.runs() ? 'runs' : 'ended', 'runs')
  see('questions', (await page()).questions, 1)
  shot(name)
}

say('Before each step the app is started on a new automation, whose task says "Look". " twice" is typed at its end with the keys, and not saved, unless the step says so. The answers of the question are pressed inside the page; all the rest is done on the Mac.')
say('')
say('| Step | What is done | What is wanted | What came | As wanted |')
say('|---|---|---|---|---|')

await step('1', '⌘Q, then Cancel', 'one question with its three answers; the app stays; the word is still there, not saved', async (see) => {
  await unsaved('Step 1')
  see('the app says it can ask', (await page()).shellAsks, true)
  mac.quitKey()
  await asked(see, '1-quit-asks')
  await press('Cancel')
  see('the question closes', await within('closed', async () => (await page()).questions === 0, 5000), true)
  await wait(1500)
  see('the app', mac.runs() ? 'runs' : 'ended', 'runs')
  see('the task says', (await page()).words, 'Look twice')
  see('Save is lit', (await page()).saveLit, true)
  see('the server keeps', await kept(), 'Look')
  shot('1-quit-cancelled')
})
await step('2', '⌘Q, then Leave without', 'the app ends; the word is not there at the next start', async (see) => {
  const id = await unsaved('Step 2')
  mac.quitKey()
  see('questions', await asks(), 1)
  await press('Leave without')
  see('the app', await ended(), /^ended/)
  await again(id, see, 'Look')
  shot('2-next-start')
})
await step('3', '⌘Q, then Save and leave', 'the app ends; the word is there at the next start', async (see) => {
  const id = await unsaved('Step 3')
  mac.quitKey()
  see('questions', await asks(), 1)
  await press('Save and leave')
  see('the app', await ended(), /^ended/)
  await again(id, see, 'Look twice')
  shot('3-next-start')
})
await step('4', 'The red button, then Cancel; the red button again, then Leave without', 'the same question; Cancel keeps the window and the word; Leave without closes the window', async (see) => {
  const id = await unsaved('Step 4')
  mac.redButton()
  await asked(see, '4-red-button-asks')
  await press('Cancel')
  see('the question closes', await within('closed', async () => (await page()).questions === 0, 5000), true)
  see('the task says', (await page()).words, 'Look twice')
  see('windows', mac.windows(), 1)
  mac.redButton()
  see('questions, the second time', await asks(), 1)
  await press('Leave without')
  see('the window closes', await within('closed', () => mac.windows() === 0), true)
  await wait(2000)
  see('the app, once its window is closed', mac.runs() ? 'still runs' : 'ended')
  await again(id, see, 'Look')
})
await step('5', 'The red button, then ⌘Q while it asks, then Leave without', 'one question, never two; then the window closes', async (see) => {
  const id = await unsaved('Step 5')
  mac.redButton()
  see('questions', await asks(), 1)
  mac.quitKey()
  await wait(2000)
  see('the app after ⌘Q', mac.runs() ? 'runs' : 'ended', 'runs')
  see('questions after ⌘Q', (await page()).questions, 1)
  see('the most at once', (await trial('state')).most, 1)
  shot('5-both')
  await press('Leave without')
  see('the window closes', await within('closed', () => mac.windows() === 0), true)
  await again(id, see, 'Look')
})
await step('5b', 'The other order: ⌘Q, then the red button while it asks, then Leave without', 'one question, never two; then the app ends', async (see) => {
  const id = await unsaved('Step 5b')
  mac.quitKey()
  see('questions', await asks(), 1)
  mac.redButton()
  await wait(2000)
  see('the app after the red button', mac.runs() ? 'runs' : 'ended', 'runs')
  see('questions after the red button', (await page()).questions, 1)
  see('the most at once', (await trial('state')).most, 1)
  await press('Leave without')
  see('the app', await ended(), /^ended/)
  await again(id, see, 'Look')
})
let dockMenu = false
await step('6', 'Quit in the menu of the Dock, then Leave without', 'the same question; then the app ends', async (see) => {
  const id = await unsaved('Step 6')
  mac.dockQuit()
  dockMenu = true
  await asked(see, '6-dock-asks')
  await press('Leave without')
  see('the app', await ended(), /^ended/)
  await again(id, see, 'Look')
})
/* the menu of the Dock could not be used: the message that it sends, so that the app itself is tried */
if (!dockMenu)
  await step('6b', 'The menu of the Dock could not be opened here: the quit message that it sends, sent by a script, then Leave without', 'the same question; then the app ends', async (see) => {
    const id = await unsaved('Step 6b')
    mac.systemQuit()
    await asked(see, '6b-quit-message-asks')
    await press('Leave without')
    see('the app', await ended(), /^ended/)
    await again(id, see, 'Look')
  })
await step('7', 'The menu of the app is read, then its Quit row is chosen, then Cancel', 'one row, "Quit Diazo", with ⌘Q; it asks the same question', async (see) => {
  await unsaved('Step 7')
  const rows = mac.menu().filter(([name]) => name?.startsWith('Quit'))
  /* the modifiers read 0 when ⌘ is the only key held */
  see('the rows that quit', rows.map(([name, key, held]) => `${name}, ${held === '0' ? '⌘' : `keys ${held} + `}${key}`), ['Quit Diazo, ⌘Q'])
  mac.menuQuit('Quit Diazo')
  see('questions', await asks(), 1)
  await press('Cancel')
  see('the question closes', await within('closed', async () => (await page()).questions === 0, 5000), true)
  see('the app', mac.runs() ? 'runs' : 'ended', 'runs')
  see('the task says', (await page()).words, 'Look twice')
})
await step('8', 'Save is pressed first, then ⌘Q', 'the app ends at once, with no question; the word is there at the next start', async (see) => {
  const id = await unsaved('Step 8')
  await press('Save', 'header')
  await until('it is saved', async () => !(await page()).saveLit && (await kept()) === 'Look twice')
  await wait(1000)
  await trial('forget', {})
  mac.quitKey()
  const end = await ended()
  see('the app', end, /^ended/)
  /* a page that is asked and never answers is left after five seconds: this one was not asked */
  see('in less than 4 s', Number(end.match(/[\d.]+/)?.[0] ?? 99) < 4, true)
  see('questions seen', (await trial('state')).most, 0)
  await again(id, see, 'Look twice')
})
await step('9', '**The side of the page alone.** No update exists here: the page gets the event that the app sends when one is ready. Then "Restart to update" on the card, then Cancel', 'the card; the question; after Cancel no restart, and the card and the word are still there', async (see) => {
  await unsaved('Step 9')
  const before = mac.which()
  /* 15 s after its start the app reads the real feed, finds nothing newer, and takes any card down: after that */
  await wait(30_000)
  await trial('do', { update: true })
  see('the card is there', await within('the card', async () => (await page()).card, 5000), true)
  await press('Restart to update', 'section')
  see('questions', await asks(), 1)
  shot('9-update-asks')
  await press('Cancel')
  see('the question closes', await within('closed', async () => (await page()).questions === 0, 5000), true)
  await wait(2000)
  see('the same app still runs', mac.runs() && mac.which() === before, true)
  see('the card is still there', (await page()).card, true)
  see('the task says', (await page()).words, 'Look twice')
})

say('')
say(wrong ? `**${wrong} not as wanted.**` : '**Every step is as wanted.**')
say('')
say(`Played in ${Math.round((Date.now() - from) / 1000)} s.`)
try { mac.stop() } catch { /* the runner is thrown away */ }
process.exit(wrong ? 1 : 0)
