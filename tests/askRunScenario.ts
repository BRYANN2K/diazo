import { readFileSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { expect } from 'vitest'
import { Client as McpClient } from '@modelcontextprotocol/sdk/client/index.js'
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js'
import { parseInvocation } from '../cli/src/args.ts'
import { Session } from '../cli/src/session.ts'
import { EXIT_TIMEOUT, wait } from '../cli/src/wait.ts'
import { wait as firstWait } from '../cli/test/firstWait.ts'
import { fakeIo, sandbox } from '../cli/test/helpers.ts'
import { until, type Client } from './harness.ts'
import { RunBoard } from './runRig.ts'
import type { Run } from '../shared/runs.ts'
import type { ElementComment } from '../shared/types.ts'

/**
 * An outside agent does the comments a person asked it for, as one run (docs/runs.md, Outside
 * agents), on a real server and over MCP. It is the same story in the two modes of the runner:
 * tests/externalClaimsHttp.test.ts plays it inline, tests/reviewQueue.test.ts with workers apart.
 */

const AGENT = 'Claude Code'

/** The server of a test, and what only its database can do. */
export interface AskRunRig {
  owner: Client
  /** the name on their account */
  name: string
  base(): string
  /** the process dies and starts again on the same database. `between` is what happens to it meanwhile */
  restart(between?: string): Promise<void>
}

interface Answer {
  isError: boolean
  text: string
}

class Outside {
  private constructor(
    private readonly client: McpClient,
    private readonly canvasId: string,
  ) {}

  static async connect(rig: AskRunRig, secret: string, canvasId: string): Promise<Outside> {
    const client = new McpClient({ name: 'ask-runs', version: '1.0.0' })
    const requestInit = { headers: { Authorization: `Bearer ${secret}` } }
    await client.connect(new StreamableHTTPClientTransport(new URL('/mcp', rig.base()), { requestInit }))
    return new Outside(client, canvasId)
  }

  async call(name: string, args: Record<string, unknown> = {}): Promise<Answer> {
    const result = (await this.client.callTool({
      name,
      arguments: { canvas_id: this.canvasId, agent_name: AGENT, ...args },
    })) as { isError?: boolean; content: { type: string; text?: string }[] }
    return { isError: !!result.isError, text: result.content.map((block) => block.text ?? '').join('\n') }
  }

  take = (args: Record<string, unknown>) => this.call('get_review', { claim: true, include_images: false, ...args })
  solve = (comment: ElementComment) => this.call('resolve_comment', { comment_id: comment.id })
  leave = (comment: ElementComment, not_done: string) =>
    this.call('resolve_comment', { comment_id: comment.id, not_done })
  close = () => this.client.close()
}

interface Scene {
  rig: AskRunRig
  board: RunBoard
  comments: [ElementComment, ElementComment, ElementComment]
  secret: string
}

async function setTheScene(rig: AskRunRig): Promise<Scene> {
  const board = await RunBoard.open(rig.owner)
  const comments: Scene['comments'] = [
    await board.comment('A softer title'),
    await board.comment('More air here'),
    await board.comment('Round the corners'),
  ]
  const { secret } = (await (await rig.owner.post('/api/agent-keys', { name: 'Outside agent' })).json()) as {
    secret: string
  }
  return { rig, board, comments, secret }
}

const askFor = async ({ rig, board }: Scene, comments: readonly ElementComment[]) => {
  const commentIds = comments.map((c) => c.id)
  const res = await rig.owner.post(`/api/canvases/${board.canvasId}/asks`, { agent: AGENT, commentIds })
  expect(res.status).toBe(200)
  return ((await res.json()) as { ask: { id: string; sentAt: number } }).ask
}

const askRuns = async (board: RunBoard) => (await board.runs()).filter((run) => run.asked)
const theRun = async (board: RunBoard): Promise<Run> => {
  const [run, ...more] = await askRuns(board)
  expect(more).toEqual([])
  return run!
}
const standing = (run: Run) => run.asked!.comments.map((c) => `${c.label}: ${c.is}`)

/** What `diazo wait` says when it looks once, from a folder that has read all that was sent up to
 *  `seenAt`: the one of today, and the first one published, which is still installed. */
export async function wakes(
  { rig, board, secret }: Pick<Scene, 'rig' | 'board' | 'secret'>,
  seenAt: number,
): Promise<{ heard: string[]; again: string[] }> {
  const looks = [wait, firstWait].map(async (command) => {
    const box = sandbox()
    const file = path.join(box.cwd, '.diazo.json')
    writeFileSync(file, JSON.stringify({ canvas: board.canvasId, seenAt }))
    const environment = box.environment({ DOOP_URL: rig.base(), DOOP_AGENT_KEY: secret })
    const look = async () => {
      const { io, out } = fakeIo()
      const code = await command(
        new Session(parseInvocation(['wait', '--timeout', '1', '--interval', '2']), { environment, io }),
      )
      expect(code).toBe(out.length ? 0 : EXIT_TIMEOUT)
      return out.join('\n')
    }
    try {
      const said = { heard: await look(), again: await look() }
      expect((JSON.parse(readFileSync(file, 'utf8')) as { seenAt: number }).seenAt > seenAt).toBe(said.heard !== '')
      return said
    } finally {
      box.cleanup()
    }
  })
  const said = await Promise.all(looks)
  return { heard: said.map(({ heard }) => heard), again: said.map(({ again }) => again) }
}

/** Asked, taken, one solved, stopped, and a `resolve_comment` that comes after the Stop. */
export async function playsStop(rig: AskRunRig): Promise<void> {
  const scene = await setTheScene(rig)
  const { board, comments, secret } = scene
  const [title, air, corners] = comments
  const agent = await Outside.connect(rig, secret, board.canvasId)
  try {
    const ask = await askFor(scene, comments)
    /* one run from the moment somebody asks, of the person who asked */
    expect(await theRun(board)).toMatchObject({ state: 'queued', agent: AGENT, owner: { name: rig.name } })

    expect((await agent.call('get_canvas')).text).toContain('ASKED OF YOU')
    expect((await agent.take({ review_id: ask.id })).text).toContain('You have 3 comments now')
    const taken = await theRun(board)
    expect(taken).toMatchObject({ state: 'running', progress: { index: 1, total: 3, label: 'A softer title' } })
    /* what it says goes in that run, and opens no other */
    await agent.call('set_status', { status: 'Softening the title' })
    expect((await board.runs()).map((run) => run.id)).toEqual([taken.id])

    expect((await agent.solve(title)).isError).toBe(false)
    expect(standing(await theRun(board))).toEqual([
      'A softer title: done',
      'More air here: on',
      'Round the corners: next',
    ])

    expect((await rig.owner.post(`/api/runs/${taken.id}/stop`)).status).toBe(200)
    expect(await theRun(board)).toMatchObject({
      state: 'stopped',
      asked: { stopped: { by: rig.name, changed: false } },
    })
    const late = await agent.solve(air)
    expect(late.isError).toBe(true)
    expect(late.text).toContain(rig.name)
    expect(late.text.match(/RUN STOPPED/g)).toHaveLength(1)
    /* it reads it once */
    expect((await agent.call('get_canvas')).text).not.toContain('RUN STOPPED')

    expect((await board.commentNow(title.id))?.resolvedBy).toBe(AGENT)
    for (const { id } of [air, corners]) {
      const now = (await board.commentNow(id))!
      expect(now.resolvedAt ?? now.claimedBy ?? now.targetAgent ?? now.reviewId ?? now.failedAt).toBeUndefined()
    }
    expect((await rig.owner.post(`/api/runs/${taken.id}/stop`)).status).toBe(409)

    /* told in its own window it takes one of them: another run, and its own `diazo wait` sleeps on */
    expect((await agent.take({ comment_ids: [air.id] })).text).toContain('You have 1 comment now')
    const [own] = (await askRuns(board)).filter((run) => run.id !== taken.id)
    expect(own).toMatchObject({ state: 'running', owner: { name: rig.name } })
    expect(await board.commentNow(air.id)).toMatchObject({ reviewId: own!.asked!.id, targetAgent: AGENT })
    expect(await wakes(scene, ask.sentAt)).toEqual({ heard: ['', ''], again: ['', ''] })
  } finally {
    await agent.close()
  }
}

/** Three comments, one of them not done: the others go on, and one may ask for it again. */
export async function playsNotDone(rig: AskRunRig): Promise<void> {
  const scene = await setTheScene(rig)
  const { board, comments, secret } = scene
  const [title, air, corners] = comments
  const REASON = 'The photo is not on this canvas.'
  const said = async () => (await board.thread(air.id)).filter((c) => c.parentId).map((c) => c.text)
  let agent = await Outside.connect(rig, secret, board.canvasId)
  try {
    const ask = await askFor(scene, comments)
    await agent.take({ review_id: ask.id })
    await agent.solve(title)
    expect(await agent.leave(air, ' ')).toMatchObject({ isError: true, text: expect.stringContaining('the reason') })
    expect(standing(await theRun(board))).toContain('More air here: on')
    /* twice at the same moment is once */
    const both = await Promise.all([agent.leave(air, REASON), agent.leave(air, REASON)])
    expect(both.map(({ isError }) => isError)).toEqual([false, false])
    expect(await said()).toEqual([REASON])
    expect(await theRun(board)).toMatchObject({ state: 'running', progress: { index: 2, total: 2 } })

    /* a server that starts again reads the same */
    await agent.close()
    await rig.restart()
    agent = await Outside.connect(rig, secret, board.canvasId)
    const left = (await board.commentNow(air.id))!
    expect(left).toMatchObject({ claimedBy: AGENT, targetAgent: AGENT, failedAt: expect.any(Number) })
    expect(left.failureReason ?? left.reviewId ?? left.forAgent ?? left.resolvedAt).toBeUndefined()

    await agent.solve(corners)
    const { id: runId } = await theRun(board)
    expect(await theRun(board)).toMatchObject({ state: 'done' })
    expect(await wakes(scene, ask.sentAt)).toEqual({ heard: ['', ''], again: ['', ''] })

    /* "Say it again", by two people at the same moment, the name alone: one ask waits */
    const again = () =>
      rig.owner.post(`/api/comments/${air.id}/replies`, { text: `@${AGENT}`, mentions: [`agent:${AGENT}`] })
    for (const res of await Promise.all([again(), again()])) expect(res.status).toBeLessThan(300)
    const waiting = (await board.commentNow(air.id))!
    expect(waiting).toMatchObject({ forAgent: true, targetAgent: AGENT })
    expect(waiting.failedAt ?? waiting.claimedBy).toBeUndefined()
    expect((await askRuns(board)).filter((run) => run.state === 'queued')).toHaveLength(1)

    /* a Stop at the same moment as "not done": the comment ends once, whichever came first */
    await agent.take({ comment_ids: [air.id] })
    const [work] = (await askRuns(board)).filter((run) => run.state === 'running')
    expect(work!.id).not.toBe(runId)
    const [stopped, ended] = await Promise.all([
      rig.owner.post(`/api/runs/${work!.id}/stop`),
      agent.leave(air, 'It is still not here.'),
    ])
    const isStopped = stopped.status === 200
    expect(ended.isError).toBe(isStopped)
    expect((await askRuns(board)).find((run) => run.id === work!.id)!.state).toBe(isStopped ? 'stopped' : 'done')
    expect((await board.commentNow(air.id))!.failedAt === undefined).toBe(isStopped)
    expect((await said()).filter((text) => text.includes('still'))).toHaveLength(isStopped ? 0 : 1)
  } finally {
    await agent.close()
  }
}

/** A restart in the middle, then ten minutes without a call: the ask waits again, with a new time. */
export async function playsSilence(rig: AskRunRig): Promise<void> {
  const scene = await setTheScene(rig)
  const { board, comments, secret } = scene
  const [title, air] = comments
  let agent = await Outside.connect(rig, secret, board.canvasId)
  const ask = await askFor(scene, [title, air])
  await agent.take({ review_id: ask.id })
  await agent.solve(title)
  const { id: runId } = await theRun(board)
  await agent.close()

  await rig.restart()
  expect(await theRun(board)).toMatchObject({ id: runId, state: 'running', attempt: 1 })
  expect(await board.commentNow(air.id)).toMatchObject({ claimedBy: AGENT })
  expect((await board.commentNow(air.id))?.failedAt).toBeUndefined()

  /* the last call it saved is ten minutes old when the server starts */
  await rig.restart(`update runs set lease_until = ${Date.now() - 1_000} where id = '${runId}'`)
  const waiting = await until(async () => {
    const run = await theRun(board)
    return run.state === 'queued' && run
  }, 'the ask to wait again')
  expect(waiting).toMatchObject({ id: runId, attempt: 2 })
  expect(standing(waiting)).toEqual(['A softer title: done', 'More air here: next'])
  const freed = (await board.commentNow(air.id))!
  expect(freed).toMatchObject({ targetAgent: AGENT, reviewId: ask.id })
  expect(freed.claimedBy).toBeUndefined()

  /* a new time, so that `diazo wait` wakes, once */
  const { heard, again } = await wakes(scene, ask.sentAt)
  expect(heard).toEqual([0, 1].map(() => expect.stringContaining(`review ${ask.id} from ${rig.name}`)))
  expect(again).toEqual(['', ''])

  agent = await Outside.connect(rig, secret, board.canvasId)
  try {
    /* and the agent hears of it once more */
    const read = await agent.call('get_review', { include_images: false })
    const { reviews } = JSON.parse(read.text.split('\n')[0]!) as { reviews: { id: string; sentAt: string }[] }
    expect(Date.parse(reviews.find((r) => r.id === ask.id)!.sentAt)).toBeGreaterThan(ask.sentAt)
    await agent.take({ review_id: ask.id })
    expect(await theRun(board)).toMatchObject({ id: runId, state: 'running' })
    await agent.solve(air)
    expect(await theRun(board)).toMatchObject({ id: runId, state: 'done' })
  } finally {
    await agent.close()
  }
}

/** Its key is taken away in the settings, then one of its comments goes to Diazo: the agent that
 *  comes back with another key reads who has it, and goes on with the others. */
export async function playsDisconnected(rig: AskRunRig): Promise<void> {
  const scene = await setTheScene(rig)
  const { board, comments } = scene
  const [title, air, corners] = comments
  const newKey = async () =>
    (await (await rig.owner.post('/api/agent-keys', { name: 'Laptop' })).json()) as { id: string; secret: string }
  const key = await newKey()
  let agent = await Outside.connect(rig, key.secret, board.canvasId)
  const ask = await askFor(scene, comments)
  await agent.take({ review_id: ask.id })
  expect(await theRun(board)).toMatchObject({ state: 'running' })
  expect((await rig.owner.delete(`/api/agent-keys/${key.id}`)).status).toBe(200)
  const waits = await theRun(board)
  expect(waits).toMatchObject({ state: 'queued', attempt: 2, asked: { disconnected: true } })
  expect((await board.commentNow(air.id))?.claimedBy).toBeUndefined()
  await expect(agent.call('get_canvas')).rejects.toThrow()
  await agent.close()

  /* what it says is on the row: a restart changes nothing */
  await rig.restart()
  expect(await theRun(board)).toMatchObject({ id: waits.id, state: 'queued', asked: { disconnected: true } })

  const give = () =>
    rig.owner.post(`/api/canvases/${board.canvasId}/asks`, {
      agent: 'Diazo',
      commentIds: [air.id],
      insteadOf: AGENT,
    })
  expect(await (await give()).json()).toMatchObject({ asked: [air.id], notFree: [] })
  /* pressed again: Diazo has it, and it is not asked a second time */
  await give()
  const given = (await askRuns(board)).filter((run) => run.agent === 'Diazo')
  expect(given.map((run) => run.asked!.comments.map((c) => c.id))).toEqual([[air.id]])

  agent = await Outside.connect(rig, (await newKey()).secret, board.canvasId)
  try {
    const { text } = await agent.call('get_canvas')
    expect(text).toContain(`gave comment ${air.id}`)
    expect(text).toContain('to “Diazo”')
    expect((await agent.call('get_canvas')).text).not.toContain('NOT YOURS')
    for (const late of [
      await agent.solve(air),
      await agent.call('reply_to_comment', { comment_id: air.id, text: 'Ok' }),
    ]) {
      expect(late.isError).toBe(true)
      expect(late.text).toContain('“Diazo” was asked for this comment')
    }
    await agent.take({ review_id: ask.id })
    await agent.solve(title)
    await agent.solve(corners)
    const ended = (await askRuns(board)).find((run) => run.id === waits.id)
    expect(ended).toMatchObject({ state: 'done', title: '2 comments' })
    expect(ended!.asked!.disconnected).toBeUndefined()
  } finally {
    await agent.close()
  }
}

/** A card in hand when an ask comes: one thing at a time, and the end of it says what waits. */
export async function playsOneThing(rig: AskRunRig): Promise<void> {
  const scene = await setTheScene(rig)
  const { board, comments, secret } = scene
  const agent = await Outside.connect(rig, secret, board.canvasId)
  try {
    const card = (await (
      await rig.owner.post(`/api/canvases/${board.canvasId}/cards`, {
        title: 'Design a pricing page',
        route: { to: 'outside', agent: AGENT },
      })
    ).json()) as { id: string }
    const { id: runId } = await board.runOf(card, 'queued')
    expect((await agent.call('claim_card', { run_id: runId })).isError).toBe(false)
    const ask = await askFor(scene, comments)

    const refused = await agent.take({ review_id: ask.id })
    expect(refused.text).toContain('Nothing was taken')
    expect(refused.text).toContain('finish_card')
    expect(await askRuns(board)).toMatchObject([{ state: 'queued' }])

    const finished = await agent.call('finish_card', { run_id: runId, outcome: 'done', summary: 'Done.' })
    expect(finished.text).toContain('ASKED OF YOU')
    expect(finished.text).toContain(ask.id)
    expect((await agent.take({ review_id: ask.id })).text).toContain('You have 3 comments now')
  } finally {
    await agent.close()
  }
}
