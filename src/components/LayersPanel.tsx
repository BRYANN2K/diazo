import {
  Fragment,
  memo,
  useEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type HTMLAttributes,
  type KeyboardEvent,
  type MouseEvent as ReactMouseEvent,
  type PointerEvent as ReactPointerEvent,
  type ReactNode,
} from 'react'
import { flushSync } from 'react-dom'
import type { Frame } from '../../shared/types'
import type { ComponentDef } from '../../shared/components'
import { asksWords, useAsksMe } from '../lib/sliderQuestions'
import { canEditOpenCanvas, pickedSelectors, useStore } from '../lib/store'
import { stageMiddleOnScreen } from '../lib/stageRoom'
import { currentPageCanvas, usePageCanvas } from '../lib/pages'
import { pickedByHand } from '../lib/rightView'
import { PagesFoot, PagesPanel, sectionHeading } from './PagesPanel'
import { useFrameHolders, type Holder } from '../lib/frameHolders'
import { useMyself } from '../lib/presence'
import { api } from '../lib/api'
import { renameComponent } from '../lib/components'
import {
  ancestorsOf,
  buildLayerTree,
  filterLayers,
  holdsChildren,
  type DropPlace,
  type DropTarget,
  type LayerNode,
} from '../lib/layers'
import {
  deleteSelection,
  renameFrame,
  renameLayer,
  dropLayer,
  setFrameHidden,
  setFramesLocked,
  setLayerHidden,
  setLayerLocked,
  detachLayer,
  isStackLocked,
  isLayerLocked,
  restackFrame,
  stackRoom,
  shiftFrame,
  shiftLayer,
  standaloneSelector,
  takesLayers,
  transferLayer,
} from '../lib/layerEdits'
import { cn } from '@/lib/utils'
import { LayerKindIcon } from './LayerKindIcon'
import { ComponentsPanel } from './ComponentsPanel'
import { LibraryPanel } from './library/LibraryPanel'
import { useHasLibraries } from '../lib/findLibrary'
import { FrameContextMenu } from './FrameContextMenu'
import { FrameStatusMark } from './FrameApproval'
import { ColumnTabs } from './editor/ColumnTabs'
import { ShortcutLabel } from './editor/EditorBar'
import { Panel, PanelBody, PanelClose, PanelHeader, type PanelResize, type PanelSurface } from './ui/panel'
import { TokensSection } from './TokensPanel'
import { Button } from './ui/button'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from './ui/dropdown-menu'
import { Input } from './ui/input'
import { MenuKeys } from './MainMenu'
import { RowMark } from './ui/row-mark'
import { SearchField } from './ui/search-field'
import { Tooltip } from './ui/tooltip'
import { ContextMenu, ContextMenuTrigger } from './ui/context-menu'
import { ElementContextMenu } from './ElementContextMenu'
import {
  ChevronDownIcon,
  ChevronRightIcon,
  CollapseAllIcon,
  EyeClosedIcon,
  EyeIcon,
  FrameIcon,
  LayersIcon,
  ComponentIcon,
  BracesIcon,
  LibraryIcon,
  LockIcon,
  LockOpenIcon,
  PlusIcon,
  SearchIcon,
} from './ui/icons'
import { t as translate, useT, type PlainMessageKey } from '@/lib/i18n'
import { chordHint } from '../lib/actions/chords'
import { isTypingTarget } from '../lib/keys'

/* where a top-level row's caret starts, and how much further in each level is:
   28px rows in the column (047), taller ones in a phone's sheet */
const COLUMN_TREE = { start: 7, indent: 14 }
const SHEET_TREE = { start: 10, indent: 16 }
const rowStart = (inSheet: boolean, depth: number) => {
  const { start, indent } = inSheet ? SHEET_TREE : COLUMN_TREE
  return start + depth * indent
}

/* how many of a frame's own rows come into view with it when it is selected */
const PEEK_ROWS = 6

/** The faces of a phone's sheet: the word at its head names the open one, its menu holds all. */
type View = 'layers' | 'components' | 'tokens' | 'library'
const VIEWS: readonly { value: View; label: PlainMessageKey; Icon: typeof LayersIcon }[] = [
  { value: 'layers', label: 'panels.layersTitle', Icon: LayersIcon },
  { value: 'components', label: 'panels.layersViewComponents', Icon: ComponentIcon },
  { value: 'tokens', label: 'panels.layersViewVariables', Icon: BracesIcon },
  { value: 'library', label: 'panels.layersViewLibraries', Icon: LibraryIcon },
]

function rowKey(frameId: string, selector: string) {
  return `${frameId}|${selector}`
}

/* one parse per frame html, shared between the search filter and the rows —
   keyed by id and checked against the html, so a drag (a new frame object,
   same html) never re-parses */
const treeCache = new Map<string, { html: string; tree: LayerNode[] }>()
function frameTree(frame: Frame): LayerNode[] {
  const hit = treeCache.get(frame.id)
  if (hit && hit.html === frame.html) return hit.tree
  const tree = buildLayerTree(frame.html)
  treeCache.set(frame.id, { html: frame.html, tree })
  return tree
}

/** One visible line of the tree. The list is flat so the arrow keys can walk
 *  it, and every element row knows its parent for ← — and whether something
 *  above it is hidden, since a hidden box takes its contents with it. */
type VisibleRow =
  | { kind: 'frame'; key: string; frame: Frame; open: boolean; empty: boolean }
  | {
      kind: 'node'
      key: string
      frame: Frame
      node: LayerNode
      depth: number
      open: boolean
      parentKey: string
      /** the frame or an ancestor element is hidden */
      dim: boolean
      /** the one layer of a standalone element: a shape on the canvas with
       *  no frame around it, listed at the root as Figma lists one */
      standalone?: boolean
    }
type NodeVisibleRow = Extract<VisibleRow, { kind: 'node' }>

/** A row at the top level of the tree: a frame, or a standalone element. */
function isRoot(row: VisibleRow): boolean {
  return row.kind === 'frame' || !!row.standalone
}

/** Where a dragged layer would land: next to or into a row, or at the
 *  root — out of every frame, as a standalone element on the canvas. A
 *  `root` drop on a row is the line above that top-level row: in front of
 *  it on the canvas, since the list runs front to back as Figma's does. */
type Drop = { key: string; place: DropPlace | 'root' }
/* the key of the root drop shown under the last row */
const ROOT_KEY = ''

/* a press has to travel this far before it is a drag rather than a click */
const DRAG_THRESHOLD = 4
/* the band at a row's top and bottom that means "next to", not "into" */
const EDGE_BAND = 0.3

function holds(node: LayerNode, selector: string): boolean {
  return node.children.some((c) => c.selector === selector || holds(c, selector))
}

/** Where a drop over `row` lands — a line above or below it, or into it.
 *  Only boxes that can hold children take an "into" drop (an <input> is a
 *  box with nothing in it, but nothing can go in it); an open box's lower
 *  part reads as "into" so the line under it always means "first child"
 *  rather than the ambiguous "after the subtree". A frame row is the top of
 *  its body. */
function dropOver(row: VisibleRow, fraction: number): DropPlace {
  if (row.kind === 'frame') return 'inside'
  if (row.node.kind !== 'box' || !holdsChildren(row.node.tag)) return fraction < 0.5 ? 'before' : 'after'
  if (fraction < EDGE_BAND) return 'before'
  if (!row.open && fraction > 1 - EDGE_BAND) return 'after'
  return 'inside'
}

function targetOf(row: VisibleRow, place: DropPlace): DropTarget {
  return { selector: row.kind === 'frame' ? 'body' : row.node.selector, place }
}

/** The tree's lines. `frames` is the page's paint order, back to front; the
 *  list runs the other way, so the frame in front is at the top. */
