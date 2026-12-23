import { useCallback, useMemo, useState, type ReactNode } from 'react'
import { proseBlocks, type ProseSpan } from '../../lib/askText'
import { useT } from '../../lib/i18n'
import { Button } from '../ui/button'

/** The agent's words, set as mockup 06 sets them: the softer ink, what matters
 *  in it (bold, a quoted phrase, code) in full ink at the same weight. */
export function AskProse({ text, streaming = false }: { text: string; streaming?: boolean }) {
  const blocks = useMemo(() => proseBlocks(text, { streaming }), [text, streaming])
  return (
    <div className="flex min-w-0 flex-col gap-2 text-body/[1.6] break-words text-ink-2">
      {blocks.map((block, i) => {
        const caret = streaming && i === blocks.length - 1 && <Caret />
        if (block.kind === 'list') {
          const List = block.ordered ? 'ol' : 'ul'
          return (
            <List
              key={i}
              start={block.ordered ? block.start : undefined}
              className={`m-0 flex flex-col gap-0.5 pl-4.5 marker:text-ink-3 ${block.ordered ? 'list-decimal' : 'list-disc'}`}
            >
              {block.items.map((item, n) => (
                <li key={n} className="pl-0.5">
                  <Spans spans={item} />
                  {n === block.items.length - 1 && caret}
                </li>
              ))}
            </List>
          )
        }
        return (
          <p key={i} className={`m-0 whitespace-pre-wrap ${block.kind === 'heading' ? 'font-medium text-ink' : ''}`}>
            <Spans spans={block.spans} />
            {caret}
          </p>
        )
      })}
    </div>
  )
}

/** The same words held to one line, their first, with the way to the rest. */
export function AskProseLine({ text, onMore }: { text: string; onMore: () => void }) {
  const t = useT()
  const blocks = useMemo(() => proseBlocks(text), [text])
  const [first] = blocks
  const [cut, setCut] = useState(false)
  const watch = useCallback((line: HTMLElement | null) => {
    if (!line) return undefined
    const measure = () => setCut(line.scrollWidth > line.clientWidth)
    measure()
    if (typeof ResizeObserver === 'undefined') return undefined
    const observer = new ResizeObserver(measure)
    observer.observe(line)
    return () => observer.disconnect()
  }, [])
  if (!first) return null
  return (
    <div className="flex min-w-0 items-baseline gap-2 text-body/[1.6] text-ink-2">
      <p ref={watch} className="m-0 min-w-0 truncate">
        <Spans spans={first.kind === 'list' ? (first.items[0] ?? []) : first.spans} />
      </p>
      {(cut || blocks.length > 1) && (
        <Button
          variant="bare"
          size="inline"
          data-ask-more=""
          aria-expanded={false}
          className="flex-none text-meta font-normal text-ink-3 hover:text-ink"
          onClick={onMore}
        >
          {t('runs.showMore')}
        </Button>
      )}
    </div>
  )
}

function Spans({ spans }: { spans: readonly ProseSpan[] }): ReactNode {
  return spans.map((span, i) => {
    if (span.kind === 'text') return span.text
    if (span.kind === 'code')
      return (
        <code key={i} className="rounded-tag bg-fill-2 px-1 py-px font-mono text-meta text-ink">
          {span.text}
        </code>
      )
    if (span.kind === 'link')
      return (
        <a
          key={i}
          href={span.href}
          target="_blank"
          rel="noreferrer"
          className="text-ink underline decoration-ink-3 underline-offset-2 hover:decoration-ink"
        >
          {span.text}
        </a>
      )
    return (
      <strong key={i} className="font-normal text-ink">
        {span.text}
      </strong>
    )
  })
}

/** Where the next word lands. */
function Caret() {
  return (
    <span
      aria-hidden
      data-ask-caret=""
      className="ml-px inline-block h-[15px] w-[1.5px] animate-[lp-blink_1.1s_steps(1)_infinite] bg-ink align-[-3px]"
    />
  )
}
