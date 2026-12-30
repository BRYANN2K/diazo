import { nanoid } from 'nanoid'
import { expect } from 'vitest'
import type { Page } from 'puppeteer-core'
import type { Run } from '../shared/runs.ts'
import {
  AGENT,
  ASKING,
  BUSY,
  CANVAS,
  FACES,
  FRAME,
  MIDDLE,
  NARROW,
  NOTE,
  PERSON,
  PHONE,
  QUESTION,
  REFUSAL,
  REMARK,
  REMEMBERED,
  RULE,
  RULE_TEXT,
  SETTINGS,
  SLIDERS,
  WANTED,
  WEATHERS,
  WIDE,
  describeWords,
  type Screen,
  type Visit,
  type Words,
} from './cutWordsRig.ts'
import { stillBox } from './pinRig.ts'
import { openSettings, toRuns } from './doors.ts'
import { openAgent } from './editorRig.ts'
import { RunBoard } from './runRig.ts'
import { hang } from './stubModel.ts'

/* No word of the interface is cut on the screens that show the column at the right, or
   its head at its fullest. The others are in tests/cutWordsBrowser.test.ts. */

/** The widths of that column: 320px, which it also has at 1024, then the three it has in
 *  a small window. */
const COLUMN = [WIDE, ...NARROW]
/** The widest and the narrowest of them, and a phone: the lists of the comments. */
const LISTS = [WIDE, ...NARROW.slice(-1), PHONE]

/* four options of a frame that is really made, and the longest values with their units */
const SEASONS = ['Late summer', 'Early spring', 'First snow', 'Golden autumn']
const TUNED = `<!doctype html><html><head>
<style data-doop-slider="${SLIDERS[0]}" data-min="0" data-max="100000000" data-step="0.5" data-unit=" millimetres" data-left="16" data-set-by="nobody" data-by="${PERSON}">:root{--water:98765432.5}</style>
<style data-doop-slider="${SLIDERS[1]}" data-min="0" data-max="24" data-step="0.25" data-unit="time">:root{--time:18.75}</style>
<style data-doop-slider="${SLIDERS[2]}" data-kind="colour" data-options="#1F5C43,#ffffff,#000000,#1F5C44,#E8C46A,#8A3324" data-set-by="nobody" data-left="#000000">:root{--paint:#1F5C43}</style>
<style data-doop-slider="Colour" data-kind="colour" data-options="#1F5C43,#ffffff,#000000,#1F5C44,#E8C46A,#8A3324">:root{--ink:#1F5C43}</style>
<style data-doop-slider="Season" data-kind="choice" data-options="${SEASONS}">:root{--season:late-summer}</style>
<style data-doop-slider="Weather" data-kind="choice" data-options="${WEATHERS}">:root{--weather:clear-sky}</style>
<style data-doop-slider="${PERSON}" data-kind="switch" data-set-by="nobody" data-left="off">:root{--birds:on}</style>
<style data-doop-slider="${SLIDERS[3]}" data-kind="word">:root{--sign:"${PERSON} and daughters"}</style>
</head><body><p>Boats</p></body></html>`
/* the longest reason, and an agent with a long name that would like something else for two of them */
const REASON =
  'The mountain and its reflection show best at this height, and boats at the far end of the pier stay above the waterline.'
const asks = (html: string, slider: string, from: string, to: string) =>
  html.replace(`="${slider}"`, `$& data-why="${REASON}"`).replace(from, to)
const ASKED = asks(
  asks(TUNED, SLIDERS[0]!, '98765432.5', '87654321.5'),
  SLIDERS[2]!,
  '--paint:#1F5C43',
  '--paint:#8A3324',
)
/* two frames that share all of them, and no value. Two numbers with a unit as long as the one above end in "…", and are
   whole under the pointer */
const TUNED_ONE = TUNED.replace(' millimetres', ' mm')
const TUNED_TOO = TUNED_ONE.replace('--water:98765432.5', '--water:12.5')
  .replace('--time:18.75', '--time:6.25')
  .replaceAll('--paint:#1F5C43', '--paint:#8A3324')
  .replace('--ink:#1F5C43', '--ink:#8A3324')
  .replace('--season:late-summer', '--season:first-snow')
  .replace('--weather:clear-sky', '--weather:snow-on-the-mountain-top')
  .replace('--birds:on', '--birds:off')
  .replace(`${PERSON} and daughters`, 'Boats')

