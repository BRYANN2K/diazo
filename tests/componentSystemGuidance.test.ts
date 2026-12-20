import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js'
import { describe, expect, it, vi } from 'vitest'
import { COMPONENTS, COMPOSE_CHECK, DESIGN_BRIEF, DOOP_GUIDE, SYSTEM_FIRST } from '../server/guide'
import { RESIDENT_TOOL_NAMES, TOOLS, systemFor } from '../server/resident'
import { AGENT_ROLES } from '../shared/agents'

vi.mock('../server/db/persist.ts', () => ({ saveCanvas: () => {}, saveFrame: () => {}, saveActivity: () => {} }))

/**
 * An agent should set a canvas up the way a designer sets up a Figma file: tokens, then a
 * component system (from Diazo's design libraries first), then screens composed from it. The
 * guide says so first, both agents hear it in the same words, and the check is in the
 * description of every tool that writes a whole frame.
 */

async function mcpTools() {
  const { buildMcpServer } = await import('../server/mcp')
  const server = buildMcpServer('Test Owner', 'test-owner-id')
  const client = new Client({ name: 'guidance-test', version: '1.0.0' })
  const [a, b] = InMemoryTransport.createLinkedPair()
  await server.connect(b)
  await client.connect(a)
  const { tools } = await client.listTools()
  await client.close()
  await server.close()
  return tools
}

describe('the component system in the agent guidance', () => {
  it('opens the guide with the system: tokens, then components, then screens composed from them', () => {
    expect(DOOP_GUIDE.indexOf(SYSTEM_FIRST)).toBeGreaterThan(-1)
    expect(DOOP_GUIDE.indexOf(SYSTEM_FIRST)).toBeLessThan(DOOP_GUIDE.indexOf('## The room you'))
    const tokens = SYSTEM_FIRST.indexOf('Tokens first')
    const components = SYSTEM_FIRST.indexOf('Components next')
    const screens = SYSTEM_FIRST.indexOf('Then screens')
    expect(tokens).toBeGreaterThan(-1)
    expect(components).toBeGreaterThan(tokens)
    expect(screens).toBeGreaterThan(components)
    expect(SYSTEM_FIRST).toContain('the way a designer sets up a Figma file')
    expect(SYSTEM_FIRST).toContain('never a copied frame')
    expect(DESIGN_BRIEF).toContain('Then set up the system before the first screen')
  })

  it('looks in the design libraries before making components', () => {
    const libraries = SYSTEM_FIRST.indexOf('search_library')
    expect(libraries).toBeGreaterThan(-1)
    expect(SYSTEM_FIRST).toContain('list_components with libraries=true')
    expect(SYSTEM_FIRST.indexOf('create_components')).toBeGreaterThan(libraries)
  })

  it('asks for components by judgment, not after a third copy', () => {
    expect(COMPONENTS).toContain('Think in a component system')
    expect(COMPONENTS).toContain('Write a reusable piece as a component the first time')
    expect(COMPONENTS).not.toContain('Before you write the same block a third time')
  })

  it('reaches every resident role in the same words', () => {
    for (const role of AGENT_ROLES) {
      const prompt = systemFor(role)
      expect(prompt).toContain(DESIGN_BRIEF)
      expect(prompt).toContain(COMPONENTS)
      expect(prompt).toContain(SYSTEM_FIRST)
      expect(prompt).toContain('Check reuse too')
    }
  })

  it('asks for the check at the moment HTML is written, over MCP and in the resident', async () => {
    const tools = await mcpTools()
    for (const name of ['create_frame', 'append_frame_html', 'set_frame_html'])
      expect(tools.find((tool) => tool.name === name)?.description).toContain(COMPOSE_CHECK)
    for (const name of ['create_frame', 'set_frame_html', 'begin_frame_rewrite'])
      expect(TOOLS.find((tool) => tool.name === name)?.description).toContain(COMPOSE_CHECK)
  })

  it('adds one batch tool, create_components, and no second name for an existing one', async () => {
    const names = (await mcpTools()).map((tool) => tool.name)
    expect(new Set(names).size).toBe(names.length)
    expect(new Set(RESIDENT_TOOL_NAMES).size).toBe(RESIDENT_TOOL_NAMES.length)
    expect(names.filter((name) => /^create_component/.test(name)).sort()).toEqual([
      'create_component',
      'create_components',
    ])
  })
})
