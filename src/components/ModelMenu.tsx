import { useId, useLayoutEffect, useRef, useState, type KeyboardEvent, type ReactElement, type ReactNode } from 'react'
import { navigate } from '../App'
import { useAgentModels } from './ModelAccount'
import {
  isLocalRunner,
  knownModelName,
  type AgentRunner,
  type RunnerOption,
  type RunnerPick,
} from '../../shared/agentRunner'
import { favoriteKey, MAX_FAVORITES, type FavoriteView } from '../../shared/modelPreferences'
import type { PickProblem } from '../lib/runnerPick'
import { useIsMobile } from '@/hooks/use-mobile'
import { useT } from '@/lib/i18n'
import { cn } from '@/lib/utils'
import { AlertIcon, CheckIcon, ChevronLeftIcon, ChevronRightIcon, DuelIcon, StarIcon } from './ui/icons'
import { Popover, PopoverContent, PopoverTrigger } from './ui/popover'
import { Pressable } from './ui/pressable'
import { SearchField } from './ui/search-field'
import { Sheet, SheetContent, SheetTitle, SheetTrigger } from './ui/sheet'

/** The person's starred models and what the menu may do with them. */
export interface ModelFavorites {
  /** undefined when they could not be read: shown as such, never as none */
  list: FavoriteView[] | undefined
  toggle: (favorite: FavoriteView) => void
}

/** A list longer than this gets a search field. */
const SEARCH_FROM = 12

/** A connection's rows as the menu splits them: the flagged entries ("Latest
 *  Opus" aliases, live-confirmed recommendations) up front, the rest under an
 *  "Older" fold. A list with nothing flagged — a curated fallback, a custom
 *  provider — shows everything. A picked id the list does not know leads the
 *  group so the check has a row. */
export function splitModels(
  provider: AgentRunner['provider'],
  models: RunnerOption[],
  pickedId: string | undefined,
): { shown: RunnerOption[]; older: RunnerOption[] } {
  const flagged = models.filter((m) => m.recommended)
  /* a copy either way: the phantom row below must never land in the caller's
     list, which is the store's catalog */
  const shown = [...(flagged.length > 0 ? flagged : models)]
  const older = flagged.length > 0 ? models.filter((m) => !m.recommended) : []
  if (pickedId && !models.some((m) => m.id === pickedId))
    shown.unshift({ id: pickedId, name: knownModelName(provider, pickedId), blurb: '' })
  return { shown, older }
}

/** A model of a connection as its menu names it. */
export function modelName(runner: AgentRunner, id: string): string {
  return runner.models.find((m) => m.id === id)?.name ?? knownModelName(runner.provider, id)
}

/* on a touch screen focusing the field would raise the keyboard over the menu */
const coarsePointer = () => typeof window.matchMedia === 'function' && window.matchMedia('(pointer: coarse)').matches

/* ---- the keyboard ----
   A row is one line of the menu: `data-row`. Its controls are `data-cell`s, a
   star before the name in a model's row. ↑ and ↓ move from row to row and keep
   the cell, ← and → move between the cells of a row. */

function rowsOf(root: HTMLElement): HTMLElement[] {
  return [...root.querySelectorAll<HTMLElement>('[data-row]')]
}

function focusRow(row: HTMLElement | undefined, cell = 'main') {
  if (!row) return
  const target =
    row.querySelector<HTMLElement>(`[data-cell="${cell}"]`) ?? row.querySelector<HTMLElement>('input, button')
  target?.focus()
}

/** Where the keyboard lands when a panel opens: the pick, else its first row. */
function focusPick(root: HTMLElement) {
  const rows = rowsOf(root)
  focusRow(rows.find((row) => row.dataset.picked === 'true') ?? rows[0])
}

