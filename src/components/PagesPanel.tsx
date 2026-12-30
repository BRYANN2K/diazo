import { useEffect, useId, useRef, useState, type KeyboardEvent, type PointerEvent as ReactPointerEvent } from 'react'
import { nanoid } from 'nanoid'
import { canvasPages } from '../../shared/pages'
import type { CanvasPageInfo } from '../../shared/types'
import { canEditOpenCanvas, useStore } from '../lib/store'
import { savePages, duplicatePage, moveFramesToPage } from '../lib/pageEdits'
import { ApiError } from '../lib/api'
import { Button } from './ui/button'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from './ui/dropdown-menu'
import { ChevronDownIcon, CopyIcon, EditIcon, PageIcon, PlusIcon, TrashIcon } from './ui/icons'
import { RowMark } from './ui/row-mark'
import { Tooltip } from './ui/tooltip'
import { cn } from '../lib/utils'
import { isTypingTarget } from '../lib/keys'
import { ContextMenu, ContextMenuTrigger, ContextMenuContent, ContextMenuSeparator } from './ui/context-menu'
import { ContextMenuRow } from './ContextMenuRow'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from './ui/select'
import { useT } from '@/lib/i18n'
import { useWindowedGrid } from '../hooks/use-windowed-grid'
import { Input } from './ui/input'
import { SearchField } from './ui/search-field'

/** Past this many pages the list gets a filter and renders only what is in view. */
const LONG_LIST = 100
/** A page row's height, as a layer's: 28px in the column (h-7), 40px under a finger (max-md:h-10). */
const PAGE_ROW_PX = 28
const PAGE_ROW_TOUCH_PX = 40

/** The small grey sub-heading over a section of the left column: the pages, the
 *  layers, the themes and the tokens. */
export const sectionHeading = 'text-caption font-normal text-ink-3'
const sectionBtn = 'max-md:-mr-2 max-md:size-10 max-md:rounded-control'

/** The pages of the canvas: over the layers in the left column, and unfolded at
 *  the foot of a phone's sheet, which keeps its own rows. */
