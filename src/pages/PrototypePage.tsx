import { useEffect, useState } from 'react'
import { canvasPages } from '../../shared/pages'
import { flowStartFrame } from '../../shared/prototype'
import { connect, disconnect } from '../lib/ws'
import { useStore } from '../lib/store'
import { navigate } from '../lib/navigate'
import { PrototypePlayer } from '../components/PrototypePlayer'
import { Button } from '../components/ui/button'
import { PageStateScreen } from '../components/ui/page'
import { useT } from '@/lib/i18n'

/**
 * /c/<canvasId>/proto[?frame=<id>|?page=<id>] — the prototype player as a
 * page of its own, the link to hand to someone who should click through the
 * flow. It joins the canvas room like the editor (the server's canvas access
 * gate decides who gets in, and frames stay live) but draws no editor chrome.
 * Without a frame it opens on the page's flow start.
 */
export function PrototypePage({ canvasId }: { canvasId: string }) {
  const canvas = useStore((s) => s.canvas)
  const notFound = useStore((s) => s.canvasNotFound)
  const forbidden = useStore((s) => s.canvasForbidden)
  /* read once: later navigations rewrite ?frame= as the flow moves on */
  const [query] = useState(() => new URLSearchParams(location.search))
  const t = useT()

  useEffect(() => {
    connect(canvasId)
    return () => {
      disconnect()
      useStore.getState().setCanvas(null)
      useStore.getState().setCanvasNotFound(false)
      useStore.getState().setCanvasForbidden(false)
    }
  }, [canvasId])

  if (forbidden)
    return (
      <PageStateScreen
        title={t('canvas.noAccessTitle')}
        description={t('canvas.noAccessBody')}
        action={
          <Button variant="glass" className="h-9 rounded-pill px-3.5" onClick={() => navigate('/')}>
            {t('canvas.backToCanvases')}
          </Button>
        }
      />
    )
  if (notFound)
    return (
      <PageStateScreen
        title={t('panels.protoNotFound')}
        description={t('panels.protoNotFoundText')}
        action={
          <Button variant="glass" className="h-9 rounded-pill px-3.5" onClick={() => navigate('/')}>
            {t('panels.protoBackToCanvases')}
          </Button>
        }
      />
    )
  if (canvas?.id !== canvasId) return <div className="fixed inset-0 bg-code" aria-busy />

  const requested = query.get('frame')
  const pageId = query.get('page') ?? canvasPages(canvas)[0]!.id
  const start = canvas.frames.find((f) => f.id === requested) ?? flowStartFrame(canvas, pageId)
  if (!start)
    return (
      <PageStateScreen
        title={t('panels.protoNothing')}
        description={t('panels.protoNothingText')}
        action={
          <Button variant="glass" className="h-9 rounded-pill px-3.5" onClick={() => navigate(`/c/${canvasId}`)}>
            {t('panels.protoOpenCanvas')}
          </Button>
        }
      />
    )
  return <PrototypePlayer startFrameId={start.id} syncUrl />
}