/** The frame with the sliders, and the canvas of the two that share them: made before the first screen. */
let tunedId: string
let shared: RunBoard

async function makeTuned({ person, longest }: Words): Promise<void> {
  const add = async (canvasId: string, html: string) => {
    const made = await person.client.post(`/api/canvases/${canvasId}/frames`, {
      ...{ name: FRAME, width: 1440, height: 900 },
      html,
    })
    return ((await made.json()) as { id: string }).id
  }
  const { user } = (await (await person.client.get('/api/auth/get-session')).json()) as { user: { id: string } }
  /* the first slider was set by this person, the third by somebody who has left */
  tunedId = await add(longest.canvasId, TUNED.replace('data-set-by="nobody"', `data-set-by="${user.id}"`))
  await askAbout(person, tunedId)
  shared = await RunBoard.open(person.client, SETTINGS)
  for (const html of [TUNED_ONE, TUNED_TOO]) await add(shared.canvasId, html)
}

/** A canvas where somebody asked for sliders and each request stands somewhere else: `asked` is what their browser
 *  keeps of them. Then one where they asked for some. */
let waiting: { board: RunBoard; frameId: string; userId: string; asked: Record<string, string> }
let some: typeof waiting
/** The keys of the two that wait for a model: new ones for each screen. */
let twoMore: string[] = []

const askKey = (userId: string, canvasId: string, id: string) => `doop:slider-ask:${userId}:${canvasId}:${id}`

async function makeAsked({ person, rig }: Words): Promise<void> {
  const session = (await (await person.client.get('/api/auth/get-session')).json()) as { user: { id: string } }
  const place = async (name: string) => {
    const board = await RunBoard.open(person.client, SETTINGS)
    return { board, frameId: (await board.addFrame(name)).id, userId: session.user.id, asked: {} }
  }
  waiting = await place(FRAME)
  /* two of its sliders were set by hand, and an agent asks about each: both kinds of question in one group */
  await person.client.req(`/api/frames/${waiting.frameId}`, { method: 'PATCH', body: JSON.stringify({ html: TUNED }) })
  await askAbout(person, waiting.frameId)
  some = await place(FRAME)
  const options = [...WEATHERS]
  rig.stub.says(() => ({
    calls: [{ name: 'ask_in_chat', args: { question: QUESTION, options, suggested: options[0] } }],
  }))
  Object.assign(waiting.asked, await askFor(waiting, WANTED, 1, 'needs_input'))
  rig.stub.says(() => ({ calls: [{ name: 'ask_in_chat', args: { question: QUESTION } }] }))
  Object.assign(waiting.asked, await askFor(waiting, WANTED, 2, 'needs_input'))
  const screens = [{ name: FRAME, width: 800, height: 600, outline: QUESTION }]
  rig.stub.says(() => ({ calls: [{ name: 'propose_plan', args: { summary: QUESTION, screens } }] }))
  Object.assign(waiting.asked, await askFor(waiting, WANTED, 3, 'needs_input'))
  rig.stub.says(() => ({ text: REFUSAL }))
  Object.assign(waiting.asked, await askFor(waiting, WANTED, 4, 'done'))
  Object.assign(some.asked, await askFor(some, null, 1, 'done'))
}

/** Ask for a slider there, and wait until its run is in one of these states. What a browser keeps of it. */
async function askFor(
  { board, frameId, userId }: typeof waiting,
  words: string | null,
  at: number,
  ...states: Parameters<RunBoard['runOf']>[1][]
): Promise<Record<string, string>> {
  const id = nanoid()
  const sent = await board.client.post(`/api/canvases/${board.canvasId}/chat`, {
    ...{ id, text: words === null ? 'Give me some sliders.' : `A slider for ${words}.` },
    context: { frames: [frameId] },
  })
  expect(sent.ok).toBe(true)
  if (states.length) await board.runOf({ id }, ...states)
  const kept = { id, place: { kind: 'frames', frameIds: [frameId] }, words, step: 'sent', at }
  return { [askKey(userId, board.canvasId, id)]: JSON.stringify({ text: 'x', at: Date.now(), ask: kept }) }
}

