import { useMemo, type ReactNode } from 'react'
import { canvasPages, pageFrames } from '../../../shared/pages'
import type { AskPick } from '../../lib/askContext'
import { isCanvasElement } from '../../lib/drawing'
import { useT } from '../../lib/i18n'
import { useStore } from '../../lib/store'
import { AttachmentIcon, DuelIcon, FrameIcon, PageIcon, PlugIcon, PlusIcon } from '../ui/icons'
import type { AskMenuEntry } from './useAskMenu'

/* The rows of the two lists of a field that asks: the one of Agent, and the line beside
   what is picked. Each says what a row does there. */

/** What `@` offers: the frames of the page in view, then the pages, but for those named
 *  already. */
export function usePointEntries(picks: readonly AskPick[], onPoint: (pick: AskPick) => void): AskMenuEntry[] {
  const canvas = useStore((s) => s.canvas)
  const activePageId = useStore((s) => s.activePageId)
  return useMemo(() => {
    if (!canvas) return []
    const pages = canvasPages(canvas)
    const picked = new Set(picks.map((pick) => pick.id))
    const entry = (kind: 'frame' | 'page', { id, name }: { id: string; name: string }): AskMenuEntry[] =>
      picked.has(id)
        ? []
        : [
            {
              group: kind === 'frame' ? 'frames' : 'pages',
              key: `${kind}:${id}`,
              name,
              icon: kind === 'frame' ? <FrameIcon className="size-3.5" /> : <PageIcon className="size-3.5" />,
              onPick: () => onPoint({ kind, id, name }),
            },
          ]
    return [
      /* a rectangle or an arrow drawn on the canvas is no design to point at */
      ...pageFrames(canvas, activePageId ?? pages[0]!.id)
        .filter((frame) => !isCanvasElement(frame.html ?? ''))
        .flatMap((frame) => entry('frame', frame)),
      ...pages.flatMap((page) => entry('page', page)),
    ]
  }, [canvas, activePageId, picks, onPoint])
}

/** What `/` offers: the canvas's skills, then what the field can start besides an ask.
 *  An action with nothing to do there has no row. */
export function useActEntries({
  canEdit,
  onNewThread,
  onAttach,
  onDuel,
  onConnect,
}: {
  canEdit: boolean
  onNewThread?: (() => void) | undefined
  onAttach: () => void
  onDuel: () => void
  onConnect: (() => void) | undefined
}): AskMenuEntry[] {
  const t = useT()
  const skills = useStore((s) => s.canvas?.skills)
  const action = (key: string, name: string, icon: ReactNode, onPick: () => void): AskMenuEntry => ({
    group: 'actions',
    key: `act:${key}`,
    name,
    icon,
    onPick,
  })
  return [
    ...(canEdit ? (skills ?? []) : []).map((skill): AskMenuEntry => ({
      group: 'skills',
      key: `skill:${skill.name}`,
      name: skill.name,
      icon: <span className="text-caption">/</span>,
      hint: skill.description,
      writes: `/${skill.name} `,
    })),
    ...(onNewThread ? [action('new', t('ask.newThread'), <PlusIcon className="size-3.5" />, onNewThread)] : []),
    ...(canEdit
      ? [
          action('attach', t('ask.attach'), <AttachmentIcon className="size-3.5" />, onAttach),
          action('duel', t('ask.actDuel'), <DuelIcon className="size-3.5" />, onDuel),
        ]
      : []),
    ...(onConnect ? [action('connect', t('canvas.connectAi'), <PlugIcon className="size-3.5" />, onConnect)] : []),
  ]
}
