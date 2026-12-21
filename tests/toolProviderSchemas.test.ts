import type Anthropic from '@anthropic-ai/sdk'
import { describe, expect, it, vi } from 'vitest'
import { TOOLS, chatTools } from '../server/resident.ts'
import { toTools as chatCompletionsTools } from '../server/chatCompletionsAgent.ts'
import { toTools as responsesTools } from '../server/openaiAgent.ts'
import { STEP_TOOLS } from '../server/runSteps.ts'
import { SHARED_TOOL_NAMES } from '../server/tools/registry.ts'

vi.mock('../server/db/persist.ts', () => ({ saveCanvas: () => {}, saveFrame: () => {}, saveActivity: () => {} }))

/* The resident's tool schemas go to three provider APIs as they are: the
   messages API (input_schema), the Responses API and Chat Completions
   (parameters, not strict). Registry tools build theirs from zod (server/tools/registry.ts),
   so this holds every schema the resident sends to what all three accept. */

/** Provider tool names: letters, digits, _ and -, at most 64. */
const TOOL_NAME = /^[a-zA-Z0-9_-]{1,64}$/

/** The JSON Schema words the resident's schemas may use; all three providers take each of them. */
const KEYWORDS = new Set([
  '$schema',
  'type',
  'description',
  'properties',
  'required',
  'additionalProperties',
  'items',
  'enum',
  'const',
  'anyOf',
  'default',
  'minimum',
  'maximum',
  'exclusiveMinimum',
  'exclusiveMaximum',
  'minLength',
  'maxLength',
  'minItems',
  'maxItems',
  'pattern',
  'format',
])

const JSON_TYPES = new Set(['object', 'array', 'string', 'number', 'integer', 'boolean', 'null'])

/** Every keyword misuse in a schema, by its path. */
function problems(schema: unknown, path: string): string[] {
  if (typeof schema !== 'object' || schema === null || Array.isArray(schema)) return [`${path}: not a schema object`]
  const found: string[] = []
  const node = schema as Record<string, unknown>
  for (const [key, value] of Object.entries(node)) {
    if (!KEYWORDS.has(key)) found.push(`${path}: unsupported keyword ${key}`)
    if (key === 'type') {
      const types = Array.isArray(value) ? value : [value]
      for (const type of types) if (!JSON_TYPES.has(String(type))) found.push(`${path}: unknown type ${String(type)}`)
    }
  }
  const properties = node.properties
  if (properties !== undefined) {
    if (typeof properties !== 'object' || properties === null) found.push(`${path}: properties is not an object`)
    else
      for (const [key, value] of Object.entries(properties)) found.push(...problems(value, `${path}.properties.${key}`))
    const required = node.required
    if (required !== undefined) {
      if (!Array.isArray(required)) found.push(`${path}: required is not a list`)
      else
        for (const key of required)
          if (!(String(key) in (properties as object))) found.push(`${path}: required ${String(key)} is not a property`)
    }
  }
  if (typeof node.items === 'object' && node.items !== null) found.push(...problems(node.items, `${path}.items`))
  if (typeof node.additionalProperties === 'object' && node.additionalProperties !== null)
    found.push(...problems(node.additionalProperties, `${path}.additionalProperties`))
  if (Array.isArray(node.anyOf))
    node.anyOf.forEach((option, i) => found.push(...problems(option, `${path}.anyOf.${i}`)))
  return found
}

/** Every tool a resident run can be sent: the editing set, the chat set with its optional tools, and the steps. */
function residentTools(): Anthropic.Tool[] {
  const all = new Map<string, Anthropic.Tool>()
  for (const tool of [...TOOLS, ...chatTools(true, true, true), ...STEP_TOOLS]) all.set(tool.name, tool)
  return [...all.values()]
}

describe('the resident tool schemas', () => {
  const tools = residentTools()

  it('cover every registry tool', () => {
    const names = new Set(tools.map((tool) => tool.name))
    for (const name of SHARED_TOOL_NAMES) expect(names.has(name), name).toBe(true)
  })

  it('carry names every provider takes', () => {
    for (const tool of tools) expect(tool.name, tool.name).toMatch(TOOL_NAME)
  })

  it('are an object schema at the root, with no combinator there', () => {
    for (const tool of tools) {
      const schema = tool.input_schema as Record<string, unknown>
      expect(schema.type, tool.name).toBe('object')
      for (const key of ['anyOf', 'oneOf', 'allOf', 'not']) expect(schema[key], `${tool.name} ${key}`).toBeUndefined()
    }
  })

  it('are self-contained: no $ref or definitions to resolve', () => {
    for (const tool of tools) {
      const text = JSON.stringify(tool.input_schema)
      expect(text, tool.name).not.toMatch(/"\$ref"|"\$defs"|"definitions"/)
    }
  })

  it('use only the keywords all three providers accept', () => {
    const found = tools.flatMap((tool) => problems(tool.input_schema, tool.name))
    expect(found).toEqual([])
  })

  it('reach the Responses API as non-strict functions with the same parameters', () => {
    const converted = responsesTools(tools) as Array<Record<string, unknown>>
    converted.forEach((tool, i) => {
      expect(tool.type).toBe('function')
      expect(tool.strict).toBe(false)
      expect(tool.name).toBe(tools[i]?.name)
      expect(tool.parameters).toBe(tools[i]?.input_schema)
    })
  })

  it('reach Chat Completions as functions with the same parameters', () => {
    const converted = chatCompletionsTools(tools) as Array<{ type: string; function: Record<string, unknown> }>
    converted.forEach((tool, i) => {
      expect(tool.type).toBe('function')
      expect(tool.function.name).toBe(tools[i]?.name)
      expect(tool.function.parameters).toBe(tools[i]?.input_schema)
    })
  })
})