/** Moves the focus for an arrow, Home or End; false for any other key. */
function moveFocus(event: KeyboardEvent<HTMLElement>): boolean {
  const { key, currentTarget } = event
  const from = event.target as HTMLElement
  const rows = rowsOf(currentTarget)
  const at = rows.findIndex((row) => row.contains(from))
  const cell = from.dataset.cell
  if (key === 'ArrowDown') focusRow(rows[(at + 1) % rows.length], cell)
  else if (key === 'ArrowUp') focusRow(rows.at(at < 0 ? -1 : at - 1), cell)
  else if (key === 'Home') focusRow(rows[0], cell)
  else if (key === 'End') focusRow(rows.at(-1), cell)
  else return false
  event.preventDefault()
  return true
}

/* ---- rows ---- */

const ROW =
  'group/row relative flex w-full items-stretch rounded-row transition-colors duration-fast hover:bg-well hover:duration-0 has-focus-visible:bg-well'
/* a cell's focus: the row fills, the control wears the ring */
const CELL =
  'focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-signal focus-visible:ring-0 rounded-row'
const MAIN = `${CELL} flex min-h-[30px] min-w-0 flex-1 items-center gap-2 py-1 pr-2.5 text-body text-ink pointer-coarse:min-h-10`

function MenuCaption({ id, children }: { id?: string; children: ReactNode }) {
  return (
    <div id={id} className="flex h-[26px] flex-none items-center px-2.5 text-caption font-medium text-ink-3">
      <span className="truncate">{children}</span>
    </div>
  )
}

function MenuRule() {
  return <div role="separator" className="mx-2.5 my-1 h-px flex-none bg-line-soft" />
}

function MenuNote({ children }: { children: ReactNode }) {
  return <p className="m-0 px-2.5 pt-0.5 pb-2 text-meta text-ink-2">{children}</p>
}

/** What went wrong, where the person was looking. */
function MenuProblem({ children }: { children: ReactNode }) {
  return (
    <p role="alert" className="m-0 flex gap-1.5 px-2.5 py-1.5 text-meta text-danger">
      <AlertIcon size={14} className="mt-0.5 flex-none" />
      {children}
    </p>
  )
}

/** One model: a star that keeps it in Favourites, then the model itself. */
function ModelRow({
  name,
  meta,
  line,
  picked,
  unavailable = false,
  starred,
  onStar,
  onPick,
}: {
  name: string
  /** on the right of the name: a favourite's connection */
  meta?: string
  /** under the name: what the model is for, or why it cannot be picked */
  line?: string
  picked: boolean
  unavailable?: boolean
  starred: boolean
  /** absent when the favourites are not to be changed from here */
  onStar?: () => void
  onPick: () => void
}) {
  const t = useT()
  const lineId = useId()
  return (
    <div data-row="" data-picked={picked} className={cn(ROW, picked && 'bg-well')}>
      {onStar ? (
        <Pressable
          layout="inline"
          focus="none"
          data-cell="star"
          aria-label={t('modelMenu.star', { model: name })}
          aria-pressed={starred}
          onClick={onStar}
          className={cn(
            CELL,
            'w-[33px] flex-none justify-center text-ink-3 hover:text-ink pointer-coarse:w-10',
            starred && 'text-ink-2',
          )}
        >
          <StarIcon size={15} className={cn(starred && 'fill-current')} />
        </Pressable>
      ) : (
        <span className="w-2.5 flex-none" />
      )}
      <Pressable
        focus="none"
        data-cell="main"
        aria-pressed={picked}
        aria-disabled={unavailable || undefined}
        aria-describedby={line ? lineId : undefined}
        onClick={() => {
          if (!unavailable) onPick()
        }}
        className={cn(MAIN, unavailable && 'cursor-default')}
      >
        <span className="flex min-w-0 flex-1 flex-col">
          <span title={name} className={cn('truncate', unavailable && 'text-ink-3')}>
            {name}
          </span>
          {line && (
            <span id={lineId} className="line-clamp-2 text-meta text-ink-3">
              {line}
            </span>
          )}
        </span>
        {meta && (
          <span title={meta} className="max-w-[45%] flex-none truncate text-meta text-ink-3">
            {meta}
          </span>
        )}
        <CheckIcon size={14} className={cn('flex-none text-ink-2', !picked && 'invisible')} />
      </Pressable>
    </div>
  )
}

