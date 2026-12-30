import { useEffect, useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent, type RefObject } from 'react'
import { frameWorldPoint } from '../../shared/frameRotation'
import type { IdeaName, IdeasAnswer } from '../../shared/questions'
import { commentFrameId } from '../../shared/reviewInk'
import type { ElementComment, Frame } from '../../shared/types'
import { useIdeaChoice } from '../hooks/use-idea-choice'
import { useThreadKeys } from '../hooks/use-thread-keys'
import { useWindowPlace, type Beside } from '../hooks/use-window-place'
import { aboutComment } from '../lib/aboutComment'
import type { Bounds } from '../lib/elementRotate'
import { useLocale, useT } from '../lib/i18n'
import {
  COMPARED,
  around,
  closeCardOnTake,
  forgetThingRoom,
  pageWith,
  settleThingRoom,
  useHasPlace,
  useIsComparing,
  useThingRoom,
  type Compared,
} from '../lib/ideaCard'
import { closeThread, isOpenThread } from '../lib/openThread'
import { showPages, showPagesOfNow } from '../lib/pageShown'
import { PIN_FACE, WIDE_PIN, besideComment, onStage } from '../lib/pinBox'
import { placeOf } from '../lib/pinPlaces'
import { WHO_COLOR, useMyself, useWhoWrote } from '../lib/presence'
import { useStore } from '../lib/store'
import type { WorldBox } from '../lib/viewFit'
import type { Side } from '../lib/windowPlace'
import { cn } from '../lib/utils'
import { IDEAS_LINE_ID } from './editor/ToolLine'
import { FailureLine } from './FailureLine'
import { ChangedSince } from './IdeaButtons'
import { OnlineButton } from './OnlineButton'
import { useThreadHere } from './ThreadWindow'
import { ControlScale } from './ui/control-scale'
import { Segmented, SegmentedItem } from './ui/segmented'

/**
 * The card that compares the two ideas of an agent on the page, beside their thing and never over it.
 * The page shows the one that is chosen here, to this person alone (src/lib/pageShown.ts).
 */

const CARD_W = 320
/* the page goes on under a thing more often than beside it */
const SIDES: readonly Side[] = ['below', 'right', 'left', 'above']

export function IdeaCard({ stage }: { stage: RefObject<HTMLElement | null> }) {
  const here = useThreadHere()
  const isComparing = useIsComparing()
  const { userId } = useMyself()
  useEffect(() => closeCardOnTake(userId), [userId])
  const asked = here?.thread.find((c): c is IdeasAnswer => c.question?.kind === 'ideas' && !c.question.ended)
  /* two others start the card again */
  return isComparing && here && asked ? <Card key={asked.id} root={here.root} asked={asked} stage={stage} /> : null
}

interface CardProps {
  root: ElementComment
  asked: IdeasAnswer
  stage: RefObject<HTMLElement | null>
}

/** The page shows the idea first, then the card comes, once and at its place. Esc or a press elsewhere ends both. */
function Card(props: CardProps) {
  const box = useRef<HTMLDivElement>(null)
  const onKeyDown = useThreadKeys({ box, stage: props.stage })
  const [shown, setShown] = useState<Compared>('A')
  const html = useShownIdea(props.root, props.asked, shown)
  return useHasPlace(props.asked.id, html) ? <CardBox {...props} {...{ box, onKeyDown, shown, setShown }} /> : null
}