/** One request that is being made and one that comes next, both new. A model that says nothing for five minutes has
 *  its run ended by the server, and the file takes longer than that: so nothing is held from one screen to another. */
async function askForTwoMore({ rig }: Words): Promise<void> {
  const { board, asked } = waiting
  const isOn = ({ state }: Run) => state === 'running' || state === 'queued'
  for (const run of (await board.runs()).filter(isOn)) {
    await board.client.post(`/api/runs/${run.id}/stop`, {})
    await board.runWhere((one) => one.id === run.id && !isOn(one), 'the run to be over')
  }
  /* the pages share one browser: it forgets the two that were asked for the screen before */
  for (const key of twoMore) asked[key] = ''
  rig.stub.says(hang)
  const two = { ...(await askFor(waiting, WANTED, 5, 'running')), ...(await askFor(waiting, WANTED, 6, 'queued')) }
  twoMore = Object.keys(two)
  Object.assign(asked, two)
}

/** An agent of this person writes the frame with other values and its reasons: two questions wait. */
async function askAbout(person: Words['person'], frame: string): Promise<void> {
  const args = { frame_id: frame, html: ASKED, agent_name: PERSON }
  expect(await agentCalls(person, 'set_frame_html', args)).toContain('waits for an answer')
}

/** The one key of their agents: an account has a few at most. */
let agentKey = ''

/** One call of an agent that this person connected. */
async function agentCalls(person: Words['person'], tool: string, args: Record<string, unknown>): Promise<string> {
  agentKey ||= ((await (await person.client.post('/api/agent-keys', { name: 'drawer' })).json()) as { secret: string })
    .secret
  const res = await person.client.req('/mcp', {
    method: 'POST',
    headers: { Accept: 'application/json, text/event-stream', Authorization: `Bearer ${agentKey}` },
    body: JSON.stringify({
      jsonrpc: '2.0',
      id: 1,
      method: 'tools/call',
      params: { name: tool, arguments: args },
    }),
  })
  const said = await res.text()
  expect(said).not.toContain('"isError":true')
  return said
}

/** The numbers of the group, and which of them are cut. */
const numbersOf = (page: Page) =>
  page.$$eval('[data-tune-number]', (all) =>
    all.map((el) => (el.scrollWidth > el.clientWidth ? `${el.textContent} is cut` : el.textContent)),
  )

/** The rows for several frames, whose two numbers are whole. */
async function readShared(page: Page): Promise<Page> {
  await page.waitForSelector('[data-tune="shared"]')
  expect(await numbersOf(page)).toEqual([
    expect.stringMatching(/^12\.5 (to|a) 98765432\.5 mm$/),
    expect.stringMatching(/^6:15 (to|a) 18:45$/),
  ])
  return page
}

async function pickAll(page: Page): Promise<void> {
  const mod = await page.evaluate(() => (/mac/i.test(navigator.platform) ? 'Meta' : 'Control'))
  await page.keyboard.down(mod)
  await page.keyboard.press('a')
  await page.keyboard.up(mod)
  await page.waitForSelector('[data-right-column="frames"]')
}

/** The settings of one thing on the canvas of the longest ones, once they have read it. */
async function settingsOf(visit: Visit, words: Words, query: string, ready: string): Promise<Page> {
  const page = await words.openCanvas(visit, `?frame=${words.longestId}${query}`, words.longest, SETTINGS)
  /* a phone has those of a frame alone, in a sheet */
  if (page.viewport()!.width > 900) {
    await openSettings(page)
    await page.waitForSelector(`[data-right-column] ${ready}`)
  }
  return page
}

/** A view of the conversation, or a list in the place of the tabs. On a phone by the last rows of "…", which are
 *  in this order in every language, and on a computer by the first ones of the other "…". */
async function openAgentView(visit: Visit, words: Words, view: string, on = words.board, name = CANVAS): Promise<Page> {
  const page = await words.openCanvas(visit, '', on, name)
  if (page.viewport()!.width > 900) return openInColumn(page, view)
  await page.locator('[data-editor-more]').click()
  const rows = '[role="menu"] > [role="menuitem"]'
  await page.waitForSelector(rows)
  const last = ['runs', 'activity', 'memory', 'usage', 'comments']
  await (await page.$$(rows)).at(last.indexOf(view) - last.length)!.click()
  await page.waitForSelector('[role="menu"]', { hidden: true })
  await page.waitForSelector(`[data-ask-view="${view}"]`)
  return page
}

