import { useState } from 'react'
import type { IdeaName, IdeasAnswer } from '../../shared/questions'
import { useAgentWork } from '../lib/agentWork'
import { hasLeftPage } from '../lib/goneThing'
import { askTwoOthers, takeIdea, type Chosen } from '../lib/ideas'
import { canEditOpenCanvas, useStore } from '../lib/store'
import { useAskAction } from './use-ask-action'

export interface IdeaChoice {
  canEdit: boolean
  busy: boolean
  problem: string | undefined
  /** the thing is not on the page any more, so neither idea can be taken */
  isGone: boolean
  /** nobody looks for two others yet */
  canAskOthers: boolean
  /** the thing was changed since: this idea waits for a yes */
  unsure: IdeaName | null
  take: (name: IdeaName) => void
  askOthers: () => void
  cancel: () => void
}

/** The two ideas of a comment, and what one can do with them. `onChosen` is what became of a press. */
export function useIdeaChoice(asked: IdeasAnswer, onChosen?: (chosen: Chosen) => void): IdeaChoice {
  const canEdit = useStore(canEditOpenCanvas)
  const { busy, problem, act } = useAskAction(canEdit && !asked.question.ended)
  const [unsure, setUnsure] = useState<IdeaName | null>(null)
  const isGone = useStore(({ canvas, comments, streams }) => {
    const root = comments.find((c) => c.id === asked.parentId)
    return !!canvas && !!root && hasLeftPage(canvas, root, streams)
  })
  const work = useAgentWork().get(asked.parentId)
  const isLooking = work?.is === 'waiting' || work?.is === 'on' || work?.is === 'next'
  const after = (name: IdeaName | null) => (chosen: Chosen) => {
    setUnsure(chosen === 'changed' ? name : null)
    onChosen?.(chosen)
  }
  return {
    canEdit,
    busy,
    problem,
    isGone,
    canAskOthers: !isLooking,
    unsure: isGone ? null : unsure,
    take: (name) => act(() => takeIdea(asked, name, unsure === name).then(after(name))),
    askOthers: () => act(() => askTwoOthers(asked).then(after(null))),
    cancel: () => setUnsure(null),
  }
}