function CardBox({
  root,
  asked,
  stage,
  box,
  onKeyDown,
  shown,
  setShown,
}: CardProps & {
  box: RefObject<HTMLDivElement | null>
  onKeyDown: (e: KeyboardEvent) => void
  shown: Compared
  setShown: (shown: Compared) => void
}) {
  const t = useT()
  const { locale } = useLocale()
  const who = useWhoWrote()(root)
  const canvas = useStore((s) => s.canvas)
  /* "Use A" is off on "Before", and keeps its name */
  const [lastIdea, setLastIdea] = useState<IdeaName>('A')
  const [byKeyboard, setByKeyboard] = useState(false)
  const choice = useIdeaChoice(asked, (chosen) => {
    if ((chosen === 'taken' || chosen === 'asked') && isOpenThread(root.id)) closeThread({ giveBack: true })
  })
  const thingRoom = useThingRoom((s) => s.room)
  useWindowPlace({ stage, root: box, width: CARD_W, shape: thingRoom, sides: SIDES }, () => besideThing(root.id))

  useEffect(() => {
    box.current?.querySelector<HTMLElement>('[data-compare="A"]')?.focus({ preventScroll: true })
  }, [box])

  function look(at: Compared) {
    setShown(at)
    /* what is asked before an idea is put on the page is about that one */
    if (at !== choice.unsure) choice.cancel()
    if (at !== 'before') setLastIdea(at)
  }

  function take(e: KeyboardEvent<HTMLElement>, at: Compared) {
    if (e.key !== 'Enter' || e.nativeEvent.isComposing) return
    /* a key that is held down would take the idea that has just come under it */
    e.preventDefault()
    if (e.repeat || at === 'before' || !choice.canEdit || choice.isGone || choice.busy || choice.unsure) return
    setByKeyboard(true)
    choice.take(at)
  }

  return (
    <ControlScale scale="page">
      <div
        ref={box}
        data-comment-ui=""
        data-idea-card=""
        role="dialog"
        aria-label={t('stage.twoIdeas')}
        aria-describedby={IDEAS_LINE_ID}
        tabIndex={-1}
        className="glass-strong absolute top-0 left-0 z-30 flex cursor-default flex-col gap-2.5 rounded-panel p-3 text-body shadow-pop outline-none"
        onKeyDown={onKeyDown}
        onPointerDown={(e) => e.stopPropagation()}
        onDoubleClick={(e) => e.stopPropagation()}
        onContextMenu={(e) => e.stopPropagation()}
      >
        <div className="flex items-center gap-2">
          <span aria-hidden className={cn(PIN_FACE, 'w-10 flex-none')} style={{ background: WHO_COLOR[who] }}>
            A B
          </span>
          {/* our words are never cut: they take a second line */}
          <p className="m-0 flex min-w-0 flex-1 flex-wrap gap-x-1.5">
            <span className="max-w-full truncate font-medium text-ink">
              {canvas && aboutComment(canvas, root, locale).name}
            </span>
            <span className="min-w-0 break-words text-ink-2">{t('stage.twoIdeasFrom', { agent: asked.from })}</span>
          </p>
        </div>
        {/* each one is a stop of Tab, and shows itself as the keyboard reaches it */}
        <Segmented
          rovingFocus={false}
          value={shown}
          onValueChange={(at) => look(at as Compared)}
          aria-label={t('stage.twoIdeas')}
        >
          {COMPARED.map((at) => (
            <SegmentedItem
              key={at}
              value={at}
              data-compare={at}
              className="px-1 sm:flex-1 md:px-1"
              onFocus={() => look(at)}
              onKeyDown={(e) => take(e, at)}
            >
              {at === 'before' ? t('stage.before') : t('stage.idea', { idea: at })}
            </SegmentedItem>
          ))}
        </Segmented>
        {choice.canEdit && (
          <div data-idea-choices="" className="flex flex-wrap items-center gap-1.5">
            {choice.unsure ? (
              <ChangedSince asked={asked} choice={choice} byKeyboard={byKeyboard} />
            ) : (
              <>
                {choice.canAskOthers && (
                  <OnlineButton size="sm" data-two-others="" disabled={choice.busy} onClick={choice.askOthers}>
                    {t('stage.twoOthers')}
                  </OnlineButton>
                )}
                <OnlineButton
                  size="sm"
                  variant="primary"
                  className="ml-auto"
                  data-use-idea={lastIdea}
                  disabled={choice.busy || shown === 'before'}
                  offReason={choice.isGone ? t('stage.notOnPage') : undefined}
                  onClick={(e) => {
                    setByKeyboard(e.detail === 0)
                    choice.take(lastIdea)
                  }}
                >
                  {t('stage.useIdea', { idea: lastIdea })}
                </OnlineButton>
              </>
            )}
            {choice.problem && <FailureLine className="basis-full">{choice.problem}</FailureLine>}
          </div>
        )}
      </div>
    </ControlScale>
  )
}

/** The page shows what is chosen, made again each time somebody changes the page. What it returns is that page,
 *  or null while it is the one of now. */
function useShownIdea(root: ElementComment, asked: IdeasAnswer, shown: Compared): string | null {
  const frame = useStore((s) => s.canvas?.frames.find((f) => f.id === commentFrameId(root)))
  const html = useMemo(
    () => (frame && shown !== 'before' ? pageWith(frame, asked, shown) : null),
    [frame, asked, shown],
  )
  const frameId = frame?.id
  useLayoutEffect(() => {
    if (!frameId || html === null) return showPagesOfNow()
    showPages({ pages: { [frameId]: html } })
  }, [frameId, html])
  useEffect(settleThingRoom, [frame?.html])
  /* before the card that takes its place shows its own page, in the same step */
  useLayoutEffect(
    () => () => {
      showPagesOfNow()
      forgetThingRoom()
    },
    [],
  )
  return html
}

/** The thing, as big as the bigger of what was seen of it, with the pin and the ink. */
function besideThing(id: string): Beside | null {
  const { canvas, comments } = useStore.getState()
  const root = comments.find((c) => c.id === id)
  const place = canvas && root && placeOf(canvas, root)
  if (!place) return null
  const pin = besideComment(place, WIDE_PIN)
  const frame = canvas.frames.find((f) => f.id === commentFrameId(root))
  /* until its frame answers, the box that it had when somebody commented on it */
  const { room: rect, frameId } = useThingRoom.getState()
  const thing = rect && frameId === frame?.id ? rect : root.targets?.[0]?.bbox
  if (!frame || !thing?.width) return pin
  return { ...pin, thing: around(pin.thing, boxOnStage(frame, thing)), least: pin.least ?? pin.thing }
}

/** Something in a frame, in the px of the stage: the upright box round it, when the frame is turned. */
function boxOnStage(frame: Frame, { x, y, width, height }: Bounds): WorldBox {
  const corners = [
    { x, y },
    { x: x + width, y },
    { x, y: y + height },
    { x: x + width, y: y + height },
  ].map((corner) => onStage(frameWorldPoint(corner, frame)))
  const [xs, ys] = [corners.map((p) => p.x), corners.map((p) => p.y)]
  const [left, top] = [Math.min(...xs), Math.min(...ys)]
  return { x: left, y: top, width: Math.max(...xs) - left, height: Math.max(...ys) - top }
}
