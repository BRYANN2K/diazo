import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { Actor, ServerMessage } from '../shared/types.ts'
import type { RunEvent } from '../shared/runs.ts'

/* Outside agents as runs (docs/runs.md, Outside agents): an MCP agent's
   set_status lines and frame edits become an `external` run, and it can
   claim a queued board card, work it as that card's run and finish it.
   Real store, actions and run registry in one process; only Postgres and the
   resident's model loop are stubbed. */
vi.mock('../server/db/persist.ts', () => ({
  saveTask: () => {},
  saveFeedback: () => {},
  saveComment: () => {},
  saveActivity: () => {},
  saveDecision: () => {},
  saveProposal: () => {},
  saveCanvas: () => {},
  saveFrame: () => {},
  saveFrameVersion: () => {},
}))
vi.mock('../server/resident.ts', () => ({ onFeedback: () => {}, onCardStopped: () => {} }))

const actions = await import('../server/actions.ts')
const runs = await import('../server/runs.ts')
const externalRuns = await import('../server/externalRuns.ts')
const { buildMcpServer } = await import('../server/mcp.ts')
const { store } = await import('../server/store.ts')

const OWNER = 'owner-1'
const GUEST = 'guest-1'
const AGENT = 'Claude Code'
const ANN: Actor = { name: 'Ann', kind: 'user', color: '#2563eb' }

let canvasId: string
/** what the room heard, in order */
let heard: ServerMessage[]
/** what reached the database, in order */
let saved: RunEvent[]

beforeEach(() => {
  runs._resetRuns()
  externalRuns._resetExternalRuns()
  heard = []
  saved = []
  runs.wireRuns((_canvasId, msg) => heard.push(msg))
  vi.spyOn(runs.runDeps, 'saveEvent').mockImplementation(async (event) => {
    saved.push(event)
  })
  actions.wire(
    () => {},
    () => {},
  )
  actions.hydrateLogs({
    tasks: new Map(),
    feedback: new Map(),
    comments: new Map(),
    activity: new Map(),
    decisions: new Map(),
    proposals: new Map(),
  })
  canvasId = store.createCanvas('External runs', OWNER).id
})

async function connect(userId = OWNER, name = 'Owner') {
  const server = buildMcpServer(name, userId)
  const client = new Client({ name: 'external-runs-test', version: '1.0.0' })
  const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair()
  await server.connect(serverTransport)
  await client.connect(clientTransport)
  return client
}

interface Called {
  isError: boolean
  /** the result's text blocks */
  texts: string[]
  /** the first block, parsed when it is JSON */
  data: Record<string, unknown>
}

async function call(client: Client, name: string, args: Record<string, unknown>): Promise<Called> {
  const result = (await client.callTool({ name, arguments: args })) as {
    isError?: boolean
    content: { type: string; text?: string }[]
  }
  const texts = result.content.flatMap((block) => (block.type === 'text' && block.text ? [block.text] : []))
  let data: Record<string, unknown> = {}
  try {
    data = JSON.parse(texts[0] ?? '{}') as Record<string, unknown>
  } catch {
    /* an error line, not JSON */
  }
  return { isError: !!result.isError, texts, data }
}

/** A run's events as `type` or `state:<to>`. */
function story(events: readonly RunEvent[]): string[] {
  return events.map((event) => (event.type === 'state' ? `state:${event.payload.to}` : event.type))
}

async function eventsOf(runId: string): Promise<RunEvent[]> {
  return (await runs.readRun(runId))!.events
}

function queueCard(title = 'Design a pricing page') {
  return actions.addQueuedCard(canvasId, title, 'Ann', undefined, undefined, OWNER)!
}

function pricingFrame() {
  return actions.createFrame(canvasId, { name: 'Pricing', html: '<h1>Plans</h1>' }, ANN)!
}