function visibleRows(frames: Frame[], query: string, expanded: Set<string>): VisibleRow[] {
  const rows: VisibleRow[] = []
  for (const frame of [...frames].reverse()) {
    const tree = query ? filterLayers(frameTree(frame), query) : null
    if (query && !frame.name.toLowerCase().includes(query) && tree?.length === 0) continue
    const walk = (list: LayerNode[], depth: number, parentKey: string, dim: boolean) => {
      for (const node of list) {
        const key = rowKey(frame.id, node.selector)
        const nodeOpen = node.children.length > 0 && (!!query || expanded.has(key))
        rows.push({ kind: 'node', key, frame, node, depth, open: nodeOpen, parentKey, dim })
        if (nodeOpen) walk(node.children, depth + 1, key, dim || node.hidden)
      }
    }
    /* a standalone element is its one layer, at the root */
    const standalone = standaloneSelector(frame)
    const shape = standalone ? (tree ?? frameTree(frame)).find((n) => n.selector === standalone) : undefined
    if (standalone && shape) {
      const key = rowKey(frame.id, shape.selector)
      const open = shape.children.length > 0 && (!!query || expanded.has(key))
      rows.push({
        kind: 'node',
        key,
        frame,
        node: shape,
        depth: 0,
        open,
        parentKey: '',
        dim: !!frame.hidden,
        standalone: true,
      })
      if (open) walk(shape.children, 1, key, !!frame.hidden || shape.hidden)
      continue
    }
    const open = !!query || expanded.has(frame.id)
    const nodes = open ? (tree ?? frameTree(frame)) : []
    rows.push({ kind: 'frame', key: frame.id, frame, open, empty: open && nodes.length === 0 })
    walk(nodes, 1, frame.id, !!frame.hidden)
  }
  return rows
}

/** `expanded` with the selected frame open, down to its design when one box
 *  holds all of it, and every row above the selected element. */
function withSelection(
  expanded: Set<string>,
  frames: Frame[],
  frameId: string | null,
  element: { frameId: string; selector: string } | null,
): Set<string> {
  const next = new Set(expanded)
  const selected = frameId && frames.find((f) => f.id === frameId)
  if (selected) {
    next.add(selected.id)
    const [only, ...more] = frameTree(selected)
    if (only && !more.length && !standaloneSelector(selected)) next.add(rowKey(selected.id, only.selector))
  }
  if (!element) return next
  next.add(element.frameId)
  const frame = frames.find((f) => f.id === element.frameId)
  for (const node of (frame && ancestorsOf(frameTree(frame), element.selector)) ?? [])
    next.add(rowKey(element.frameId, node.selector))
  return next
}

/** What the left column of a computer and the Layers sheet of a phone hold: every
 *  frame on the page, opening into the element tree of its HTML, with the pages
 *  and the assets. Selection runs both ways — a row selects the element in the
 *  frame, a click in the frame highlights its row. In the column they are in two
 *  tabs; in the sheet, behind the menu of its head, with the pages at the foot. */
