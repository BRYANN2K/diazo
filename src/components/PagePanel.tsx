import { useEffect, useRef, type KeyboardEvent } from 'react'
import { canvasPages, pageFrames } from '../../shared/pages'
import { pageBackground } from '../../shared/pageBackground'
import { dispatchActionKey } from '../lib/actions/registry'
import { isUndoOrRedo, leavesUndoToCanvas } from '../lib/keys'
import { useStore } from '../lib/store'
import { setPageBackground } from '../lib/pageEdits'
import { GettingStartedSection } from './GettingStarted'
import { PanelBody, PanelHeader } from './ui/panel'
import { ColorField } from './ui/property-field'
import { useT } from '@/lib/i18n'

/** The open page: its name, how many frames it has, the first steps of somebody new, and
 *  the colour behind the frames. */
export function PagePanel({ onConnect }: { onConnect: () => void }) {
  const t = useT()
  const canvas = useStore((s) => s.canvas)
  const activePageId = useStore((s) => s.activePageId)
  const gesture = usePaintGesture()
  if (!canvas) return null
  const pages = canvasPages(canvas)
  const page = pages.find((p) => p.id === activePageId) ?? pages[0]!
  const count = pageFrames(canvas, page.id).length

  async function paint(color: string | null) {
    if (!canvas) return
    try {
      await setPageBackground(canvas, page.id, color, gesture.now())
    } catch {
      if (useStore.getState().canvas?.id === canvas.id)
        useStore.getState().pushNotice(t('inspector.pageBackgroundFailed'))
    }
  }

  /* the keys of the field stay out of the canvas's, but for the undo of a swatch */
  function onKeyDown(e: KeyboardEvent) {
    e.stopPropagation()
    if (isUndoOrRedo(e) && leavesUndoToCanvas(e.target)) dispatchActionKey(e.nativeEvent, false)
  }

  return (
    <>
      <PanelHeader className="px-3 [&>:first-child]:pl-0!">
        <span className="flex min-w-0 flex-1 items-baseline gap-1.5">
          <span className="truncate" title={page.name}>
            {page.name}
          </span>
          <span data-page-frames="" className="flex-none font-normal text-ink-2">
            {count ? t('inspector.pageFrames', { count }) : t('inspector.pageNoFrames')}
          </span>
        </span>
      </PanelHeader>
      <PanelBody>
        <GettingStartedSection canvasId={canvas.id} onConnect={onConnect} />
        <section className="border-b border-line-soft px-3 py-2">
          <h3 className="mb-1.5 flex h-5 items-center text-label font-normal text-ink-soft">
            {t('inspector.pageBackground')}
          </h3>
          <div className="flex" data-canvas-undo="" onKeyDown={onKeyDown} onBlur={gesture.end}>
            <ColorField
              key={page.id}
              label={t('inspector.pageBackground')}
              value={pageBackground(page)}
              onCommit={(color) => void paint(color)}
            />
          </div>
        </section>
      </PanelBody>
    </>
  )
}

/* some browsers say `change` once, when the picker closes, and others at each
   shade of a drag: one that goes on this soon after is the same gesture */
const SAME_DRAG_MS = 500

/** Which shades of a picker belong together: from the first one until the field
 *  is left, or until the picker has said that it is done. */
function usePaintGesture() {
  const gesture = useRef<{ id: object; doneAt: number | null }>(null)
  useEffect(() => {
    /* on the document, so after the field itself has heard of the last shade */
    const done = (e: Event) => {
      if (gesture.current && leavesUndoToCanvas(e.target)) gesture.current.doneAt = performance.now()
    }
    document.addEventListener('change', done)
    return () => document.removeEventListener('change', done)
  }, [])
  return {
    now() {
      const { id, doneAt } = gesture.current ?? {}
      const over = doneAt != null && performance.now() - doneAt > SAME_DRAG_MS
      if (!id || over) gesture.current = { id: {}, doneAt: null }
      else gesture.current!.doneAt = null
      return gesture.current!.id
    },
    end() {
      gesture.current = null
    },
  }
}
