import type { z } from 'zod'
import type { ToolAnnotations, ToolDefinition } from './types.ts'

/** Annotations of a tool that only reads. */
export const READ: ToolAnnotations = {
  readOnlyHint: true,
  destructiveHint: false,
  idempotentHint: true,
  openWorldHint: false,
}

/** Annotations of a tool that changes a canvas. */
export const WRITE: ToolAnnotations = {
  readOnlyHint: false,
  destructiveHint: false,
  idempotentHint: false,
  openWorldHint: false,
}

/** A tool definition with its handler typed by its own input shape. */
export function defineTool<S extends z.ZodRawShape>(definition: ToolDefinition<S>): ToolDefinition {
  return definition as unknown as ToolDefinition
}

/** The input without the named parameters: what a handler hands on to the code that does the work. */
export function omit<T extends Record<string, unknown>, K extends keyof T>(input: T, ...keys: K[]): Omit<T, K> {
  const rest: Record<string, unknown> = { ...input }
  for (const key of keys) delete rest[key as string]
  return rest as Omit<T, K>
}
