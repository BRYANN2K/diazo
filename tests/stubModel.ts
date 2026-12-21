import http from 'node:http'
import type { AddressInfo } from 'node:net'
import type { Client } from './harness.ts'

/**
 * A model that says what the test wants: a small local HTTP server speaking
 * the Chat Completions protocol, connected to an account as a custom provider
 * (the server under test needs DOOP_CUSTOM_PROVIDER_PRIVATE_HOSTS). Each
 * request of the agent loop goes to `reply` with the conversation so far; a
 * reply is text, tool calls or both. Resolve it later to hold a turn open.
 */

export interface StubCall {
  name: string
  args: Record<string, unknown>
}

export interface StubReply {
  text?: string
  calls?: StubCall[]
}

export interface StubTurn {
  /** the system prompt */
  system: string
  /** the first user message: what the agent was asked, with its context */
  kickoff: string
  /** what came after it: the assistant's calls and the tools' results, as text */
  since: string[]
  /** the tools on offer */
  tools: string[]
}

export type StubScript = (turn: StubTurn) => StubReply | Promise<StubReply>

interface WireMessage {
  role: string
  content?: string | { type: string; text?: string }[] | null
  tool_calls?: { function: { name: string; arguments: string } }[]
}

function textOf(message: WireMessage): string {
  const said =
    typeof message.content === 'string'
      ? message.content
      : (message.content ?? []).map((part) => part.text ?? '').join('\n')
  const called = (message.tool_calls ?? []).map((call) => `${call.function.name}(${call.function.arguments})`)
  return [said, ...called].filter(Boolean).join('\n')
}

export class StubModel {
  readonly turns: StubTurn[] = []
  private script: StubScript = () => ({ text: 'Nothing to say.' })
  private calls = 0
  private readonly server: http.Server

  private constructor() {
    this.server = http.createServer((req, res) => {
      const chunks: Buffer[] = []
      req.on('data', (chunk: Buffer) => chunks.push(chunk))
      req.on('end', () => void this.answer(Buffer.concat(chunks).toString('utf8'), res))
    })
  }

  static async start(): Promise<StubModel> {
    const stub = new StubModel()
    await new Promise<void>((resolve) => stub.server.listen(0, '127.0.0.1', resolve))
    return stub
  }

  /** What it answers from now on. */
  says(script: StubScript) {
    this.script = script
  }

  /** Connect it to this person's account, as the provider their asks run on. */
  async connect(client: Client): Promise<void> {
    const { port } = this.server.address() as AddressInfo
    const res = await client.post('/api/custom-providers', {
      name: 'Stub model',
      apiType: 'openai-chat',
      baseUrl: `http://127.0.0.1:${port}/v1`,
      apiKey: 'stub',
      /* text only, so a card needs no screenshot (and no Chrome) to finish */
      models: [{ id: 'stub-1', vision: false }],
    })
    if (res.status !== 200) throw new Error(`could not connect the stub model: ${res.status} ${await res.text()}`)
  }

  async stop(): Promise<void> {
    this.server.closeAllConnections()
    await new Promise<void>((resolve) => this.server.close(() => resolve()))
  }

  private async answer(body: string, res: http.ServerResponse) {
    const { messages, tools } = JSON.parse(body) as {
      messages: WireMessage[]
      tools?: { function: { name: string } }[]
    }
    const [system, kickoff, ...since] = messages.map(textOf)
    const turn: StubTurn = {
      system: system ?? '',
      kickoff: kickoff ?? '',
      since,
      tools: (tools ?? []).map((tool) => tool.function.name),
    }
    this.turns.push(turn)
    try {
      const reply = await this.script(turn)
      const calls = (reply.calls ?? []).map((call) => ({
        id: `stub_${++this.calls}_${process.pid}`,
        type: 'function',
        function: { name: call.name, arguments: JSON.stringify(call.args) },
      }))
      res.writeHead(200, { 'Content-Type': 'application/json' })
      res.end(
        JSON.stringify({
          model: 'stub-1',
          usage: { prompt_tokens: 100, completion_tokens: 10 },
          choices: [
            {
              finish_reason: calls.length ? 'tool_calls' : 'stop',
              message: { content: reply.text ?? null, ...(calls.length ? { tool_calls: calls } : {}) },
            },
          ],
        }),
      )
    } catch (err) {
      res.writeHead(500, { 'Content-Type': 'application/json' })
      res.end(JSON.stringify({ error: { message: err instanceof Error ? err.message : 'stub failed' } }))
    }
  }
}

/** A turn that never answers: the run stays mid-flight until it is cut. */
export const hang = () => new Promise<StubReply>(() => {})