export function LayersPanel({
  guest = false,
  onAddFrame,
  surface = 'floating',
  onClose,
  resize,
  style,
  tabsEnd,
  foot,
}: {
  /** somebody with a link and no account, who has no library */
  guest?: boolean
  onAddFrame: () => void
  /** the panel's place in the window, and the room of the head over it */
  style?: CSSProperties
  /* 'inline' when the panel is filling a mobile Sheet rather than floating */
  surface?: PanelSurface
  /** inline only: the sheet's close, in the collapse control's place */
  onClose?: () => void
  resize?: PanelResize
  /** the column only: what closes the row of its tabs */
  tabsEnd?: ReactNode
  /** in the column, what stands under the open tab, whichever it is */
  foot?: ReactNode
}) {
  /* a row's pointerleave never fires if the panel goes away under it */
  useEffect(() => () => useStore.getState().setHoveredLayer(null), [])
  const inSheet = surface === 'inline'
  /* the tab of the column, or the part of Assets, is the face of the sheet: a
     window that gets narrow keeps its place. The last library gone, the sheet is
     on the tree again */
  const hasLibraries = useHasLibraries(guest)
  const view = useStore((s): View => (s.leftTab === 'layers' ? 'layers' : s.assetsPart))
  const tab: View = inSheet && view === 'library' && !hasLibraries ? 'layers' : view
  const treeShown = tab === 'layers'
  /* view and comment links browse the tree; nothing in it moves or changes */
  const readOnly = useStore((s) => !canEditOpenCanvas(s))
  const pageCanvas = usePageCanvas()
  const frames = useMemo(() => pageCanvas?.frames ?? [], [pageCanvas])
  const selectedId = useStore((s) => s.selectedId)
  const selectedElement = useStore((s) => s.selectedElement)
  /* every row of a multi-element pick is highlighted; a string key keeps
     the selection identity-stable between store updates */
  const pickedKeys = useStore((s) =>
    s.selectedElement
      ? pickedSelectors(s)
          .map((selector) => rowKey(s.selectedElement!.frameId, selector))
          .join('\n')
      : '',
  )
  const pickedRows = useMemo(() => new Set(pickedKeys.split('\n')), [pickedKeys])
  const t = useT()
  const [query, setQuery] = useState('')
  const [searching, setSearching] = useState(false)
  const searchField = useRef<HTMLInputElement>(null)
  const treeRef = useRef<HTMLDivElement>(null)
  /* a panel opened on a selection opens on it: the frame, and every row above
     the picked element */
  const [expanded, setExpanded] = useState<Set<string>>(() =>
    withSelection(new Set(), frames, selectedId, selectedElement),
  )
  /* the row being dragged and where it would land; the pointer handlers are
     bound to the window for the length of the press, so they read the rows
     through a ref rather than a stale closure */
  const [drag, setDrag] = useState<VisibleRow | null>(null)
  const [drop, setDrop] = useState<Drop | null>(null)
  const rowsRef = useRef<VisibleRow[]>([])
  const didDrag = useRef(false)

  /* the selected frame opens on its own, and a selection made inside a frame
     opens every row above it — derived from the selection during render, not
     in an effect, so the tree is right on the first paint */
  const [seenFrame, setSeenFrame] = useState(selectedId)
  if (seenFrame !== selectedId) {
    setSeenFrame(selectedId)
    if (selectedId) setExpanded((prev) => withSelection(prev, frames, selectedId, null))
  }
  const [seenElement, setSeenElement] = useState(selectedElement)
  if (seenElement !== selectedElement) {
    setSeenElement(selectedElement)
    if (selectedElement) setExpanded((prev) => withSelection(prev, frames, null, selectedElement))
  }

  /* ⌥L (Collapse layers) folds every row */
  const collapseAt = useStore((s) => s.layersCollapseAt)
  const [seenCollapse, setSeenCollapse] = useState(collapseAt)
  if (seenCollapse !== collapseAt) {
    setSeenCollapse(collapseAt)
    setExpanded(new Set())
  }

  function setOpen(key: string, open: boolean) {
    setExpanded((prev) => {
      if (prev.has(key) === open) return prev
      const next = new Set(prev)
      if (open) next.add(key)
      else next.delete(key)
      return next
    })
  }

  const q = query.trim().toLowerCase()
  const rows = useMemo(() => visibleRows(frames, q, expanded), [frames, q, expanded])
  useEffect(() => {
    rowsRef.current = rows
  }, [rows])
  const currentKey = selectedElement ? rowKey(selectedElement.frameId, selectedElement.selector) : selectedId

  /* a selected frame comes into view with the first of its layers, wherever it
     sits in the list; a picked element brings its own row (Row) */
  useEffect(() => {
    if (!selectedId || useStore.getState().selectedElement) return
    revealFrame(treeRef.current, rowsRef.current, selectedId)
  }, [selectedId])

  /* the tree keeps its scroll while the other tab is open. What was picked
     meanwhile comes into view as one comes back, since nothing hidden scrolls */
  const pickedAsLeft = useRef<string | null | undefined>(undefined)
  useEffect(() => {
    if (inSheet) return
    const picked = pickedKey()
    if (!treeShown) pickedAsLeft.current = picked
    else if (picked && pickedAsLeft.current !== undefined && picked !== pickedAsLeft.current)
      reveal(treeRef.current, rowsRef.current, picked)
  }, [treeShown, inSheet])

  function openSearch() {
    setSearching(true)
    searchField.current?.focus()
  }
  /* the sheet hides its field, and a filter nobody can see would leave rows
     missing: closing clears it. In the column the field stays */
  function closeSearch() {
    setSearching(false)
    setQuery('')
  }
  function show(next: View) {
    const s = useStore.getState()
    s.setLeftTab(next === 'layers' ? 'layers' : 'assets')
    if (next === 'layers') return
    closeSearch()
    s.setAssetsPart(next)
  }

  /* "/" searches the list of layers it is typed in; the canvas's own "/" asks
     the agent, from a page of the list or a tab too. A menu or a popover of the
     list is not in it: its keys are its own */
  function onSearchKey(e: KeyboardEvent<HTMLElement>) {
    if (e.key !== '/' || e.metaKey || e.ctrlKey || e.altKey || !treeShown) return
    if (isTypingTarget(e.target) || !e.currentTarget.contains(e.target as Node)) return
    e.preventDefault()
    e.stopPropagation()
    openSearch()
  }

  /* a layer row picks its element, a frame row the frame itself */
  function activate(row: VisibleRow, toggle = false) {
    const s = useStore.getState()
    /* ⇧/⌘-click adds a layer to the frame's picked set, or drops it */
    if (toggle && row.kind === 'node' && s.selectedElement?.frameId === row.frame.id) {
      s.toggleElement({ frameId: row.frame.id, selector: row.node.selector })
      return
    }
    s.select(row.frame.id)
    /* a plain click narrows a multi-element pick to this row, as on the canvas */
    s.pickElement(row.kind === 'node' ? { frameId: row.frame.id, selector: row.node.selector } : null, true)
  }

  /* a row that is clicked or touched stays where it is: in the sheet the lines round
     the open frame come and go above it, and its layers open below. What is picked on
     the canvas scrolls the list to it (revealFrame) */
  function activateInPlace(row: VisibleRow, toggle = false) {
    const tree = treeRef.current
    const top = tree ? rowTop(tree, row.key) : undefined
    flushSync(() => activate(row, toggle))
    if (tree && top !== undefined) holdRow(tree, row.key, top)
  }

  /* the root drop just past `root`: the line above the next top-level row,
     or the list's tail */
  function rootDropAfter(root: VisibleRow): Drop {
    const roots = rowsRef.current.filter(isRoot)
    const next = roots[roots.indexOf(root) + 1]
    return { key: next?.key ?? ROOT_KEY, place: 'root' }
  }

  /* where a dragged frame, or a standalone element, would go among the
     top-level rows: above the row under the pointer, or below it (above
     the next one) from its lower half or anywhere inside an open frame.
     A spot that leaves it where it is draws no line. */
  function restackAt(dragged: VisibleRow, row: VisibleRow | undefined, fraction: number): Drop | null {
    const roots = rowsRef.current.filter(isRoot)
    const own = roots.find((r) => r.frame.id === dragged.frame.id)
    const root = row && roots.find((r) => r.frame.id === row.frame.id)
    const drop: Drop = !root
      ? { key: ROOT_KEY, place: 'root' }
      : row === root && fraction < 0.5
        ? { key: root.key, place: 'root' }
        : rootDropAfter(root)
    /* the line just above or just below its own row */
    if (own && (drop.key === own.key || drop.key === rootDropAfter(own).key)) return null
    return drop
  }

  /* the drop under the pointer: a row that is neither the element itself
     nor inside it. A row of another frame takes the element too, unless that
     frame is locked or a standalone drawing still holding its shape
     (transferLayer refuses those, so the line must not promise them); a
     standalone whose shape was dragged out stays behind empty and takes a
     layer back. A frame row only changes places with the rows around it. */
  function dropAt(dragged: VisibleRow, x: number, y: number): Drop | null {
    const under = document.elementFromPoint(x, y)
    /* the line round the open frame counts as the top edge of the row under it */
    const el = under?.closest<HTMLElement>('[data-row-key], [data-row-divider]')
    const key = el?.dataset.rowKey ?? el?.dataset.rowDivider
    const row = el ? rowsRef.current.find((r) => r.key === key) : undefined
    const inList = !!under?.closest('[data-slot="panel-body"]')
    const fraction = el?.dataset.rowKey ? (y - el.getBoundingClientRect().top) / el.getBoundingClientRect().height : 0
    if (dragged.kind === 'frame') return row || inList ? restackAt(dragged, row, fraction) : null
    /* the list's empty tail is the root: out of every frame, onto the canvas, at the back */
    if (!row || !el) {
      if (!inList) return null
      return dragged.standalone ? restackAt(dragged, undefined, 0) : { key: ROOT_KEY, place: 'root' }
    }
    if (row.key === dragged.key) return null
    const standalone = row.kind === 'node' && !!row.standalone
    if (dragged.standalone) {
      /* a standalone element changes places with the top-level rows, or
         goes into a frame from the middle of its row or one of its layers */
      if (standalone || row.frame.id === dragged.frame.id) return restackAt(dragged, row, fraction)
      if (row.kind === 'frame' && fraction < EDGE_BAND) return restackAt(dragged, row, 0)
      if (row.kind === 'frame' && !row.open && fraction > 1 - EDGE_BAND) return restackAt(dragged, row, 1)
    } else if ((row.kind === 'frame' || standalone) && fraction < EDGE_BAND)
      /* the band above a top-level row means "beside it, at the root"; the
         layer's own frame counts, since nothing else lies in front of the
         first frame in the list */
      return { key: row.key, place: 'root' }
    /* a standalone element is one shape, not a box for others */
    if (standalone) return null
    if (row.frame.id !== dragged.frame.id && !takesLayers(row.frame, frameTree(row.frame).length > 0)) return null
    if (row.kind === 'node' && row.frame.id === dragged.frame.id && holds(dragged.node, row.node.selector)) return null
    return { key: row.key, place: dropOver(row, fraction) }
  }

  /* the index in `list` (back to front) a root drop puts a frame at: just
     in front of the row it is drawn above, or behind the last listed row
     for the tail */
  function stackSlot(target: Drop, list: Frame[]): number {
    const roots = rowsRef.current.filter(isRoot)
    const index = (row: VisibleRow | undefined) => (row ? list.findIndex((f) => f.id === row.frame.id) : -1)
    if (target.key === ROOT_KEY) return Math.max(0, index(roots[roots.length - 1]))
    return index(roots.find((r) => r.key === target.key)) + 1
  }

  /* a press on a layer row turns into a drag once it travels; the row is
     dropped where the pointer lets go, and the click that follows a drag is
     swallowed so the drop does not double as a select. The target is read
     again at release (the list may have scrolled under a still pointer),
     dropLayer and transferLayer check the frames against the store (a
     collaborator may have edited one during the drag), and a cancelled
     gesture drops nothing. A drop on another frame's row carries the
     element over into that frame. */
  function onRowPointerDown(e: ReactPointerEvent<HTMLDivElement>, pressed: VisibleRow) {
    if (e.button !== 0 || !canEditOpenCanvas(useStore.getState())) return
    /* a row that did not change was not drawn again: its frame may be an older one */
    const row = rowsRef.current.find((r) => r.key === pressed.key) ?? pressed
    /* a locked frame or shape keeps its place in the stack */
    if (isRoot(row) && isStackLocked(row.frame)) return
    const start = { x: e.clientX, y: e.clientY }
    const body = e.currentTarget.closest<HTMLElement>('[data-slot="panel-body"]')
    let active = false
    const finish = () => {
      window.removeEventListener('pointermove', onMove)
      window.removeEventListener('pointerup', onUp)
      window.removeEventListener('pointercancel', onCancel)
      setDrag(null)
      setDrop(null)
    }
    const onMove = (ev: PointerEvent) => {
      if (!active) {
        if (Math.hypot(ev.clientX - start.x, ev.clientY - start.y) < DRAG_THRESHOLD) return
        active = true
        didDrag.current = true
        setDrag(row)
      }
      if (body) {
        const rect = body.getBoundingClientRect()
        if (ev.clientY < rect.top + 24) body.scrollBy(0, -8)
        else if (ev.clientY > rect.bottom - 24) body.scrollBy(0, 8)
      }
      setDrop(dropAt(row, ev.clientX, ev.clientY))
    }
    const onUp = (ev: PointerEvent) => {
      const wasActive = active
      finish()
      if (!wasActive) return
      const target = dropAt(row, ev.clientX, ev.clientY)
      const over = target && rowsRef.current.find((r) => r.key === target.key)
      if (!target) return
      if (target.place === 'root') {
        /* a frame or a standalone element changes places; an element
           comes out of its frame onto the canvas, at that place */
        const stacked = currentPageCanvas()?.frames ?? []
        if (isRoot(row)) {
          const others = stacked.filter((f) => f.id !== row.frame.id)
          restackFrame(stacked, row.frame.id, stackSlot(target, others))
        } else if (row.kind === 'node') {
          const slot = stackSlot(target, stacked)
          void stackRoom(stacked, slot).then((room) => {
            if (room) return detachLayer(row.frame, row.node.selector, room)
          })
        }
        return
      }
      if (!over || row.kind !== 'node') return
      if (over.frame.id === row.frame.id) dropLayer(row.frame, row.node.selector, targetOf(over, target.place))
      else transferLayer(row.frame, row.node.selector, over.frame, targetOf(over, target.place))
    }
    const onCancel = () => finish()
    window.addEventListener('pointermove', onMove)
    window.addEventListener('pointerup', onUp)
    window.addEventListener('pointercancel', onCancel)
  }

  /* ↑↓ walk the visible rows, ⌥↑↓ move the selected layer among its
     siblings, ←→ close and open rows, ⌫ deletes what is selected, ↵ flies to
     the frame — the panel is a tree, so it drives like one */
  function onKeyDown(e: KeyboardEvent<HTMLDivElement>) {
    if ((e.target as HTMLElement).tagName === 'INPUT') return
    const index = rows.findIndex((r) => r.key === currentKey)
    const row = index >= 0 ? rows[index] : undefined
    const walkTo = (to: VisibleRow) => {
      activate(to)
      pickedByHand()
    }
    const step = (dir: 1 | -1) => {
      const next = rows[index < 0 ? (dir === 1 ? 0 : rows.length - 1) : index + dir]
      if (next) walkTo(next)
    }
    const shift = (dir: 1 | -1) => {
      if (!row || readOnly) return
      /* a top-level row moves through the stack; the list runs front to back */
      if (isRoot(row)) shiftFrame(frames, row.frame.id, dir)
      else if (row.kind === 'node') shiftLayer(row.frame, row.node.selector, dir)
    }
    switch (e.key) {
      case 'ArrowDown':
        if (e.altKey) shift(1)
        else step(1)
        break
      case 'ArrowUp':
        if (e.altKey) shift(-1)
        else step(-1)
        break
      case 'ArrowRight':
        if (row && !row.open) setOpen(row.key, true)
        else step(1)
        break
      case 'ArrowLeft':
        if (row?.open) setOpen(row.key, false)
        else if (row?.kind === 'node') {
          const parent = rows.find((r) => r.key === row.parentKey)
          if (parent) walkTo(parent)
        }
        break
      case 'Enter':
        if (row) useStore.getState().requestFlyTo(row.frame.id)
        break
      case 'Backspace':
      case 'Delete':
        /* a held key repeats: once the element is gone the frame row would
           be next, so only the first press deletes. Everything that is picked
           goes, as on the canvas */
        if (!e.repeat && !readOnly) deleteSelection()
        break
      default:
        return
    }
    e.preventDefault()
    /* the canvas page listens for ⌫ on window and deletes the selected
       frame — keys the tree handled must not reach it */
    e.stopPropagation()
  }

  /* in the sheet, the first row of the frame after the selected one: the line
     above it closes the open frame, as the one above the frame itself opens it */
  const roots = rows.filter(isRoot)
  const at = inSheet && selectedId ? roots.findIndex((r) => r.frame.id === selectedId) : -1
  const dividers = new Set(at < 0 ? [] : [at > 0 ? roots[at]!.key : null, roots[at + 1]?.key ?? null])
  const emptyWords = inSheet ? 'panels.layersEmpty' : readOnly ? 'panels.layersEmptyReader' : 'panels.layersEmptyColumn'
  const tree = (
    <PanelBody
      ref={treeRef}
      className={cn('outline-none', inSheet ? 'px-2' : 'px-2.5 pb-2.5', drag && 'cursor-grabbing')}
      role="tree"
      aria-label={t('panels.layersTitle')}
      tabIndex={0}
      onKeyDown={onKeyDown}
      /* a row dragged into another frame is gone before its click: the next one is a new press */
      onPointerDownCapture={() => {
        didDrag.current = false
      }}
      onClickCapture={(e) => {
        if (!didDrag.current) return
        didDrag.current = false
        e.stopPropagation()
      }}
    >
      {frames.length === 0 && <div className="px-3 py-6 text-center text-label text-ink-3">{t(emptyWords)}</div>}
      {frames.length > 0 && rows.length === 0 && (
        <div className="px-3 py-6 text-center text-label text-ink-3">
          {t('panels.layersNoMatch', { query: query.trim() })}
        </div>
      )}
      {rows.map((row) => (
        <Fragment key={row.key}>
          {dividers.has(row.key) && (
            <div aria-hidden data-row-divider={row.key} className="flex h-4 items-center px-1.5">
              <span className="h-px flex-1 bg-line-soft" />
            </div>
          )}
          {row.kind === 'frame' ? (
            <FrameRow
              row={row}
              inSheet={inSheet}
              selected={row.frame.id === selectedId && !selectedElement}
              current={row.frame.id === selectedId}
              quiet={at >= 0 && row.frame.id !== selectedId}
              dragging={drag?.key === row.key}
              drop={drop?.key === row.key ? drop.place : undefined}
              onToggle={() => setOpen(row.key, !row.open)}
              onActivate={() => activateInPlace(row)}
              onPointerDown={(e) => onRowPointerDown(e, row)}
            />
          ) : (
            <LayerRow
              row={row}
              inSheet={inSheet}
              selected={pickedRows.has(row.key)}
              quiet={at >= 0 && row.frame.id !== selectedId}
              dragging={drag?.key === row.key}
              drop={drop?.key === row.key ? drop.place : undefined}
              onToggle={() => setOpen(row.key, !row.open)}
              onActivate={(toggle) => activateInPlace(row, toggle)}
              onPointerDown={(e) => onRowPointerDown(e, row)}
            />
          )}
        </Fragment>
      ))}
      {drop?.key === ROOT_KEY && (
        <div className="relative mx-1.5">
          <DropLine />
        </div>
      )}
    </PanelBody>
  )
  const searchKeys = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key !== 'Escape' && e.key !== 'ArrowDown') return
    e.preventDefault()
    e.stopPropagation()
    if (e.key === 'Escape') closeSearch()
    treeRef.current?.focus()
  }

  if (!inSheet)
    return (
      /* it does not move in: the head over it stays at its place */
      <Panel
        surface={surface}
        resize={resize}
        data-layers-panel=""
        className={cn(surface === 'docked' && 'border-r')}
        style={style}
      >
        <ColumnTabs
          guest={guest}
          end={tabsEnd}
          layers={
            <>
              <PagesPanel shown={treeShown} />
              <section className="mt-3 flex min-h-0 flex-1 flex-col" onKeyDown={onSearchKey}>
                <div className={cn('flex h-7 flex-none items-center pr-2 pl-4.5', sectionHeading)}>
                  <span className="mr-auto">{t('panels.layersTitle')}</span>
                  {!readOnly && (
                    <Tooltip label={t('panels.layersNewFrame')} side="bottom">
                      <Button
                        variant="bare"
                        size="icon-sm"
                        aria-label={t('panels.layersNewFrame')}
                        onClick={onAddFrame}
                      >
                        <FrameIcon className="size-3.5" />
                      </Button>
                    </Tooltip>
                  )}
                  <Tooltip
                    label={<ShortcutLabel label={t('panels.layersCollapseAll')} keys={COLLAPSE_KEYS} />}
                    side="bottom"
                    align="end"
                  >
                    <Button
                      variant="bare"
                      size="icon-sm"
                      aria-label={t('panels.layersCollapseAll')}
                      onClick={() => setExpanded(new Set())}
                    >
                      <CollapseAllIcon className="size-3.5" />
                    </Button>
                  </Tooltip>
                </div>
                <SearchField
                  ref={searchField}
                  className="mx-2.5 mb-1.5 flex-none"
                  aria-label={t('panels.layersSearch')}
                  placeholder={t('panels.layersSearch')}
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  onKeyDown={searchKeys}
                />
                {tree}
              </section>
            </>
          }
        />
        {foot}
      </Panel>
    )

  return (
    <Panel surface={surface} data-layers-panel="" style={style} onKeyDown={onSearchKey}>
      <SheetHead
        view={tab}
        hasLibraries={!!hasLibraries}
        onView={show}
        onAddFrame={readOnly ? undefined : onAddFrame}
        onCollapseAll={() => setExpanded(new Set())}
        searching={searching}
        onSearch={searching ? closeSearch : openSearch}
        onClose={onClose}
      />
      {tab === 'components' && <ComponentsPanel />}
      {tab === 'library' && <LibraryPanel />}
      {tab === 'tokens' && (
        <PanelBody className="flex flex-col pb-2">
          <TokensSection />
        </PanelBody>
      )}
      {tab === 'layers' && (
        <>
          {searching && (
            <div className="flex-none px-2 pb-2">
              <label className="flex h-[30px] items-center gap-2 rounded-control bg-fill px-2.5 text-ink-3 focus-within:shadow-field-focus max-md:h-10">
                <SearchIcon className="size-3.5 flex-none" />
                <Input
                  ref={searchField}
                  autoFocus
                  variant="bare"
                  inputSize="auto"
                  className="h-full placeholder:text-ink-3"
                  aria-label={t('panels.layersSearch')}
                  placeholder={t('panels.layersSearch')}
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  onKeyDown={searchKeys}
                />
              </label>
            </div>
          )}
          {tree}
          <PagesFoot />
        </>
      )}
    </Panel>
  )
}

