import type Anthropic from '@anthropic-ai/sdk'
import { z } from 'zod'
import { zodToJsonSchema } from 'zod-to-json-schema'
import { CANVAS_TOOLS } from './canvas.ts'
import { COMMENT_TOOLS } from './comments.ts'
import { FRAME_TOOLS } from './frames.ts'
import { GUIDANCE_TOOLS } from './guidance.ts'
import { MEDIA_TOOLS } from './media.ts'
import { MOTION_TOOLS } from './motion.ts'
import { TOKEN_TOOLS } from './tokens.ts'
import type { ToolBlock, ToolDefinition, ToolOutcome } from './types.ts'
import { isFailure } from './reply.ts'

/**
 * The shared tool registry: every canvas tool MCP clients and the resident
 * agent both call, defined once (docs/tools.md). server/mcp.ts registers each
 * from here; server/resident.ts offers each with a schema generated from the
 * same zod input and runs the same handler.
 */
export const SHARED_TOOLS: readonly ToolDefinition[] = [
  ...MOTION_TOOLS,
  ...GUIDANCE_TOOLS,
  ...TOKEN_TOOLS,
  ...COMMENT_TOOLS,
  ...CANVAS_TOOLS,
  ...MEDIA_TOOLS,
  ...FRAME_TOOLS,
]

const byName = new Map(SHARED_TOOLS.map((tool) => [tool.name, tool]))
if (byName.size !== SHARED_TOOLS.length) throw new Error('two shared tools carry the same name')

export const SHARED_TOOL_NAMES: readonly string[] = SHARED_TOOLS.map((tool) => tool.name)

export function sharedTool(name: string): ToolDefinition | undefined {
  return byName.get(name)
}

/** A registered tool by name; a typo is a startup error, not a missing tool. */
export function requireSharedTool(name: string): ToolDefinition {
  const tool = byName.get(name)
  if (!tool) throw new Error(`no shared tool named ${name}`)
  return tool
}

/* ---------------------------------------------------------------- */
/* The resident's view of a tool                                    */
/* ---------------------------------------------------------------- */

/** What a resident run already knows: the canvas it serves and its own name. */
const RESIDENT_CONTEXT = ['canvas_id', 'agent_name'] as const

/** The parameters the resident is offered: the MCP input minus what its run knows, plus its own. */
export function residentShape(tool: ToolDefinition): z.ZodRawShape {
  const omitted = new Set<string>(tool.residentOmits ?? RESIDENT_CONTEXT)
  const shape: z.ZodRawShape = {}
  for (const [key, field] of Object.entries(tool.input)) if (!omitted.has(key)) shape[key] = field
  return { ...shape, ...tool.residentInput }
}

/**
 * Tools the resident has under another name. A description written for MCP
 * names the MCP tool; the resident reads the one it can call.
 */
export const RESIDENT_TOOL_ALIASES: Readonly<Record<string, string>> = {
  get_frame_screenshot: 'screenshot_frame',
  get_component_preview: 'screenshot_component',
  append_frame_html: 'begin_frame_rewrite',
  get_frame: 'get_frame_html',
}

const aliasPattern = new RegExp(`\\b(${Object.keys(RESIDENT_TOOL_ALIASES).join('|')})\\b`, 'g')

/** The description the resident reads: the one description, its tool names as the resident has them, and its note. */
export function residentDescription(tool: ToolDefinition): string {
  const text = tool.description.replace(aliasPattern, (name) => RESIDENT_TOOL_ALIASES[name] ?? name)
  return tool.residentNote ? `${text} ${tool.residentNote}` : text
}

/**
 * A zod object as the JSON Schema a provider is sent: every subschema inline
 * (no $ref), as the messages, Responses and Chat Completions APIs all accept.
 */
export function providerSchema(object: z.AnyZodObject): Anthropic.Tool['input_schema'] {
  return zodToJsonSchema(object, { $refStrategy: 'none' }) as Anthropic.Tool['input_schema']
}

/** The tool as the resident's provider is sent it. */
export function residentTool(name: string): Anthropic.Tool {
  const tool = requireSharedTool(name)
  return {
    name: tool.name,
    description: residentDescription(tool),
    input_schema: providerSchema(z.object(residentShape(tool))),
  }
}

/**
 * A resident call's input checked against the parameters it was shown, as an
 * MCP call is before its handler runs: refused with what is wrong, or parsed,
 * with the run's own canvas filled in. An optional parameter given as null
 * counts as not given, as the resident's handlers always read it.
 */
export function residentInput(
  tool: ToolDefinition,
  raw: unknown,
  canvasId: string,
): { ok: true; input: Record<string, unknown> } | { ok: false; error: string } {
  const shape = residentShape(tool)
  const given: Record<string, unknown> = { ...(typeof raw === 'object' && raw !== null ? raw : {}) }
  for (const [key, value] of Object.entries(given)) {
    const field = shape[key]
    if (value === null && field?.isOptional() && !field.isNullable()) delete given[key]
  }
  const checked = z.object(shape).safeParse(given)
  if (!checked.success) {
    const issues = checked.error.issues.map((issue) => `${issue.path.join('.') || 'input'}: ${issue.message}`)
    return { ok: false, error: `Invalid arguments for ${tool.name}: ${issues.join('; ')}` }
  }
  const input: Record<string, unknown> = { ...checked.data }
  if ('canvas_id' in tool.input && !('canvas_id' in shape)) input.canvas_id = canvasId
  return { ok: true, input }
}

/** A reply's blocks as the model takes them. */
export function modelContent(blocks: readonly ToolBlock[]): (Anthropic.TextBlockParam | Anthropic.ImageBlockParam)[] {
  return blocks.map((block) =>
    block.type === 'text'
      ? { type: 'text' as const, text: block.text }
      : {
          type: 'image' as const,
          source: {
            type: 'base64' as const,
            media_type: block.mimeType as 'image/jpeg' | 'image/png' | 'image/webp' | 'image/gif',
            data: block.data,
          },
        },
  )
}

/** A reply's blocks as a resident tool result's content: one text block reads as plain text. */
export function residentContent(blocks: ToolBlock[]): Anthropic.ToolResultBlockParam['content'] {
  const [first] = blocks
  return blocks.length === 1 && first?.type === 'text' ? first.text : modelContent(blocks)
}

/** An outcome as MCP returns it: a refusal reads "Error: …", as every MCP tool error does. */
export function mcpResult(outcome: ToolOutcome) {
  if (isFailure(outcome))
    return { content: [{ type: 'text' as const, text: `Error: ${outcome.error}` }], isError: true }
  return outcome
}