/** What every form of the menu shows. */
interface ModelPanelProps {
  /** every connection, its models as this menu should list them; null while loading */
  runners: AgentRunner[] | null
  /** the connections could not be read */
  failed?: boolean
  onRetry?: () => void
  value: RunnerPick | undefined
  onModel: (runner: AgentRunner, model: string) => void
  favorites?: ModelFavorites
  /** a save that did not go through */
  problem?: PickProblem | null
  /** under the lists and always in view */
  footer?: ReactNode
  /** the connection whose models are open */
  opened: string | undefined
  onOpened: (provider: string | undefined) => void
}

/**
 * The menu's content: the person's favourites, one click each; the
 * connections, each opening its models; then what the caller puts at the foot.
 * The models open beside the panel (`beside`), or take its place where there
 * is no room for two: a phone, a dialog.
 */
export function ModelPanel({
  runners,
  failed = false,
  onRetry,
  value,
  onModel,
  favorites,
  problem,
  footer,
  opened,
  onOpened,
  beside = false,
  className,
}: ModelPanelProps & { beside?: boolean; className?: string }) {
  const t = useT()
  const ref = useRef<HTMLDivElement>(null)
  const inPlace = beside ? undefined : runners?.find((r) => r.provider === opened)

  /* the keyboard follows: into the panel as it opens, into the models that
     took its place, and back to the provider they belong to */
  const shown = useRef<string | null | undefined>(null)
  const place = inPlace?.provider
  useLayoutEffect(() => {
    const before = shown.current
    shown.current = place
    const root = ref.current
    if (!root || before === place) return
    if (place) focusModels(root)
    else if (before) focusRow(rowsOf(root).find((row) => row.dataset.provider === before))
    else focusPick(root)
  }, [place])

  return (
    <div
      ref={ref}
      data-model-panel=""
      onKeyDown={(event) => {
        /* the canvas listens on the window: an arrow here must not nudge the
           selection, nor Escape drop it */
        if (!event.metaKey && !event.ctrlKey) event.stopPropagation()
        if (moveFocus(event)) return
        if (inPlace && event.key === 'ArrowLeft' && !isTyping(event.target)) onOpened(undefined)
      }}
      className={cn('flex min-h-0 flex-1 flex-col', className)}
    >
      {inPlace ? (
        <ProviderModels
          runner={inPlace}
          value={value}
          favorites={favorites}
          onModel={onModel}
          onBack={() => onOpened(undefined)}
        />
      ) : (
        <>
          <div className="-mx-1.5 min-h-[96px] flex-1 overflow-y-auto overscroll-contain px-1.5">
            {failed && !runners ? (
              <>
                <MenuProblem>{t('modelMenu.loadFailed')}</MenuProblem>
                <MenuButtonRow onClick={() => onRetry?.()}>{t('common.retry')}</MenuButtonRow>
              </>
            ) : runners?.length ? (
              <>
                {favorites && (
                  <>
                    <Favorites favorites={favorites} runners={runners} value={value} onModel={onModel} root={ref} />
                    <MenuRule />
                  </>
                )}
                <Providers
                  runners={runners}
                  opened={opened}
                  onOpen={onOpened}
                  models={
                    beside
                      ? (from) => (
                          <ProviderModels
                            runner={from}
                            value={value}
                            favorites={favorites}
                            onModel={onModel}
                            onLeave={() => onOpened(undefined)}
                          />
                        )
                      : undefined
                  }
                />
              </>
            ) : runners ? (
              <>
                <p className="m-0 px-2.5 py-2 text-meta text-ink-2">{t('panels.modelNoAccount')}</p>
                <MenuButtonRow onClick={() => navigate('/settings?pane=agent')}>
                  {t('panels.modelConnect')}
                </MenuButtonRow>
              </>
            ) : (
              <MenuNote>{t('modelMenu.loading')}</MenuNote>
            )}
          </div>
          {problem && (
            <MenuProblem>
              {problem === 'pick'
                ? t('modelMenu.pickFailed')
                : problem === 'favorites'
                  ? t('modelMenu.favouritesFailed')
                  : t('modelMenu.favouritesFull', { count: MAX_FAVORITES })}
            </MenuProblem>
          )}
          {footer && !!runners?.length && <div className="flex-none">{footer}</div>}
        </>
      )}
    </div>
  )
}