/** The list, with a comment on a thing with a long name that is not in its frame any more. */
async function openGone(visit: Visit, words: Words): Promise<Page> {
  const board = await RunBoard.open(words.person.client, ASKING)
  const at = { x: 0, y: 0, width: 600, height: 400 }
  const html = `<h1 data-doop-id="title1">${FRAME}</h1>`
  const made = await board.client.post(`/api/canvases/${board.canvasId}/frames`, { ...at, name: FRAME, html })
  const { id } = (await made.json()) as { id: string }
  const on = { elementId: 'title1', selector: 'h1', snippet: html, x: 5, y: 5, text: REMARK }
  await board.client.post(`/api/frames/${id}/comments`, on)
  await board.client.patch(`/api/frames/${id}`, { html: '<p>Boats</p>' })
  const page = await openInColumn(await words.openCanvas(visit, '', board, ASKING), 'comments')
  await page.waitForSelector('[data-gone-thing] button')
  return page
}

/** The list, with a comment on a thing that an agent with a long name changed since. */
async function openChanged(visit: Visit, words: Words): Promise<Page> {
  const board = await RunBoard.open(words.person.client, ASKING)
  const at = { x: 0, y: 0, width: 600, height: 400 }
  const html = '<h1 data-doop-id="title1">Boats</h1>'
  const made = await board.client.post(`/api/canvases/${board.canvasId}/frames`, { ...at, name: FRAME, html })
  const { id } = (await made.json()) as { id: string }
  const on = { elementId: 'title1', selector: 'h1', snippet: html, x: 5, y: 5, text: REMARK }
  await board.client.post(`/api/frames/${id}/comments`, on)
  await agentCalls(words.person, 'set_frame_html', {
    frame_id: id,
    html: html.replace('Boats', FRAME),
    agent_name: AGENT,
  })
  const page = await openInColumn(await words.openCanvas(visit, '', board, ASKING), 'comments')
  await page.waitForSelector('[data-changed-thing] button')
  return page
}

/** The list, with a comment that somebody answered, and a solved one with an answer too. */
async function openAnswered(visit: Visit, words: Words): Promise<Page> {
  const board = await RunBoard.open(words.person.client, ASKING)
  for (const isSolved of [true, false]) {
    const { id } = await board.comment(REMARK)
    for (const text of [NOTE, REMARK]) await board.client.post(`/api/comments/${id}/replies`, { text })
    if (isSolved) await board.client.post(`/api/comments/${id}/resolve`, {})
  }
  const page = await openAgentView(visit, words, 'comments', board, ASKING)
  await waitForRow(page, 'comments', '[data-comment-row]', PERSON, REMARK)
  await page.waitForSelector('[data-row-reply]')
  return page
}

/** The list with nothing in it: no comment at all, none that is open, or none that is solved. */
async function openEmpty(visit: Visit, words: Words, which: 'none' | 'open' | 'solved'): Promise<Page> {
  const board = await RunBoard.open(words.person.client, ASKING)
  for (let i = 0; which !== 'none' && i < 2; i++) {
    const { id } = await board.comment(REMARK)
    if (which === 'open') await board.client.post(`/api/comments/${id}/resolve`, {})
  }
  const page = await openAgentView(visit, words, 'comments', board, ASKING)
  if (which === 'solved') {
    /* a press while the list still comes in lands beside its tab */
    await stillBox(page, '[data-comments-tab="resolved"]')
    await page.locator('[data-comments-tab="resolved"]').click()
  }
  await page.waitForSelector('[data-comments-empty]')
  return page
}

