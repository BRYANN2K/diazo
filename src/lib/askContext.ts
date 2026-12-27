/**
 * What an ask points at, as the field shows it and as it is sent
 * (shared/askContext.ts): the selection attaches itself, `@` adds frames and
 * pages by name, the images are the field's own. Pure.
 */
import { MAX_CONTEXT_FRAMES, MAX_CONTEXT_PAGES, type AskContextInput, type AskTarget } from '../../shared/askContext'
import type { ComponentDef } from '../../shared/components'
import type { Frame } from '../../shared/types'
import { isCanvasElement } from './drawing'
import type { useT } from './i18n'
import { buildLayerTree, findLayer, layerName, type LayerKind } from './layers'

/** A frame or a page named with `@`. */
export interface AskPick extends AskTarget {
  kind: 'frame' | 'page'
}

/** The selection as the field points at it: one element, or frames. */
export type AskSelection =
  | { kind: 'element'; frameId: string; selector: string; label: string; layer: LayerKind }
  | { kind: 'frames'; frames: AskTarget[] }

export interface SelectionSource {
  frames: readonly Frame[]
  selectedIds: readonly string[]
  selectedElement: { frameId: string; selector: string } | null
  /** the canvas's components: one is named by its own name, as in Layers */
  components?: readonly Pick<ComponentDef, 'id' | 'name'>[] | undefined
}

export function askSelection({
  frames,
  selectedIds,
  selectedElement,
  components = [],
}: SelectionSource): AskSelection | undefined {
  const within = selectedElement && frames.find((frame) => frame.id === selectedElement.frameId)
  if (selectedElement && within) {
    const { selector } = selectedElement
    const tree = buildLayerTree(within.html)
    const node = findLayer(tree, selector)
    const component = node?.componentId && components.find(({ id }) => id === node.componentId)
    /* a shape on its own is its whole frame, and has the name of it */
    const alone = isCanvasElement(within.html) && tree.length === 1 && tree[0] === node
    const named = component ? component.name : alone ? within.name : node && layerName(node)
    return {
      kind: 'element',
      frameId: within.id,
      selector,
      /* a part of a drawing has no layer of its own: its tag */
      label: named || (selector.split(' > ').at(-1) ?? '').replace(/:nth-of-type\(\d+\)$/, ''),
      layer: node?.kind ?? 'box',
    }
  }
  const selected = frames.filter((frame) => selectedIds.includes(frame.id)).map(({ id, name }) => ({ id, name }))
  return selected.length ? { kind: 'frames', frames: selected } : undefined
}

/** What tells one selection from another: a selection taken off the field
 *  comes back with the next one. */
export function selectionKey(selection: AskSelection): string {
  if (selection.kind === 'element') return `${selection.frameId}:${selection.selector}`
  return selection.frames.map((frame) => frame.id).join(',')
}

/** The selection in words, for whoever asks about it. `room` is how many of its frames
 *  go with the ask, when others are named beside them. */
export function selectionName(
  selection: AskSelection,
  t: ReturnType<typeof useT>,
  room: number = MAX_CONTEXT_FRAMES,
): string {
  if (selection.kind === 'element') return selection.label || t('ask.element')
  const { frames } = selection
  if (frames.length === 1) return frames[0]!.name
  /* one ask carries so many: say how many of them it takes */
  return frames.length > room
    ? t('ask.framesOf', { count: room, total: frames.length })
    : t('ask.frames', { count: frames.length })
}

/** What is sent: ids, each once, within what one ask may carry. The element
 *  goes with its frame, which is not named twice. */
export function askContextInput(
  selection: AskSelection | undefined,
  picks: readonly AskPick[],
  attachments: readonly string[],
): AskContextInput | undefined {
  const of = (kind: AskPick['kind']) => picks.filter((pick) => pick.kind === kind).map((pick) => pick.id)
  const element = selection?.kind === 'element' ? selection : undefined
  const pointed = selection?.kind === 'frames' ? selection.frames.map((frame) => frame.id) : []
  const frames = [...new Set([...of('frame'), ...pointed])].slice(0, MAX_CONTEXT_FRAMES)
  const pages = [...new Set(of('page'))].slice(0, MAX_CONTEXT_PAGES)
  const input: AskContextInput = {
    ...(frames.length ? { frames } : {}),
    ...(element ? { element: { frameId: element.frameId, selector: element.selector } } : {}),
    ...(pages.length ? { pages } : {}),
    ...(attachments.length ? { attachments: [...attachments] } : {}),
  }
  return Object.keys(input).length ? input : undefined
}