/**
 * The composer's model menu: a popover over its chip, or a sheet from the
 * foot of the screen where the canvas's own panels are sheets.
 *
 * It is a dialog and not a menu for assistive tech: a row holds two buttons
 * and the foot a slider, which a menu may not. On a phone it has to be a sheet
 * and not a popover: the composer sits in one, and only another dialog may take
 * the focus and the pointer from it.
 */
export function ModelMenu({
  trigger,
  footer,
  onModel,
  ...panel
}: Omit<ModelPanelProps, 'footer' | 'opened' | 'onOpened'> & {
  /** the chip: a button that takes a ref */
  trigger: ReactElement
  /** closes the menu when it leads away */
  footer?: (close: () => void) => ReactNode
}) {
  const t = useT()
  const phone = useIsMobile()
  const [open, setOpen] = useState(false)
  const [opened, setOpened] = useState<string>()

  const show = (next: boolean) => {
    setOpen(next)
    setOpened(undefined)
  }
  const close = () => show(false)
  const content = (
    <ModelPanel
      {...panel}
      beside={!phone}
      opened={opened}
      onOpened={setOpened}
      onModel={(runner, model) => {
        onModel(runner, model)
        close()
      }}
      footer={footer?.(close)}
    />
  )
  /* the panel places the focus itself, on the pick */
  const onOpenAutoFocus = (event: Event) => event.preventDefault()

  if (phone)
    return (
      <Sheet open={open} onOpenChange={show}>
        <SheetTrigger asChild>{trigger}</SheetTrigger>
        <SheetContent
          side="bottom"
          data-model-menu=""
          aria-describedby={undefined}
          onOpenAutoFocus={onOpenAutoFocus}
          onEscapeKeyDown={(event) => {
            if (!opened) return
            event.preventDefault()
            setOpened(undefined)
          }}
          className="mx-auto max-h-[min(640px,85dvh)] max-w-[480px] gap-0 px-2 pt-2 pb-[max(8px,env(safe-area-inset-bottom))]"
        >
          <SheetTitle className="flex h-10 flex-none items-center px-2.5">{t('modelMenu.title')}</SheetTitle>
          {content}
        </SheetContent>
      </Sheet>
    )
  return (
    <Popover open={open} onOpenChange={show}>
      <PopoverTrigger asChild>{trigger}</PopoverTrigger>
      <PopoverContent
        side="top"
        align="end"
        aria-label={t('modelMenu.title')}
        data-model-menu=""
        onOpenAutoFocus={onOpenAutoFocus}
        className="flex max-h-[min(560px,var(--radix-popover-content-available-height))] w-[300px] flex-col rounded-card p-1.5 animate-[menu-in_200ms_var(--ease-out)] data-[state=closed]:animate-none"
      >
        {content}
      </PopoverContent>
    </Popover>
  )
}

/** A plain action of the menu: connect, try again, compare, clear. */
export function MenuButtonRow({
  icon,
  meta,
  onClick,
  children,
}: {
  icon?: ReactNode
  meta?: string
  onClick: () => void
  children: ReactNode
}) {
  return (
    <div data-row="" className={ROW}>
      <Pressable focus="none" data-cell="main" onClick={onClick} className={cn(MAIN, 'pl-2.5')}>
        {icon && <span className="flex-none text-ink-3">{icon}</span>}
        <span className="min-w-0 flex-1 truncate">{children}</span>
        {meta && <span className="flex-none text-meta text-ink-3">{meta}</span>}
      </Pressable>
    </div>
  )
}

