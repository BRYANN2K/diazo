import { useMemo } from 'react'
import { canvasPages, pageFrames } from '../../../shared/pages'
import type { AskPick } from '../../lib/askContext'
import { isCanvasElement } from '../../lib/drawing'
import { useT, type Translate } from '../../lib/i18n'
import { MOD_KEY } from '../../lib/keys'
import { useStore } from '../../lib/store'
import {
  AttachmentIcon,
  ClockIcon,
  CommentIcon,
  DuelIcon,
  FrameIcon,
  ImageIcon,
  PageIcon,
  PlugIcon,
  PlusIcon,
  SkillIcon,
} from '../ui/icons'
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

/** What a field can start besides an ask. */
export interface AskStarts {
  onAttach: () => void
  /** shows the past conversations, in Agent */
  onPast: () => void
  onDuel: () => void
  onConnect: (() => void) | undefined
}

type StartRow = Pick<AskMenuEntry, 'key' | 'name' | 'icon' | 'keys'> & { onPick: () => void }

/** The rows that the menu of "+" and the list of `/` share: a thing has one name in both.
 *  `more` is what goes under the line of that menu, in its order. */
export function startRows(
  t: Translate,
  { onAttach, onPast, onDuel, onConnect }: AskStarts,
): { attach: StartRow; more: StartRow[] } {
  return {
    attach: { key: 'attach', name: t('ask.attach'), icon: <ImageIcon />, keys: `${MOD_KEY}V`, onPick: onAttach },
    more: [
      { key: 'past', name: t('ask.past'), icon: <ClockIcon />, onPick: onPast },
      { key: 'duel', name: t('ask.compare'), icon: <DuelIcon />, onPick: onDuel },
      ...(onConnect ? [{ key: 'connect', name: t('editor.connectAgent'), icon: <PlugIcon />, onPick: onConnect }] : []),
    ],
  }
}

/** The same as a phone's sheet has them, until it is rebuilt. */
function phoneRows(t: Translate, { onAttach, onDuel, onConnect }: AskStarts, canEdit: boolean): StartRow[] {
  return [
    ...(canEdit
      ? [
          { key: 'attach', name: t('ask.attach'), icon: <AttachmentIcon />, onPick: onAttach },
          { key: 'duel', name: t('ask.actDuel'), icon: <DuelIcon />, onPick: onDuel },
        ]
      : []),
    ...(onConnect ? [{ key: 'connect', name: t('canvas.connectAi'), icon: <PlugIcon />, onPick: onConnect }] : []),
  ]
}

/** What `/` offers: the canvas's skills and a new one, then what the field can start.
 *  An action with nothing to do there has no row. */
export function useActEntries({
  canEdit,
  inSheet = false,
  onNewSkill,
  onNewThread,
  ...starts
}: AskStarts & {
  canEdit: boolean
  /** a phone's sheet: one line for a skill, and none to make one */
  inSheet?: boolean
  onNewSkill: () => void
  onNewThread?: (() => void) | undefined
}): AskMenuEntry[] {
  const t = useT()
  const skills = useStore((s) => s.canvas?.skills)
  const action = ({ key, icon, ...row }: StartRow): AskMenuEntry => ({
    ...row,
    group: 'actions',
    key: `act:${key}`,
    icon: <span className="contents [&_svg]:size-3.5">{icon}</span>,
  })
  const skillRows = (canEdit ? (skills ?? []) : []).map(({ name, description }): AskMenuEntry => ({
    group: 'skills',
    key: `skill:${name}`,
    name,
    writes: `/${name} `,
    ...(inSheet
      ? { icon: <span className="text-caption">/</span>, hint: description }
      : { icon: <SkillIcon className="size-3.5" />, shown: `/${name}`, under: description }),
  }))
  const { attach, more } = startRows(t, starts)
  return [
    ...skillRows,
    ...(canEdit && !inSheet
      ? [
          {
            group: 'skills' as const,
            key: 'new-skill',
            name: t('panels.skillNew'),
            icon: <PlusIcon className="size-3.5" />,
            stays: true,
            onPick: onNewSkill,
          },
        ]
      : []),
    ...(onNewThread
      ? [
          action({
            key: 'new',
            name: t('ask.newThread'),
            icon: inSheet ? <PlusIcon /> : <CommentIcon />,
            onPick: onNewThread,
          }),
        ]
      : []),
    ...(inSheet || !canEdit ? phoneRows(t, starts, canEdit) : [attach, ...more]).map(action),
  ]
}