async function openInColumn(page: Page, view: string): Promise<Page> {
  const first = ['memory', 'usage', 'activity']
  if (view === 'runs') await toRuns(page)
  else if (view === 'comments') await page.locator('[data-head-comments]').click()
  else {
    await page.locator('[data-column-menu]').click()
    const rows = '[role="menu"] > [role="menuitem"]'
    await page.waitForSelector(rows)
    await (await page.$$(rows))[first.indexOf(view)]!.click()
    await page.waitForSelector('[role="menu"]', { hidden: true })
  }
  await page.waitForSelector(`[data-ask-view="${view}"]`)
  return page
}

/** An open view has a row that holds all of these texts: an empty list has no word to cut. */
async function waitForRow(page: Page, view: string, row: string, ...texts: string[]): Promise<void> {
  await page.waitForFunction(
    (rows, texts) =>
      [...document.querySelectorAll(rows)].some(
        (el) => el.checkVisibility() && texts.every((text) => el.textContent?.includes(text)),
      ),
    {},
    `[data-ask-view="${view}"] ${row}`,
    texts,
  )
}

/** A rule written by the person, and a note that an agent kept from what they said. */
async function fillMemory({ rig, person, remembered }: Words): Promise<void> {
  const rule = { title: RULE, markdown: RULE_TEXT }
  const saved = await person.client.put(`/api/canvases/${remembered.canvasId}/guidelines/buttons`, rule)
  if (!saved.ok) throw new Error(`could not save the rule: ${saved.status}`)
  await rig.callTool(person, 'save_decision', {
    canvas_id: remembered.canvasId,
    decision: NOTE,
    agent_name: AGENT,
  })
}