export { MenuRule }

/** The way into a duel, the last line of the composer's menu. */
export function CompareRow({ onClick }: { onClick: () => void }) {
  const t = useT()
  return (
    <MenuButtonRow icon={<DuelIcon size={15} />} meta={t('modelMenu.duel')} onClick={onClick}>
      {t('modelMenu.compare')}
    </MenuButtonRow>
  )
}

function Favorites({
  favorites,
  runners,
  value,
  onModel,
  root,
}: {
  favorites: ModelFavorites
  runners: AgentRunner[]
  value: RunnerPick | undefined
  onModel: (runner: AgentRunner, model: string) => void
  root: { readonly current: HTMLElement | null }
}) {
  const t = useT()
  const captionId = useId()
  const { list, toggle } = favorites
  /* the row goes with its star: the keyboard moves to the one that took its
     place instead of falling out of the menu */
  const unpin = (favorite: FavoriteView, index: number) => {
    const held = root.current?.contains(document.activeElement)
    toggle(favorite)
    if (held) window.setTimeout(() => root.current && focusRow(rowsOf(root.current)[index], 'star'), 0)
  }
  return (
    <div role="group" aria-labelledby={captionId}>
      <MenuCaption id={captionId}>{t('modelMenu.favourites')}</MenuCaption>
      {!list ? (
        <MenuNote>{t('modelMenu.favouritesUnread')}</MenuNote>
      ) : list.length === 0 ? (
        <MenuNote>{t('modelMenu.favouritesEmpty')}</MenuNote>
      ) : (
        list.map((favorite, index) => {
          const { provider, model, name, connection } = favorite
          const runner = runners.find((r) => r.provider === provider)
          const usable = favorite.available && !!runner
          return (
            <ModelRow
              key={favoriteKey(favorite)}
              name={name}
              {...(usable
                ? { meta: connection }
                : {
                    line: runner
                      ? t('modelMenu.notOffered', { provider: connection })
                      : t('modelMenu.notConnected', { provider: connection }),
                  })}
              picked={value?.provider === provider && value.model === model}
              unavailable={!usable}
              starred
              onStar={() => unpin(favorite, index)}
              onPick={() => runner && onModel(runner, model)}
            />
          )
        })
      )}
    </div>
  )
}

function Providers({
  runners,
  opened,
  onOpen,
  models,
}: {
  runners: AgentRunner[]
  opened: string | undefined
  onOpen: (provider: string | undefined) => void
  /** a provider's models beside the menu; absent when they take its place */
  models?: (runner: AgentRunner) => ReactNode
}) {
  const t = useT()
  const captionId = useId()
  return (
    <div role="group" aria-labelledby={captionId}>
      <MenuCaption id={captionId}>{t('modelMenu.providers')}</MenuCaption>
      {runners.map((runner) => {
        const isOpen = opened === runner.provider
        const offline = runner.online === false
        const count = runner.models.length
        const label = t('modelMenu.providerModels', { provider: runner.name, count })
        const row = (
          <Pressable
            focus="none"
            data-cell="main"
            aria-label={offline ? `${label}. ${t('panels.modelOffline')}` : label}
            onClick={models ? undefined : () => onOpen(runner.provider)}
            onKeyDown={(event) => {
              if (event.key !== 'ArrowRight') return
              event.preventDefault()
              onOpen(runner.provider)
            }}
            className={cn(MAIN, 'pl-[33px] pointer-coarse:pl-10')}
          >
            <span title={runner.name} className="min-w-0 flex-1 truncate">
              {runner.name}
            </span>
            <span className={cn('flex-none text-meta tabular-nums', offline ? 'text-caution-ink' : 'text-ink-3')}>
              {offline ? t('panels.modelOffline') : count}
            </span>
            <ChevronRightIcon size={14} className="flex-none text-ink-3" />
          </Pressable>
        )
        return (
          <div
            key={runner.provider}
            data-row=""
            data-provider={runner.provider}
            className={cn(ROW, isOpen && 'bg-well')}
          >
            {models ? (
              <Popover open={isOpen} onOpenChange={(next) => onOpen(next ? runner.provider : undefined)}>
                <PopoverTrigger asChild>{row}</PopoverTrigger>
                <ModelsBeside label={runner.name}>{models(runner)}</ModelsBeside>
              </Popover>
            ) : (
              row
            )}
          </div>
        )
      })}
    </div>
  )
}