const COLLAPSE_KEYS = chordHint({ code: 'KeyL', alt: true })

/** The key of the row of what is picked: a layer, or a frame. */
function pickedKey(): string | null {
  const { selectedElement, selectedId } = useStore.getState()
  return selectedElement ? rowKey(selectedElement.frameId, selectedElement.selector) : selectedId
}

/** Scrolls the tree, and nothing else, to a row. */
function reveal(tree: HTMLElement | null, rows: VisibleRow[], key: string) {
  if (rows.some((row) => row.kind === 'frame' && row.key === key)) return revealFrame(tree, rows, key)
  tree?.querySelector(`[data-row-key="${CSS.escape(key)}"]`)?.scrollIntoView({ block: 'nearest' })
}

/** The same for a frame, with the first of its layers. */
function revealFrame(tree: HTMLElement | null, rows: VisibleRow[], frameId: string) {
  const first = rows.findIndex((row) => row.frame.id === frameId)
  if (first < 0) return
  let last = first
  while (last - first < PEEK_ROWS && rows[last + 1]?.frame.id === frameId) last++
  for (const row of [rows[last], rows[first]])
    tree?.querySelector(`[data-row-key="${CSS.escape(row!.key)}"]`)?.scrollIntoView({ block: 'nearest' })
}

function rowTop(tree: HTMLElement, key: string): number | undefined {
  return tree.querySelector(`[data-row-key="${CSS.escape(key)}"]`)?.getBoundingClientRect().top
}

