import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js'
import type { Tool } from '@modelcontextprotocol/sdk/types.js'
import { describe, expect, it, vi } from 'vitest'
import { buildMcpServer } from '../server/mcp.ts'
import { OUTSIDE_TOOLS, RESIDENT_TOOL_NAMES, TOOLS } from '../server/resident.ts'
import { BLENDER_TOOLS } from '../server/blenderTools.ts'
import { COMPONENT_TOOL_NAMES } from '../server/componentTools.ts'
import { DESIGN_LIBRARY_TOOL_NAMES } from '../server/libraryTools.ts'
import { SPEECH_TOOLS } from '../server/speechTools.ts'
import { SHARED_TOOLS, SHARED_TOOL_NAMES, residentDescription, residentShape } from '../server/tools/registry.ts'

vi.mock('../server/db/persist.ts', () => ({ saveCanvas: () => {}, saveFrame: () => {}, saveActivity: () => {} }))

/* One tool registry (server/tools/, docs/tools.md). A canvas tool that MCP
   clients and the resident agent both call is defined once there; every
   other MCP tool is listed here with the reason it is not. Adding an MCP tool
   without deciding which forces this test to fail. */

/** Shared through their own module before the registry: one zod shape each, run by both callers. */
const MODULE_SHARED = [
  ...SPEECH_TOOLS.map((tool) => tool.name),
  ...BLENDER_TOOLS.map((tool) => tool.name),
  ...COMPONENT_TOOL_NAMES,
  ...DESIGN_LIBRARY_TOOL_NAMES,
]

/** The resident agent does the same thing with differently shaped tools. */
const EQUIVALENT: Record<string, string[]> = {
  get_frame: ['get_frame_html', 'inspect_frame'],
  get_frame_screenshot: ['screenshot_frame'],
  get_component_preview: ['screenshot_component'],
  append_frame_html: ['begin_frame_rewrite', 'append_frame_rewrite', 'commit_frame_rewrite'],
}

/** MCP only: already in every resident run's prompt, or meaningless for an agent that lives on one canvas. */
const BY_CONTEXT = [
  'get_guide', // the system prompt carries the guide's sections
  'get_guidelines', // canvas guidelines ride as a system block
  'list_guidelines',
  'list_skills', // the skill list rides in the # Canvas skills system block
  'get_feedback', // feedback, cards and comments arrive in the kickoff
  'list_queued_cards', // the resident takes its stage's cards in its own sweep (takeQueuedCardsFor)
  'claim_card',
  'finish_card', // a resident run settles its cards itself (advanceCard / failCard)
  'get_comments',
  'get_review', // for agents from outside: a comment the resident takes arrives in the kickoff, described (describeCommentAnchor)
  'list_canvases', // a resident run is scoped to its canvas
  'create_canvas',
  'duplicate_canvas', // a copy is a new canvas; a resident run stays on the one it serves
  'create_webhook', // a webhook reaches outside the canvas and mails its owner: only an agent the person connected sets one
  'list_webhooks',
  'test_webhook',
  'delete_webhook',
  'get_profile',
  'get_usage', // the harness meters a resident run itself; the ledger is for the humans and connected agents
]

/** MCP only, for now: real gaps, things MCP agents can do and resident agents cannot yet. */
const MISSING = [
  'get_canvas',
  'delete_frame',
  'compare_with_url', // a drift review is queued as a drift card (Analyze the gaps); the resident's part is post_drift_finding
  'list_frame_versions',
  'restore_frame_version',
  'set_page_background',
  'export_frame',
  'upload_asset',
  'upload_font', // a resident run has no file to send: people add fonts in Settings → Fonts
  'create_live_frame',
  'list_linear_issues', // integration tools, registered by their connections
  'get_linear_issue',
  'get_handoff', // a dev task's brief serves the Orca coding agent it was launched for
  'update_dev_task', // only the Orca coding agent reports on its own task; a resident has none
  'export_frame_code', // frame → code is written through the UI's diff preview and the desktop dialog
  'suggest_code_links', // a resident run with a linked project searches it itself with repo_search
  'set_frame_approval', // a status only when a person asks; resident runs leave sign-off to people (the review loop moves statuses itself)
]

/** Resident tools without an MCP tool of that name: the resident's shapes of an EQUIVALENT tool. */
const RESIDENT_ONLY = Object.values(EQUIVALENT).flat()

async function mcpTools(): Promise<Tool[]> {
  const server = buildMcpServer('Test Owner', 'test-owner-id')
  const client = new Client({ name: 'registry-test', version: '1.0.0' })
  const [a, b] = InMemoryTransport.createLinkedPair()
  await server.connect(b)
  await client.connect(a)
  const { tools } = await client.listTools()
  await client.close()
  await server.close()
  return tools
}