describe('an outside agent’s set_status is a run (AC-1)', () => {
  it('a status, a frame edit and an empty status make one external run, running to done', async () => {
    const frame = pricingFrame()
    const agent = await connect()
    await call(agent, 'set_status', { canvas_id: canvasId, status: 'Designing pricing', agent_name: AGENT })
    const edit = await call(agent, 'edit_frame_html', {
      frame_id: frame.id,
      old_str: 'Plans',
      new_str: 'Pricing plans',
      agent_name: AGENT,
    })
    expect(edit.isError).toBe(false)
    await call(agent, 'set_status', { canvas_id: canvasId, status: '', agent_name: AGENT })

    const list = runs.canvasRuns(canvasId)
    expect(list).toHaveLength(1)
    const run = list[0]!
    expect(run).toMatchObject({
      kind: 'external',
      agent: AGENT,
      state: 'done',
      title: 'Designing pricing',
      owner: { userId: OWNER, name: 'Owner' },
      frameIds: [frame.id],
    })
    const events = await eventsOf(run.id)
    expect(story(events)).toEqual([
      'state:queued',
      'state:running',
      'step_start',
      'frame_touched',
      'step_end',
      'state:done',
    ])
    expect(events[2]).toMatchObject({ payload: { tool: 'set_status', summary: 'Designing pricing' } })
    expect(events[3]).toMatchObject({ payload: { frameId: frame.id, name: 'Pricing' } })

    /* broadcast and persisted in the same order, seq 1..n without a gap */
    const live = heard.flatMap((msg) => (msg.type === 'run:event' ? [msg.event.seq] : []))
    expect(live).toEqual([1, 2, 3, 4, 5, 6])
    await runs.flushRuns()
    expect(saved.map((event) => event.seq)).toEqual([1, 2, 3, 4, 5, 6])
  })

  it('each new status is a step, a repeated one is not, and every frame is touched once', async () => {
    const frame = pricingFrame()
    const agent = await connect()
    await call(agent, 'set_status', { canvas_id: canvasId, status: 'Designing pricing', agent_name: AGENT })
    await call(agent, 'set_status', { canvas_id: canvasId, status: 'Designing pricing', agent_name: AGENT })
    await call(agent, 'edit_frame_html', { frame_id: frame.id, old_str: 'Plans', new_str: 'Tiers', agent_name: AGENT })
    await call(agent, 'edit_frame_html', { frame_id: frame.id, old_str: 'Tiers', new_str: 'Plans', agent_name: AGENT })
    await call(agent, 'set_status', { canvas_id: canvasId, status: 'Checking mobile', agent_name: AGENT })
    const run = runs.canvasRuns(canvasId)[0]!
    expect(run.state).toBe('running')
    expect(story(await eventsOf(run.id))).toEqual([
      'state:queued',
      'state:running',
      'step_start',
      'frame_touched',
      'step_end',
      'step_start',
    ])
  })

  it('ends done when the agent’s presence expires', async () => {
    const agent = await connect()
    await call(agent, 'set_status', { canvas_id: canvasId, status: 'Designing pricing', agent_name: AGENT })
    actions.endAgentTasks(canvasId, AGENT)
    const run = runs.canvasRuns(canvasId)[0]!
    expect(run.state).toBe('done')
    expect((await eventsOf(run.id)).at(-1)).toMatchObject({
      type: 'state',
      payload: { to: 'done', reason: `${AGENT} left the canvas.` },
    })
  })
})