/** Scrolls the list until a row is `top` pixels from the top of the window again. Where
 *  the list has no more to scroll, room at that end makes up for it until the next touch. */
function holdRow(tree: HTMLElement, key: string, top: number) {
  tree.style.paddingTop = tree.style.paddingBottom = ''
  const moved = () => (rowTop(tree, key) ?? top) - top
  tree.scrollTop += moved()
  const short = moved()
  if (!short) return
  const side = short < 0 ? 'paddingTop' : 'paddingBottom'
  tree.style[side] = `${parseFloat(getComputedStyle(tree)[side]) + Math.abs(short)}px`
  tree.scrollTop += moved()
}

/** The head of a phone's sheet: the word that names the open view and opens the
 *  menu of the four, the search of the layers, the cross. */
function SheetHead({
  view,
  hasLibraries,
  onView,
  onAddFrame,
  onCollapseAll,
  searching,
  onSearch,
  onClose,
}: {
  view: View
  hasLibraries: boolean
  onView: (view: View) => void
  /** absent for somebody who cannot edit */
  onAddFrame?: () => void
  onCollapseAll: () => void
  searching: boolean
  onSearch: () => void
  onClose?: () => void
}) {
  const t = useT()
  const { label } = VIEWS.find(({ value }) => value === view)!
  return (
    <PanelHeader className="h-10 gap-1 border-b-0 pr-4 pl-2 font-medium max-md:h-12">
      <span className="flex min-w-0 flex-1">
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <button
              type="button"
              data-layers-view={view}
              aria-label={t('panels.layersViewMenu', { view: t(label) })}
              className="group/view -ml-1.5 flex h-[26px] min-w-0 items-center gap-1 rounded-tag px-1.5 text-body text-ink outline-none hover:bg-fill focus-visible:outline-2 focus-visible:outline-ink data-[state=open]:bg-fill max-md:h-10"
            >
              <span className="truncate">{t(label)}</span>
              <ChevronDownIcon className="size-3 flex-none text-ink-3 opacity-0 group-hover/view:opacity-100 group-focus-visible/view:opacity-100 group-data-[state=open]/view:opacity-100 max-md:opacity-100" />
            </button>
          </DropdownMenuTrigger>
          <DropdownMenuContent
            width="md"
            align="start"
            /* the canvas listens on window: a letter that finds a row is not a
               tool, and Esc closes the menu without dropping the selection */
            onKeyDown={(e) => e.stopPropagation()}
            onEscapeKeyDown={(e) => e.stopPropagation()}
          >
            <DropdownMenuRadioGroup value={view} onValueChange={(next) => onView(next as View)}>
              {VIEWS.filter(({ value }) => value !== 'library' || hasLibraries).map(({ value, label: name, Icon }) => (
                <DropdownMenuRadioItem key={value} value={value}>
                  <Icon className="size-4 text-ink-3" />
                  {t(name)}
                </DropdownMenuRadioItem>
              ))}
            </DropdownMenuRadioGroup>
            {view === 'layers' && (
              <>
                <DropdownMenuSeparator />
                {onAddFrame && (
                  <DropdownMenuItem onSelect={onAddFrame}>
                    <PlusIcon className="size-4 text-ink-3" />
                    {t('panels.layersNewFrame')}
                  </DropdownMenuItem>
                )}
                <DropdownMenuItem onSelect={onCollapseAll}>
                  <CollapseAllIcon className="size-4 text-ink-3" />
                  <span className="flex-1">{t('panels.layersCollapseAll')}</span>
                  <MenuKeys>{COLLAPSE_KEYS}</MenuKeys>
                </DropdownMenuItem>
              </>
            )}
          </DropdownMenuContent>
        </DropdownMenu>
      </span>
      {view === 'layers' && (
        <Tooltip label={t('panels.layersSearch')} side="bottom">
          <Button
            variant="bare"
            size="icon-sm"
            className="max-md:size-10"
            aria-label={t('panels.layersSearch')}
            aria-expanded={searching}
            onClick={onSearch}
          >
            <SearchIcon className="size-3.5" />
          </Button>
        </Tooltip>
      )}
      <PanelClose label={t('common.close')} onClick={onClose} />
    </PanelHeader>
  )
}