describe('the tool registry', () => {
  it('holds every MCP tool, or records why not', async () => {
    const decided = new Set([
      ...SHARED_TOOL_NAMES,
      ...MODULE_SHARED,
      ...Object.keys(EQUIVALENT),
      ...BY_CONTEXT,
      ...MISSING,
    ])
    const undecided = (await mcpTools()).map((tool) => tool.name).filter((name) => !decided.has(name))
    expect(undecided).toEqual([])
  })

  it('puts each MCP tool in exactly one list', async () => {
    const mcp = new Set((await mcpTools()).map((tool) => tool.name))
    const lists = [SHARED_TOOL_NAMES, MODULE_SHARED, Object.keys(EQUIVALENT), BY_CONTEXT, MISSING]
    const all = lists.flat()
    expect(new Set(all).size, 'a tool is in two lists').toBe(all.length)
    for (const name of all) expect(mcp.has(name), `${name} is no longer an MCP tool`).toBe(true)
  })

  it('keeps the MCP-only lists honest', () => {
    const resident = new Set(RESIDENT_TOOL_NAMES)
    for (const name of [...Object.keys(EQUIVALENT), ...BY_CONTEXT, ...MISSING])
      expect(resident.has(name), `${name} is now a resident tool; move it to the registry`).toBe(false)
    for (const name of RESIDENT_ONLY) expect(resident.has(name), `${name} is gone from the resident`).toBe(true)
  })

  it('offers the resident every registry tool, and no MCP name it does not share', () => {
    const resident = new Set(RESIDENT_TOOL_NAMES)
    for (const name of SHARED_TOOL_NAMES)
      expect(resident.has(name), `${name} is not offered to the resident`).toBe(true)
    const known = new Set([...SHARED_TOOL_NAMES, ...MODULE_SHARED, ...RESIDENT_ONLY])
    expect(RESIDENT_TOOL_NAMES.filter((name) => !known.has(name))).toEqual([])
  })

  it('registers each registry tool over MCP as it is defined', async () => {
    const listed = new Map((await mcpTools()).map((tool) => [tool.name, tool]))
    for (const tool of SHARED_TOOLS) {
      const mcp = listed.get(tool.name)
      expect(mcp, tool.name).toBeDefined()
      expect(mcp?.title).toBe(tool.title)
      expect(mcp?.description).toBe(tool.description)
      expect(mcp?.annotations).toEqual(tool.annotations)
      expect(mcp?._meta).toEqual(tool.mcpMeta)
      expect(Object.keys(mcp?.inputSchema.properties ?? {})).toEqual(Object.keys(tool.input))
    }
  })

  it('gives the resident the same description, with its own tool names and note', () => {
    const offered = new Map(TOOLS.map((tool) => [tool.name, tool]))
    for (const tool of SHARED_TOOLS) {
      expect(offered.get(tool.name)?.description).toBe(residentDescription(tool))
      if (tool.residentNote) expect(residentDescription(tool).endsWith(tool.residentNote)).toBe(true)
    }
  })

  it('never asks the resident for what its run already knows', () => {
    for (const tool of SHARED_TOOLS) expect(Object.keys(residentShape(tool))).not.toContain('agent_name')
  })

  it('names in a shared description only tools the resident has, or the ones its prompt explains', async () => {
    const mcp = new Set((await mcpTools()).map((tool) => tool.name))
    const resident = new Set(RESIDENT_TOOL_NAMES)
    const named = new Set<string>()
    for (const tool of SHARED_TOOLS) {
      const text = residentDescription(tool)
      for (const name of mcp) if (!resident.has(name) && new RegExp(`\\b${name}\\b`).test(text)) named.add(name)
    }
    expect([...named].sort()).toEqual([...OUTSIDE_TOOLS].sort())
  })
})

describe('resident capabilities', () => {
  it('gives resident agents the canvas and export tools ported with agent quality', () => {
    expect(RESIDENT_TOOL_NAMES).toEqual(
      expect.arrayContaining(['update_canvas', 'set_canvas_thumbnail', 'create_components', 'export_layer']),
    )
  })

  it('gives resident agents the prototype tools', () => {
    expect(RESIDENT_TOOL_NAMES).toEqual(expect.arrayContaining(['get_prototype', 'set_prototype_start']))
  })

  it('gives resident agents every speech tool', () => {
    expect(RESIDENT_TOOL_NAMES).toEqual(
      expect.arrayContaining([
        'list_speech_engines',
        'estimate_speech',
        'transcribe_clip',
        'generate_voiceover',
        'get_transcript',
        'list_voices',
      ]),
    )
  })
})