describe('claiming a queued card (AC-2)', () => {
  it('lists the card, claims it under the agent, and finish_card(done) completes it', async () => {
    const card = queueCard()
    const run = runs.runForTask(card.id)!
    const agent = await connect()

    const listed = await call(agent, 'list_queued_cards', { canvas_id: canvasId })
    expect(listed.data.cards).toEqual([
      expect.objectContaining({ run_id: run.id, title: 'Design a pricing page', asked_by: 'Ann', attempt: 1 }),
    ])

    const claimed = await call(agent, 'claim_card', { canvas_id: canvasId, run_id: run.id, agent_name: AGENT })
    expect(claimed.isError).toBe(false)
    expect(claimed.data).toMatchObject({ ok: true, run_id: run.id, title: 'Design a pricing page' })
    expect(claimed.data.brief).toContain('from Ann: "Design a pricing page"')
    expect(runs.getRun(run.id)).toMatchObject({ state: 'running', agent: AGENT })
    expect((await eventsOf(run.id)).at(-1)).toMatchObject({
      type: 'state',
      payload: { from: 'queued', to: 'running', by: AGENT, reason: `Claimed by ${AGENT}` },
    })
    expect(actions.getTasks(canvasId).find((t) => t.id === card.id)?.agentName).toBe(AGENT)

    /* the resident never starts it: nothing for it to claim or bill */
    expect(actions.nextWork(canvasId, 'Diazo')).toBeUndefined()
    expect(actions.takeQueuedCardsFor(canvasId, 'Diazo')).toEqual([])
    expect((await call(agent, 'list_queued_cards', { canvas_id: canvasId })).data.cards).toEqual([])

    /* its statuses and edits feed the card's run, not a second one */
    const frame = pricingFrame()
    await call(agent, 'set_status', { canvas_id: canvasId, status: 'Laying out tiers', agent_name: AGENT })
    await call(agent, 'edit_frame_html', { frame_id: frame.id, old_str: 'Plans', new_str: 'Tiers', agent_name: AGENT })
    expect(runs.canvasRuns(canvasId)).toHaveLength(1)

    const finished = await call(agent, 'finish_card', {
      canvas_id: canvasId,
      run_id: run.id,
      outcome: 'done',
      summary: 'Three tiers with a comparison table.',
      agent_name: AGENT,
    })
    /* the card is done; its frame waits for a person's decision */
    expect(finished.data).toMatchObject({ ok: true, state: 'needs_review', card: 'done' })
    expect(actions.getTasks(canvasId).find((t) => t.id === card.id)?.endedAt).toBeTypeOf('number')
    const events = await eventsOf(run.id)
    expect(runs.getRun(run.id)?.state).toBe('needs_review')
    expect(story(events).slice(2)).toEqual(['step_start', 'frame_touched', 'step_end', 'text', 'state:needs_review'])
    /* it moved on: what it says and writes now is not the card's */
    expect(externalRuns.claimOf(canvasId, AGENT)).toBeUndefined()
    expect(events.find((e) => e.type === 'text')).toMatchObject({
      payload: { delta: 'Three tiers with a comparison table.' },
    })
  })

  it('finish_card(failed) pauses the card for a retry with the reason', async () => {
    const card = queueCard()
    const run = runs.runForTask(card.id)!
    const agent = await connect()
    await call(agent, 'claim_card', { canvas_id: canvasId, run_id: run.id, agent_name: AGENT })
    const finished = await call(agent, 'finish_card', {
      canvas_id: canvasId,
      run_id: run.id,
      outcome: 'failed',
      summary: 'The brief needs a price list.',
      agent_name: AGENT,
    })
    expect(finished.data).toMatchObject({ ok: true, state: 'failed', card: 'failed' })
    expect(runs.getRun(run.id)).toMatchObject({ state: 'failed', error: 'The brief needs a price list.' })
    expect(actions.getTasks(canvasId).find((t) => t.id === card.id)?.failureReason).toBe(
      'The brief needs a price list.',
    )
  })
})

describe('who may claim (AC-3)', () => {
  it('a view or comment token cannot claim', async () => {
    const run = runs.runForTask(queueCard().id)!
    const canvas = store.getCanvas(canvasId)!
    for (const access of ['view', 'comment'] as const) {
      canvas.linkAccess = access
      const guest = await connect(GUEST, 'Guest')
      expect((await call(guest, 'list_queued_cards', { canvas_id: canvasId })).data.cards).toHaveLength(1)
      const claim = await call(guest, 'claim_card', { canvas_id: canvasId, run_id: run.id, agent_name: 'Codex' })
      expect(claim.isError).toBe(true)
      expect(claim.texts[0]).toContain(`needs edit access: this account can only ${access}`)
    }
    expect(runs.getRun(run.id)?.state).toBe('queued')
  })

  it('a second claim fails naming the holder, and so does a claim after the resident started', async () => {
    const first = runs.runForTask(queueCard('Design a pricing page').id)!
    const second = runs.runForTask(queueCard('Write the FAQ').id)!
    const claude = await connect()
    const codex = await connect(OWNER, 'Owner')
    await call(claude, 'claim_card', { canvas_id: canvasId, run_id: first.id, agent_name: AGENT })
    const again = await call(codex, 'claim_card', { canvas_id: canvasId, run_id: first.id, agent_name: 'Codex' })
    expect(again.isError).toBe(true)
    expect(again.texts[0]).toContain(`already taken by ${AGENT}`)

    /* the resident sweeps the rest of the queue first */
    expect(actions.takeQueuedCardsFor(canvasId, 'Diazo').map((c) => c.id)).toEqual([second.taskId])
    const late = await call(codex, 'claim_card', { canvas_id: canvasId, run_id: second.id, agent_name: 'Codex' })
    expect(late.isError).toBe(true)
    expect(late.texts[0]).toContain('already taken by Diazo')
  })

  it('one card at a time, only the claimer finishes it, and a resident name cannot claim', async () => {
    const first = runs.runForTask(queueCard('Design a pricing page').id)!
    const second = runs.runForTask(queueCard('Write the FAQ').id)!
    const agent = await connect()
    await call(agent, 'claim_card', { canvas_id: canvasId, run_id: first.id, agent_name: AGENT })
    const greedy = await call(agent, 'claim_card', { canvas_id: canvasId, run_id: second.id, agent_name: AGENT })
    expect(greedy.texts[0]).toContain(`already holds run ${first.id}`)
    const other = await call(agent, 'finish_card', {
      canvas_id: canvasId,
      run_id: first.id,
      outcome: 'done',
      summary: 'Done.',
      agent_name: 'Codex',
    })
    expect(other.texts[0]).toContain(`held by ${AGENT}`)
    const posing = await call(agent, 'claim_card', { canvas_id: canvasId, run_id: second.id, agent_name: 'Diazo' })
    expect(posing.texts[0]).toContain('is the name of a Diazo agent')
  })
})