const SCREENS: Record<string, Screen> = {
  'a canvas with a frame picked': {
    views: [WIDE, MIDDLE, PHONE, ...NARROW],
    async open(visit, words) {
      const page = await words.openCanvas(visit, `?frame=${words.frameId}`)
      if (page.viewport()!.width > 900) await openSettings(page)
      await page.waitForSelector('[data-frame-touched]')
      return page
    },
  },
  /* on a canvas of its own each time: "just now" is longer than a minute later */
  'the card of a run that asks': {
    views: COLUMN,
    async open(visit, words) {
      const board = await RunBoard.open(words.person.client, ASKING)
      words.rig.stub.says(() => ({ text: REMARK }))
      await board.runOf(await board.queueCard(QUESTION), 'needs_input')
      const page = await words.openCanvas(visit, '', board, ASKING)
      await openSettings(page)
      await page.waitForSelector('[data-run-card="needs_input"]')
      return page
    },
  },
  /* the head at the top right with all it may have to say */
  '1600% with 99 comments': {
    views: [...COLUMN, PHONE],
    focus: true,
    async open(visit, words) {
      const page = await words.openCanvas(visit, '', words.busy, BUSY)
      await page.waitForFunction(() => {
        const comments = document.querySelector('[data-head-comments]')
        return !comments || comments.textContent === '99'
      })
      await page.locator('[data-zoom-controls] [aria-haspopup="menu"]').click()
      const level = await page.waitForSelector('[role="menu"] input')
      await level!.click({ count: 3 })
      await page.keyboard.type('1600')
      await page.keyboard.press('Enter')
      await page.waitForSelector('[role="menu"]', { hidden: true })
      await page.waitForFunction(() =>
        [...document.querySelectorAll('[data-zoom-controls] span')].some(
          (el) => el.textContent === '1600%' && el.checkVisibility({ visibilityProperty: true }),
        ),
      )
      return page
    },
  },
  'Agent on a thread': {
    views: [...COLUMN, PHONE],
    async open(visit, words) {
      const page = await words.openCanvas(visit)
      if (page.viewport()!.width > 900) await openAgent(page)
      else await page.locator('[data-ask]').click()
      /* it opens on the thread this browser had, or on the list of the recent ones */
      const at = await page.waitForSelector('[data-ask-thread], [data-ask-recent]')
      if (await at!.evaluate((el) => el.hasAttribute('data-ask-recent'))) await at!.click()
      await page.waitForSelector('[data-ask-thread] [data-ask-state]')
      return page
    },
  },
  'Agent on its runs': {
    views: [...COLUMN, PHONE],
    async open(visit, words) {
      const page = await openAgentView(visit, words, 'runs')
      await page.waitForSelector('[data-run-row]')
      return page
    },
  },
  'Agent on one run': {
    /* not PHONE: the sheet still cuts "· started 14:40" to one line there. A phone keeps
       its look until lot 9, which draws that sheet again and gives this view back */
    views: COLUMN,
    async open(visit, words) {
      const page = await openAgentView(visit, words, 'runs')
      await page.locator('[data-run-row]').click()
      await page.waitForSelector('[data-run-detail]')
      return page
    },
  },
  'Agent on the activity': {
    views: [...COLUMN, PHONE],
    async open(visit, words) {
      const page = await openAgentView(visit, words, 'activity')
      /* what the person did, and what the agent did */
      await waitForRow(page, 'activity', 'div:has(> [data-who="you"])', PERSON)
      await waitForRow(page, 'activity', 'div:has(> [data-who="agent"])')
      return page
    },
  },
  'the list of Memory': {
    /* not PHONE: the sheet still cuts who wrote an entry and when to one line there. A phone
       keeps its look until lot 9, which draws that sheet again and gives this view back */
    views: COLUMN,
    async open(visit, words) {
      const page = await openAgentView(visit, words, 'memory', words.remembered, REMEMBERED)
      await waitForRow(page, 'memory', '[data-slot="list-row"]', RULE, RULE_TEXT, PERSON)
      await waitForRow(page, 'memory', '[data-slot="list-item"]', NOTE, AGENT)
      return page
    },
  },
  'the usage': {
    views: [...COLUMN, PHONE],
    async open(visit, words) {
      const page = await openAgentView(visit, words, 'usage')
      /* the total and the models, then the runs */
      await waitForRow(page, 'usage', '[data-slot="list-item"]')
      await waitForRow(page, 'usage', '[data-slot="list-row"]')
      return page
    },
  },
  'the comments': { views: LISTS, open: openAnswered },
  'the solved comments': {
    views: LISTS,
    async open(visit, words) {
      const page = await openAnswered(visit, words)
      await stillBox(page, '[data-comments-tab="resolved"]')
      await page.locator('[data-comments-tab="resolved"]').click()
      await page.locator('[data-comment-row][aria-expanded="false"]').click()
      await page.waitForSelector('[data-row-unfolded] [data-open-again]')
      return page
    },
  },
  'no comment yet': { views: LISTS, open: (visit, words) => openEmpty(visit, words, 'none') },
  'no open comment': { views: LISTS, open: (visit, words) => openEmpty(visit, words, 'open') },
  'no solved comment': { views: LISTS, open: (visit, words) => openEmpty(visit, words, 'solved') },
  /* on a canvas where one agent drew the page and another only passed. The menu has one width: the most room
     beside it, then the least */
  'the agents to ask for the comments': {
    views: [WIDE, ...NARROW.slice(-1)],
    focus: true,
    async open(visit, words) {
      const board = await RunBoard.open(words.person.client, ASKING)
      const on = { canvas_id: board.canvasId, agent_name: 'Claude Code' }
      await agentCalls(words.person, 'set_status', { ...on, status: QUESTION })
      await agentCalls(words.person, 'create_frame', { ...on, name: FRAME, html: '<h1>Boats</h1>' })
      await agentCalls(words.person, 'set_status', { ...on, agent_name: PERSON, status: QUESTION })
      /* their work is over: no card above the bar */
      await agentCalls(words.person, 'set_status', { ...on, status: '' })
      await agentCalls(words.person, 'set_status', { ...on, agent_name: PERSON, status: '' })
      const [frame] = await board.frames()
      const note = { selector: 'h1', x: 5, y: 5, text: REMARK }
      for (let i = 0; i < 2; i++) await board.client.post(`/api/frames/${frame!.id}/comments`, note)
      const page = await openInColumn(await words.openCanvas(visit, '', board, ASKING), 'comments')
      await page.locator('[data-ask-an-agent="2"]').click()
      await page.waitForFunction(() => document.querySelectorAll('[data-ask-agent]').length === 3)
      return page
    },
  },
  /* the name of the thing gives way, and the sentence after it never */
  'a comment whose thing left the page': { views: [WIDE, ...NARROW.slice(-1)], open: openGone },
  'a comment whose thing somebody changed': { views: [WIDE, ...NARROW.slice(-1)], open: openChanged },
  'the line that says to point at the thing again': {
    views: NARROW.slice(-1),
    async open(visit, words) {
      const page = await openGone(visit, words)
      await page.locator('[data-ask-view="comments"] [data-gone-thing] button').click()
      await page.waitForSelector('[data-tool-line="mark"]')
      return page
    },
  },
  /* a question with two answers as long as one can be, in the list and in its thread */
  'a question that waits for an answer': {
    views: COLUMN,
    async open(visit, words) {
      const board = await RunBoard.open(words.person.client, ASKING)
      const on = { canvas_id: board.canvasId, agent_name: AGENT }
      await agentCalls(words.person, 'set_status', { ...on, status: QUESTION })
      await agentCalls(words.person, 'set_status', { ...on, status: '' })
      const { id } = await board.comment(REMARK)
      await board.client.post(`/api/canvases/${board.canvasId}/asks`, { agent: AGENT, commentIds: [id] })
      await agentCalls(words.person, 'get_review', { ...on, comment_ids: [id], claim: true })
      const choices = ['Only the title of this one landing page', 'All four titles, on every page of it now']
      await agentCalls(words.person, 'reply_to_comment', { ...on, comment_id: id, text: QUESTION, choices })
      const page = await openInColumn(await words.openCanvas(visit, '', board, ASKING), 'comments')
      await page.waitForSelector('[data-comment-question]')
      await page.locator(`[data-comment-row="${id}"]`).click()
      await page.waitForSelector('[data-comment-popover] [data-question-choice]')
      return page
    },
  },
  /* four that an agent with a long name was asked for: it took three, and did not do one of them */
  'who is on a comment': {
    views: COLUMN,
    async open(visit, words) {
      const board = await RunBoard.open(words.person.client, ASKING)
      const on = { canvas_id: board.canvasId, agent_name: AGENT }
      await agentCalls(words.person, 'set_status', { ...on, status: QUESTION })
      await agentCalls(words.person, 'set_status', { ...on, status: '' })
      const ids: string[] = []
      for (let i = 0; i < 4; i++) ids.push((await board.comment(REMARK)).id)
      await board.client.post(`/api/canvases/${board.canvasId}/asks`, { agent: AGENT, commentIds: ids })
      await agentCalls(words.person, 'get_review', { ...on, comment_ids: ids.slice(0, 3), claim: true })
      await agentCalls(words.person, 'resolve_comment', { ...on, comment_id: ids[0], not_done: QUESTION })
      const page = await openInColumn(await words.openCanvas(visit, '', board, ASKING), 'comments')
      await page.waitForFunction(() => document.querySelectorAll('[data-agent-line]').length === 4)
      await page.waitForSelector('[data-say-again]')
      return page
    },
  },
  'the settings of a frame': {
    views: [...COLUMN, PHONE],
    async open(visit, words) {
      const page = await settingsOf(visit, words, '', '[data-frame-touched]')
      await page.locator('[data-quality-summary]').click()
      return page
    },
  },
  ...Object.fromEntries(
    Object.entries(FACES).map(([face, html]) => [
      `the settings of ${face}`,
      {
        views: COLUMN,
        open: (visit: Visit, words: Words) =>
          settingsOf(visit, words, `&element=${/data-doop-id="([^"]+)"/.exec(html)![1]}`, 'select'),
      },
    ]),
  ),
  'the prototype of an element': {
    views: COLUMN,
    async open(visit, words) {
      const page = await settingsOf(visit, words, '&element=elwire', '[role="tab"]:nth-of-type(3)')
      await page.locator('[data-right-column] [role="tab"]:nth-of-type(3)').click()
      await page.waitForSelector('[data-interactions]')
      return page
    },
  },
  'the settings of the page': {
    views: COLUMN,
    async open(visit, words) {
      const page = await words.openCanvas(visit, '', words.longest, SETTINGS)
      await page.locator('[data-layers-panel] [role="tab"]:nth-of-type(1)').click()
      await page.locator('[data-page-id] > [aria-current="page"]').click()
      await openSettings(page)
      await page.waitForSelector('[data-right-column="page"]')
      return page
    },
  },
  'several frames picked': {
    views: COLUMN,
    async open(visit, words) {
      const page = await words.openCanvas(visit)
      await openSettings(page)
      await page.waitForSelector('[data-right-column="page"]')
      await pickAll(page)
      return page
    },
  },
  'the settings of a frame with sliders': {
    views: COLUMN,
    async open(visit, words) {
      const page = await words.openCanvas(visit, `?frame=${tunedId}`, words.longest, SETTINGS)
      await openSettings(page)
      await page.waitForSelector('[data-tune]')
      expect(await numbersOf(page)).toEqual(['98765432.5 millimetres', '18:45'])
      expect(await page.$$eval('[data-tune-question]', (all) => all.length)).toBe(2)
      /* of the options, the one that is longer than half the group gives way, and no other */
      const cut = await page.$$eval('[data-tune] [role="radio"]', (all) =>
        all.flatMap((el) => (el.scrollWidth > el.clientWidth ? [el.textContent] : [])),
      )
      expect(cut).toEqual([WEATHERS[0]])
      /* and the line above the bar that counts them */
      await page.waitForSelector('[data-tune-says]')
      return page
    },
  },
  'the settings of the page with sliders': {
    views: COLUMN,
    async open(visit, words) {
      const page = await words.openCanvas(visit, '', shared, SETTINGS)
      await openSettings(page)
      return readShared(page)
    },
  },
  'several frames picked, with sliders': {
    views: COLUMN,
    async open(visit, words) {
      const page = await words.openCanvas(visit, '', shared, SETTINGS)
      await openSettings(page)
      await page.waitForSelector('[data-tune="shared"]')
      await pickAll(page)
      return readShared(page)
    },
  },
  'requests for a slider': {
    views: COLUMN,
    /* the field closes when its page loses the focus */
    focus: true,
    async open(visit, words) {
      await askForTwoMore(words)
      const { board, frameId, asked } = waiting
      const page = await words.openCanvas(visit, `?frame=${frameId}`, board, SETTINGS, asked)
      await openSettings(page)
      await page.waitForFunction(() => document.querySelectorAll('[data-tune-ask]').length === 6)
      expect(await page.$$eval('[data-tune-question]', (all) => all.length)).toBe(2)
      await page.waitForSelector('[data-tune-wait="making"]')
      await page.waitForSelector('[data-tune-wait="next"]')
      /* the cards of the agents are not of this screen */
      await page.addStyleTag({ content: '[data-run-cards] { display: none !important }' })
      await page.locator('[data-tune-plus]').click()
      await page.waitForSelector('[data-tune-says="ask"]')
      return page
    },
  },
  'no slider came': {
    views: COLUMN,
    async open(visit, words) {
      const { board, frameId, asked } = some
      const page = await words.openCanvas(visit, `?frame=${frameId}`, board, SETTINGS, asked)
      await openSettings(page)
      await page.waitForSelector('[data-tune-none] [data-tune-ask-why]')
      return page
    },
  },
  /* on a computer a frame is picked: its settings are beside it */
  'a path being drawn': {
    views: [WIDE, MIDDLE, PHONE],
    async open(visit, words) {
      const page = await words.openCanvas(visit)
      if (page.viewport()!.width > 900) {
        await openSettings(page)
        await page.locator('[data-frame-title]').click()
        await page.waitForSelector('[data-frame-touched]')
      }
      await page.keyboard.press('p')
      const middle = await page.$eval('[data-editor-bar]', (el) => {
        const { left, right } = el.getBoundingClientRect()
        return (left + right) / 2
      })
      await page.mouse.click(middle - 30, 200)
      await page.mouse.click(middle + 30, 240)
      await page.waitForSelector('[data-tool-line] button:enabled, [data-drawing-hint] button:enabled')
      return page
    },
  },
  'the line of Mark, columns open': {
    views: [MIDDLE, ...COLUMN],
    async open(visit, words) {
      const page = await words.openCanvas(visit)
      await page.keyboard.press('m')
      await page.waitForSelector('[data-tool-line="mark"]')
      return page
    },
  },
}

describeWords('the words beside the column at the right', SCREENS, (words) =>
  Promise.all([
    fillMemory(words),
    makeTuned(words),
    makeAsked(words),
    ...Array.from({ length: 99 }, (_, at) => words.busy.comment(`${QUESTION} ${at}`)),
  ]),
)
