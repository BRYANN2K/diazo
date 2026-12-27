import { useContext, useMemo, type ReactNode } from 'react'
import { proseBlocks, type CellAlign, type ProseBlock, type ProseSpan } from '../../lib/askText'
import { useT, type PlainMessageKey } from '../../lib/i18n'
import { cn } from '@/lib/utils'
import { AskHostContext } from './AskParts'

/** The agent's words, set as mockup 06 sets them: the softer ink, what matters
 *  in it (bold, a quoted phrase, code) in full ink at the same weight. */
export function AskProse({ text, streaming = false }: { text: string; streaming?: boolean }) {
  /* a phone shows a table and a block of code as they were typed, until its own pass */
  const boxes = useContext(AskHostContext).in === 'column'
  const blocks = useMemo(() => proseBlocks(text, { streaming, boxes }), [text, streaming, boxes])
  return (
    <div className="flex min-w-0 flex-col gap-2 text-body break-words text-ink-2">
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
        if (block.kind === 'table') return <Table key={i} table={block} caret={caret} />
        if (block.kind === 'code')
          return (
            <SidewaysBox key={i} label="ask.codeBox">
              <pre className="m-0 w-max px-2.5 py-2 font-label text-meta text-ink">
                {block.text}
                {caret}
              </pre>
            </SidewaysBox>
          )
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

/** What is wider than the column by nature: it moves sideways in its own box, also by
 *  the arrows once the box has the keyboard, and the column never does. */
function SidewaysBox({ label, children }: { label: PlainMessageKey; children: ReactNode }) {
  const t = useT()
  return (
    <div
      role="region"
      aria-label={t(label)}
      tabIndex={0}
      data-ask-box=""
      className="overflow-x-auto overflow-y-hidden overscroll-x-contain rounded-field bg-fill [scrollbar-width:thin] focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ink"
    >
      {children}
    </div>
  )
}

const ALIGN: Record<CellAlign, string> = { left: 'text-left', center: 'text-center', right: 'text-right' }
/* a long cell goes on under itself, rather than push the others out of reach */
const CELL = 'px-2.5 py-1.5 align-top font-normal'
const CELL_WORDS = 'w-max max-w-60 whitespace-pre-wrap'
const WORDS_ALIGN: Record<CellAlign, string> = { left: '', center: 'mx-auto', right: 'ml-auto' }

function Table({ table, caret }: { table: Extract<ProseBlock, { kind: 'table' }>; caret: ReactNode }) {
  const { head, rows, aligns } = table
  const cell = (spans: readonly ProseSpan[], at: number, end: ReactNode) => (
    <div className={cn(CELL_WORDS, WORDS_ALIGN[aligns[at] ?? 'left'])}>
      <Spans spans={spans} />
      {end}
    </div>
  )
  return (
    <SidewaysBox label="ask.tableBox">
      <table className="w-max border-collapse text-body">
        <thead>
          <tr className="text-ink">
            {head.map((spans, at) => (
              <th key={at} scope="col" className={cn(CELL, 'font-medium', ALIGN[aligns[at] ?? 'left'])}>
                {cell(spans, at, !rows.length && at === head.length - 1 && caret)}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((row, n) => (
            <tr key={n} className="border-t border-line-soft">
              {row.map((spans, at) => (
                <td key={at} className={cn(CELL, ALIGN[aligns[at] ?? 'left'])}>
                  {cell(spans, at, n === rows.length - 1 && at === row.length - 1 && caret)}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </SidewaysBox>
  )
}

function Spans({ spans }: { spans: readonly ProseSpan[] }): ReactNode {
  return spans.map((span, i) => {
    if (span.kind === 'text') return span.text
    if (span.kind === 'code')
      return (
        <code key={i} className="rounded-tag bg-fill-2 px-1 py-px font-label text-meta text-ink">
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
