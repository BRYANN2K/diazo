import { useState } from 'react'
import { cva, type VariantProps } from 'class-variance-authority'
import { navigate } from '../App'
import { Logo } from './Logo'
import { Button } from './ui/button'
import { Input } from './ui/input'
import { Tooltip } from './ui/tooltip'
import { cn } from '@/lib/utils'
import { useT } from '../lib/i18n'

const topBarVariants = cva(
  'z-40 flex flex-none items-center max-xs:h-[100px] max-xs:flex-wrap max-xs:content-center max-xs:gap-y-2 max-xs:py-2',
  {
    variants: {
      variant: {
        /* a full-width strip with a hairline under it (the automation editor) */
        solid: 'h-14 gap-4 border-b border-line-soft bg-surface px-4 max-md:gap-2.5 max-md:px-3',
        /* the canvas editor: no strip at all — floating pills over the
           canvas, which shows through the transparent bar. The pills sit
           14px from the top edge, the same as from the left and right ones.
           Only the pills take the pointer; the gaps between them pan and
           select as canvas. */
        canvas:
          'pointer-events-none absolute inset-x-0 top-0 h-[58px] items-start gap-2.5 bg-transparent px-3 pt-3 max-md:h-14 max-md:items-center max-md:gap-2 max-md:px-3 max-md:pt-0 [&>*]:pointer-events-auto',
        /* the canvas editor with docked panels: a solid strip over the
           columns, the pills flat inside it. The leading folder glyph lines
           up with the Layers panel's own icon, 14px in. */
        docked:
          'absolute inset-x-0 top-0 h-11 items-center gap-2.5 border-b border-line-soft bg-surface pr-3.5 pl-0.5 [&_[data-slot=bar-pill]]:shadow-none',
      },
    },
    defaultVariants: { variant: 'solid' },
  },
)

/**
 * The top bar of a full-screen working surface — the canvas screen and the
 * automation editor share it, so a name field, a view switch and an action
 * cluster look and behave the same on both. Three tiers: desktop is one row
 * with the full action set, tablet folds text actions into a ••• sheet,
 * phone wraps to two rows with the name on top.
 */
export function TopBar({
  className,
  variant,
  ...props
}: React.ComponentProps<'div'> & VariantProps<typeof topBarVariants>) {
  return <div data-slot="top-bar" className={cn(topBarVariants({ variant, className }))} {...props} />
}

/** The Diazo mark at the left edge: the way back to the level above. */
export function TopBarHome({ label, to }: { label: string; to: string }) {
  return (
    <Tooltip label={label} side="bottom" align="start">
      <Button variant="bare" size="icon-sm" className="size-9" onClick={() => navigate(to)} aria-label={label}>
        <Logo className="size-6" />
      </Button>
    </Tooltip>
  )
}

const titleCls = 'min-w-0 max-w-[240px] sm:min-w-[60px] sm:max-w-[320px]'

/** The editable name in the bar. Edits are local until blur or Enter, then
 *  `onCommit` gets the trimmed value — never an empty one. `pill` is the
 *  quieter 12px name that sits inside the canvas bar's title pill. */
export function TopBarTitle({
  value,
  onCommit,
  placeholder,
  loading = false,
  pill = false,
  editor = false,
  wide = false,
  readOnly = false,
  maxLength,
}: {
  value: string
  onCommit: (name: string) => void
  placeholder?: string
  loading?: boolean
  pill?: boolean
  /** the editor's top island (Abyss): the name at 13px, no box until hovered,
   *  cut with an ellipsis past 280px and whole in its tooltip */
  editor?: boolean
  /** editor: as much room as its row gives it, not 280px at most */
  wide?: boolean
  /** shows the name as text: the caller cannot rename it */
  readOnly?: boolean
  /** where the field stops, for what is typed and what is pasted */
  maxLength?: number
}) {
  const t = useT()
  const shownPlaceholder = placeholder ?? t('canvas.untitled')
  const [draft, setDraft] = useState<string | null>(null)
  const pillCls = 'h-7 px-1.5 font-sans text-body font-medium hover:bg-fill-2 hover:shadow-none md:text-body'
  const cap = wide ? 'sm:max-w-none' : 'sm:max-w-[280px]'
  const editorCls =
    'h-8 rounded-control px-1.5 pb-px font-sans text-body font-medium text-ink hover:bg-fill-2 hover:shadow-none md:h-7 md:rounded-row md:text-body'
  const staticCls = editor
    ? cn('px-1.5 text-body font-medium text-ink', cap)
    : pill
      ? 'px-1.5 text-body font-medium'
      : 'px-2 py-[5px] font-display text-heading font-medium'
  if (loading) return <span className={cn(titleCls, staticCls)}>…</span>
  if (readOnly)
    return (
      <span className={cn(titleCls, 'truncate', staticCls)} title={editor ? value : undefined}>
        {value || shownPlaceholder}
      </span>
    )
  const shown = draft ?? value
  /* the field is as wide as its text and no wider: an invisible mirror of the
     text in the same font sits in the same grid cell and sets the width, so a
     short name gets a snug pill instead of the padding a character count
     (`size`) would leave after proportional type. The field itself asks for no
     width (`w-0`), or its own 20 characters would set it */
  const fieldCls = cn(titleCls, 'max-xs:max-w-[calc(100vw-72px)]', pill && pillCls, editor && editorCls, editor && cap)
  return (
    <span className="grid min-w-0">
      <span
        aria-hidden
        className={cn(fieldCls, 'invisible col-start-1 row-start-1 border border-transparent whitespace-pre')}
      >
        {shown || shownPlaceholder}
      </span>
      <Input
        variant="title"
        inputSize="sm"
        className={cn(fieldCls, 'col-start-1 row-start-1 w-0 min-w-full truncate sm:min-w-full')}
        title={editor && draft === null ? value : undefined}
        value={shown}
        maxLength={maxLength}
        placeholder={shownPlaceholder}
        onFocus={() => setDraft(value)}
        onChange={(e) => setDraft(e.target.value)}
        onBlur={() => {
          if (draft !== null && draft.trim() && draft.trim() !== value) onCommit(draft.trim())
          setDraft(null)
        }}
        onKeyDown={(e) => e.key === 'Enter' && (e.target as HTMLInputElement).blur()}
      />
    </span>
  )
}
