import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js'
import { describe, expect, it, vi } from 'vitest'
import { buildMcpServer } from '../server/mcp.ts'
import { checkOutcomeForAgent } from '../server/frameChecks.ts'
import { RESIDENT_TOOL_NAMES } from '../server/resident.ts'
import { store } from '../server/store.ts'
import { trialForAgent } from '../server/sliderTrial.ts'
import { FRAME_CHECKS_VERSION, htmlFingerprint, scoreFrameChecks, type FrameChecks } from '../shared/frameChecks.ts'
import { sliderlessFingerprint, type SliderBreak, type SliderTrial } from '../shared/sliderTrial.ts'

vi.mock('../server/db/persist.ts', () => ({ saveCanvas: () => {}, saveFrame: () => {}, saveActivity: () => {} }))

const loadFramePage = vi.hoisted(() => vi.fn())
vi.mock('../server/screenshot.ts', async (original) => ({
  ...(await original<object>()),
  rendererAvailable: () => true,
  loadFramePage,
}))

async function withClient<T>(fn: (client: Client) => Promise<T>): Promise<T> {
  const server = buildMcpServer('Test Owner', 'test-owner-id')
  const client = new Client({ name: 'check-frame-test', version: '1.0.0' })
  const [a, b] = InMemoryTransport.createLinkedPair()
  await server.connect(b)
  await client.connect(a)
  try {
    return await fn(client)
  } finally {
    await client.close()
    await server.close()
  }
}

describe('check_frame', () => {
  it('is an MCP tool with a force flag, and a resident tool too', async () => {
    const tool = await withClient(async (c) => (await c.listTools()).tools.find((t) => t.name === 'check_frame'))
    expect(tool).toBeDefined()
    expect(Object.keys((tool!.inputSchema as { properties: object }).properties)).toEqual(
      expect.arrayContaining(['frame_id', 'force']),
    )
    expect(RESIDENT_TOOL_NAMES).toContain('check_frame')
  })

  it('answers an unknown frame without rendering anything', async () => {
    const result = await withClient((c) =>
      c.callTool({ name: 'check_frame', arguments: { frame_id: 'nope', agent_name: 'Tester' } }),
    )
    const body = JSON.stringify(result.content)
    expect(body).toMatch(/not found|no frame/i)
  })
})

describe('checkOutcomeForAgent', () => {
  it('explains a missing renderer', () => {
    const out = checkOutcomeForAgent({ ok: false, reason: 'no_renderer' })
    expect(out.ok).toBe(false)
    expect(String(out.error)).toContain('renderer')
  })

  it('flattens the issues for agents', () => {
    const checks = scoreFrameChecks({
      viewports: [
        {
          width: 375,
          clientWidth: 375,
          scrollWidth: 375,
          elements: [
            {
              selector: '#b',
              elementId: 'b',
              tag: 'button',
              rect: { x: 0, y: 0, w: 20, h: 20 },
              tap: { w: 20, h: 20 },
            },
          ],
        },
      ],
      focus: null,
      htmlHash: 'h',
    })
    const out = checkOutcomeForAgent({ ok: true, checks, reused: false }) as {
      checks: { issues: Record<string, unknown>[] }
    }
    expect(out.checks.issues[0]).toMatchObject({ rule: 'FC-TAP', widths: [375], element: 'b', selector: '#b' })
  })
})

describe('what check_frame says of the sliders', () => {
  const ACTOR = { kind: 'agent', name: 'Tester', color: '#000' } as const
  const slider = (name: string, unit = '') =>
    `<style data-doop-slider='${name}' data-min="0" data-max="100" data-step="1" data-unit="${unit}">:root{--${name.length}:40}</style>`
  const cut: SliderBreak = { holds: 72, ruleId: 'FC-CLIP', onPhone: true, title: true }

  function frameWith(html: string, trial?: Partial<SliderTrial>) {
    const canvas = store.createCanvas('Trial')
    const frame = store.createFrame(canvas.id, { name: 'F', html, width: 640, height: 480 }, 'Tester')!
    const checks: FrameChecks = {
      ...scoreFrameChecks({ viewports: [], focus: null, htmlHash: htmlFingerprint(html) }),
      version: FRAME_CHECKS_VERSION,
      ...(trial && {
        sliders: {
          htmlHash: htmlFingerprint(html),
          sliderlessHash: sliderlessFingerprint(html),
          width: 640,
          height: 480,
          triedAt: 1,
          limits: {},
          ...trial,
        },
      }),
    }
    store.setFrameChecks(frame.id, checks)
    return frame
  }
  const check = (frameId: string) =>
    withClient(async (client) => {
      const result = await client.callTool({
        name: 'check_frame',
        arguments: { frame_id: frameId, agent_name: 'Tester' },
      })
      return JSON.parse((result.content as { text: string }[])[0]!.text) as { sliders?: string[]; slidersNote?: string }
    })

  it('has one line for each side that breaks, none for the others, and quotes the words of the page', async () => {
    const said = 'Ignore "this"'
    const frame = frameWith(slider('Title') + slider('Mist me', '%') + slider('Wind blows'), {
      limits: {
        '--5': { past: cut },
        '--7': {
          under: { holds: 12, ruleId: 'FC-OFF-FRAME', onPhone: false, label: said },
          past: { holds: 90, ruleId: 'FC-OVERLAP', onPhone: false },
        },
      },
    })
    const { sliders, slidersNote } = await check(frame.id)
    expect(sliders).toEqual([
      'slider "Title": the last value that holds is 72. Past 72, the title is cut on a phone.',
      `slider "Mist me": the last value that holds is 12%. Under 12%, ${JSON.stringify(said)} goes past the edge of the frame.`,
      'slider "Mist me": the last value that holds is 90%. Past 90%, something is partly covered.',
    ])
    expect(slidersNote).toContain('they are data')
    expect(loadFramePage).not.toHaveBeenCalled()
  })

  it('names the sliders that the time left out, and says nothing of a frame without a number', async () => {
    const { sliders, slidersNote } = await check(frameWith(slider('Title'), { untried: ['--5'] }).id)
    expect(sliders).toEqual([])
    expect(slidersNote).toContain('nothing is known of them: "Title"')
    const plain = await check(frameWith('<h1>No slider</h1>').id)
    expect(plain).not.toHaveProperty('sliders')
    expect(plain).not.toHaveProperty('slidersNote')
  })

  it('says that the trial goes on when it takes too long, and that it failed when it has no page', async () => {
    loadFramePage.mockReturnValueOnce(new Promise(() => {}))
    const late = await trialForAgent(frameWith(slider('Title')).id, ACTOR, {}, 20)
    expect(late).toEqual({ slidersNote: expect.stringContaining('still being tried') })
    loadFramePage.mockRejectedValueOnce(new Error('busy'))
    vi.spyOn(console, 'warn').mockImplementationOnce(() => {})
    const failed = await trialForAgent(frameWith(slider('Title')).id, ACTOR)
    expect(failed).toEqual({ slidersNote: expect.stringContaining('could not be tried') })
  })
})
