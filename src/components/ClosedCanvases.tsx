import { useEffect, useState } from 'react'
import { wordsOf } from '../lib/aboutComment'
import { ApiError, api } from '../lib/api'
import { useLocale, useT } from '../lib/i18n'
import { commentOf, setTold, useKept } from '../lib/keptComments'
import { Button } from './ui/button'
import { Callout } from './ui/callout'

/**
 * What one wrote on a canvas that one can no longer open, and that the server refused. Its
 * page cannot say it, so Home does, once, with the words to copy.
 */
export function ClosedCanvases() {
  const t = useT()
  const { locale } = useLocale()
  const list = useKept((s) => s.list)
  /* the server says no to a comment also on a canvas that one can still look at */
  const refused = list.filter(({ failure, gone, kept }) => {
    const isClosed = failure?.kind === 'refused' && (failure.why === 'access' || failure.why === 'deleted')
    return isClosed && !gone && !kept.isTold
  })
  const asked = [...new Set(refused.map(({ kept }) => kept.canvasId))].join()
  const [closed, setClosed] = useState<ReadonlySet<string>>(new Set())
  useEffect(() => {
    let isLive = true
    for (const id of asked ? asked.split(',') : [])
      api.getCanvas(id).catch((err: unknown) => {
        if (!isLive || !(err instanceof ApiError) || (err.status !== 403 && err.status !== 404)) return
        setClosed((now) => new Set(now).add(id))
      })
    return () => {
      isLive = false
    }
  }, [asked])

  return [...closed].map((canvasId) => {
    const rows = refused.filter(({ kept }) => kept.canvasId === canvasId)
    const [first] = rows
    if (!first) return null
    const words = rows.map(({ kept }) => wordsOf(null, commentOf(kept, ''), t, locale))
    const name = first.kept.canvasName
    return (
      <Callout
        key={canvasId}
        tone="error"
        data-closed-canvas={canvasId}
        className="mb-6 max-w-[760px]"
        action={
          <span className="flex gap-2">
            <Button size="sm" onClick={() => void navigator.clipboard.writeText(words.join('\n')).catch(console.error)}>
              {t('common.copy')}
            </Button>
            <Button size="sm" onClick={() => rows.forEach(({ kept }) => setTold(kept))}>
              {t('common.close')}
            </Button>
          </span>
        }
      >
        {name ? t('ink.closedCanvas', { name }) : t('ink.closedCanvasUnnamed')}
        <ul className="m-0 mt-1 list-none p-0 text-ink">
          {words.map((line, i) => (
            <li key={rows[i]!.kept.key} className="break-words whitespace-pre-wrap">
              {line}
            </li>
          ))}
        </ul>
      </Callout>
    )
  })
}