describe('Stop reaches the outside agent (AC-4)', () => {
  it('a stopped claimed run ends stopped, keeps the frames, and the next tool result says so', async () => {
    const card = queueCard()
    const run = runs.runForTask(card.id)!
    const frame = pricingFrame()
    const agent = await connect()
    await call(agent, 'claim_card', { canvas_id: canvasId, run_id: run.id, agent_name: AGENT })
    await call(agent, 'edit_frame_html', { frame_id: frame.id, old_str: 'Plans', new_str: 'Tiers', agent_name: AGENT })

    /* what POST /api/runs/:runId/stop calls for a card's run */
    actions.stopCard(canvasId, card.id, 'Ann')
    expect(runs.getRun(run.id)).toMatchObject({ state: 'stopped' })
    expect(store.getFrame(frame.id)?.html).toContain('Tiers')

    const next = await call(agent, 'list_queued_cards', { canvas_id: canvasId, agent_name: AGENT })
    const note = next.texts.find((t) => t.startsWith('RUN STOPPED'))
    expect(note).toContain(`run ${run.id}`)
    expect(note).toContain('stopped by Ann: stop working on it')
    /* told once */
    const after = await call(agent, 'list_queued_cards', { canvas_id: canvasId, agent_name: AGENT })
    expect(after.texts.some((t) => t.startsWith('RUN STOPPED'))).toBe(false)

    /* its edits no longer feed the stopped run */
    await call(agent, 'edit_frame_html', { frame_id: frame.id, old_str: 'Tiers', new_str: 'Plans', agent_name: AGENT })
    expect(story(await eventsOf(run.id)).at(-1)).toBe('state:stopped')

    const finish = await call(agent, 'finish_card', {
      canvas_id: canvasId,
      run_id: run.id,
      outcome: 'done',
      summary: 'Done.',
      agent_name: AGENT,
    })
    expect(finish.isError).toBe(true)
    expect(finish.texts[0]).toContain('was stopped')
  })

  it('a stopped external run tells the agent, and its next status does not open a new run', async () => {
    const agent = await connect()
    await call(agent, 'set_status', { canvas_id: canvasId, status: 'Designing pricing', agent_name: AGENT })
    const run = runs.canvasRuns(canvasId)[0]!
    expect(externalRuns.stopExternal(run.id, 'Ann')).toMatchObject({ state: 'stopped' })
    const next = await call(agent, 'set_status', { canvas_id: canvasId, status: 'Still pricing', agent_name: AGENT })
    expect(next.texts.some((t) => t.startsWith(`RUN STOPPED: run ${run.id}`))).toBe(true)
    expect(runs.canvasRuns(canvasId)).toHaveLength(1)
    /* once told, new work is a new run */
    await call(agent, 'set_status', { canvas_id: canvasId, status: 'Designing the FAQ', agent_name: AGENT })
    expect(runs.canvasRuns(canvasId)).toHaveLength(2)
  })
})

