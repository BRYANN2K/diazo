import { useRef, useState, type KeyboardEvent, type ReactNode } from 'react'
import { useT } from '@/lib/i18n'
import { isRunnerProvider, knownModelName, modelOption } from '../../shared/agentRunner'
import { SEARCH_FROM, searchModels, splitModels } from '../lib/modelLines'
import { cn } from '@/lib/utils'
import { MenuNote, MenuScroll } from './ModelRows'
import { Badge } from './ui/badge'
import { IconButton } from './ui/icon-button'
import { MenuButton } from './ui/menu-button'
import { SearchField } from './ui/search-field'
import { Switch } from './ui/switch'
import { StepSlider } from './ui/step-slider'
import { CheckIcon, ChevronRightIcon, MoreHorizontalIcon } from './ui/icons'
import {
  DropdownMenu,
  DropdownMenuCaption,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from './ui/dropdown-menu'

/**
 * Settings → Doop Agent as two grouped lists. "Connected" holds a row per
 * connection: its tile, the name with a Default (or Off) badge, a
 * short line, and on the right the model dropdown (models, then the effort
 * as tabs), the on/off switch and a "…" menu (Make default, the provider's
 * own extras, Disconnect). "Add a connection" lists the rest, each with
 * Connect; the one being connected shows its key field or sign-in under it.
 * Shared by the model account rows (ModelAccount.tsx) and the Claude Plan
 * (LocalClaude.tsx).
 */

/** Where a connection stands: never connected, connected and in use, or
 *  connected but switched off (its credential kept). */
export type ConnectionState = 'none' | 'on' | 'off'

/** One of the lists (Settings · Diazo Agent): a quiet heading, then calm
 *  hairline rows with no box around them (Abyss). `grid` sets the rows in
 *  columns, the way "Add an agent" offers the providers not connected yet. */
export function ConnectionSection({
  title,
  caption,
  layout = 'list',
  className,
  children,
}: {
  title: string
  caption?: ReactNode
  layout?: 'list' | 'grid'
  className?: string
  children: ReactNode
}) {
  return (
    <section aria-label={title} className={cn('max-w-[880px]', className)}>
      <header className="flex items-baseline gap-3 pb-3">
        <h3 className="text-heading font-medium text-ink">{title}</h3>
        {caption && <span className="truncate text-caption text-ink-3">{caption}</span>}
      </header>
      <div
        role="list"
        data-layout={layout}
        className={cn('group/conn', layout === 'grid' && 'grid grid-cols-1 gap-x-8 sm:grid-cols-2')}
      >
        {children}
      </div>
    </section>
  )
}

/* tile · name and line · controls, then whatever opens under the row */
const rowClass = 'border-t border-line-soft'
const rowLine = 'flex min-h-[60px] items-center gap-3 py-2.5 max-md:flex-wrap max-md:gap-y-2'

function RowName({ name, sub, badges }: { name: string; sub?: ReactNode; badges?: ReactNode }) {
  return (
    <div className="min-w-0 flex-1">
      <div className="flex items-center gap-2">
        <span className="truncate text-body font-medium text-ink">{name}</span>
        {badges}
      </div>
      {sub && <div className="truncate text-caption text-ink-3">{sub}</div>}
    </div>
  )
}

/** What opens under a row, indented to its name. */
function RowPanel({ children }: { children: ReactNode }) {
  return <div className="pb-[14px] pl-[54px] text-label text-ink-2 max-md:pl-0">{children}</div>
}

/** A connected provider. */
export function ConnectionRow({
  mark,
  name,
  sub,
  state,
  isDefault,
  busy,
  model,
  onToggle,
  onMakeDefault,
  onDisconnect,
  menuItems = [],
  panel,
  error,
}: {
  mark: ReactNode
  name: string
  sub?: ReactNode
  /** in use, or switched off with its credential kept */
  state: Exclude<ConnectionState, 'none'>
  isDefault: boolean
  busy: boolean
  /** the model dropdown */
  model: ReactNode
  onToggle: (on: boolean) => void
  onMakeDefault?: () => void
  onDisconnect: () => void
  /** the provider's own actions, between Make default and Disconnect */
  menuItems?: { label: string; onSelect: () => void }[]
  /** what opens under the row: a key to replace, a task under way */
  panel?: ReactNode
  /** why the last change to this connection failed, shown under it */
  error?: string | undefined
}) {
  const t = useT()
  const off = state === 'off'
  return (
    <div role="listitem" className={rowClass}>
      <div className={rowLine}>
        <span aria-hidden className={cn('flex-none', off && 'opacity-55')}>
          {mark}
        </span>
        <RowName
          name={name}
          sub={sub}
          badges={
            <>
              {isDefault && <Badge tone="signal">{t('models.isDefault')}</Badge>}
              {off && <Badge>{t('models.off')}</Badge>}
            </>
          }
        />
        <div className="w-[220px] flex-none max-md:order-last max-md:w-full">{model}</div>
        <Switch
          aria-label={t('models.useConnection', { name })}
          checked={!off}
          disabled={busy}
          onCheckedChange={onToggle}
        />
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <IconButton aria-label={t('models.moreActions', { name })} disabled={busy}>
              <MoreHorizontalIcon size="rail" aria-hidden />
            </IconButton>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" width="lg">
            {/* on the default it is done: greyed, with a check where a choice shows its pick */}
            <DropdownMenuItem disabled={isDefault || off || !onMakeDefault} onSelect={() => onMakeDefault?.()}>
              <span className="flex w-full items-center justify-between gap-3">
                {t('models.makeDefault')}
                {isDefault && <CheckIcon size={14} className="text-ink" aria-label={t('models.isDefault')} />}
              </span>
            </DropdownMenuItem>
            {menuItems.map((item) => (
              <DropdownMenuItem key={item.label} onSelect={item.onSelect}>
                {item.label}
              </DropdownMenuItem>
            ))}
            <DropdownMenuSeparator />
            <DropdownMenuItem onSelect={onDisconnect}>{t('models.disconnect')}</DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      </div>
      {(panel || error) && (
        <RowPanel>
          {panel}
          <FieldError className={panel ? undefined : 'mt-0'}>{error}</FieldError>
        </RowPanel>
      )}
    </div>
  )
}

/** Why a field or a connection's last change failed, directly under it;
 *  nothing at all while there is no message. */
export function FieldError({ id, className, children }: { id?: string; className?: string; children?: string }) {
  if (!children) return null
  return (
    <p id={id} role="alert" className={cn('mt-1.5 text-label text-danger', className)}>
      {children}
    </p>
  )
}

/** A provider not connected yet: its tile, name, a short line and Connect.
 *  While it is being connected (`open`) its `panel` shows under it. */
export function AvailableRow({
  mark,
  name,
  sub,
  action,
  panel,
  open = false,
}: {
  mark: ReactNode
  name: string
  sub?: ReactNode
  action?: ReactNode
  panel?: ReactNode
  open?: boolean
}) {
  return (
    <div role="listitem" className={cn(rowClass, open && panel && 'group-data-[layout=grid]/conn:col-span-full')}>
      <div className={rowLine}>
        <span aria-hidden className="flex-none">
          {mark}
        </span>
        <RowName name={name} sub={sub} />
        {action && <div className="flex-none">{action}</div>}
      </div>
      {panel && open && <RowPanel>{panel}</RowPanel>}
    </div>
  )
}

/** A model a row can run, as its dropdown lists it. */
export interface ModelChoice {
  id: string
  name: string
  blurb?: string
  /** false: the model cannot see screenshots, so designs go unreviewed */
  vision?: boolean
  /** one of the few a long list opens on */
  recommended?: boolean
}

/** The front of a long list and what "More models" opens, as the composer's menu
 *  splits them (src/lib/modelLines.ts). */
function splitChoices(
  provider: string,
  choices: ModelChoice[],
  model: string | undefined,
): { front: ModelChoice[]; more: ModelChoice[] } {
  if (!isRunnerProvider(provider)) return { front: choices, more: [] }
  const options = choices.map((choice) => ({ ...choice, blurb: choice.blurb ?? '' }))
  const upFront = splitModels(provider, options, model).front.map(({ id }) => id)
  return {
    front: upFront.flatMap((id) => choices.find((choice) => choice.id === id) ?? []),
    more: choices.filter(({ id }) => !upFront.includes(id)),
  }
}

/**
 * The model dropdown in a connected row: the models, then (where the
 * provider has the dial) the effort. Closed, it reads the model and, in a
 * lighter tone, the effort. A long list opens on a few models, with a search
 * over the rest: OpenRouter lists hundreds.
 */
export function ModelSelect({
  provider,
  name,
  models,
  model,
  onModel,
  efforts,
  effort,
  onEffort,
  disabled,
}: {
  /** the connection, to name a model its list does not hold */
  provider: string
  /** what it is called, for the trigger's label */
  name: string
  models: ModelChoice[]
  model: string | undefined
  onModel: (id: string) => void
  efforts?: { id: string; name: string; blurb?: string }[]
  effort?: string
  onEffort?: (id: string) => void | Promise<unknown>
  disabled?: boolean
}) {
  const t = useT()
  /* an id typed by hand, a model no longer listed, a list still on its way: what
     is in use shows all the same, under its name */
  const listed = model ? modelOption(models, model) : undefined
  const current: ModelChoice | undefined =
    listed ??
    (model ? { id: model, name: isRunnerProvider(provider) ? knownModelName(provider, model) : model } : undefined)
  const choices = current && !listed ? [current, ...models] : models
  const label = current?.name ?? t('models.pickModel')
  /* the CLI's own setting is no pick, so the closed dropdown names none */
  const effortName = effort === 'default' ? undefined : efforts?.find((e) => e.id === effort)?.name

  const searchRef = useRef<HTMLInputElement>(null)
  const listRef = useRef<HTMLDivElement>(null)
  const [query, setQuery] = useState('')
  const [unfolded, setUnfolded] = useState(false)
  const long = choices.length > SEARCH_FROM
  const { front, more } = long ? splitChoices(provider, choices, current?.id) : { front: choices, more: [] }
  const searching = long && query.trim() !== ''
  const shown = searching ? searchModels([...front, ...more], query) : unfolded ? [...front, ...more] : front

  /* a letter typed anywhere in the menu goes to the search; in the field, Enter
     takes the first match and the arrows go down to the list */
  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    const search = searchRef.current
    if (!search || event.metaKey || event.ctrlKey || event.altKey) return
    const rows = listRef.current?.querySelectorAll<HTMLElement>('[role^="menuitem"]')
    if (event.target === search) {
      if (event.key === 'ArrowDown') rows?.[0]?.focus()
      else if (event.key === 'Enter' && searching && !event.nativeEvent.isComposing) rows?.[0]?.click()
      else return
      event.preventDefault()
      return
    }
    const typed = event.key.length === 1 && event.key !== ' '
    if (!typed && event.key !== 'Backspace') return
    event.preventDefault()
    setQuery(typed ? query + event.key : query.slice(0, -1))
    search.focus()
  }

  const rows = (
    <DropdownMenuRadioGroup value={current?.id ?? ''} onValueChange={onModel}>
      {shown.map((m) => (
        <DropdownMenuRadioItem key={m.id} value={m.id} title={m.blurb}>
          <span className="flex items-center gap-2">
            {m.name}
            {m.vision === false && <NoVisionBadge />}
          </span>
        </DropdownMenuRadioItem>
      ))}
    </DropdownMenuRadioGroup>
  )
  return (
    <DropdownMenu
      onOpenChange={() => {
        setQuery('')
        setUnfolded(false)
      }}
    >
      <DropdownMenuTrigger asChild>
        <MenuButton
          disabled={disabled}
          aria-label={t('models.modelFor', { name })}
          className="w-full min-w-0 justify-start text-ink [&>svg:last-child]:ml-auto"
        >
          <span className="truncate font-medium">{label}</span>
          {effortName && <span className="flex-none font-normal text-ink">{effortName}</span>}
          {current?.vision === false && <NoVisionBadge />}
        </MenuButton>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start" width="auto" onKeyDown={onKeyDown}>
        <DropdownMenuCaption>{t('models.model')}</DropdownMenuCaption>
        {long ? (
          <>
            <div className="px-1 pb-1.5">
              <SearchField
                ref={searchRef}
                value={query}
                onChange={(event) => setQuery(event.target.value)}
                /* the menu takes a letter for its own rows, and Home for its first one */
                onKeyDown={(event) => {
                  if (event.key.length === 1 || event.key === 'Home' || event.key === 'End') event.stopPropagation()
                }}
                placeholder={t('panels.modelSearch')}
                aria-label={t('panels.modelSearch')}
              />
            </div>
            {/* as tall while it searches, so the menu holds still under the hand */}
            <div ref={listRef} className="flex h-72 flex-col px-1.5">
              <MenuScroll>
                {rows}
                {shown.length === 0 && <MenuNote>{t('panels.modelNoMatch', { query: query.trim() })}</MenuNote>}
                {!searching && !unfolded && more.length > 0 && (
                  <DropdownMenuItem
                    className="text-ink-2"
                    onSelect={(event) => {
                      event.preventDefault()
                      setUnfolded(true)
                    }}
                  >
                    <ChevronRightIcon size={14} aria-hidden />
                    {t('modelMenu.more', { count: more.length })}
                  </DropdownMenuItem>
                )}
              </MenuScroll>
            </div>
          </>
        ) : (
          rows
        )}
        {efforts && efforts.length > 0 && onEffort && (
          <>
            <DropdownMenuSeparator />
            <EffortSlider efforts={efforts} effort={effort} onEffort={onEffort} />
          </>
        )}
      </DropdownMenuContent>
    </DropdownMenu>
  )
}

/** The effort at the foot of a model dropdown, as tabs rather than a list:
 *  one row, the picked one raised. A long name gets its short form; the
 *  blurb rides on the tab's title. */
/** The effort at the foot of a model dropdown: a stepped slider, the level
 *  named above it; each level's blurb rides on its name's title. */
export function EffortSlider({
  efforts,
  effort,
  onEffort,
}: {
  efforts: { id: string; name: string; blurb?: string }[]
  effort: string | undefined
  onEffort: (id: string) => void | Promise<unknown>
}) {
  const t = useT()
  return (
    <div className="px-2.5 pb-2.5 pt-1">
      <DropdownMenuCaption className="px-0">{t('models.reasoningEffort')}</DropdownMenuCaption>
      <StepSlider
        label={t('models.reasoningEffort')}
        steps={efforts.map((e) => ({ id: e.id, name: e.name, ...(e.blurb ? { title: e.blurb } : {}) }))}
        value={effort}
        onValueChange={onEffort}
      />
    </div>
  )
}

export function NoVisionBadge() {
  const t = useT()
  return <Badge className="flex-none">{t('models.noVisualReview')}</Badge>
}
