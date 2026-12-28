import { useMemo, useSyncExternalStore } from 'react'
import { besideName, useAskBeside } from '../../lib/askBeside'
import { pickedThing } from '../../lib/askThing'
import { useT } from '../../lib/i18n'
import { isTypingTarget } from '../../lib/keys'
import { useStore } from '../../lib/store'
import { Tag } from '../ui/tag'

/** What the hint names: what is picked, until somebody has opened the line that asks in this
 *  browser. Null while it has nothing to say, or while one types. */
export function useAskHint(on: boolean): string | null {
  const known = useAskBeside((s) => s.known)
  const name = usePickedName(on && !known)
  const typing = useSyncExternalStore(onFocusChange, isTyping)
  return typing ? null : name
}

/** What is picked, the key, and what it does, in the place of a tool's line. It lets the
 *  pointer through. The sentence takes a second line where the room is short. */
export function AskHint({ name }: { name: string }) {
  const t = useT()
  return (
    <div
      aria-hidden
      data-ask-hint=""
      className="on-black flex min-h-8 w-max max-w-(--line-room) flex-none animate-enter items-center gap-2 rounded-control px-3.5 py-1.5 text-body"
    >
      <span className="max-w-2/5 min-w-0 flex-none truncate font-medium text-ink">{name}</span>
      <Tag tone="you" className="flex-none">
        /
      </Tag>
      <span className="min-w-0 text-ink-2">{t('ask.hint')}</span>
    </div>
  )
}

/** The same for a screen reader, in a region that is always there, and without the name:
 *  said once, not with each thing one picks. */
export function AskHintSaid({ on }: { on: boolean }) {
  const t = useT()
  return (
    <p role="status" className="sr-only">
      {on && t('ask.hintSaid')}
    </p>
  )
}

/** The name of what is picked with Select; null while nothing is, or when nobody asks. */
function usePickedName(on: boolean): string | null {
  const canvas = useStore((s) => (on && s.tool === 'select' ? s.canvas : null))
  const selectedIds = useStore((s) => s.selectedIds)
  const selectedElement = useStore((s) => s.selectedElement)
  return useMemo(() => {
    const thing = pickedThing({ canvas, selectedIds, selectedElement, activePageId: null })
    return thing && thing.kind !== 'page' ? besideName(thing, canvas) : null
  }, [canvas, selectedIds, selectedElement])
}

/* ---- where the next key goes ---- */

/** In a field, or in the text of a frame, "/" is a letter. */
const isTyping = () => document.activeElement instanceof HTMLIFrameElement || isTypingTarget(document.activeElement)

function onFocusChange(changed: () => void) {
  /* a frame that takes the keyboard says nothing but the blur of the window */
  const events = ['focusin', 'focusout', 'focus', 'blur']
  const later = () => window.setTimeout(changed)
  for (const event of events) window.addEventListener(event, later)
  return () => {
    for (const event of events) window.removeEventListener(event, later)
  }
}