/** The editor owns its keys and pointer gestures while a name is being typed. */
function ItemNameInput({
  name,
  onCommit,
  onDone,
}: {
  name: string
  onCommit: (value: string) => void
  onDone: () => void
}) {
  const t = useT()
  const finished = useRef(false)
  function finish(input: HTMLInputElement, save: boolean) {
    if (finished.current) return
    finished.current = true
    if (save && input.value.trim() !== name) onCommit(input.value)
    onDone()
  }
  return (
    <Input
      autoFocus
      aria-label={t('panels.layersName')}
      variant="bare"
      inputSize="auto"
      className="h-5 w-full rounded-[5px] bg-fill px-1 text-ink shadow-field-focus md:text-body"
      defaultValue={name}
      onFocus={(e) => e.target.select()}
      onPointerDown={(e) => e.stopPropagation()}
      onClick={(e) => e.stopPropagation()}
      onDoubleClick={(e) => e.stopPropagation()}
      onContextMenu={(e) => e.stopPropagation()}
      onBlur={(e) => finish(e.currentTarget, true)}
      onKeyDown={(e) => {
        e.stopPropagation()
        if (e.nativeEvent.isComposing || (e.key !== 'Enter' && e.key !== 'Escape')) return
        e.preventDefault()
        const tree = e.currentTarget.closest<HTMLElement>('[role="tree"]')
        finish(e.currentTarget, e.key === 'Enter')
        tree?.focus()
      }}
    />
  )
}

/* A standalone main's row shows its frame's name; the server renames that
   frame with the component only while the two names agree, so otherwise the
   frame takes the saved name here. A component rename has no undo, so this
   companion write records none either. */
async function renameMain(def: ComponentDef, frame: Frame, standalone: boolean, value: string) {
  const saved = await renameComponent(def, value)
  const current = useStore.getState().canvas?.frames.find((f) => f.id === frame.id)
  if (!saved || !standalone || !current || current.name === saved) return
  useStore.getState().patchFrameLocal(current.id, { name: saved })
  try {
    await api.updateFrame(current.id, { name: saved })
  } catch (error) {
    const s = useStore.getState()
    if (s.canvas?.frames.find((f) => f.id === current.id)?.name === saved)
      s.patchFrameLocal(current.id, { name: current.name })
    s.pushNotice(
      error instanceof Error && error.message
        ? error.message
        : translate('panels.layersRenameFailed', { name: current.name }),
    )
  }
}

function useItemRename(name: string, allowed: boolean, onCommit: (value: string) => void) {
  const [renaming, setRenaming] = useState(false)
  return {
    label:
      renaming && allowed ? <ItemNameInput name={name} onCommit={onCommit} onDone={() => setRenaming(false)} /> : name,
    startRename: () => {
      if (allowed) setRenaming(true)
    },
  }
}

/** The menu of a row, opened or closed. A right click on it is over once it is closed. */
function menuOver(open: boolean) {
  if (!open) pickedByHand()
}

function FrameRow({
  row,
  inSheet,
  selected,
  current,
  quiet,
  dragging,
  drop,
  onToggle,
  onActivate,
  onPointerDown,
}: {
  row: Extract<VisibleRow, { kind: 'frame' }>
  inSheet: boolean
  selected: boolean
  /** the frame is selected, whether or not an element inside it is */
  current: boolean
  /** another frame is selected: in a sheet, this one steps back */
  quiet: boolean
  dragging: boolean
  drop?: Drop['place']
  onToggle: () => void
  onActivate: () => void
  onPointerDown: (e: ReactPointerEvent<HTMLDivElement>) => void
}) {
  const { frame } = row
  const readOnly = useStore((s) => !canEditOpenCanvas(s))
  const { label, startRename } = useItemRename(frame.name, !readOnly && !frame.locked, (value) =>
    renameFrame(frame.id, value),
  )
  const holders = useFrameHolders(frame.id, selected)
  const asked = useAsksMe(frame)
  /* Paste from this menu lands mid-stage rather than under the rail */
  const pasteAt = useRef({ x: 0, y: 0 })
  const t = useT()
  return (
    <>
      <ContextMenu onOpenChange={menuOver}>
        {/* every item in the frame menu is an edit */}
        <ContextMenuTrigger asChild disabled={readOnly}>
          <Row
            data-row-key={row.key}
            inSheet={inSheet}
            depth={0}
            /* an open, empty frame shows the drop as the line its first
               layer would sit on, under the caption, not as a box */
            drop={row.empty && drop === 'inside' ? undefined : drop}
            caret={<Caret open={row.open} present />}
            onCaret={onToggle}
            icon={inSheet && <FrameIcon className="size-[15px]" />}
            label={label}
            title={frame.name}
            className={cn(current && 'text-ink', quiet && 'text-ink-3', dragging && 'opacity-40')}
            selected={selected}
            hidden={!!frame.hidden}
            dimmed={!!frame.hidden}
            onToggleHidden={readOnly ? undefined : () => setFrameHidden(frame, !frame.hidden)}
            locked={!!frame.locked}
            onToggleLocked={readOnly ? undefined : () => setFramesLocked([frame], !frame.locked)}
            onClick={() => {
              onActivate()
              pickedByHand()
            }}
            onDoubleClick={startRename}
            onContextMenu={() => {
              pasteAt.current = stageMiddleOnScreen()
              if (!useStore.getState().selectedIds.includes(frame.id)) onActivate()
            }}
            onPointerDown={onPointerDown}
            asksMe={inSheet ? undefined : asksWords(t, asked)}
            /* the agent that is on it goes by its name too (047) */
            detail={holders.find((holder) => holder.who === 'agent')?.name}
            status={<FrameStatusMark frame={frame} />}
            holders={holders}
          />
        </ContextMenuTrigger>
        <FrameContextMenu frame={frame} at={pasteAt} onRename={startRename} />
      </ContextMenu>
      {/* the caption stands in for the frame's body, so a layer dragged
          onto it lands in the frame as a drop on the frame row would; the
          drop is drawn as one line between the row and the caption, at the
          indent the layer will take */}
      {row.empty && (
        <div
          data-row-key={row.key}
          className={cn('relative rounded-row py-1 text-caption text-ink-3', inSheet ? 'pl-[46px]' : 'pl-[38px]')}
        >
          {drop === 'inside' && (
            <DropLine className="absolute -top-px right-1 z-[1]" style={{ left: rowStart(inSheet, 1) }} />
          )}
          {t('panels.layersEmptyFrame')}
        </div>
      )}
    </>
  )
}

/** Where the dragged row will land: a line in ink that starts with your square. */
function DropLine({ className, style }: { className?: string; style?: CSSProperties }) {
  return (
    <span
      aria-hidden
      data-drop-line=""
      className={cn('pointer-events-none flex h-0.5 items-center bg-ink', className)}
      style={style}
    >
      <RowMark who="you" />
    </span>
  )
}

interface NodeRowProps {
  row: NodeVisibleRow
  inSheet: boolean
  selected: boolean
  /** another frame is selected: in a sheet, this one's layers step back with it */
  quiet: boolean
  dragging: boolean
  drop?: Drop['place']
  onToggle: () => void
  onActivate: (toggle: boolean) => void
  onPointerDown: (e: ReactPointerEvent<HTMLDivElement>) => void
}

/** Whether a row would be drawn the same. The tree is made anew at each piece of HTML that
 *  an agent sends, and a frame may list a thousand rows: only those that changed are drawn
 *  again. A standalone element shows its frame, so it is drawn with it. */
