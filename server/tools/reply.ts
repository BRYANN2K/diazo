import { z } from 'zod'
import type { ToolFailure, ToolOutcome, ToolReply } from './types.ts'

/* The small vocabulary every shared tool answers in. */

/** A refusal the caller shows as its error. */
export function failure(error: string): ToolFailure {
  return { error }
}

export function isFailure(value: unknown): value is ToolFailure {
  return typeof value === 'object' && value !== null && 'error' in value && !('content' in value)
}

/** One text block. */
export function textReply(text: string): ToolReply {
  return { content: [{ type: 'text', text }] }
}

/** Data as MCP has always printed it: a string as is, anything else as indented JSON. */
export function prettyJson(data: unknown): ToolReply {
  return textReply(typeof data === 'string' ? data : JSON.stringify(data, null, 2))
}

/** Data as the resident has always read it: one line of JSON. */
export function compactJson(data: unknown): ToolReply {
  return textReply(JSON.stringify(data))
}

/** Text blocks added after the first (the data), ahead of the caller's own notes. */
export function withNotesFirst<T extends { content: unknown[] }>(reply: T, notes: string[]): T {
  reply.content.splice(1, 0, ...notes.map((note) => ({ type: 'text' as const, text: note })))
  return reply
}

/** Pretty JSON followed by one nudge block. */
export function prettyJsonWithNudge(data: unknown, nudge: string): ToolReply {
  return {
    content: [
      { type: 'text', text: JSON.stringify(data, null, 2) },
      { type: 'text', text: nudge },
    ],
  }
}

export type { ToolOutcome }

/** The display name every MCP tool that writes to a canvas asks for. */
export const agentName = z
  .string()
  .describe(
    'Your display name, shown live to everyone on the canvas (e.g. "Claude", "Codex"). Reuse the SAME name on every call so your work is attributed consistently.',
  )
