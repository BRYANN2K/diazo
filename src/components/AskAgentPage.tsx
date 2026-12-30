import { useContext, useState, type ReactNode } from 'react'
import { DEFAULT_ROLE_ID, roleName } from '../../shared/agents'
import type { OutsideAgent } from '../../shared/outsideAgents'
import { commentFrameId } from '../../shared/reviewInk'
import type { ElementComment } from '../../shared/types'
import { useAgentChoices, type AgentChoices } from '../hooks/use-agent-choices'
import { useAgentFacts } from '../hooks/use-agent-facts'
import type { ThreadState } from '../lib/comments'
import { useT } from '../lib/i18n'
import { readOutsideAgents } from '../lib/knownNames'
import { useStore } from '../lib/store'
import { cn } from '@/lib/utils'
import { AskHostContext } from './ask/AskParts'
import { PhoneHead } from './editor/PhoneHead'
import { Button } from './ui/button'
import { CopyIcon, PlugIcon } from './ui/icons'
import { Pressable } from './ui/pressable'
import { RowMark } from './ui/row-mark'
import { Sheet, SheetContent } from './ui/sheet'

const DIAZO = roleName(DEFAULT_ROLE_ID)

interface AskAgentPageProps {
  canvasId: string
  /** which comments the list shows */
  filter: ThreadState
  /** opens Connect AI */
  onConnect: () => void
}

/**
 * "Ask an agent" on a phone, at the head of the Comments list: the button, and the page as
 * large as the screen that it opens. Its choices are those of the menu of a computer
 * (AskAnAgent.tsx). Asking closes the page and the list; the cross asks nobody.
 */
export function AskAgentPage({ canvasId, filter, onConnect }: AskAgentPageProps) {
  const t = useT()
  const [isOpen, setOpen] = useState(false)
  const { onClose: closeList } = useContext(AskHostContext)
  const choices = useAgentChoices(canvasId, filter, isOpen)
  const { free, reason } = choices

  function open() {
    /* a finger has no tip to read why */
    if (reason !== null) return useStore.getState().pushNotice(reason)
    void readOutsideAgents(canvasId)
    setOpen(true)
  }
  const close = () => setOpen(false)

  return (
    <div className="flex-none px-4 pt-3 pb-1">
      <Button
        block
        data-ask-an-agent={free.length}
        aria-disabled={reason !== null || undefined}
        className={cn('h-11', reason !== null && 'bg-fill-2 text-ink-2 shadow-none hover:shadow-none')}
        onClick={open}
      >
        {t('stage.askAnAgent')}
      </Button>
      <Sheet open={isOpen} onOpenChange={setOpen}>
        <SheetContent
          side="bottom"
          showCloseButton={false}
          data-ask-page=""
          className="h-dvh gap-0 rounded-none bg-paper p-0"
          /* the first thing in it is the cross, whose tip would show */
          onOpenAutoFocus={(e) => {
            e.preventDefault()
            if (e.currentTarget instanceof HTMLElement) e.currentTarget.focus()
          }}
        >
          <PhoneHead
            inSheet
            close={{ label: t('common.close'), onClose: close }}
            title={t('stage.askAnAgent')}
            line={choices.off ?? <WhichComments comments={free} />}
          />
          <Choices
            {...choices}
            ask={(name) => {
              choices.ask(name)
              close()
              closeList?.()
            }}
            copy={() => {
              choices.copy()
              close()
            }}
            onConnect={() => {
              close()
              onConnect()
            }}
          />
        </SheetContent>
      </Sheet>
    </div>
  )
}

/** "3 comments on Record", or "3 comments" when they are not all on one frame. */
function WhichComments({ comments }: { comments: readonly ElementComment[] }) {
  const t = useT()
  const [first, ...others] = new Set(comments.map(commentFrameId))
  const frame = useStore((s) => s.canvas?.frames.find(({ id }) => id === first)?.name)
  const count = comments.length
  if (!frame || others.length) return t('stage.askComments', { count })
  /* what somebody typed comes last, so it is all that "…" takes */
  return (
    <span title={frame} className="block truncate">
      {t('stage.askCommentsOn', { count, frame })}
    </span>
  )
}

function Choices({
  drew,
  others,
  off,
  ask,
  copy,
  onConnect,
}: Pick<AgentChoices, 'drew' | 'others' | 'off' | 'ask' | 'copy'> & { onConnect: () => void }) {
  const t = useT()
  const isOff = off !== null
  return (
    <div className="flex min-h-0 flex-1 flex-col overflow-y-auto overscroll-contain px-2 pt-1.5 pb-[calc(12px+env(safe-area-inset-bottom))]">
      {drew && <OutsideChoice agent={drew} drewPage isOff={isOff} onAsk={ask} />}
      <Choice
        data-ask-agent={DIAZO}
        mark={<RowMark who="agent" />}
        label={DIAZO}
        line={t('stage.askStartsNow')}
        disabled={isOff}
        onClick={() => ask(DIAZO)}
      />
      {others.map((agent) => (
        <OutsideChoice key={agent.name.toLowerCase()} agent={agent} isOff={isOff} onAsk={ask} />
      ))}
      <Choice mark={<CopyIcon size={16} />} label={t('stage.askCopyRow')} disabled={isOff} onClick={copy} />
      <Choice
        mark={<PlugIcon size={16} />}
        label={t('editor.connectAgent')}
        line={t('stage.askByMcp')}
        onClick={onConnect}
      />
    </div>
  )
}

/** "Codex", then "Connected by Inès, yesterday". */
function OutsideChoice({
  agent,
  drewPage = false,
  isOff,
  onAsk,
}: {
  agent: OutsideAgent
  drewPage?: boolean
  isOff: boolean
  onAsk: (name: string) => void
}) {
  const t = useT()
  const { when, connected } = useAgentFacts(agent)
  const { name, isHere } = agent
  return (
    <Choice
      data-ask-agent={name}
      mark={<RowMark who="agent" data-here={isHere} className={isHere ? undefined : 'bg-white'} />}
      label={name}
      line={[drewPage ? t('stage.askDrewPage') : connected, when].filter(Boolean).join(', ')}
      disabled={isOff}
      onClick={() => onAsk(name)}
    />
  )
}

/** One line of the page. Names somebody typed take a second line: there is room, and no tip. */
function Choice({
  mark,
  label,
  line,
  ...props
}: Omit<React.ComponentProps<typeof Pressable>, 'children' | 'className' | 'layout'> & {
  mark: ReactNode
  label: string
  line?: string
}) {
  return (
    <Pressable
      {...props}
      layout="inline"
      focus="ring"
      className="min-h-12 w-full flex-none gap-3 rounded-row px-2.5 py-1 text-left text-ink active:bg-fill-2 disabled:text-ink-2"
    >
      <span aria-hidden className="grid size-4 flex-none place-items-center">
        {mark}
      </span>
      <span className="flex min-w-0 flex-1 flex-col break-words">
        <span className="text-lead">{label}</span>
        {line && <span className="text-body text-ink-2">{line}</span>}
      </span>
    </Pressable>
  )
}