function sameNodeRow(a: NodeRowProps, b: NodeRowProps): boolean {
  const [from, to] = [a.row, b.row]
  return (
    a.inSheet === b.inSheet &&
    a.selected === b.selected &&
    a.quiet === b.quiet &&
    a.dragging === b.dragging &&
    a.drop === b.drop &&
    from.key === to.key &&
    from.depth === to.depth &&
    from.open === to.open &&
    from.dim === to.dim &&
    from.standalone === to.standalone &&
    (from.frame === to.frame || (!to.standalone && !!from.frame.locked === !!to.frame.locked)) &&
    sameNode(from.node, to.node)
  )
}

function sameNode(a: LayerNode, b: LayerNode): boolean {
  return (
    a.label === b.label &&
    a.detail === b.detail &&
    a.kind === b.kind &&
    a.hidden === b.hidden &&
    a.locked === b.locked &&
    a.component === b.component &&
    a.componentId === b.componentId &&
    a.children.length > 0 === b.children.length > 0
  )
}

const LayerRow = memo(function LayerRow(props: NodeRowProps) {
  return props.row.standalone ? <StandaloneRow {...props} /> : <NodeRow {...props} />
}, sameNodeRow)

/** A standalone element has no frame row: its own says who holds its frame. */
function StandaloneRow(props: NodeRowProps) {
  return <NodeRow {...props} frameHeldBy={useFrameHolders(props.row.frame.id, props.selected)} />
}

function NodeRow({
  row,
  inSheet,
  selected,
  quiet,
  dragging,
  drop,
  onToggle,
  onActivate,
  onPointerDown,
  frameHeldBy,
}: NodeRowProps & { frameHeldBy?: Holder[] }) {
  const { frame, node } = row
  /* the row is not drawn again when its frame alone changed: what edits the frame reads it now */
  const frameNow = () => useStore.getState().canvas?.frames.find((f) => f.id === frame.id) ?? frame
  const [menuUsed, setMenuUsed] = useState(false)
  const menuFrame = useStore((s) => (menuUsed ? s.canvas?.frames.find((f) => f.id === frame.id) : undefined)) ?? frame
  const readOnly = useStore((s) => !canEditOpenCanvas(s))
  const hasChildren = node.children.length > 0
  const component = useStore((s) =>
    node.componentId ? s.canvas?.components?.find((def) => def.id === node.componentId) : undefined,
  )
  const componentName = component?.name
  /* a standalone element is its frame: its name, eye, lock and menu all
     belong to the frame */
  const standalone = !!row.standalone
  /* a component's rows are named after it: the main's row renames the
     component, an instance's is not renamed on its own */
  const { label, startRename } = useItemRename(
    standalone ? frame.name : (componentName ?? node.label),
    !readOnly && !frame.locked && !node.locked && (!component || node.component === 'main'),
    (value) => {
      if (component) {
        void renameMain(component, frame, standalone, value)
        return
      }
      if (standalone) renameFrame(frame.id, value)
      else renameLayer(frame.id, node.selector, value)
    },
  )
  const pasteAt = useRef({ x: 0, y: 0 })
  const me = useMyself()
  const picked: Holder[] = selected ? [{ key: 'you', who: 'you', name: me.name, here: true }] : []
  return (
    <ContextMenu
      onOpenChange={(open) => {
        if (open) setMenuUsed(true)
        menuOver(open)
      }}
    >
      <ContextMenuTrigger asChild disabled={readOnly}>
        <Row
          data-row-key={row.key}
          inSheet={inSheet}
          depth={row.depth}
          holders={frameHeldBy ?? picked}
          drop={drop}
          caret={<Caret open={row.open} present={hasChildren} />}
          onCaret={hasChildren ? onToggle : undefined}
          icon={
            node.component ? (
              <ComponentIcon
                data-component-part={node.component}
                width={14}
                height={14}
                className={node.component === 'main' ? 'text-ink' : 'text-ink opacity-70'}
              />
            ) : (
              inSheet && <LayerKindIcon kind={node.kind} />
            )
          }
          label={label}
          detail={standalone || componentName ? undefined : node.detail}
          selected={selected}
          /* a standalone element is hidden by its frame or by its own
             attribute (⌘⇧H sets the latter): the row shows either, and its
             eye clears both or hides the frame */
          hidden={standalone ? !!frame.hidden || node.hidden : node.hidden}
          dimmed={row.dim || node.hidden}
          onToggleHidden={
            readOnly
              ? undefined
              : standalone
                ? () => {
                    if (frame.hidden || node.hidden) {
                      if (node.hidden) setLayerHidden(frame, node.selector, false)
                      if (frame.hidden) setFrameHidden(frame, false)
                    } else setFrameHidden(frame, true)
                  }
                : () => setLayerHidden(frameNow(), node.selector, !node.hidden)
          }
          /* a standalone element is locked by its frame or by its own
             attribute (⌘⇧L sets the latter): the row shows either, and its
             lock clears both or locks the frame */
          locked={standalone ? !!frame.locked || node.locked : node.locked}
          onToggleLocked={
            readOnly
              ? undefined
              : standalone
                ? () => {
                    if (frame.locked || node.locked) {
                      if (node.locked) setLayerLocked(frame, node.selector, false)
                      if (frame.locked) setFramesLocked([frame], false)
                    } else setFramesLocked([frame], true)
                  }
                : () => setLayerLocked(frameNow(), node.selector, !node.locked)
          }
          title={standalone ? frame.name : (componentName ?? node.label)}
          className={cn(quiet && 'text-ink-3', dragging && 'opacity-40')}
          onClick={(e) => {
            onActivate(e.shiftKey || e.metaKey || e.ctrlKey)
            pickedByHand()
          }}
          onDoubleClick={() => {
            if (!isLayerLocked(frameNow(), node.selector)) startRename()
          }}
          onContextMenu={() => {
            pasteAt.current = stageMiddleOnScreen()
            onActivate(false)
          }}
          onPointerDown={onPointerDown}
          /* the row under the pointer is outlined on the canvas too, as a
             hover over the frame itself would */
          onPointerEnter={() => useStore.getState().setHoveredLayer({ frameId: frame.id, selector: node.selector })}
          onPointerLeave={() => {
            const s = useStore.getState()
            if (s.hoveredLayer?.frameId === frame.id && s.hoveredLayer.selector === node.selector)
              s.setHoveredLayer(null)
          }}
        />
      </ContextMenuTrigger>
      {standalone ? (
        <FrameContextMenu frame={frame} at={pasteAt} onRename={startRename} />
      ) : (
        <ElementContextMenu frame={menuFrame} selector={node.selector} onRename={startRename} />
      )}
    </ContextMenu>
  )
}

/* Radix's context-menu trigger (asChild) hands its own handlers and data
   attributes down through these props, so everything unknown is spread onto
   the div and our handlers compose with, rather than replace, its own. */
type RowProps = Omit<HTMLAttributes<HTMLDivElement>, 'onClick'> & {
  /** the taller rows of a phone's sheet, with a glyph for what each one is */
  inSheet: boolean
  depth: number
  caret: ReactNode
  onCaret?: () => void
  /** none in the column, but for a component (047) */
  icon?: ReactNode
  label: ReactNode
  /** what an agent asks you about in it: a yellow square beside the name */
  asksMe?: string
  /** soft words at the row's right end, which give way to the lock and the eye */
  detail?: string
  selected: boolean
  /** where a dragged layer would land on this row; `root` is a line above
   *  it at the root, out of every frame */
  drop?: Drop['place']
  /** where a frame stands: a 12px shape at the row's right end, before the squares */
  status?: ReactNode
  /** who holds what the row stands for: a square each, at its very end */
  holders?: readonly Holder[]
  /** switched off by its own eye: the crossed eye stays, hover or not */
  hidden?: boolean
  /** quiet, its icon faded: this row, or something above it, is hidden */
  dimmed?: boolean
  /** the eye at the row's right end; it shows on hover, and stays while hidden */
  onToggleHidden?: () => void
  /** locked by its own lock: the solid lock stays, hover or not */
  locked?: boolean
  /** the lock next to the eye; it shows on hover, and stays while locked */
  onToggleLocked?: () => void
  onClick: (e: ReactMouseEvent<HTMLDivElement>) => void
}