/** The second panel, its first model on the provider's line. */
function ModelsBeside({ label, children }: { label: string; children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null)
  return (
    <PopoverContent
      ref={ref}
      side="right"
      align="start"
      sideOffset={10}
      alignOffset={-32}
      aria-label={label}
      data-model-list=""
      onOpenAutoFocus={(event) => {
        event.preventDefault()
        if (ref.current) focusModels(ref.current)
      }}
      onKeyDown={(event) => {
        /* the menu under it is its React parent: these keys are this panel's */
        moveFocus(event)
        event.stopPropagation()
      }}
      className="flex max-h-[min(460px,var(--radix-popover-content-available-height))] w-[300px] flex-col rounded-card p-1.5 animate-[menu-in_200ms_var(--ease-out)] data-[state=closed]:animate-none"
    >
      {children}
    </PopoverContent>
  )
}

const isTyping = (target: EventTarget) => target instanceof HTMLInputElement

/** The typing hand is already on the keys: a panel with a search starts in it,
 *  except on a touch screen, where that would raise the keyboard. */
function focusModels(root: HTMLElement) {
  root.querySelector<HTMLElement>('[data-picked="true"]')?.scrollIntoView?.({ block: 'nearest' })
  const search = root.querySelector<HTMLInputElement>('input')
  if (search && !coarsePointer()) search.focus()
  else focusPick(root)
}

/** One connection's models: the recommended ones, the rest under "Older (N)",
 *  a star on each; a long list has a search, which folds nothing. */
