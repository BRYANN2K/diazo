import { until, type Client } from './harness.ts'
import type { StubTurn } from './stubModel.ts'
import type { AskContextInput } from '../shared/askContext.ts'
import type { FrameVersionInfo, AgentTask, Canvas, ChatMessage, ElementComment, Frame } from '../shared/types.ts'
import type { Run, RunEvent, RunFrames, RunPage, RunState } from '../shared/runs.ts'

/**
 * What the run tests on the real server share: the environment that lets the
 * agent work on a stub model (./stubModel.ts), and one canvas's board, chat
 * and runs, read and driven over HTTP as a person would.
 */

/** The lease a cut run waits out before the next process resumes it. */
const LEASE_MS = 1_200

export const RUN_ENV = {
  RESIDENT_TASK_LIMIT: '0',
  ANTHROPIC_API_KEY: '',
  OPENAI_API_KEY: '',
  SMTP_HOST: '',
  DOOP_CUSTOM_PROVIDER_PRIVATE_HOSTS: 'true',
  DOOP_RUNNER_LEASE_MS: String(LEASE_MS),
}

export const page = (title: string) =>
  `<!doctype html><html><head><title>${title}</title></head><body style="margin:0"><main style="padding:40px"><h1>${title}</h1></main></body></html>`

/** The model's create_frame call. */
export const createFrame = (name: string) => ({
  name: 'create_frame',
  args: { name, width: 800, height: 600, html: page(name) },
})

/** The model's one-spot edit of a frame. */
export const editFrame = (frameId: string, find: string, replace: string) => ({
  name: 'edit_frame_html',
  args: { frame_id: frameId, find, replace },
})

/** The chat turn's hand-over to the design loop. */
export const startDesign = (brief: string, frameIds?: string[]) => ({
  name: 'start_design',
  args: { brief, ...(frameIds ? { frame_ids: frameIds } : {}) },
})

/** The turns of the chat loop, which reads and answers; the design loop's have no such tool. */
export const isChatTurn = (turn: StubTurn) => turn.tools.includes('ask_in_chat')

export const statesOf = (events: RunEvent[]) => events.flatMap((e) => (e.type === 'state' ? [e.payload.to] : []))

export class RunBoard {
  constructor(
    readonly client: Client,
    readonly canvasId: string,
  ) {}

  static async open(client: Client, name = 'Runs'): Promise<RunBoard> {
    const { id } = (await (await client.post('/api/canvases', { name })).json()) as { id: string }
    return new RunBoard(client, id)
  }

  /** The same canvas through somebody else's session. */
  as(client: Client): RunBoard {
    return new RunBoard(client, this.canvasId)
  }

  private async read<T>(path: string): Promise<T> {
    return (await (await this.client.get(path)).json()) as T
  }

  async queueCard(title: string): Promise<AgentTask> {
    return (await (await this.client.post(`/api/canvases/${this.canvasId}/cards`, { title })).json()) as AgentTask
  }

  /** `context`: what the line points at (shared/askContext.ts). */
  say(text: string, threadId?: string, context?: AskContextInput): Promise<Response> {
    return this.client.post(`/api/canvases/${this.canvasId}/chat`, {
      text,
      ...(threadId ? { threadId } : {}),
      ...(context ? { context } : {}),
    })
  }

  async ask(text: string, threadId?: string, context?: AskContextInput): Promise<ChatMessage> {
    return (await (await this.say(text, threadId, context)).json()) as ChatMessage
  }

  /** Pin a comment on the canvas's first page. */
  async comment(text: string): Promise<ElementComment> {
    const { pages } = await this.read<Canvas>(`/api/canvases/${this.canvasId}`)
    const at = { pageId: pages?.[0]?.id ?? 'page-1', x: 10, y: 10 }
    return (await (
      await this.client.post(`/api/canvases/${this.canvasId}/comments`, { ...at, text })
    ).json()) as ElementComment
  }

  /** A comment as the canvas shows it now. */
  async commentNow(id: string): Promise<ElementComment | undefined> {
    return (await this.thread(id)).find((comment) => comment.id === id)
  }

  /** The comment and its answers, as somebody who opens the canvas now reads them. */
  async thread(id: string): Promise<ElementComment[]> {
    const room = await this.client.room(this.canvasId)
    room.close()
    const canvas = room.messages.find((m) => m.type === 'init') as unknown as { comments: ElementComment[] }
    return canvas.comments.filter((comment) => comment.id === id || comment.parentId === id)
  }

  async addFrame(name: string): Promise<Frame> {
    const res = await this.client.post(`/api/canvases/${this.canvasId}/frames`, {
      name,
      width: 800,
      height: 600,
      html: page(name),
    })
    return (await res.json()) as Frame
  }

  runs(): Promise<Run[]> {
    return this.read(`/api/canvases/${this.canvasId}/runs`)
  }

  run(id: string): Promise<RunPage> {
    return this.read(`/api/runs/${id}?limit=1000`)
  }

  async frames(): Promise<Frame[]> {
    return (await this.read<Canvas>(`/api/canvases/${this.canvasId}`)).frames
  }

  async frame(id: string): Promise<Frame | undefined> {
    return (await this.frames()).find((frame) => frame.id === id)
  }

  versions(frameId: string): Promise<FrameVersionInfo[]> {
    return this.read(`/api/frames/${frameId}/versions`)
  }

  /** The conversation, oldest line first (the route answers newest first). */
  async chat(): Promise<ChatMessage[]> {
    return (await this.read<ChatMessage[]>(`/api/canvases/${this.canvasId}/chat`)).sort((a, b) => a.at - b.at)
  }

  runWhere(match: (run: Run) => boolean, what: string): Promise<Run> {
    return until(async () => (await this.runs()).find(match), what)
  }

  /** The run of a card or an ask, once it is in one of these states. */
  runOf(work: { id: string }, ...states: RunState[]): Promise<Run> {
    return this.runWhere(
      (run) => (run.taskId === work.id || run.chatMessageId === work.id) && states.includes(run.state),
      `the run to be ${states.join(' or ')}`,
    )
  }

  review(runId: string): Promise<RunFrames> {
    return this.read(`/api/runs/${runId}/frames`)
  }

  /** Decide on one frame, or on every one still pending. */
  decide(runId: string, decision: 'keep' | 'revert', { frameId, force }: { frameId?: string; force?: boolean } = {}) {
    const path = frameId ? `/api/runs/${runId}/frames/${frameId}/decision` : `/api/runs/${runId}/decision`
    return this.client.post(path, { decision, ...(force ? { force } : {}) })
  }
}
