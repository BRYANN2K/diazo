import { useState, type MouseEvent } from 'react'
import { IDEA_NAMES, type IdeasAnswer } from '../../shared/questions'
import { useIdeaChoice, type IdeaChoice } from '../hooks/use-idea-choice'
import { useLocale, useT } from '../lib/i18n'
import { thingOf } from '../lib/ideas'
import { closeThread, isOpenThread } from '../lib/openThread'
import { useStore } from '../lib/store'
import { FailureLine } from './FailureLine'
import { OnlineButton } from './OnlineButton'
import { Button } from './ui/button'

const LOOK = { size: 'auto', className: 'min-h-7 max-w-full items-center py-[5px] break-words' } as const

/** "Use A", "Use B" and "Two others", under the two ideas of an agent, in the list and in the
 *  thread, for who can edit. */
export function IdeaButtons({ asked }: { asked: IdeasAnswer }) {
  const t = useT()
  const choice = useIdeaChoice(asked, (chosen) => {
    if (chosen === 'taken' && isOpenThread(asked.parentId)) closeThread({ giveBack: true })
  })
  /* a key pressed the button that went: the one that comes in its place has the keyboard */
  const [byKeyboard, setByKeyboard] = useState(false)
  const pressed = (run: () => void) => (e: MouseEvent) => {
    setByKeyboard(e.detail === 0)
    run()
  }
  if (!choice.canEdit || asked.question.ended) return null
  return (
    <div data-idea-choices="" className="flex max-w-full flex-wrap gap-1.5">
      {choice.unsure ? (
        <ChangedSince asked={asked} choice={choice} byKeyboard={byKeyboard} />
      ) : (
        <>
          {IDEA_NAMES.map((name) => (
            <OnlineButton
              key={name}
              {...LOOK}
              data-use-idea={name}
              autoFocus={byKeyboard && name === 'A'}
              disabled={choice.busy}
              offReason={choice.isGone ? t('stage.notOnPage') : undefined}
              onClick={pressed(() => choice.take(name))}
            >
              {t('stage.useIdea', { idea: name })}
            </OnlineButton>
          ))}
          {choice.canAskOthers && (
            <OnlineButton {...LOOK} data-two-others="" disabled={choice.busy} onClick={choice.askOthers}>
              {t('stage.twoOthers')}
            </OnlineButton>
          )}
        </>
      )}
      {choice.problem && <FailureLine className="basis-full">{choice.problem}</FailureLine>}
    </div>
  )
}

/** The thing was changed since the ideas came: what goes away is said first. */
export function ChangedSince({
  asked,
  choice,
  byKeyboard,
}: {
  asked: IdeasAnswer
  choice: IdeaChoice
  byKeyboard: boolean
}) {
  const t = useT()
  const { locale } = useLocale()
  const idea = choice.unsure ?? 'A'
  const thing = useStore((s) => {
    const root = s.comments.find((c) => c.id === asked.parentId)
    return root ? thingOf(s.canvas, root, locale) : ''
  })
  return (
    <>
      <p role="status" data-idea-unsure="" className="m-0 basis-full break-words text-ink">
        {t('stage.changedSinceIdeas', { thing, idea })}
      </p>
      <OnlineButton
        {...LOOK}
        data-use-idea={idea}
        autoFocus={byKeyboard}
        disabled={choice.busy}
        onClick={() => choice.take(idea)}
      >
        {t('stage.useIdea', { idea })}
      </OnlineButton>
      <Button {...LOOK} data-idea-cancel="" onClick={choice.cancel}>
        {t('common.cancel')}
      </Button>
    </>
  )
}