function ProviderModels({
  runner,
  value,
  favorites,
  onModel,
  onBack,
  onLeave,
}: {
  runner: AgentRunner
  value: RunnerPick | undefined
  favorites: ModelFavorites | undefined
  onModel: (runner: AgentRunner, model: string) => void
  /** the panel took the menu's place: a way back heads it */
  onBack?: () => void
  /** the panel sits beside the menu: ← from its first cell goes back there */
  onLeave?: () => void
}) {
  const t = useT()
  const { provider, models } = runner
  const pickedId = value?.provider === provider ? value.model : undefined
  /* why a list may be short: the provider's catalogue could not be read. A
     desktop connection already carries what its CLI lists */
  const catalog = useAgentModels(isLocalRunner(provider) ? undefined : provider, true)
  const searchRef = useRef<HTMLInputElement>(null)
  const [query, setQuery] = useState('')
  const { shown, older } = splitModels(provider, models, pickedId)
  /* a fold holding the pick opens with the panel */
  const [unfolded, setUnfolded] = useState(() => older.some((m) => m.id === pickedId))
  const searchable = shown.length + older.length > SEARCH_FROM
  const q = query.trim().toLowerCase()
  const has = (text: string) => text.toLowerCase().includes(q)
  const matches = q ? [...shown, ...older].filter((m) => has(m.name) || has(m.id)) : []
  const starred = new Set(favorites?.list?.map(favoriteKey))

  const row = (model: RunnerOption) => (
    <ModelRow
      key={model.id}
      name={model.name}
      line={model.blurb || undefined}
      picked={model.id === pickedId}
      starred={starred.has(favoriteKey({ provider, model: model.id }))}
      onStar={
        favorites?.list
          ? () =>
              favorites.toggle({
                provider,
                model: model.id,
                name: model.name,
                connection: runner.name,
                available: true,
              })
          : undefined
      }
      onPick={() => onModel(runner, model.id)}
    />
  )

  /* the search keeps the keyboard wherever focus sits in the list: a typed
     character goes back to it, and Enter in it takes the first match */
  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    const target = event.target as HTMLElement
    if (target === searchRef.current) {
      if (event.key === 'Enter' && matches[0]) {
        event.preventDefault()
        onModel(runner, matches[0].id)
      }
      /* the caret's own keys */
      if (event.key === 'Home' || event.key === 'End') event.stopPropagation()
      return
    }
    if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') {
      const cells = [...(target.closest('[data-row]')?.querySelectorAll<HTMLElement>('[data-cell]') ?? [])]
      const next = cells.indexOf(target) + (event.key === 'ArrowRight' ? 1 : -1)
      if (next < 0) {
        /* past the first cell: back to the provider's own row */
        if (onLeave) onLeave()
        else return
      }
      event.preventDefault()
      cells[next]?.focus()
      return
    }
    const typed = event.key.length === 1 && event.key !== ' ' && !event.metaKey && !event.ctrlKey && !event.altKey
    if (!searchRef.current || !(typed || event.key === 'Backspace')) return
    event.preventDefault()
    setQuery((before) => (typed ? before + event.key : before.slice(0, -1)))
    searchRef.current.focus()
  }

  return (
    <div className="flex min-h-0 flex-1 flex-col" onKeyDown={onKeyDown}>
      {onBack ? (
        <div data-row="" className={cn(ROW, 'flex-none')}>
          <Pressable focus="none" data-cell="main" onClick={onBack} aria-label={t('modelMenu.back')} className={MAIN}>
            <span className="grid w-[33px] flex-none place-items-center text-ink-3">
              <ChevronLeftIcon size={14} />
            </span>
            <span className="-ml-2 min-w-0 truncate font-medium">{runner.name}</span>
          </Pressable>
        </div>
      ) : (
        <MenuCaption>{runner.name}</MenuCaption>
      )}
      {runner.online === false && (
        <p className="m-0 px-2.5 pb-1.5 text-meta text-caution-ink">{t('panels.modelOffline')}</p>
      )}
      {searchable && (
        <div data-row="" className="flex-none px-0.5 pb-1.5">
          <SearchField
            ref={searchRef}
            data-cell="main"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder={t('panels.modelSearch')}
            aria-label={t('panels.modelSearch')}
          />
        </div>
      )}
      <div className="-mx-1.5 min-h-0 flex-1 overflow-y-auto overscroll-contain px-1.5">
        {q ? matches.map(row) : shown.map(row)}
        {q && matches.length === 0 && <MenuNote>{t('panels.modelNoMatch', { query: query.trim() })}</MenuNote>}
        {!q && older.length > 0 && (
          <div data-row="" className={ROW}>
            <Pressable
              focus="none"
              data-cell="main"
              aria-expanded={unfolded}
              onClick={() => setUnfolded(!unfolded)}
              className={cn(MAIN, 'gap-0')}
            >
              <span className="grid w-[33px] flex-none place-items-center text-ink-3">
                <ChevronRightIcon
                  size={14}
                  className={cn('transition-transform duration-fast', unfolded && 'rotate-90')}
                />
              </span>
              {t('panels.modelOlder', { count: older.length })}
            </Pressable>
          </div>
        )}
        {!q && unfolded && older.map(row)}
        {catalog?.error && <MenuNote>{catalog.error}</MenuNote>}
      </div>
      {favorites?.list && (
        <>
          <MenuRule />
          <p className="m-0 flex-none px-2.5 pt-1 pb-1.5 text-meta text-ink-3">{t('modelMenu.starHint')}</p>
        </>
      )}
    </div>
  )
}