function Row({
  inSheet,
  depth,
  caret,
  onCaret,
  icon,
  label,
  asksMe,
  detail,
  selected,
  drop,
  className,
  status,
  holders = [],
  hidden,
  dimmed,
  onToggleHidden,
  locked,
  onToggleLocked,
  onClick,
  ...rest
}: RowProps) {
  const ref = useRef<HTMLDivElement>(null)
  const t = useT()
  const holdersWidth = holders.length > 0 ? holderMarksWidth(holders.length) : 0
  /* a selection made in the frame may sit far down the tree — bring it into view */
  useEffect(() => {
    if (selected) ref.current?.scrollIntoView({ block: 'nearest' })
  }, [selected])
  return (
    <div
      {...rest}
      ref={ref}
      role="treeitem"
      aria-selected={selected}
      className={cn(
        'group relative flex cursor-default select-none items-center whitespace-nowrap rounded-row pr-[calc(8px+var(--marks,0px))] text-body hover:bg-fill',
        inSheet
          ? /* 2px between two rows, which still belong to the upper one: a drop
               dragged across them never lands on the list behind */
            "mb-0.5 h-[30px] gap-2 text-ink-2 after:absolute after:inset-x-0 after:top-full after:h-0.5 after:content-[''] max-md:h-10"
          : 'h-7 gap-[5px] text-ink',
        /* room under the floating lock and eye, the strip's whole width, so
           the name never runs beneath them */
        (onToggleHidden || onToggleLocked) &&
          (hidden || locked
            ? 'pr-[calc(56px+var(--marks,0px))]'
            : 'focus-within:pr-[calc(56px+var(--marks,0px))] hover:pr-[calc(56px+var(--marks,0px))]'),
        drop === 'inside' && 'shadow-[inset_0_0_0_1.5px_var(--ink)]',
        className,
        selected && 'bg-fill-2 text-ink hover:bg-fill-2',
      )}
      style={
        {
          ...rest.style,
          paddingLeft: rowStart(inSheet, depth),
          ...((status || holders.length > 0) && {
            '--marks': `${holdersWidth + (status ? STATUS_WIDTH : 0)}px`,
          }),
        } as CSSProperties
      }
      onClick={onClick}
    >
      {(drop === 'before' || drop === 'after' || drop === 'root') && (
        <DropLine
          className={cn('absolute right-1 z-[1]', drop === 'after' ? '-bottom-px' : '-top-px')}
          style={{ left: rowStart(inSheet, drop === 'root' ? 0 : depth) }}
        />
      )}
      <span
        data-icon
        className={cn('grid size-3 flex-none place-items-center opacity-70', onCaret && 'cursor-pointer')}
        onDoubleClick={(e) => e.stopPropagation()}
        onClick={(e) => {
          if (!onCaret) return
          e.stopPropagation()
          onCaret()
        }}
      >
        {caret}
      </span>
      {icon && (
        <span
          data-icon
          className={cn('grid size-[15px] flex-none place-items-center opacity-80', dimmed && 'opacity-50')}
        >
          {icon}
        </span>
      )}
      {/* a hidden layer's name goes quiet, never faint: it still has to be read */}
      <span
        className={cn(
          'min-w-0 overflow-hidden text-ellipsis',
          /* a name that is being written keeps the whole row */
          !(asksMe && typeof label === 'string') && 'flex-1',
          dimmed && (selected ? 'text-ink-2' : 'text-ink-3'),
        )}
      >
        {label}
      </span>
      {asksMe && (
        <RowMark who="you" role="img" aria-label={asksMe} title={asksMe} data-row-asks="" className="mr-auto" />
      )}
      {/* the class or id that names the element, or the agent on a frame, in soft
          words at the right */}
      {detail && (
        <span className="min-w-0 max-w-[45%] flex-none truncate text-caption text-ink-3 group-hover:hidden">
          {detail.replace(/^\./, '')}
        </span>
      )}
      {(onToggleHidden || onToggleLocked) && (
        /* the lock and eye float over the row's right end, outside the flex
           flow, so showing or hiding them never moves anything: the row keeps
           its layout and an open tooltip keeps its anchor while it closes.
           They toggle visibility rather than display, for the same reason;
           a hidden or locked row keeps its mark showing. */
        <span
          className={cn(
            /* 56px: 8 + 20 + 2 + 20 + 6, the row's reserved padding above */
            'absolute top-0 right-[var(--marks,0px)] flex h-full flex-none items-center gap-0.5 rounded-r-[8px] pr-1.5 pl-2',
            !hidden && !locked && 'invisible group-focus-within:visible group-hover:visible',
          )}
        >
          {onToggleLocked && (
            <RowToggle
              label={locked ? t('panels.layersUnlock') : t('panels.layersLock')}
              on={!!locked}
              selected={selected}
              onToggle={onToggleLocked}
              icon={locked ? <LockIcon className="size-3" /> : <LockOpenIcon className="size-3" />}
            />
          )}
          {onToggleHidden && (
            <RowToggle
              label={hidden ? t('panels.layersShow') : t('panels.layersHide')}
              on={!!hidden}
              selected={selected}
              onToggle={onToggleHidden}
              icon={hidden ? <EyeClosedIcon className="size-3.5" /> : <EyeIcon className="size-3.5" />}
            />
          )}
        </span>
      )}
      {status && (
        <span
          data-row-status=""
          className="absolute top-0 flex h-full items-center"
          style={{ right: ROW_END + holdersWidth }}
        >
          {status}
        </span>
      )}
      {holders.length > 0 && <HolderMarks holders={holders} />}
    </div>
  )
}

/* the shape of a status and the 6px before it */
const STATUS_WIDTH = 12 + 6
const ROW_END = 8

/* the squares of a row are 10px and stand 4px apart, and 6px from what comes before them */
const holderMarksWidth = (count: number) => count * 10 + (count - 1) * 4 + 6

/** Who holds the row, at its very end: a square each, with their name under
 *  the pointer. The eye and the lock show beside them, never over them. */
function HolderMarks({ holders }: { holders: readonly Holder[] }) {
  const t = useT()
  return (
    <span data-row-holders="" className="absolute top-0 right-2 flex h-full items-center gap-1">
      {holders.map(({ key, who, name }) => {
        const words = who === 'agent' ? `${name} · ${t('panels.layersDesigning')}` : name
        return <RowMark key={key} who={who} role="img" aria-label={words} title={words} />
      })}
    </span>
  )
}

/** A row-end control (the eye, the lock): faint on hover, solid while on.
 *  It is its own control: no select, no drag, no fly-to — and ↵/space on it
 *  must press the button, not reach the tree, whose ↵ handler would cancel
 *  the press and fly to the frame. */
function RowToggle({
  label,
  on,
  selected,
  icon,
  onToggle,
}: {
  label: string
  on: boolean
  selected: boolean
  icon: ReactNode
  onToggle: () => void
}) {
  /* no tooltip: the icon says it, and a bubble on every row-end hover is noise */
  return (
    <button
      type="button"
      aria-label={label}
      aria-pressed={on}
      className={cn(
        'grid size-5 flex-none place-items-center rounded-[5px] text-ink-faint opacity-0 hover:bg-ink/10 hover:text-ink focus-visible:opacity-100 group-focus-within:opacity-100 group-hover:opacity-100',
        on && 'opacity-100',
        selected && 'text-ink-soft',
      )}
      onPointerDown={(e) => e.stopPropagation()}
      onDoubleClick={(e) => e.stopPropagation()}
      onKeyDown={(e) => {
        if (e.key === 'Enter' || e.key === ' ') e.stopPropagation()
      }}
      onClick={(e) => {
        e.stopPropagation()
        onToggle()
      }}
    >
      {icon}
    </button>
  )
}

function Caret({ open, present }: { open: boolean; present: boolean }) {
  if (!present) return null
  return open ? <ChevronDownIcon className="size-3" /> : <ChevronRightIcon className="size-3" />
}
