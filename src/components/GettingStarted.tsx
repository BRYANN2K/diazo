import { useRef, useState, type ReactNode } from 'react'
import { dismissGettingStarted, useGettingStarted } from '../lib/gettingStarted'
import { Sheet, SheetContent, SheetDescription, SheetTitle, SheetTrigger } from './ui/sheet'
import { cn } from '@/lib/utils'
import { Button } from './ui/button'
import { IconButton } from './ui/icon-button'
import { CheckIcon, CircleIcon, SparkIcon, XIcon } from './ui/icons'
import { useT } from '../lib/i18n'

const obHint = 'text-body text-ink-2'

/**
 * Getting-started checklist, whose whole point is getting an agent of their
 * own onto the canvas over MCP. No "next" buttons: each step checks itself
 * off from what happens on the canvas (src/lib/gettingStarted.ts).
 */
interface GettingStartedProps {
  canvasId: string
  /** opens Connect AI, which outlives the checklist */
  onConnect: () => void
}

/** On a computer: the first section of the page's settings. */
export function GettingStartedSection(props: GettingStartedProps) {
  const t = useT()
  const dismissed = useGettingStarted((s) => s.dismissed)
  const box = useRef<HTMLElement>(null)
  if (dismissed) return null

  /* the keyboard goes on to the next thing in the settings, not to nowhere */
  function dismiss() {
    const all = box.current?.closest('[data-right-panel]')?.querySelectorAll<HTMLElement>('button, input') ?? []
    const after = (el: HTMLElement) =>
      !box.current!.contains(el) && box.current!.compareDocumentPosition(el) & Node.DOCUMENT_POSITION_FOLLOWING
    ;[...all].find(after)?.focus()
    dismissGettingStarted()
  }

  return (
    <section
      ref={box}
      data-getting-started=""
      aria-labelledby="getting-started"
      className="flex flex-col gap-2 border-b border-line-soft px-3 pt-2 pb-3"
    >
      <header className="flex h-5 items-center justify-between">
        <h3 id="getting-started" className="m-0 text-label font-normal text-ink-soft">
          {t('canvas.gettingStarted')}
        </h3>
        <IconButton size="sm" className="-mr-1" aria-label={t('canvas.dismiss')} onClick={dismiss}>
          <XIcon size="rail" />
        </IconButton>
      </header>
      <Checklist {...props} doneWords={t('canvas.loopDoneColumn')} onDismiss={dismiss} />
    </section>
  )
}

/** On a phone: a button at the top left, and the sheet it opens. */
export function GettingStartedSheet(props: GettingStartedProps) {
  const t = useT()
  const { dismissed, connected, tasked } = useGettingStarted()
  if (dismissed) return null
  return (
    <Sheet>
      <SheetTrigger asChild>
        <Button variant="glass" className="pointer-events-auto absolute left-3 top-3 z-30 h-10 gap-2">
          <SparkIcon size={14} className="text-ink-2" /> {t('canvas.gettingStarted')}
          <span className="text-micro text-ink-3">{[connected, tasked].filter(Boolean).length}/2</span>
        </Button>
      </SheetTrigger>
      <SheetContent side="bottom" className="max-h-[min(78svh,620px)] gap-0 overflow-y-auto p-0">
        <div className="px-5 pt-5 pb-1 pr-14">
          <SheetTitle>{t('canvas.gettingStarted')}</SheetTitle>
          <SheetDescription className="mt-1">{t('canvas.gettingStartedDescription')}</SheetDescription>
        </div>
        <div className="flex flex-col gap-4 p-5">
          <Checklist {...props} doneWords={t('canvas.loopDone')} onDismiss={dismissGettingStarted} />
        </div>
        <Button
          variant="link"
          size="sm"
          className="mx-5 mb-5 self-start px-0 text-label text-ink-3"
          onClick={dismissGettingStarted}
        >
          {t('canvas.dismissChecklist')}
        </Button>
      </SheetContent>
    </Sheet>
  )
}

interface ChecklistProps extends GettingStartedProps {
  /** where to read what the agents did: Agent on a computer, Ask on a phone */
  doneWords: string
  onDismiss: () => void
}

function Checklist({ canvasId, onConnect, doneWords, onDismiss }: ChecklistProps) {
  const t = useT()
  const { connected = false, tasked = false } = useGettingStarted()
  const [copied, setCopied] = useState(false)

  /* the same one-line prompt the Connect AI modal hands out: the MCP server
     ships its own instructions on connect, so the prompt only needs to name
     the canvas */
  const prompt = `Work on Diazo canvas ${canvasId}. Start with get_guide({ topic: "diazo-instructions" }) and follow it.`

  function copy() {
    navigator.clipboard.writeText(prompt).then(() => {
      setCopied(true)
      window.setTimeout(() => setCopied(false), 1500)
    }, console.error)
  }

  return (
    <>
      <Step done={connected} label={t('canvas.stepConnect')}>
        {!connected && (
          <>
            <p className={obHint}>{t('canvas.stepConnectHint')}</p>
            <Button size="sm" className="mt-0.75 self-start" onClick={onConnect}>
              {t('canvas.connectAi')}
            </Button>
          </>
        )}
      </Step>

      <Step done={tasked} label={t('canvas.stepTask')}>
        {connected && !tasked && (
          <>
            <Button size="sm" className="self-start" onClick={copy}>
              {copied ? (
                <>
                  <CheckIcon size={12} />
                  {t('canvas.copiedLower')}
                </>
              ) : (
                t('canvas.copyStarterPrompt')
              )}
            </Button>
            <p className={obHint}>{t('canvas.stepTaskHint')}</p>
          </>
        )}
      </Step>

      {connected && tasked && (
        <div className="flex flex-col gap-2.5 border-t border-line-soft pt-2.5">
          <p className="text-body text-ink-soft">{doneWords}</p>
          <Button className="self-start" onClick={onDismiss}>
            {t('canvas.gotIt')}
          </Button>
        </div>
      )}
    </>
  )
}

function Step({ done, label, children }: { done: boolean; label: string; children?: ReactNode }) {
  return (
    <div className="flex items-start gap-2.5">
      {/* one copy line tall, so the mark centres on the label's first line */}
      <span className={cn('flex h-[1lh] w-3.5 flex-none items-center text-copy', done ? 'text-ink' : 'text-ink-3')}>
        {done ? <CheckIcon size={14} /> : <CircleIcon size={12} />}
      </span>
      {/* the label's line box already leaves room under its text, so it sits
          tighter to its details than they sit to each other */}
      <div className="flex flex-col gap-0.5">
        <span className={cn('text-copy font-medium', done ? 'text-ink-2 line-through decoration-1' : 'text-ink')}>
          {label}
        </span>
        {children && <div className="flex flex-col gap-[5px]">{children}</div>}
      </div>
    </div>
  )
}