export function PagesPanel({
  inSheet = false,
  shown = true,
}: {
  inSheet?: boolean
  /** the tab that holds the list is the open one */
  shown?: boolean
}) {
  const canvas = useStore((s) => s.canvas)
  const activePageId = useStore((s) => s.activePageId)
  const selectedIds = useStore((s) => s.selectedIds)
  /* view and comment links switch pages; they add, rename and move none */
  const readOnly = useStore((s) => !canEditOpenCanvas(s))
  const [busy, setBusy] = useState(false)
  const [renaming, setRenaming] = useState<string | null>(null)
  const [name, setName] = useState('')
  /* set once Enter, Esc or a blur has settled the rename, so the blur that
     follows (the field unmounting, or being disabled while it saves) does
     not settle it a second time */
  const renameSettled = useRef(false)
  /* the page whose menu asked for a rename: its field opens once the menu is
     gone, or the menu, as it closes, would keep the focus from it */
  const renameAsked = useRef<CanvasPageInfo | null>(null)
  const saveQueue = useRef<Promise<unknown>>(Promise.resolve())
  const [drag, setDrag] = useState<{ id: string; targetId: string | null; after: boolean } | null>(null)
  const didDrag = useRef(false)
  const stopDrag = useRef<(() => void) | null>(null)
  useEffect(() => () => stopDrag.current?.(), [])
  const t = useT()
  const [filter, setFilter] = useState('')
  const scrollRef = useRef<HTMLDivElement>(null)
  const allPages = canvas ? canvasPages(canvas) : []
  /* a library may hold a thousand pages: past a hundred they get a filter
     and only the rows in view are rendered */
  const long = allPages.length > LONG_LIST
  const needle = filter.trim().toLowerCase()
  const shownPages = long && needle ? allPages.filter((p) => p.name.toLowerCase().includes(needle)) : allPages
  const rowHeight = inSheet ? PAGE_ROW_TOUCH_PX : PAGE_ROW_PX
  const slice = useWindowedGrid(shownPages.length, scrollRef, { rowHeight, enabled: long })
  /* the page one is on comes into view when it changes elsewhere (the head's
     menu, a link, a new page). By its place, since a long list draws only the
     rows in view, and in this list alone */
  const revealed = useRef<string | null>(null)
  const activeAt = shownPages.findIndex((page) => page.id === activePageId)
  useEffect(() => {
    const list = scrollRef.current
    if (inSheet || !shown || !list || activeAt < 0 || revealed.current === activePageId) return
    revealed.current = activePageId
    const top = activeAt * PAGE_ROW_PX
    if (top < list.scrollTop) list.scrollTop = top
    else if (top + PAGE_ROW_PX > list.scrollTop + list.clientHeight)
      list.scrollTop = top + PAGE_ROW_PX - list.clientHeight
  }, [inSheet, shown, activeAt, activePageId])
  /* a name typed in the column gives the keyboard back to its row: with the
     focus nowhere, the next arrow would move what is picked on the canvas */
  const refocus = useRef<string | null>(null)
  useEffect(() => {
    if (renaming || !refocus.current) return
    const id = refocus.current
    refocus.current = null
    /* unless one has gone elsewhere while it was saved */
    if (document.activeElement && document.activeElement !== document.body) return
    scrollRef.current?.querySelector<HTMLElement>(`[data-page-id="${CSS.escape(id)}"] > button`)?.focus()
  }, [renaming])
  /* a press on a frame moves no focus by itself. It is the canvas's from there, so
     that the next ⌫ is for what the mouse has just picked */
  useEffect(() => {
    if (inSheet) return
    const leave = (e: PointerEvent) => {
      const list = scrollRef.current
      if (!list?.contains(e.target as Node)) list?.querySelector<HTMLElement>('button:focus')?.blur()
    }
    window.addEventListener('pointerdown', leave, true)
    return () => window.removeEventListener('pointerdown', leave, true)
  }, [inSheet])
  if (!canvas) return null
  const pages = allPages
  const pageLimit = canvas.library ? 1000 : 100
  function startEdit() {
    setBusy(true)
  }

  const movableIds = canvas.frames.filter((f) => selectedIds.includes(f.id) && !f.locked).map((f) => f.id)

  async function moveSelection(pageId: string) {
    if (!canvas || busy || !movableIds.length) return
    startEdit()
    try {
      await moveFramesToPage(canvas, movableIds, pageId)
    } catch {
      if (useStore.getState().canvas?.id === canvas.id) useStore.getState().pushNotice(t('panels.pagesMoveFailed'))
    } finally {
      setBusy(false)
    }
  }

  /** Page-list edits run one after another, each built from the pages as the
   *  previous one left them: a rename committed by the press that starts a
   *  drag must not race the reorder that drag drops. Resolves to whether the
   *  edit saved. */
  function save(edit: (pages: CanvasPageInfo[]) => CanvasPageInfo[] | null, selectId?: string) {
    const canvasId = canvas?.id
    const task = saveQueue.current.then(async () => {
      const current = useStore.getState().canvas
      if (!current || current.id !== canvasId) return false
      const next = edit(canvasPages(current))
      if (!next) return false
      startEdit()
      try {
        await savePages(current, next, selectId)
        return true
      } catch (error) {
        if (useStore.getState().canvas?.id === canvasId) {
          useStore
            .getState()
            .pushNotice(
              error instanceof ApiError && typeof error.body.error === 'string'
                ? error.body.error
                : t('panels.pagesSaveFailed'),
            )
        }
        return false
      } finally {
        setBusy(false)
      }
    })
    saveQueue.current = task.then(() => undefined)
    return task
  }

  function startRename(page: CanvasPageInfo) {
    renameSettled.current = false
    setRenaming(page.id)
    setName(page.name)
  }

  /** Enter or a click elsewhere keeps the typed name, as in Figma; an empty or
   *  unchanged one just closes the field. A failed save leaves it open. */
  async function commitRename(page: CanvasPageInfo) {
    if (renameSettled.current) return
    renameSettled.current = true
    const next = name.trim()
    if (!next || next === page.name) return setRenaming(null)
    const saved = await save((current) => current.map((p) => (p.id === page.id ? { ...p, name: next } : p)))
    if (saved) setRenaming(null)
    else {
      renameSettled.current = false
      refocus.current = null
    }
  }

  function startDrag(e: ReactPointerEvent<HTMLButtonElement>, id: string) {
    if (busy || e.button !== 0 || e.detail > 1) return
    stopDrag.current?.()
    const startY = e.clientY
    const startX = e.clientX
    const pointerId = e.pointerId
    const controller = new AbortController()
    let moving = false
    let drop: { targetId: string; after: boolean } | null = null
    const cleanup = () => {
      controller.abort()
      stopDrag.current = null
      setDrag(null)
    }
    stopDrag.current = cleanup
    const move = (event: PointerEvent) => {
      if (event.pointerId !== pointerId) return
      if (!moving && Math.abs(event.clientY - startY) + Math.abs(event.clientX - startX) < 4) return
      moving = true
      didDrag.current = true
      event.preventDefault()
      const row = document.elementFromPoint(event.clientX, event.clientY)?.closest<HTMLElement>('[data-page-id]')
      const targetId = row?.dataset.pageId
      if (targetId && row && targetId !== id) {
        const box = row.getBoundingClientRect()
        drop = { targetId, after: event.clientY >= box.y + box.height / 2 }
      } else drop = null
      setDrag({ id, targetId: drop?.targetId ?? null, after: drop?.after ?? false })
    }
    window.addEventListener('pointermove', move, { signal: controller.signal, passive: false })
    window.addEventListener(
      'pointerup',
      (event) => {
        if (event.pointerId !== pointerId) return
        cleanup()
        if (!moving || !drop) return
        const { targetId, after } = drop
        void save((current) => {
          const page = current.find((p) => p.id === id)
          const next = current.filter((p) => p.id !== id)
          const target = next.findIndex((p) => p.id === targetId)
          if (!page || target < 0) return null
          next.splice(target + (after ? 1 : 0), 0, page)
          return next
        })
      },
      { signal: controller.signal },
    )
    window.addEventListener('pointercancel', cleanup, { signal: controller.signal })
  }

  function duplicate(pageId: string) {
    const canvasId = canvas?.id
    const task = saveQueue.current.then(async () => {
      const current = useStore.getState().canvas
      if (!current || current.id !== canvasId) return
      startEdit()
      try {
        await duplicatePage(current, pageId)
      } catch (error) {
        if (useStore.getState().canvas?.id !== canvasId) return
        useStore
          .getState()
          .pushNotice(
            error instanceof ApiError && typeof error.body.error === 'string'
              ? error.body.error
              : t('panels.pagesDuplicateFailed'),
          )
      } finally {
        setBusy(false)
      }
    })
    saveQueue.current = task
    return task
  }

  /* ↑↓ walk the pages in view, as the tree's rows do. In the column the canvas
     is one key away: ⌫, Delete and the arrows stop here, so that they never
     touch what is picked on it, and every other key goes on to it */
  function onListKeyDown(e: KeyboardEvent<HTMLDivElement>) {
    if (!inSheet) {
      /* a page's menu is drawn elsewhere, and its keys are its own */
      if (!e.currentTarget.contains(e.target as Node)) return keepKeys(e)
      if (isTypingTarget(e.target)) return
      if (LIST_KEYS.has(e.key) || (e.key.startsWith('Arrow') && !e.metaKey && !e.ctrlKey)) {
        /* claimed too: some engines go back a page on ⌫ */
        e.preventDefault()
        e.stopPropagation()
      }
    }
    if ((e.key !== 'ArrowDown' && e.key !== 'ArrowUp') || e.metaKey || e.ctrlKey) return
    const buttons = [...e.currentTarget.querySelectorAll<HTMLButtonElement>('[data-page-id] > button')]
    const at = buttons.indexOf(e.target as HTMLButtonElement)
    if (at < 0) return
    e.preventDefault()
    buttons[at + (e.key === 'ArrowDown' ? 1 : -1)]?.focus()
  }

  const addPage = (
    <Button
      variant="bare"
      size="icon-sm"
      className={inSheet ? sectionBtn : undefined}
      aria-label={t('panels.pagesAdd')}
      disabled={busy}
      onClick={() => {
        const id = nanoid(10)
        void save((current) => [...current, { id, name: `Page ${current.length + 1}` }], id)
      }}
    >
      <PlusIcon className="size-3.5" />
    </Button>
  )

  /* a page edit is on its way: the menu's rows wait for it, and say so */
  const saving = busy && t('panels.pagesSaving')

  const list = (
    <>
      {slice.before > 0 && <div aria-hidden style={{ height: slice.before }} />}
      {shownPages.slice(slice.start, slice.end).map((page) => (
        <ContextMenu key={page.id}>
          <ContextMenuTrigger asChild disabled={readOnly}>
            <div
              data-page-id={page.id}
              onContextMenu={() => useStore.getState().setActivePage(page.id)}
              className={cn(
                'group relative flex items-center rounded-row text-body transition-colors duration-fast hover:duration-instant',
                inSheet ? 'h-[30px] gap-1 pr-2.5 text-ink-2 hover:bg-fill-2 max-md:h-10' : 'h-7 text-ink hover:bg-fill',
                page.id === activePageId && 'bg-fill-2 text-ink hover:bg-fill-2',
                drag?.id === page.id && 'opacity-40',
              )}
            >
              {drag?.targetId === page.id && (
                <div
                  className={`pointer-events-none absolute inset-x-0 h-0.5 bg-ink ${drag.after ? 'bottom-0' : 'top-0'}`}
                />
              )}
              {inSheet && (
                <span
                  className={cn(
                    'grid size-4 flex-none place-items-center pl-2.5 pr-0 box-content text-ink-3',
                    page.id === activePageId && 'text-ink',
                  )}
                >
                  <PageIcon className="size-3.5" />
                </span>
              )}
              {renaming === page.id ? (
                <form
                  className={cn('min-w-0 flex-1', !inSheet && 'pr-2 pl-5')}
                  onSubmit={(e) => {
                    e.preventDefault()
                    if (!inSheet) refocus.current = page.id
                    void commitRename(page)
                  }}
                >
                  <Input
                    autoFocus
                    variant="bare"
                    inputSize="auto"
                    aria-label={t('panels.pagesName')}
                    maxLength={100}
                    disabled={busy}
                    onFocus={(e) => e.target.select()}
                    className="h-[22px] rounded-tag bg-fill px-1 shadow-field-focus max-md:h-7 md:text-body"
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    onBlur={() => void commitRename(page)}
                    onKeyDown={(e) => {
                      if (e.key !== 'Escape') return
                      renameSettled.current = true
                      if (!inSheet) refocus.current = page.id
                      setRenaming(null)
                    }}
                  />
                </form>
              ) : (
                <button
                  className={cn(
                    'min-w-0 flex-1 touch-none select-none truncate text-left text-body outline-none',
                    drag ? 'cursor-grabbing' : 'cursor-grab',
                    inSheet
                      ? 'py-1 pl-0.5 focus-visible:underline max-md:py-2.5'
                      : 'h-full rounded-row pr-2 pl-6 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ink',
                    inSheet && page.id === activePageId && 'font-medium',
                  )}
                  title={inSheet ? undefined : page.name}
                  aria-current={page.id === activePageId ? 'page' : undefined}
                  onPointerDown={(e) => {
                    didDrag.current = false
                    if (!readOnly) startDrag(e, page.id)
                  }}
                  onClick={(e) => {
                    if (didDrag.current) {
                      e.preventDefault()
                      return
                    }
                    const s = useStore.getState()
                    if (page.id !== s.activePageId) return s.setActivePage(page.id)
                    /* the page one is on: with nothing picked, the column at the right shows
                       it. The second click of a double click is there to rename */
                    if (!inSheet && !readOnly && e.detail < 2) s.select(null)
                  }}
                  onDoubleClick={() => {
                    if (busy || readOnly || didDrag.current) return
                    startRename(page)
                  }}
                >
                  {page.name}
                </button>
              )}
              {/* you are on this page (047); aria-current says it to a screen reader */}
              {!inSheet && page.id === activePageId && <RowMark who="you" className="mr-2" />}
            </div>
          </ContextMenuTrigger>
          <ContextMenuContent
            /* Esc closes the menu, and does not drop what is picked on the canvas */
            onEscapeKeyDown={(e) => e.stopPropagation()}
            onCloseAutoFocus={(e) => {
              const asked = renameAsked.current
              if (!asked) return
              renameAsked.current = null
              e.preventDefault()
              startRename(asked)
            }}
          >
            <ContextMenuRow
              icon={<EditIcon />}
              label={t('panels.pagesRename')}
              blocked={saving}
              onSelect={() => {
                renameAsked.current = page
              }}
            />
            <ContextMenuRow
              icon={<CopyIcon />}
              label={t('panels.pagesDuplicate')}
              blocked={saving || (pages.length >= pageLimit && t('panels.pagesFull', { count: pageLimit }))}
              onSelect={() => void duplicate(page.id)}
            />
            <ContextMenuSeparator />
            <ContextMenuRow
              icon={<TrashIcon />}
              tone="danger"
              label={t('panels.pagesDelete')}
              blocked={saving || (pages.length === 1 && t('panels.pagesLast'))}
              onSelect={() =>
                void save((current) => (current.length > 1 ? current.filter((p) => p.id !== page.id) : null))
              }
            />
          </ContextMenuContent>
        </ContextMenu>
      ))}
      {slice.after > 0 && <div aria-hidden style={{ height: slice.after }} />}
      {long && needle && !shownPages.length && (
        <p className="m-0 px-2.5 py-1.5 text-caption text-ink-2">{t('panels.pagesNoMatch')}</p>
      )}
    </>
  )

  const targets = pages.filter((page) => page.id !== activePageId)
  const movable = !readOnly && selectedIds.length > 0 && targets.length > 0
  const filterField = long && (
    <div className={inSheet ? 'px-2 pb-1' : 'flex-none px-2.5 pb-1.5'}>
      <SearchField
        className="max-md:h-10 max-md:rounded-control"
        value={filter}
        onChange={(e) => setFilter(e.target.value)}
        placeholder={t('library.pagesFilter')}
        aria-label={t('library.pagesFilter')}
      />
    </div>
  )

  if (!inSheet)
    return (
      /* a part of the tab at most, so that the layers keep the most of it; the
         two lists scroll each by itself */
      <section data-pages-section="" className="flex max-h-[40%] flex-none flex-col">
        <div className={cn('flex h-7 flex-none items-center gap-1 pr-2 pl-4.5', sectionHeading)}>
          <span data-slot="page-section-heading" className={cn('mr-auto', sectionHeading)}>
            {t('panels.pagesTitle')}
          </span>
          {/* in the heading, which is there all the time: the lists do not move
              when something is picked */}
          {movable && (
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button
                  variant="bare"
                  size="sm"
                  className="min-w-0 shrink px-2 text-caption font-normal"
                  aria-label={t('panels.pagesMoveSelection')}
                  disabled={busy || !movableIds.length}
                >
                  <span className="truncate">{t('panels.pagesMoveSelectionShort')}</span>
                  <ChevronDownIcon className="size-3" />
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent
                width="md"
                /* the canvas listens on window: ⌫ would delete what is being moved,
                   and a letter that finds a row is not a tool */
                onKeyDown={(e) => e.stopPropagation()}
                onEscapeKeyDown={(e) => e.stopPropagation()}
              >
                {targets.map((page) => (
                  <DropdownMenuItem key={page.id} onSelect={() => void moveSelection(page.id)}>
                    <span className="truncate">{page.name}</span>
                  </DropdownMenuItem>
                ))}
              </DropdownMenuContent>
            </DropdownMenu>
          )}
          {!readOnly && (
            <Tooltip label={t('panels.pagesAdd')} side="bottom">
              {addPage}
            </Tooltip>
          )}
        </div>
        {filterField}
        <div
          ref={scrollRef}
          data-testid="pages-list"
          onKeyDown={onListKeyDown}
          className="min-h-0 overflow-y-auto overscroll-contain px-2.5"
        >
          {list}
        </div>
      </section>
    )

  return (
    <div className="flex flex-none flex-col">
      <div
        className={cn(
          'mt-1.5 flex h-6 flex-none items-center justify-between pr-2.5 pl-3.5 max-md:mt-0 max-md:h-10',
          sectionHeading,
        )}
      >
        <span data-slot="page-section-heading" className={sectionHeading}>
          {t('panels.pagesTitle')}
        </span>
        {!readOnly && addPage}
      </div>
      {filterField}
      <div
        ref={scrollRef}
        data-testid="pages-list"
        onKeyDown={onListKeyDown}
        className="max-h-[30vh] overflow-y-auto px-2 pb-1"
      >
        {list}
      </div>
      {movable && (
        /* the canvas shortcuts listen on window: ⌫ would delete the frames
           being moved and typed letters would switch tools, so the picker's
           keys stop here; React bubbles the portalled list's keys through this
           div too, before the native event reaches window */
        <div className="px-2 pb-2" onKeyDown={(e) => e.stopPropagation()}>
          <Select value="" disabled={busy || !movableIds.length} onValueChange={(id) => void moveSelection(id)}>
            <SelectTrigger
              size="sm"
              className="w-full max-md:h-10 max-md:rounded-control"
              aria-label={t('panels.pagesMoveSelection')}
            >
              <SelectValue placeholder={t('panels.pagesMoveSelectionPlaceholder')} />
            </SelectTrigger>
            <SelectContent>
              {targets.map((page) => (
                <SelectItem key={page.id} value={page.id}>
                  {page.name}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
      )}
    </div>
  )
}

/** The keys a page of the list keeps from the canvas, besides the arrows. */
const LIST_KEYS = new Set(['Backspace', 'Delete'])

/** Keys typed in a sheet or a menu of the pages stay there: the canvas listens on window, and ⌫
 *  here must not delete a frame, while ⌘Z still brings a deleted page back. */
function keepKeys(e: KeyboardEvent) {
  if (!e.metaKey && !e.ctrlKey) e.stopPropagation()
}

/** The focus goes to the page on show as the list opens. */
function focusCurrentPage(list: HTMLElement | null) {
  list?.querySelector<HTMLElement>('[aria-current="page"]')?.focus()
}

/** The foot of a phone's Layers sheet: the page on show. It unfolds the list of
 *  pages above it, where they are added, renamed, ordered and deleted, and folds
 *  it again. In the sheet itself: a popover would sit outside it, and its focus
 *  trap takes every field in it back, so neither the filter nor a name could be
 *  typed. */
export function PagesFoot() {
  const t = useT()
  const canvas = useStore((s) => s.canvas)
  const activePageId = useStore((s) => s.activePageId)
  const [unfolded, setUnfolded] = useState(false)
  const listId = useId()
  if (!canvas) return null
  const pages = canvasPages(canvas)
  const current = pages.find((page) => page.id === activePageId) ?? pages[0]
  return (
    <>
      {unfolded && (
        <div
          id={listId}
          ref={focusCurrentPage}
          data-testid="pages-unfolded"
          className="flex-none border-t border-line-soft"
          onKeyDown={keepKeys}
        >
          <PagesPanel inSheet />
        </div>
      )}
      <button
        type="button"
        data-testid="pages-foot"
        data-state={unfolded ? 'open' : 'closed'}
        aria-expanded={unfolded}
        aria-controls={unfolded ? listId : undefined}
        className="group/foot mx-2 mt-1 mb-2 flex h-[30px] flex-none items-center gap-2 rounded-row px-2 text-left text-ink-2 outline-none hover:bg-fill hover:text-ink focus-visible:outline-2 focus-visible:outline-ink data-[state=open]:bg-fill max-md:h-10"
        onClick={() => setUnfolded(!unfolded)}
      >
        {/* on the fill of an open foot the third ink is too pale to read */}
        <span className="flex-none text-micro text-ink-3 group-hover/foot:text-ink-2 group-data-[state=open]/foot:text-ink-2">
          {t('panels.pagesTitle')}
        </span>
        <span className="ml-auto min-w-0 truncate text-body">{current?.name}</span>
        <ChevronDownIcon className="size-[13px] flex-none" />
      </button>
    </>
  )
}