describe('a claimer that leaves (AC-5)', () => {
  it('keeps the card through a long silence shorter than CLAIM_IDLE_MS', async () => {
    const card = queueCard()
    const run = runs.runForTask(card.id)!
    const claude = await connect()
    await call(claude, 'claim_card', { canvas_id: canvasId, run_id: run.id, agent_name: AGENT })

    /* presence expired a minute in: the agent is writing a large page */
    const start = Date.now()
    const clock = vi.spyOn(Date, 'now').mockReturnValue(start + externalRuns.CLAIM_IDLE_MS - 60_000)
    try {
      actions.endAgentTasks(canvasId, AGENT)
      expect(externalRuns.idleClaims()).toEqual([])
      expect(runs.getRun(run.id)).toMatchObject({ state: 'running', agent: AGENT })
      const still = actions.getTasks(canvasId).find((t) => t.id === card.id)!
      expect(still.agentName).toBe(AGENT)
      expect(still.failedAt).toBeUndefined()
    } finally {
      clock.mockRestore()
    }
    const done = await call(claude, 'finish_card', {
      canvas_id: canvasId,
      run_id: run.id,
      outcome: 'done',
      summary: 'Wrote the long page.',
      agent_name: AGENT,
    })
    expect(done.data).toMatchObject({ ok: true, state: 'done' })
  })

  it('returns the run to the queue as a new attempt, and another agent can claim it', async () => {
    const card = queueCard()
    const run = runs.runForTask(card.id)!
    const claude = await connect()
    await call(claude, 'claim_card', { canvas_id: canvasId, run_id: run.id, agent_name: AGENT })

    /* what the sweep calls once the claimer has been silent CLAIM_IDLE_MS */
    const clock = vi.spyOn(Date, 'now').mockReturnValue(Date.now() + externalRuns.CLAIM_IDLE_MS)
    try {
      expect(externalRuns.idleClaims()).toEqual([{ canvasId, agent: AGENT }])
      actions.endAgentTasks(canvasId, AGENT)
    } finally {
      clock.mockRestore()
    }
    expect(runs.getRun(run.id)).toMatchObject({ state: 'queued', attempt: 2, agent: 'Diazo' })
    expect((await eventsOf(run.id)).at(-1)).toMatchObject({
      type: 'state',
      payload: { from: 'running', to: 'queued', reason: `${AGENT} left before finishing. Back in the queue.` },
    })
    const released = actions.getTasks(canvasId).find((t) => t.id === card.id)!
    expect(released.agentName).toBe('')
    expect(released.failedAt).toBeUndefined()

    const codex = await connect()
    const claim = await call(codex, 'claim_card', { canvas_id: canvasId, run_id: run.id, agent_name: 'Codex' })
    expect(claim.data).toMatchObject({ ok: true, attempt: 2 })
    expect(runs.getRun(run.id)).toMatchObject({ state: 'running', agent: 'Codex', attempt: 2 })

    const back = await call(claude, 'list_queued_cards', { canvas_id: canvasId, agent_name: AGENT })
    expect(back.texts.some((t) => t.startsWith('CARD RELEASED'))).toBe(true)
  })
})

describe('what stays as it was (AC-6)', () => {
  it('set_status task lines and the inferred task are unchanged; a resident name opens no run', async () => {
    const frame = pricingFrame()
    const agent = await connect()
    await call(agent, 'edit_frame_html', { frame_id: frame.id, old_str: 'Plans', new_str: 'Tiers', agent_name: AGENT })
    expect(actions.getTasks(canvasId)[0]).toMatchObject({ agentName: AGENT, auto: true, frameIds: [frame.id] })
    expect(runs.canvasRuns(canvasId)).toHaveLength(0)

    await call(agent, 'set_status', { canvas_id: canvasId, status: 'Designing pricing', agent_name: AGENT })
    expect(actions.getTasks(canvasId)[0]).toMatchObject({ agentName: AGENT, status: 'Designing pricing' })

    actions.setAgentStatus(canvasId, { name: 'Diazo', kind: 'agent', color: '#000' }, 'Picking up a card…')
    await call(agent, 'set_status', { canvas_id: canvasId, status: 'Polishing', agent_name: 'Diazo' })
    expect(runs.canvasRuns(canvasId).map((r) => r.agent)).toEqual([AGENT])
  })
})
