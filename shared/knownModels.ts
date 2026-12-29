/**
 * What a provider said its models can do: whether each sees images, and the
 * efforts it takes. OpenRouter, DeepSeek and Kimi say it in their lists
 * (server/modelCatalog.ts), and the answer is kept in the account's row for the
 * runs, which may be in another process and must not ask at each step.
 */
import { z } from 'zod'
import { orderedLevels, type EffortLevel } from './effort.ts'
import type { ModelOption } from './modelMenu.ts'

export interface KnownModel {
  id: string
  vision: boolean
  /** lowest first; empty for a model with no effort control */
  efforts: EffortLevel[]
}

const stored = z.object({
  known: z.array(z.object({ id: z.string(), vision: z.boolean(), efforts: z.array(z.string()) })).min(1),
})

/** What a run needs of a provider's list. */
export function knownModels(models: readonly ModelOption[]): KnownModel[] {
  return models.map(({ id, vision, efforts = [] }) => ({ id, vision, efforts }))
}

/** The same, read back from the row; undefined when it holds nothing of the kind. */
export function parseKnownModels(value: unknown): KnownModel[] | undefined {
  const parsed = stored.safeParse(value)
  if (!parsed.success) return undefined
  return parsed.data.known.map(({ id, vision, efforts }) => ({ id, vision, efforts: orderedLevels(efforts) }))
}
