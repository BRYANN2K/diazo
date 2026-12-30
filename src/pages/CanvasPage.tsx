import { CAPTURE_PREFIX, pasteWebCapture } from '../lib/webCapture'
import { DialogFamilyProvider, DialogFamilyTabs } from '../components/DialogFamily'
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { canEditOpenCanvas, roleOf, useStore, type AskView } from '../lib/store'
import { useGuideDrag } from '../lib/guideDrag'
import { toolTakesEscape } from '../lib/escapeTurn'
import { MOD_KEY, isControlTarget, isTypingTarget } from '../lib/keys'
import { enterSelection, exitSelection, selectSibling } from '../lib/selectionKeys'
import { dispatchActionKey, setActionHost, type ActionHost } from '../lib/actions/registry'
import { presentStartFrame } from '../lib/present'
import { canHideUi, hideUiHinted } from '../lib/hideUi'
import { connect, disconnect, sendWs } from '../lib/ws'
import {
  api,
  ApiError,
  type DiscoveredSite,
  type GithubConnectionInfo,
  type InstallationRepo,
  type RepoManifest,
  type RepoScreen,
  type SyncKeyInfo,
  errorMessage,
} from '../lib/api'
import { navigate } from '../App'
import { DiazoMark } from '../components/Logo'
import { EditorTopBar } from '../components/editor/EditorTopBar'
import { PhoneFoot, useFootTaken } from '../components/editor/PhoneFoot'
import { RightColumn } from '../components/editor/RightColumn'
import { firstRightTab, FIRST_RIGHT_TAB, forgetPrompted } from '../lib/rightTab'
import { rightShown, viewOfPicked } from '../lib/rightView'
import { RightHead } from '../components/editor/RightHead'
import { EditorBar } from '../components/editor/EditorBar'
import { RunCardStack } from '../components/editor/RunCardStack'
import { ensureTab, openExternal } from '../lib/desktop'
import { HELP_URL } from '../lib/siteLinks'
import { Stage } from '../components/Stage'
import { COMPONENT_DRAG_TYPE, dropComponent } from '../lib/components'
import { Inspector } from '../components/Inspector'
import { AskDictation, useAskDictation } from '../components/ask/AskDictation'
import { AskPanel } from '../components/ask/AskPanel'
import { ConnectModal } from '../components/ConnectModal'
import { LimitWall, isResidentLimit } from '../components/TeamAllowance'
import { ColumnMenu } from '../components/editor/ColumnMenu'
import { LeftColumn } from '../components/editor/LeftColumn'
import { LayersPanel } from '../components/LayersPanel'
import { GettingStartedSheet } from '../components/GettingStarted'
import { AccessBanner } from '../components/AccessBanner'
import { AccessNote, AccessNoteSaid, useLimitedTo } from '../components/editor/AccessNote'
import { CommentLine, GuideLine, IdeasLine, PinLine } from '../components/editor/ToolLine'
import { AskSliderLine, TuneLine, TuneLineSaid } from '../components/editor/TuneLine'
import { SliderAskSaid } from '../components/tune/TuneAsks'
import { ShareModal } from '../components/ShareModal'
import { ExportModal } from '../components/ExportModal'
import { AppIcon } from '../components/ui/brand-mark'
import { pageFrames } from '../../shared/pages'
import type { Frame } from '../../shared/types'
import type { DriftComparison } from '../../shared/drift'
import { DriftModal } from '../components/DriftModal'
import { ImportStepFooter, ImportStepHeader, SourcePicker } from '../components/ImportSources'
import { importSources } from '../components/importSourceList'
import { LiveFrameSection } from '../components/LiveFrameSection'
import { BuiltHookSection } from '../components/BuiltHookSection'
import { PresentMode } from '../components/PresentMode'
import { CommandPalette } from '../components/CommandPalette'
import { ShortcutsSheet } from '../components/ShortcutsSheet'
import { ConvertToLibraryModal } from '../components/library/ConvertToLibraryModal'
import { FindBar } from '../components/FindBar'
import { AskBeside } from '../components/ask/AskBeside'
import { AskHint, AskHintSaid, useAskHint } from '../components/ask/AskHint'
import { InsertedBlockBox } from '../components/InsertedBlockBox'
import { pickInsertedBlock } from '../lib/insertedBox'
import { LinkDialog } from '../components/LinkDialog'
import { PutBackAsk } from '../components/PutBackAsk'
import { FrameHistoryModal } from '../components/FrameHistoryModal'
import { getIdentity, setName } from '../lib/identity'
import {
  dropFiles,
  hasFrameClip,
  hasIncoming,
  pasteFrameCentered,
  pasteFilesCentered,
  splitIncoming,
  svgMarkupOf,
} from '../lib/frameClipboard'
import { clearHistory } from '../lib/history'
import { keepLayerEscapes } from '../lib/layerEscape'
import { openAskThread } from '../lib/askField'
import { closeBeside, toggleBeside, useAskBeside } from '../lib/askBeside'
import { besideWidth } from '../lib/besidePlace'
import {
  foldRight,
  closeRight,
  openAskField,
  openAskView,
  toggleAsk,
  toggleComments,
  useAskInView,
} from '../lib/askOpen'
import { forgetKept } from '../hooks/use-kept'
import { openRun } from '../lib/runsView'
import { deleteSelection, nudgeSelection } from '../lib/layerEdits'
import { copySelection, cutSelection, hasElementClip, pasteLayer } from '../lib/elementClipboard'
import { isCanvasClipboard } from '../lib/canvasClipboard'
import { authClient } from '../lib/auth'
import { avatarUrl } from '../../shared/avatar'
import { openSupportChat, posthog } from '../lib/posthog'
import { useBarWidth } from '../hooks/use-bar-width'
import { useNoticeLift } from '../hooks/use-notice-lift'
import { useIsMobile } from '../hooks/use-mobile'
import { useSlidersToPull } from '../hooks/use-sliders-to-pull'
import { cn } from '@/lib/utils'
import { Button } from '../components/ui/button'
import { Panel } from '../components/ui/panel'
import { Sheet, SheetContent, SheetTitle } from '../components/ui/sheet'
import { PageStateScreen } from '../components/ui/page'
import { BrainIcon, CopyIcon, GithubIcon, XIcon } from '../components/ui/icons'
import { SelectionBar, SelectionBarAction } from '../components/ui/selection-bar'
import { KeepsDialogs } from '../components/ui/keeps-dialogs'
import { Input } from '../components/ui/input'
import { Field } from '../components/ui/field'
import { MOTION_TIMELINE_H, MotionTimeline } from '../components/motion/MotionTimeline'
import { FailureLine } from '../components/FailureLine'
import { Checkbox, CheckboxCard } from '../components/ui/checkbox'
import { NoticeWord } from '../components/StoreNotice'
import { UndoWord } from '../components/UndoWord'
import { useAskNotice } from '../hooks/use-ask-notice'
import { useSolvedPinsWatch } from '../hooks/use-solved-pins'
import { isSaidByNotice } from '../lib/askNotice'
import { LeaveUnsaved } from '../components/LeaveUnsaved'
import { ControlScale } from '../components/ui/control-scale'
import { Toast, ToastAction, ToastSpinner, ToastStack } from '../components/ui/toast'
import { Note } from '../components/ui/note'
import { Pressable } from '../components/ui/pressable'
import { Textarea } from '../components/ui/textarea'
import { Modal, ModalActions, ModalLede, ModalTitle } from '../components/ui/modal'
import { createCenteredFrame } from '../lib/framePlacement'
import { NO_CANVAS, onViewCommand, syncViewMenu } from '../lib/viewMenu'
import { readColumnWidth, saveColumnWidth } from '../lib/panelWidths'
import { useOpenShell } from '../lib/stageRoom'
import { ABOVE_BAR, BAR_BOTTOM, EDGE, HEAD_H, editorShell } from '../lib/editorShell'
import { barLine } from '../lib/barLine'
import { useIsComparing } from '../lib/ideaCard'
import { usePinDrag } from '../lib/pinDrag'
import { useSliderHand } from '../lib/sliderHand'
import { SLIDER_AGENT, placeKey } from '../lib/askForSlider'
import { inField, useSliderAsks, watchSliderAsks } from '../lib/sliderAsks'
import { watchGettingStarted } from '../lib/gettingStarted'
import { toggleLayers, useLayersOpen } from '../lib/layersOpen'
import { loadCanvasFonts } from '../lib/customFonts'
import { t as translate, useT } from '../lib/i18n'
import { NO_INSETS } from '../lib/viewFit'
import { usePanelLayout } from '../lib/panelLayout'

const ARROW_NUDGE: Record<string, [number, number]> = {
  ArrowLeft: [-1, 0],
  ArrowRight: [1, 0],
  ArrowUp: [0, -1],
  ArrowDown: [0, 1],
}
/* the Motion timeline sits this far above the canvas area's bottom edge */
const TIMELINE_GAP = 12
/* a phone's top line, its islands and their air */
const PHONE_TOP = 56
/* what the suggestion of Memory leaves at the right at 900px, with a frame picked */
const PHONE_SETTINGS = 312

const STARTER_HTML = `<!doctype html>
<html>
<head>
<style>
  * { margin: 0; box-sizing: border-box; }
  body {
    font-family: system-ui, sans-serif;
    height: 100vh;
    display: grid;
    place-items: center;
    background: #fafafa;
    color: #999;
  }
</style>
</head>
<body>
  <p>Design me — edit the HTML, or ask an agent.</p>
</body>
</html>`

/* A panel in a phone's sheet: one height whatever it holds, the canvas still showing over it. */
const PHONE_SHEET = 'h-[min(78svh,680px)] max-h-[calc(100svh-56px)] gap-0 p-0'

/* Small captions the import flow repeats under its fields. */
const importNoteCls = 'mt-2.5 text-meta text-ink-faint'

interface CanvasPageProps {
  canvasId: string
  /** a signed-out visitor on a link-shared canvas: view only, no account
   *  chrome, and a banner asking them to sign up (AccessBanner) */
  guest?: boolean
  onSignUp?: () => void
  onSignIn?: () => void
}

/** The editor, where a button and a field are 28px; a dialog opened over it has
 *  the sizes of a page. */
export function CanvasPage(props: CanvasPageProps) {
  return (
    <ControlScale scale="editor">
      <AskDictation canvasId={props.canvasId} guest={!!props.guest}>
        <CanvasEditor {...props} />
      </AskDictation>
    </ControlScale>
  )
}

function CanvasEditor({ canvasId, guest = false, onSignUp, onSignIn }: CanvasPageProps) {
  const t = useT()
  const canvas = useStore((s) => s.canvas)
  const connected = useStore((s) => s.connected)
  const presences = useStore((s) => s.presences)
  const selectedId = useStore((s) => s.selectedId)
  const select = useStore((s) => s.select)
  /* a view or comment share link: the canvas opens read-only — no imports,
     no property panels, no edit shortcuts. The server refuses those writes
     regardless; this keeps the UI from offering them. */
  const role = useStore(roleOf)
  /* a guest is read-only from the first paint; anyone else until their role
     arrives with the canvas (roleOf reads a missing canvas as edit) */
  const readOnly = useStore((s) => guest || !canEditOpenCanvas(s))
  const editorReady = useStore((s) => !guest && s.canvas?.id === canvasId && canEditOpenCanvas(s))
  useEffect(() => (editorReady ? watchGettingStarted() : undefined), [editorReady])
  useEffect(() => (readOnly ? undefined : watchSliderAsks(canvasId)), [readOnly, canvasId])
  const isMobile = useIsMobile()
  const [columnWidth, setColumnWidth] = useState(readColumnWidth)
  const [viewportWidth, setViewportWidth] = useState(() => window.innerWidth)
  useEffect(() => {
    const updateWidth = () => setViewportWidth(window.innerWidth)
    window.addEventListener('resize', updateWidth)
    return () => window.removeEventListener('resize', updateWidth)
  }, [])
  /* the conversation with the agent: in the column at the right, or in a phone's
     sheet (lib/askOpen.ts). A guest has none: it is not sent to them */
  const askShown = useAskInView() && !guest
  /* ?connect=1 (the "connect your agent" email) lands on the Connect AI
     modal; the flag comes off the URL once the page is up so a reload or a
     copied link does not reopen it */
  const [showConnect, setShowConnect] = useState(() => new URLSearchParams(location.search).get('connect') === '1')
  useEffect(() => {
    const url = new URL(location.href)
    if (url.searchParams.get('connect') !== '1') return
    url.searchParams.delete('connect')
    history.replaceState(history.state, '', `${url.pathname}${url.search}${url.hash}`)
  }, [])
  /* ?frame=<id>&drift=<comparison> (the Built page's "Open compare" link)
     opens that frame's drift compare on the recorded comparison, once the
     frame is on the canvas; the flag then comes off the URL */
  const [driftLink] = useState(() => {
    const params = new URLSearchParams(location.search)
    const id = params.get('drift')
    const frameId = params.get('frame')
    return id && frameId ? { id, frameId } : null
  })
  const [linkedDrift, setLinkedDrift] = useState<{ frame: Frame; comparison: DriftComparison } | null>(null)
  const driftLinkReady = useStore((s) => !!driftLink && !!s.canvas?.frames.some((f) => f.id === driftLink.frameId))
  useEffect(() => {
    if (!driftLink || !driftLinkReady) return
    const url = new URL(location.href)
    url.searchParams.delete('drift')
    history.replaceState(history.state, '', `${url.pathname}${url.search}${url.hash}`)
    let live = true
    api
      .listDrift(driftLink.frameId)
      .then((list) => {
        const comparison = list.find((c) => c.id === driftLink.id)
        const frame = useStore.getState().canvas?.frames.find((f) => f.id === driftLink.frameId)
        if (live && comparison && frame) setLinkedDrift({ frame, comparison })
      })
      .catch(console.error)
    return () => {
      live = false
    }
  }, [driftLink, driftLinkReady])
  /* ?inserted=<element id>&ref=<item> (the gallery's "Use"): once the block
     is on the canvas it is picked and its box opens; the flags then go */
  const [insertedLink] = useState(() => {
    const params = new URLSearchParams(location.search)
    const elementId = params.get('inserted')
    const frameId = params.get('frame')
    return elementId && frameId ? { elementId, frameId, ref: params.get('ref') ?? elementId } : null
  })
  const insertedReady = useStore(
    (s) =>
      !!insertedLink &&
      !!s.canvas?.frames.some(
        (f) => f.id === insertedLink.frameId && f.html.includes(`data-doop-id="${insertedLink.elementId}"`),
      ),
  )
  useEffect(() => {
    if (!insertedLink || !insertedReady) return
    const url = new URL(location.href)
    url.searchParams.delete('inserted')
    url.searchParams.delete('ref')
    history.replaceState(history.state, '', `${url.pathname}${url.search}${url.hash}`)
    pickInsertedBlock(insertedLink)
  }, [insertedLink, insertedReady])
  const [showShare, setShowShare] = useState(false)
  /* the frame the player was launched on, while presenting */
  const [presenting, setPresenting] = useState<string | null>(null)
  /* the player covers the field */
  const { stop: stopDictation } = useAskDictation()
  useEffect(() => {
    if (presenting && !isMobile) stopDictation()
  }, [presenting, isMobile, stopDictation])
  /* ⌘. acts only over the canvas view, outside PresentMode */
  const hideUiActive = canHideUi({ view: 'canvas', presenting: !!presenting })
  const activePageId = useStore((s) => s.activePageId)
  const [motionOpen, setMotionOpen] = useState(false)
  const activePageName = useStore((s) => s.canvas?.pages?.find((page) => page.id === s.activePageId)?.name ?? '')
  /* Play starts on the selected frame, or on the page's flow start */
  const playFrom = useMemo(
    () => presentStartFrame(canvas, selectedId, activePageId),
    [selectedId, canvas, activePageId],
  )
  /* returning from a GitHub App install: the setup redirect appends a signed
     pass — pull it off the URL and open the import modal on the repo picker */
  const [ghInstallPass, setGhInstallPass] = useState<string | null>(() => {
    const pass = new URLSearchParams(location.search).get('ghInstall')
    if (pass) history.replaceState(null, '', location.pathname)
    return pass
  })
  /* a failed install round-trip also lands here, with the reason to show */
  const [ghInstallError] = useState<string | null>(() => {
    const err = new URLSearchParams(location.search).get('ghError')
    if (err) history.replaceState(null, '', location.pathname)
    return err
  })
  /* ?import=<source> (Home's Import picker, on the canvas it just made) opens
     the import modal on that source's screen (`1` for the picker itself); the
     flag comes off the URL once the page is up, the same way ?connect=1 does —
     stripping it in the initializer loses it to the remount that follows the
     canvas load */
  const [importRequested] = useState(() => new URLSearchParams(location.search).get('import'))
  useEffect(() => {
    const url = new URL(location.href)
    if (!url.searchParams.has('import')) return
    url.searchParams.delete('import')
    history.replaceState(history.state, '', `${url.pathname}${url.search}${url.hash}`)
  }, [])
  const [convertingLibrary, setConvertingLibrary] = useState(false)
  const [showImport, setShowImport] = useState(!!ghInstallPass || !!ghInstallError || !!importRequested)
  const [exporting, setExporting] = useState<{ frames: Frame[]; selected: string[] } | null>(null)
  const [renaming, setRenaming] = useState(false)
  const [toast, setToast] = useState<string | null>(null)
  /* the action registry's surfaces: ⌘K, the shortcuts sheet, the find bar,
     the link dialog and a frame's version history */
  const [paletteOpen, setPaletteOpen] = useState(false)
  const [shortcutsOpen, setShortcutsOpen] = useState(false)
  const [find, setFind] = useState<'find' | 'replace' | null>(null)
  const [findStep, setFindStep] = useState<{ dir: 1 | -1; at: number } | null>(null)
  const [linkOpen, setLinkOpen] = useState(false)
  const [historyFrame, setHistoryFrame] = useState<Frame | null>(null)
  const placeImageRef = useRef<HTMLInputElement>(null)
  const storeNotice = useStore((s) => s.notice)
  const updateReady = useStore((s) => s.updateReady)
  const limitWall = useStore((s) => s.limitWall)
  const canvasNotFound = useStore((s) => s.canvasNotFound)
  const canvasForbidden = useStore((s) => s.canvasForbidden)

  /* keep the desktop shell's tab label in step with the live canvas name.
     The store's canvas briefly lags a navigation (the previous page's data
     until this one's ws init lands), so only sync when it's really ours —
     otherwise closing a tab re-adds it from its own stale state. */
  useEffect(() => {
    if (canvas?.id === canvasId) ensureTab(canvas.id, canvas.name)
  }, [canvas, canvasId])

  useEffect(() => {
    connect(canvasId, guest)
    useStore.getState().setRightTab(firstRightTab(canvasId))
    return () => {
      /* in development React takes the page down and puts it back where it is: one has not left */
      if (location.pathname !== `/c/${canvasId}`) forgetPrompted(canvasId)
      disconnect()
      useStore.getState().setCanvas(null)
      useStore.getState().setPresences([])
      useStore.getState().setCanvasNotFound(false)
      useStore.getState().setCanvasForbidden(false)
      select(null)
      useStore.getState().setTool('select')
      /* the next canvas opens on its settings, not on this one's conversation or Memory */
      useStore.getState().setAskView('ask')
      useStore.getState().setRightTab(FIRST_RIGHT_TAB)
      useStore.getState().setAskSheetOpen(false)
      useStore.getState().setRightList(null)
      useStore.getState().setReaderShows('comments')
      forgetKept()
      clearHistory()
    }
  }, [canvasId, guest, select])

  /* the font library, again when the canvas moves between workspaces (its
     library is the workspace's) and on return to the tab, so a font
     uploaded in Settings in another tab shows up without a reload */
  const loadedCanvasId = canvas?.id === canvasId ? canvasId : null
  const fontScope = canvas?.workspaceId ?? null
  useEffect(() => {
    /* a guest's frames carry their faces already; the library is for the Design panel */
    if (!loadedCanvasId || guest) return
    loadCanvasFonts(loadedCanvasId)
    const refresh = () => {
      if (document.visibilityState === 'visible') loadCanvasFonts(loadedCanvasId)
    }
    document.addEventListener('visibilitychange', refresh)
    return () => document.removeEventListener('visibilitychange', refresh)
  }, [loadedCanvasId, fontScope, guest])

  useEffect(keepLayerEscapes, [])

  /* broadcast which frame I'm focused on */
  useEffect(() => {
    sendWs({ type: 'editing', frameId: selectedId })
  }, [selectedId])

  /* the canvas's keyboard: every chord in the action registry (the ⌘K
     palette's commands), then the keys with rules of their own — ⌫, the
     selection walk on ↩ and Tab, the arrow nudge and Esc */
  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      const typing = isTypingTarget(e.target)
      if (dispatchActionKey(e, typing)) return
      if (typing) return
      /* a picked element (from the canvas or the layers tree) is what ⌫
         removes — the frame it lives in only goes when nothing inside it is
         selected. Auto-repeat is ignored: a held key must not take the
         element and then, on the next repeat, the frame under it. The key is
         always claimed, deleted something or not: an unhandled Backspace is
         "back" to some engines (WebKitGTK, the Linux desktop app), and a
         canvas must never leave the page for it. */
      const canEdit = canEditOpenCanvas(useStore.getState())
      if (e.key === 'Delete' || e.key === 'Backspace') {
        e.preventDefault()
        if (canEdit && !e.repeat) deleteSelection()
      }
      /* the same for a held ⌘X: cancelling its repeats stops their cut events */
      if (e.repeat && (e.metaKey || e.ctrlKey) && !e.altKey && !e.shiftKey && e.key.toLowerCase() === 'x') {
        e.preventDefault()
        return
      }
      /* Figma's walk of the selection: ↩ into it, ⇧↩ out to the parent, Tab
         and ⇧Tab along the siblings. Only the bare keys, and only when no
         control (a button, a menu, the Layers tree) has the keyboard — there
         ↩ presses and Tab moves focus, as they must. An unhandled key is left
         alone, so Tab still walks the chrome when nothing is selected. */
      const bare = !e.metaKey && !e.ctrlKey && !e.altKey
      if (bare && !presenting && (e.key === 'Enter' || e.key === 'Tab') && !isControlTarget(e.target)) {
        const moved =
          e.key === 'Enter' ? (e.shiftKey ? exitSelection() : enterSelection()) : selectSibling(e.shiftKey ? -1 : 1)
        if (moved) {
          e.preventDefault()
          return
        }
      }
      const nudge = ARROW_NUDGE[e.key]
      if (canEdit && nudge && !e.defaultPrevented && !e.metaKey && !e.ctrlKey && !e.altKey) {
        const step = e.shiftKey ? 10 : 1
        if (nudgeSelection(nudge[0] * step, nudge[1] * step)) e.preventDefault()
        return
      }
      /* the menu of the line that asks has taken it; a tooltip that it closed has not */
      if (e.key === 'Escape' && !(e.defaultPrevented && useAskBeside.getState().line)) {
        /* one thing at a time: the tool, then what is picked */
        if (!toolTakesEscape(e)) select(null)
        useStore.getState().setFollowing(null)
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [canvasId, presenting]) // eslint-disable-line react-hooks/exhaustive-deps

  /* Native copy/cut/paste events let us write the selection's token and read
     clipboard images without asking for clipboard-read permission. */
  useEffect(() => {
    /* the event's clipboard when the canvas owns it, not a field or a text selection */
    const canvasClipboard = (e: ClipboardEvent) =>
      isTypingTarget(e.target) || window.getSelection()?.toString() ? null : e.clipboardData
    function onCopy(e: ClipboardEvent) {
      const data = canvasClipboard(e)
      if (data && copySelection(data)) e.preventDefault()
    }
    function onCut(e: ClipboardEvent) {
      const data = canvasClipboard(e)
      if (data && cutSelection(data)) e.preventDefault()
    }
    function onPaste(e: ClipboardEvent) {
      if (isTypingTarget(e.target)) return
      /* every paste lands a frame or a layer */
      if (!canEditOpenCanvas(useStore.getState())) return
      const captureText = e.clipboardData?.getData('text/plain') ?? ''
      if (captureText.startsWith(CAPTURE_PREFIX)) {
        e.preventDefault()
        void pasteWebCapture(canvasId, captureText).catch((error: Error) => {
          setToast(error.message)
          window.setTimeout(() => setToast(null), 4000)
        })
        return
      }
      /* bitmaps land as pictures, SVGs as editable shapes and PDFs as pages, in one row */
      const incoming = splitIncoming([...(e.clipboardData?.files ?? [])], svgMarkupOf(e.clipboardData))
      if (hasIncoming(incoming)) {
        e.preventDefault()
        pasteFilesCentered(canvasId, incoming).catch((err: Error) => {
          setToast(translate('canvas.pasteImageFailed', { error: err.message }))
          window.setTimeout(() => setToast(null), 4000)
        })
      } else if (isCanvasClipboard(e.clipboardData) && hasElementClip()) {
        e.preventDefault()
        const state = useStore.getState()
        const picked = state.selectedElement
        const frame = state.canvas?.frames.find((f) => f.id === (picked?.frameId ?? state.selectedId))
        if (frame) pasteLayer(frame, picked?.selector ?? null)
      } else if (isCanvasClipboard(e.clipboardData) && hasFrameClip()) {
        e.preventDefault()
        pasteFrameCentered(canvasId)
      }
    }
    window.addEventListener('copy', onCopy)
    window.addEventListener('cut', onCut)
    window.addEventListener('paste', onPaste)
    return () => {
      window.removeEventListener('copy', onCopy)
      window.removeEventListener('cut', onCut)
      window.removeEventListener('paste', onPaste)
    }
  }, [canvasId])

  /* Image, SVG and PDF files dragged in from the desktop land as frames
     centered on the drop point. Every file drag is claimed, so a drop the
     canvas cannot take (a viewer, a spreadsheet) is refused instead of the browser opening the file in
     place of the canvas; a drop the composer already took is left to it.
     While a file is over the page every frame keeps its shield up, or a
     frame being edited would swallow the drop in its iframe. Enter and leave
     fire for every element crossed, so a count tells when the drag is gone. */
  useEffect(() => {
    /* files from outside, or a component card from the Components panel; both
       need the frames' shields up so the drop reaches the window */
    const carriesComponent = (e: DragEvent) => e.dataTransfer?.types.includes(COMPONENT_DRAG_TYPE) ?? false
    const carriesFiles = (e: DragEvent) => (e.dataTransfer?.types.includes('Files') ?? false) || carriesComponent(e)
    let depth = 0
    const setDragging = useStore.getState().setFileDragging
    function onDragEnter(e: DragEvent) {
      if (!carriesFiles(e)) return
      depth += 1
      setDragging(true)
    }
    function onDragLeave(e: DragEvent) {
      if (!carriesFiles(e)) return
      depth = Math.max(0, depth - 1)
      if (!depth) setDragging(false)
    }
    function endDrag() {
      depth = 0
      setDragging(false)
    }
    function onDragOver(e: DragEvent) {
      if (!carriesFiles(e) || e.defaultPrevented) return
      e.preventDefault()
      if (e.dataTransfer) e.dataTransfer.dropEffect = canEditOpenCanvas(useStore.getState()) ? 'copy' : 'none'
    }
    function onDrop(e: DragEvent) {
      endDrag()
      if (!carriesFiles(e) || e.defaultPrevented) return
      e.preventDefault()
      if (!canEditOpenCanvas(useStore.getState())) return
      const componentId = e.dataTransfer?.getData(COMPONENT_DRAG_TYPE)
      if (componentId) {
        void dropComponent(componentId, { x: e.clientX, y: e.clientY })
        return
      }
      const incoming = splitIncoming([...(e.dataTransfer?.files ?? [])])
      if (!hasIncoming(incoming)) return
      dropFiles(canvasId, incoming, { x: e.clientX, y: e.clientY }).catch((err: Error) => {
        setToast(translate('canvas.dropImageFailed', { error: err.message }))
        window.setTimeout(() => setToast(null), 4000)
      })
    }
    window.addEventListener('dragenter', onDragEnter)
    window.addEventListener('dragleave', onDragLeave)
    window.addEventListener('dragover', onDragOver)
    window.addEventListener('drop', onDrop)
    window.addEventListener('dragend', endDrag)
    return () => {
      window.removeEventListener('dragenter', onDragEnter)
      window.removeEventListener('dragleave', onDragLeave)
      window.removeEventListener('dragover', onDragOver)
      window.removeEventListener('drop', onDrop)
      window.removeEventListener('dragend', endDrag)
      endDrag()
    }
  }, [canvasId])

  function showToast(msg: string) {
    setToast(msg)
    window.setTimeout(() => setToast(null), 2000)
  }

  /* ⌘. and View > Show/Hide UI: the first hide in a browser says how to undo it */
  function toggleHideUi() {
    useStore.getState().toggleUiHidden()
    if (useStore.getState().uiHidden && !hideUiHinted()) showToast(translate('canvas.uiHidden', { key: MOD_KEY }))
  }

  /* Export lists the page's frames, with the canvas selection pre-checked */
  function openExport() {
    const s = useStore.getState()
    if (!s.canvas) return
    const frames = s.activePageId ? pageFrames(s.canvas, s.activePageId) : s.canvas.frames
    setExporting({ frames, selected: s.selectedIds.filter((id) => frames.some((f) => f.id === id)) })
  }

  /* ⌘/ (and / outside a field), Ask in the bar and in the palette */
  function openAgent() {
    if (!guest) openAskField()
  }

  /* a list of the right column, or Ask on one of its views */
  function openView(view: AskView) {
    if (!guest) openAskView(canvasId, view)
  }

  /* Ask on one conversation, or on one run: what a run's card opens */
  function openThread(threadId: string) {
    openAskThread(canvasId, threadId)
    openView('ask')
  }
  function openOneRun(runId: string) {
    openView('runs')
    openRun(canvasId, runId)
  }

  function copyText(text: string, done: string) {
    navigator.clipboard
      .writeText(text)
      .then(() => showToast(done))
      .catch(() => showToast(translate('canvas.copyFailed')))
  }
  const copyCanvasId = () => copyText(canvasId, translate('canvas.idCopied'))
  const copyCanvasLink = () => copyText(`${location.origin}/c/${canvasId}`, translate('canvas.linkCopied'))

  /* lend the action registry what only this page holds, fresh every render */
  useEffect(() => {
    const host: ActionHost = {
      canvasId,
      guest,
      presenting: !!presenting,
      hideUiActive,
      agentsOpen: askShown,
      openPalette: () => setPaletteOpen(true),
      openAgent,
      openShortcuts: () => setShortcutsOpen(true),
      goToFiles: () => navigate('/'),
      openDocs: () => {
        /* the desktop shell drops window.open, so it hands the page to the system browser */
        if (!openExternal(HELP_URL)) window.open(HELP_URL, '_blank', 'noopener,noreferrer')
      },
      contactSupport: () => void openSupportChat(),
      openFind: (mode) => setFind((open) => (open === 'replace' ? open : mode)),
      findStep: (dir) => {
        setFind((open) => open ?? 'find')
        setFindStep({ dir, at: Date.now() })
      },
      openExport,
      openImport: () => setShowImport(true),
      openVersionHistory: () => {
        const s = useStore.getState()
        setHistoryFrame(s.canvas?.frames.find((f) => f.id === s.selectedId) ?? null)
      },
      openLink: () => setLinkOpen(true),
      placeImage: () => placeImageRef.current?.click(),
      newCanvas: () => {
        api
          .createCanvas('Untitled canvas', useStore.getState().canvas?.workspaceId)
          .then((made) => navigate(`/c/${made.id}`))
          .catch((err: Error) => showToast(err.message))
      },
      openConvertLibrary: () => setConvertingLibrary(true),
      duplicateCanvas: () => {
        api
          .duplicateCanvas(canvasId)
          .then((made) => navigate(`/c/${made.id}`))
          .catch((err: Error) => showToast(err.message))
      },
      present: () => {
        const state = useStore.getState()
        const from = presentStartFrame(state.canvas, state.selectedId, state.activePageId)
        if (from) setPresenting(from)
      },
      toggleHideUi,
      toggleAgents: toggleAsk,
      motionOpen,
      toggleMotion: () => setMotionOpen((open) => !open),
    }
    setActionHost(host)
  })
  useEffect(() => () => setActionHost(null), [])

  /* the face's photo comes from the account, not the room: our own presence
     is never in the roster */
  const { data: session } = authClient.useSession()
  /* the pins that an agent turned black, and what an ask ended with: on a computer, for an
     account. At 900px and under, a solved comment goes as before */
  const account = guest || isMobile ? undefined : session?.user.id
  useSolvedPinsWatch(account)
  useAskNotice(account)

  /* a pending Memory suggestion gets its own toast beside the side panel;
     clicking it opens Memory, ✕ mutes it for this session. Both this and the
     decision below are for people who can edit: the others have no Memory */
  const pendingProposal = useStore((s) => s.proposals.find((p) => p.status === 'pending'))
  const askView = useStore((s) => s.askView)
  const [mutedProposal, setMutedProposal] = useState<string | null>(null)

  /* a decision landing in Memory is invisible work — surface it as its own
     memory toast in the same top-right stack. Only decisions captured after
     this page loaded count, so the ws-init batch stays silent. The summarizer
     re-broadcasts the decision with a generalized summary a moment later; the
     upsert re-fires this effect and the toast text swaps in place. */
  const latestDecision = useStore((s) => s.decisions[0])
  const [decisionToast, setDecisionToast] = useState<string | null>(null)
  const loadedAt = useRef(0)
  const decisionToastTimer = useRef<number | null>(null)
  useEffect(() => {
    if (!loadedAt.current) loadedAt.current = Date.now()
    /* the notice of the ask says it to the person who asked (useAskNotice) */
    const { comments, reviews } = useStore.getState()
    if (latestDecision && account && isSaidByNotice(latestDecision, comments, { me: account, reviews })) return
    if (latestDecision && latestDecision.at > loadedAt.current) {
      const line = latestDecision.summary ?? latestDecision.text
      setDecisionToast(line.length > 64 ? line.slice(0, 61) + '…' : line)
      if (decisionToastTimer.current) window.clearTimeout(decisionToastTimer.current)
      decisionToastTimer.current = window.setTimeout(() => setDecisionToast(null), 6000)
    }
  }, [latestDecision, account])

  async function addFrame() {
    if (readOnly) return
    const n = (canvas?.frames.length ?? 0) + 1
    const frame = await createCenteredFrame(canvasId, `Frame ${n}`, STARTER_HTML)
    select(frame.id)
  }

  const me = getIdentity()
  const others = useMemo(
    () => Object.values(presences).filter((p) => p.clientId !== me.clientId),
    [presences, me.clientId],
  )

  const selectedFrame = canvas?.frames.find((f) => f.id === selectedId) ?? null
  /* a phone's sheet: only once the frame's name opens it */
  const inspectorOpen = useStore((s) => s.inspectorOpen)
  /* on a phone, a long press that selected the frame keeps its sheet out until the
     context menu closes: it would open right over the menu */
  const deferPanel = useStore((s) => !!s.ctxMenu?.deferPanel)
  const phoneSettings = useStore((s) => ['frame', 'element'].includes(viewOfPicked(s).of)) && !readOnly && !deferPanel
  const columnOpen = useStore((s) => s.columnOpen)
  const layersOpen = useLayersOpen()
  /* a phone's sheets, also while they wait out of sight for a dialog opened from them */
  const layersSheetOpen = useStore((s) => s.layersSheetOpen)
  const askSheetOpen = useStore((s) => s.askSheetOpen) && !guest
  /* ⌘. — the canvas view with nothing over it; the board and PresentMode keep their chrome */
  const uiHidden = useStore((s) => s.uiHidden) && hideUiActive
  /* docked: the columns lie on the window's edges, and the canvas is between them */
  const docked = usePanelLayout() === 'docked' && !isMobile
  /* what the column at the right holds, or nothing while it is folded */
  const rightHolds = useStore((s) => (guest ? null : rightShown(s)))
  const rightShows = isMobile ? null : rightHolds
  const memoryShown = isMobile ? askShown && askView === 'memory' : rightShows === 'memory'
  /* ⇧R puts the rulers on the canvas's top and left edges; the floating
     chrome steps in past them (the same test Stage draws them by) */
  const rulers = useStore((s) => s.rulers)
  const chromeHidden = useStore((s) => s.uiHidden)
  const rulersShown = rulers && !chromeHidden && !isMobile
  const hasSelection = useStore((s) => s.selectedIds.length > 0)
  const tool = useStore((s) => s.tool)
  /* with the pen on, or a thread open, a phone has its foot in the place of its bar */
  const footTaken = useFootTaken() && isMobile
  const [stripSlot, setStripSlot] = useState<HTMLElement | null>(null)

  /* the desktop shell's View menu: its toggles act here, and it mirrors
     their state; leaving the canvas disables its canvas items */
  useEffect(
    () =>
      onViewCommand((command) => {
        const s = useStore.getState()
        if (command === 'rulers') s.toggleRulers()
        else if (command === 'ui' && hideUiActive) toggleHideUi()
        else if (command === 'layers') toggleLayers()
        else if (command === 'agents' && !guest) toggleAsk()
      }),
    [hideUiActive, guest], // eslint-disable-line react-hooks/exhaustive-deps
  )
  useEffect(() => {
    syncViewMenu({
      canvas: true,
      rulers,
      ui: !uiHidden,
      uiToggle: hideUiActive,
      layers: layersOpen,
      agents: askShown,
      selection: hasSelection,
    })
  }, [rulers, uiHidden, hideUiActive, layersOpen, askShown, hasSelection])
  useEffect(() => () => syncViewMenu(NO_CANVAS), [])
  const timelineOpen = motionOpen && !readOnly
  const timelineShown = timelineOpen && !!activePageId && !isMobile
  /* what the Motion timeline takes off the bottom of the canvas area: the
     bar, the toasts and the stage's fit area sit above it */
  const chromeBottom = timelineShown && !uiHidden ? MOTION_TIMELINE_H + TIMELINE_GAP : 0
  /* one place says what the chrome covers and what is left of the canvas */
  const dock = useRef<HTMLDivElement>(null)
  /* the Stage writes the zoom straight into its figure, in the head at the right */
  const [zoomSlot, setZoomSlot] = useState<HTMLSpanElement | null>(null)
  const barWidth = useBarWidth(dock)
  const shell = editorShell({
    viewport: viewportWidth,
    docked,
    leftOpen: columnOpen,
    leftWidth: columnWidth,
    rightOpen: !!rightShows,
    rulers: rulersShown,
    bottom: chromeBottom,
    barWidth,
  })
  /* read by what lies over a frame: the small bar of an element (ElementBar) */
  useLayoutEffect(() => useOpenShell.setState({ shell: isMobile || uiHidden ? null : shell }))
  useEffect(() => () => useOpenShell.setState({ shell: null }), [])
  /* the floating chrome lies in a layer that starts past the rulers */
  const layerStart = shell.step ? { top: shell.step, left: shell.step } : undefined
  /* the line beside what is picked, while it stands just above the bar: what else stands
     there is over it */
  const lineOpened = useAskBeside((s) => s.line?.opening)
  const lineOpen = lineOpened !== undefined
  const lineOnBar = useAskBeside((s) => (s.side === 'bar' ? s.height : 0))
  const lineWidth = besideWidth({ left: shell.shows.left, right: viewportWidth - shell.shows.right })
  const lineFits = !isMobile && !presenting
  /* what a commenter may do shows until they put it away */
  const [accessRead, setAccessRead] = useState(false)
  const limited = useLimitedTo(guest)
  const held = useSliderHand((s) => s.held)
  const isGuiding = useGuideDrag((s) => s.drag !== null)
  const toPull = useSlidersToPull()
  const toAsk = useAskHint(lineFits && !uiHidden && !readOnly)
  /* the words in the field that asks for a slider, while it shows */
  const askedFor = useSliderAsks(({ asks, field }) =>
    field === null ? null : (asks.find((ask) => inField(ask) && placeKey(ask.place) === field)?.words ?? null),
  )
  /* the one black line above the bar */
  const isMovingPin = usePinDrag((s) => s.isHeld)
  const isComparing = useIsComparing()
  const line = barLine({
    isMovingPin,
    isComparing,
    tool,
    isGuiding,
    isPulling: !!held,
    isAsking: askedFor !== null,
    hasSliders: !!toPull,
    hasHint: !!toAsk,
    isCommenter: limited === 'comment' && !accessRead,
  })
  const tuneWords = line === 'pull' ? held : line === 'sliders' ? toPull : null
  const chromeVars: Record<`--${string}`, string> = isMobile
    ? {
        '--chrome-bottom': '0px',
        '--chrome-top': `${PHONE_TOP}px`,
        /* a phone's panels are sheets */
        '--chrome-left': `${EDGE}px`,
        '--chrome-right': `${phoneSettings ? PHONE_SETTINGS : EDGE}px`,
      }
    : {
        '--chrome-bottom': `${chromeBottom}px`,
        '--chrome-top': `${shell.insets.top}px`,
        '--chrome-left': `${shell.sides.left}px`,
        '--chrome-right': `${shell.sides.right}px`,
        '--bar-middle': `${shell.bar.middle}px`,
        '--bar-room': `${shell.bar.room}px`,
        '--line-room': `${shell.line.room}px`,
        /* how much the line that asks lifts what stands above the bar (AskBeside reads it) */
        '--asks-on-bar': `${lineOnBar && lineOnBar + EDGE}px`,
      }
  /* the line of the tool in use, which the Stage draws in the stack above the bar */
  const [toolSlot, setToolSlot] = useState<HTMLDivElement | null>(null)
  /* toasts and the update card are mounted outside this page's layers
     (ToastStack, UpdateCard in main.tsx): they float at the bottom right, from
     the top of the bar up, between the columns, or higher where they would lie on
     what stands above it */
  const { right: floatRight, room: floatRoom } = shell.notices
  const floatBottom = chromeBottom + ABOVE_BAR - 12
  useEffect(() => {
    if (!lineFits) closeBeside()
  }, [lineFits])
  useEffect(() => closeBeside, [canvasId])
  useEffect(() => {
    if (isMobile || uiHidden) return
    const root = document.documentElement.style
    root.setProperty('--float-right', `${floatRight}px`)
    root.setProperty('--float-room', `${floatRoom}px`)
    return () => {
      root.removeProperty('--float-right')
      root.removeProperty('--float-room')
    }
  }, [isMobile, uiHidden, floatRight, floatRoom])
  useNoticeLift(dock, {
    on: !isMobile && !uiHidden,
    base: floatBottom,
    right: floatRight,
    shown: `${storeNotice?.text ?? ''}|${toast ?? ''}|${updateReady}|${lineOpened ?? ''}`,
  })
  const meFace = {
    name: me.name,
    image: avatarUrl(session?.user.image),
  }

  /* opened from the field of Agent, it gives the field its keyboard back */
  const connectFromField = useRef(false)
  function openConnect() {
    posthog.capture('agent_connection_opened')
    connectFromField.current = !isMobile && !!document.activeElement?.closest('[data-ask-field]')
    setShowConnect(true)
  }
  function closeConnect() {
    setShowConnect(false)
    if (connectFromField.current) useStore.getState().requestComposerFocus()
    connectFromField.current = false
  }

  /* the canvas is there but not for this account: say so, with the way
     back, rather than bouncing to Home without a word */
  if (canvasForbidden) {
    return (
      <PageStateScreen
        title={t('canvas.noAccessTitle')}
        description={t('canvas.noAccessBody')}
        action={
          <Button variant="clear" size="lg" onClick={() => navigate('/')}>
            {t('canvas.backToCanvases')}
          </Button>
        }
      />
    )
  }
  /* the id in the URL isn't a canvas — a typo, a stale link, or one someone
     just deleted. Say so plainly rather than opening a canvas shell that
     can't load anything and never will. */
  if (canvasNotFound) {
    return (
      <PageStateScreen
        title={t('canvas.notFoundTitle')}
        description={t('canvas.notFoundBody', { id: canvasId })}
        action={
          <Button variant="clear" size="lg" onClick={() => navigate('/')}>
            {t('canvas.backToCanvases')}
          </Button>
        }
      />
    )
  }

  return (
    /* --app-inset is 0 normally; the impersonation shell raises it so this
       fixed layer starts below the banner instead of under it */
    <div className="fixed inset-x-0 bottom-0 top-[var(--app-inset,0px)] bg-canvas">
      {/* ⌘. hides the chrome (the column, the islands, the bar, the settings)
          with display:none rather than unmounting it, so what it holds — a
          composer draft, the expanded layers, a scroll position — is exactly
          as it was when ⌘. brings it back. */}
      <KeepsDialogs shown={!isMobile}>
        <LeftColumn
          guest={guest}
          readOnly={readOnly}
          role={role}
          connected={connected}
          place={shell.column}
          docked={docked}
          hidden={uiHidden || isMobile}
          menu={
            <ColumnMenu
              canvasId={canvasId}
              guest={guest}
              onConnect={openConnect}
              onCopyLink={copyCanvasLink}
              onCopyId={copyCanvasId}
            />
          }
          onAddFrame={addFrame}
          onResize={(width) => {
            /* a press on the edge that moves nothing chooses nothing: the column
               may be narrow only because the window is */
            if (width === shell.column.width) return
            setColumnWidth(width)
            saveColumnWidth(width)
          }}
          onSignUp={onSignUp}
          onSignIn={onSignIn}
        />
      </KeepsDialogs>
      {isMobile ? (
        <EditorTopBar
          guest={guest}
          readOnly={readOnly}
          role={role}
          connected={connected}
          hidden={uiHidden}
          me={meFace}
          others={others}
          playFrom={playFrom}
          playFromFrame={!!selectedId}
          onRenameSelf={() => setRenaming(true)}
          onPlay={() => setPresenting(playFrom)}
          onShare={() => setShowShare(true)}
        />
      ) : (
        <RightHead
          guest={guest}
          me={meFace}
          others={others}
          place={shell.head}
          onColumn={!!rightShows}
          {...(guest ? {} : { onFold: foldRight })}
          hidden={uiHidden}
          zoomSlot={setZoomSlot}
          play={{ frame: playFrom, selected: !!selectedId }}
          onRenameSelf={() => setRenaming(true)}
          commentsOpen={rightShows === 'comments'}
          onComments={toggleComments}
          onPlay={() => setPresenting(playFrom)}
          onShare={() => setShowShare(true)}
        />
      )}
      <KeepsDialogs shown={!isMobile}>
        {rightHolds && (
          <RightColumn
            canvasId={canvasId}
            place={shell.rightColumn}
            docked={docked}
            hidden={uiHidden || isMobile}
            shown={rightHolds}
            agent={
              <AskPanel
                canvasId={canvasId}
                host={readOnly ? { in: 'column', onClose: closeRight } : { in: 'column' }}
                {...(readOnly ? {} : { onConnect: openConnect })}
              />
            }
            onConnect={openConnect}
          />
        )}
      </KeepsDialogs>

      {/* the canvas fills the window, whatever lies over it; the floating chrome
          gets its own layer, so every offset below is measured from the window */}
      {/* `clip` cannot be scrolled: the keyboard on a pin out of sight moves the view, not the box */}
      <div className="absolute inset-0 overflow-hidden supports-[overflow:clip]:overflow-clip" style={chromeVars}>
        {find && !presenting && !uiHidden && <FindBar mode={find} step={findStep} onClose={() => setFind(null)} />}
        {!presenting && !uiHidden && <InsertedBlockBox />}
        <Stage
          onAddFrame={addFrame}
          insets={isMobile || uiHidden ? NO_INSETS : shell.insets}
          {...(isMobile || uiHidden ? {} : { edges: shell.canvas })}
          zoomSlot={zoomSlot}
          toolSlot={toolSlot}
        />
        {lineFits && <AskBeside shell={shell} onConnect={openConnect} connecting={showConnect} />}
        <div
          data-chrome-layer=""
          className={cn('group/chrome pointer-events-none absolute inset-0', uiHidden && 'hidden')}
          /* moving this layer past the rulers moves every panel with it */
          style={isMobile ? undefined : layerStart}
        >
          {/* Memory's suggestions and decisions, top right under the head; on a phone, under
              "Getting started" while that is there */}
          <div
            className={cn(
              'pointer-events-none absolute right-(--chrome-right) z-30 flex flex-col items-end gap-2 transition-[right] duration-slow ease-abyss [&>*]:pointer-events-auto max-md:right-2 max-md:left-2 max-md:group-has-[[data-getting-started]]/chrome:pt-12',
              isMobile && tool === 'mark' && 'hidden',
            )}
            style={
              isMobile
                ? { top: PHONE_TOP + 8 }
                : {
                    top: HEAD_H + EDGE + (docked ? 0 : EDGE),
                    right: shell.memory.right,
                    maxWidth: shell.memory.room,
                  }
            }
          >
            {!readOnly && pendingProposal && mutedProposal !== pendingProposal.id && !memoryShown && (
              <div className="glass flex items-center rounded-row">
                <Button
                  variant="bare"
                  className="pr-1 pl-3 text-ink hover:bg-transparent"
                  onClick={() => openView('memory')}
                >
                  <DiazoMark size={16} /> {t('canvas.memorySuggestionReview')}
                </Button>
                <Button
                  variant="bare"
                  size="icon-sm"
                  title={t('canvas.hideForNow')}
                  aria-label={t('canvas.hideForNow')}
                  onClick={() => setMutedProposal(pendingProposal.id)}
                >
                  <XIcon className="size-3" />
                </Button>
              </div>
            )}
            {!readOnly && decisionToast && (
              <Pressable
                focus="ring"
                className="glass press flex w-auto max-w-full items-start gap-2.5 rounded-card px-3.5 py-2.5 hover:over-fill-2 sm:max-w-[320px]"
                title={t('canvas.openMemory')}
                onClick={() => {
                  openView('memory')
                  setDecisionToast(null)
                }}
              >
                <BrainIcon className="mt-0.5 size-4 flex-none text-ink-2" />
                <span className="min-w-0">
                  <b className="block text-body font-medium text-ink">{t('canvas.savedToMemory')}</b>
                  <span className="mt-px line-clamp-2 text-label text-ink-2">{decisionToast}</span>
                </span>
              </Pressable>
            )}
          </div>
          <KeepsDialogs shown={!isMobile}>
            {timelineOpen && activePageId && (
              <MotionTimeline
                canvasId={canvasId}
                pageId={activePageId}
                pageName={activePageName}
                onClose={() => setMotionOpen(false)}
                onToast={showToast}
                className={cn(isMobile && 'hidden')}
                style={{ left: shell.sides.left - shell.step, right: shell.sides.right, bottom: TIMELINE_GAP }}
              />
            )}
          </KeepsDialogs>
          {isMobile && !readOnly && tool !== 'mark' && (
            <GettingStartedSheet canvasId={canvasId} onConnect={() => setShowConnect(true)} />
          )}
          {isMobile && <PhoneFoot hidden={uiHidden} stripRef={setStripSlot} />}
          {!isMobile && <AccessNoteSaid guest={guest} />}
          {!isMobile && <TuneLineSaid words={tuneWords} />}
          {!isMobile && !readOnly && <SliderAskSaid />}
          {!isMobile && <AskHintSaid on={line === 'hint'} />}
          {/* the bar, and what stands on it, 12px apart. On a computer, from the bar up:
              the line that asks, when it stands there, a guest's note, the one black line
              (barLine.ts), the agents' run cards */}
          <div
            data-bar-dock=""
            ref={dock}
            className={cn(
              'pointer-events-none absolute left-1/2 z-40 flex -translate-x-1/2 flex-col items-center max-md:bottom-[calc(8px+env(safe-area-inset-bottom))]',
              isMobile ? 'gap-2' : 'gap-3',
              footTaken && 'hidden',
            )}
            style={isMobile ? undefined : { bottom: chromeBottom + BAR_BOTTOM, left: shell.bar.middle - shell.step }}
          >
            {!guest && (
              <RunCardStack
                key={canvasId}
                canvasId={canvasId}
                /* what an agent does is read in the conversation; the pen keeps the room
                   for the page */
                hidden={askShown || tool === 'mark'}
                /* a phone has it with the pen too, in the foot */
                strip={!isMobile || askShown ? null : tool === 'mark' ? stripSlot : 'dock'}
                onShowAll={() => openView('runs')}
                onOpenThread={openThread}
                onOpenRun={openOneRun}
                {...(readOnly ? {} : { onConnect: openConnect })}
              />
            )}
            {!isMobile && (
              <>
                <div ref={setToolSlot} data-short={shell.line.short || undefined} className="contents" />
                {tuneWords && <TuneLine words={tuneWords} />}
                {line === 'ask' && askedFor !== null && <AskSliderLine words={askedFor} agent={SLIDER_AGENT} />}
                {line === 'hint' && toAsk && <AskHint name={toAsk} />}
                {line === 'pin' && <PinLine />}
                {line === 'ideas' && <IdeasLine canEdit={!readOnly} />}
                {line === 'guide' && <GuideLine />}
                {line === 'comment' && <CommentLine onDismiss={() => setAccessRead(true)} />}
                {!columnOpen && guest && <AccessNote place="bar" guest onSignUp={onSignUp} onSignIn={onSignIn} />}
                {/* the place of the line that asks (AskBeside), 12px from the bar and from
                    what is over it */}
                {!!lineOnBar && (
                  <div
                    aria-hidden
                    data-beside-place=""
                    className="flex-none"
                    style={{ height: lineOnBar, width: lineWidth }}
                  />
                )}
              </>
            )}
            {isMobile && (
              <AccessBanner
                guest={guest}
                away={accessRead}
                onDismiss={() => setAccessRead(true)}
                onSignUp={onSignUp}
                onSignIn={onSignIn}
              />
            )}
            <EditorBar
              canvasId={canvasId}
              guest={guest}
              /* the button opens and closes: the sheet on a phone, the line on a computer */
              {...(isMobile ? { askPressed: askShown } : readOnly ? {} : { askPressed: lineOpen })}
              onAsk={() => {
                if (isMobile && askShown) return toggleAsk()
                if (!canEditOpenCanvas(useStore.getState())) openView('comments')
                else if (isMobile) openAgent()
                else toggleBeside()
              }}
              room={shell.bar.room}
              menu={{
                onConnectAi: readOnly ? undefined : openConnect,
                onPresent: isMobile && playFrom ? () => setPresenting(playFrom) : undefined,
                onOpenView: openView,
                onCopyId: copyCanvasId,
                onCopyLink: copyCanvasLink,
              }}
            />
          </div>
        </div>
      </div>

      <KeepsDialogs shown={isMobile} onLeft={closeSheets}>
        <Sheet
          open={layersSheetOpen && !uiHidden}
          onOpenChange={(open) => useStore.getState().setLayersSheetOpen(open)}
        >
          <SheetContent
            side="bottom"
            showCloseButton={false}
            /* the first focusable is the panel's close button, whose
                 tooltip would pop on the sheet's auto-focus; the finger is
                 the focus on a phone anyway */
            onOpenAutoFocus={(e) => e.preventDefault()}
            className={PHONE_SHEET}
          >
            <SheetTitle className="sr-only">{t('canvas.layers')}</SheetTitle>
            <LayersPanel
              guest={guest}
              onAddFrame={addFrame}
              surface="inline"
              onClose={() => useStore.getState().setLayersSheetOpen(false)}
            />
          </SheetContent>
        </Sheet>
        {/* ⌘. closes the sheets (and their backdrops) for the moment only:
              the open state they read from is untouched, so they are back
              as they were when ⌘. restores the chrome */}
        <Sheet
          open={!readOnly && !!selectedFrame && inspectorOpen && !deferPanel && !uiHidden}
          onOpenChange={(open) => {
            if (!open) select(null)
          }}
        >
          <SheetContent side="bottom" showCloseButton={false} className={PHONE_SHEET}>
            <SheetTitle className="sr-only">{t('canvas.frameInspector')}</SheetTitle>
            {selectedFrame && (
              <Panel surface="inline" className="max-md:overflow-y-auto max-md:overscroll-contain">
                <Inspector frame={selectedFrame} inSheet />
              </Panel>
            )}
          </SheetContent>
        </Sheet>
        <Sheet open={askSheetOpen && !uiHidden} onOpenChange={(open) => useStore.getState().setAskSheetOpen(open)}>
          <SheetContent side="bottom" showCloseButton={false} className={PHONE_SHEET}>
            <SheetTitle className="sr-only">{t('editor.askHeading')}</SheetTitle>
            <AskPanel
              canvasId={canvasId}
              host={{ in: 'sheet', onClose: () => useStore.getState().setAskSheetOpen(false) }}
              {...(readOnly ? {} : { onConnect: openConnect })}
            />
          </SheetContent>
        </Sheet>
      </KeepsDialogs>

      {renaming && <RenameSelfModal current={me.name} onClose={() => setRenaming(false)} />}
      {/* ?connect=1 and ?import=1 can ask for these on any link; only an editor gets them */}
      {showConnect && editorReady && <ConnectModal canvasId={canvasId} onClose={closeConnect} />}
      {presenting && <PresentMode frameId={presenting} onClose={() => setPresenting(null)} />}
      {paletteOpen && (
        <CommandPalette
          onClose={() => setPaletteOpen(false)}
          onAsk={
            guest || readOnly
              ? null
              : (prompt) => {
                  useStore.getState().setComposerDraft(canvasId, prompt)
                  openAgent()
                }
          }
        />
      )}
      {shortcutsOpen && <ShortcutsSheet onClose={() => setShortcutsOpen(false)} />}
      {linkOpen && <LinkDialog onClose={() => setLinkOpen(false)} />}
      <PutBackAsk />
      {historyFrame && <FrameHistoryModal frame={historyFrame} onClose={() => setHistoryFrame(null)} />}
      {linkedDrift && (
        <DriftModal frame={linkedDrift.frame} initial={linkedDrift.comparison} onClose={() => setLinkedDrift(null)} />
      )}
      <Input
        ref={placeImageRef}
        type="file"
        accept="image/*,.svg,.pdf,application/pdf"
        multiple
        hidden
        tabIndex={-1}
        aria-hidden
        onChange={(e) => {
          const files = [...(e.target.files ?? [])]
          e.target.value = ''
          const incoming = splitIncoming(files)
          if (!hasIncoming(incoming)) return
          pasteFilesCentered(canvasId, incoming).catch((err: Error) =>
            showToast(translate('canvas.pasteImageFailed', { error: err.message })),
          )
        }}
      />
      <DialogFamilyProvider
        value={{
          available: guest ? [] : readOnly ? ['share', 'export'] : ['share', 'export', 'import'],
          switchTo: (next) => {
            setShowShare(next === 'share')
            setShowImport(next === 'import')
            if (next === 'export') openExport()
            else setExporting(null)
          },
        }}
      >
        {showShare && canvas && (
          <ShareModal
            key={canvas.id}
            canvas={canvas}
            onChange={(patch) => {
              const current = useStore.getState().canvas
              if (current?.id === canvasId) useStore.getState().setCanvas({ ...current, ...patch })
            }}
            onClose={() => setShowShare(false)}
            onCopied={() => {
              setShowShare(false)
              showToast(t('canvas.linkCopied'))
            }}
          />
        )}
        {limitWall && (
          <LimitWall
            canvasId={canvasId}
            onClose={() => useStore.getState().setLimitWall(false)}
            onOpenConnect={() => {
              useStore.getState().setLimitWall(false)
              posthog.capture('agent_connection_opened')
              setShowConnect(true)
            }}
          />
        )}
        {exporting && (
          <ExportModal
            frames={exporting.frames}
            initialSelection={exporting.selected}
            onClose={() => setExporting(null)}
          />
        )}
        {showImport && editorReady && (
          <ImportModal
            canvasId={canvasId}
            installPass={ghInstallPass}
            installError={ghInstallError}
            initialSource={importRequested && importRequested !== '1' ? importRequested : null}
            onClose={() => {
              setShowImport(false)
              setGhInstallPass(null)
            }}
            onDone={(frameIds, failedCount) => {
              setShowImport(false)
              select(frameIds[0] ?? null)
              const imported = t('canvas.itemsImported', { count: frameIds.length })
              showToast(failedCount ? t('canvas.importedWithFailures', { imported, failed: failedCount }) : imported)
            }}
            onQueued={(cardCount) => {
              setShowImport(false)
              setGhInstallPass(null)
              showToast(t('canvas.cardsQueued', { count: cardCount }))
            }}
          />
        )}
      </DialogFamilyProvider>
      {convertingLibrary && (
        <ConvertToLibraryModal
          canvasId={canvasId}
          onClose={() => setConvertingLibrary(false)}
          onConverted={() => showToast(translate('library.converted'))}
        />
      )}
      {/* every message at once, stacked: the newest in front. Out of the page's
          layers, so a phone's sheet does not cover it */}
      {createPortal(
        /* a phone's foot says where its top is, for a notice to stand above it */
        <ToastStack
          className={cn(
            'sm:max-w-(--float-room)',
            isMobile &&
              'max-sm:bottom-[var(--float-bottom,calc(76px+var(--strip-room,0px)+env(safe-area-inset-bottom)))]',
          )}
        >
          {storeNotice && (
            <Toast key="notice" tone={storeNotice.busy ? 'agent' : undefined}>
              {storeNotice.busy && <ToastSpinner />}
              {storeNotice.text}
              {storeNotice.action && <NoticeWord {...storeNotice.action} />}
              {storeNotice.undo && <UndoWord commentIds={storeNotice.undo} />}
            </Toast>
          )}
          {toast && <Toast key="toast">{toast}</Toast>}
          {updateReady && (
            <Toast key="update">
              {t('canvas.appUpdated')}
              <ToastAction onClick={() => location.reload()}>{t('canvas.reload')}</ToastAction>
            </Toast>
          )}
        </ToastStack>,
        document.body,
      )}
      <LeaveUnsaved />
    </div>
  )
}

/** A phone's sheets close when the window grows out of them. The name of a frame asks for
 *  its settings on a computer too, where the column has them: that is dropped as well. */
function closeSheets() {
  const s = useStore.getState()
  s.setLayersSheetOpen(false)
  s.setInspectorOpen(false)
  s.setAskSheetOpen(false)
}

function ImportModal({
  canvasId,
  installPass,
  installError,
  initialSource = null,
  onClose,
  onDone,
  onQueued,
}: {
  canvasId: string
  installPass: string | null
  installError: string | null
  /** open straight on this source's screen (Home's picker already chose) */
  initialSource?: string | null
  onClose: () => void
  onDone: (frameIds: string[], failedCount: number) => void
  /** a repo import queues cards on the board instead of landing frames */
  onQueued: (cardCount: number) => void
}) {
  /* which source's screen is open — null is the picker; landing back from
     GitHub's install flow jumps straight to that screen */
  const t = useT()
  const [source, setSource] = useState<string | null>(installPass || installError ? 'github' : initialSource)
  const [url, setUrl] = useState('')
  const [wholeSite, setWholeSite] = useState(false)
  const [discovery, setDiscovery] = useState<DiscoveredSite | null>(null)
  const [selected, setSelected] = useState<Set<string>>(new Set())
  const [busy, setBusy] = useState<'discovering' | 'importing' | null>(null)
  const [error, setError] = useState<string | null>(null)
  /* a connected repo's screen manifest under review — the modal's third view */
  const [repoReview, setRepoReview] = useState<{ connection: GithubConnectionInfo; manifest: RepoManifest } | null>(
    null,
  )
  const [repoSelected, setRepoSelected] = useState<Set<string>>(new Set())
  const [extractSystem, setExtractSystem] = useState(true)
  const [showPages, setShowPages] = useState(false)

  function normalizedUrl() {
    const clean = url.trim()
    return /^https?:\/\//i.test(clean) ? clean : `https://${clean}`
  }

  async function runSinglePage() {
    if (!url.trim() || busy) return
    setBusy('importing')
    setError(null)
    try {
      const frame = await api.importPage(canvasId, normalizedUrl())
      posthog.capture('page_imported')
      onDone([frame.id], 0)
    } catch (e) {
      setError(errorMessage(e, t('canvas.errImportFailed')))
      setBusy(null)
    }
  }

  async function discover() {
    if (!url.trim() || busy) return
    setBusy('discovering')
    setError(null)
    try {
      const found = await api.discoverSitePages(canvasId, normalizedUrl())
      setDiscovery(found)
      setSelected(new Set(found.pages.map((page) => page.url)))
      posthog.capture('site_pages_discovered', { page_count: found.pages.length, truncated: found.truncated })
      setBusy(null)
    } catch (e) {
      setError(errorMessage(e, t('canvas.errDiscoveryFailed')))
      setBusy(null)
    }
  }

  async function importSelected() {
    if (!discovery || !selected.size || busy) return
    setBusy('importing')
    setError(null)
    const urls = discovery.pages.filter((page) => selected.has(page.url)).map((page) => page.url)
    try {
      const result = await api.importSitePages(canvasId, urls)
      if (!result.frames.length) {
        const reason = result.failures[0]?.error
        setError(reason ? t('canvas.errNoPagesReason', { reason }) : t('canvas.errNoPages'))
        setBusy(null)
        return
      }
      posthog.capture('website_imported', {
        requested_count: urls.length,
        imported_count: result.frames.length,
        failed_count: result.failures.length,
      })
      onDone(
        result.frames.map((frame) => frame.id),
        result.failures.length,
      )
    } catch (e) {
      setError(errorMessage(e, t('canvas.errWebsiteImportFailed')))
      setBusy(null)
    }
  }

  function togglePage(pageUrl: string) {
    setSelected((current) => {
      const next = new Set(current)
      if (next.has(pageUrl)) next.delete(pageUrl)
      else next.add(pageUrl)
      return next
    })
  }

  /* screens can share a route across kinds (a page and its committed dist
     HTML) — key rows by kind + route */
  const screenKey = (s: RepoScreen) => `${s.kind}|${s.route}`

  function openRepoReview(connection: GithubConnectionInfo, manifest: RepoManifest) {
    setRepoReview({ connection, manifest })
    /* the design system is the default import; components and pages are
       one click away, never silently pre-committed */
    setRepoSelected(new Set())
    setShowPages(false)
    setError(null)
  }

  function toggleScreen(key: string) {
    setRepoSelected((current) => {
      const next = new Set(current)
      if (next.has(key)) next.delete(key)
      else next.add(key)
      return next
    })
  }

  async function importRepoScreens() {
    if (!repoReview || busy || (!repoSelected.size && !extractSystem)) return
    setBusy('importing')
    setError(null)
    const screens = repoReview.manifest.screens.filter((s) => repoSelected.has(screenKey(s)))
    try {
      const result = await api.importGithubScreens(canvasId, repoReview.connection.id, screens, extractSystem)
      if (!result.cards.length) {
        setError(result.rejected.length ? t('canvas.errScreensGone') : t('canvas.errAlreadyOnBoard'))
        setBusy(null)
        return
      }
      posthog.capture('github_screens_imported', {
        requested_count: screens.length,
        queued_count: result.cards.length,
        rejected_count: result.rejected.length,
      })
      onQueued(result.cards.length)
    } catch (e) {
      if (isResidentLimit(e)) {
        useStore.getState().setLimitWall(true)
        onClose()
        return
      }
      setError(errorMessage(e, t('canvas.errRepoImportFailed')))
      setBusy(null)
    }
  }

  const selectedCount = selected.size
  const laneLabel: Record<RepoScreen['source'], string> = {
    static: t('canvas.laneStatic'),
    placeholder: t('canvas.lanePlaceholder'),
  }
  const kindLabel = (s: RepoScreen) =>
    s.kind === 'component'
      ? t('canvas.kindComponent')
      : s.kind === 'story'
        ? t('canvas.kindStory')
        : laneLabel[s.source]
  const KIND_ORDER: Record<RepoScreen['kind'], number> = { component: 0, story: 1, static: 2, page: 3 }
  const allScreens = repoReview?.manifest.screens ?? []
  const pageCount = allScreens.filter((s) => s.kind === 'page').length
  const visibleScreens = allScreens
    .filter((s) => showPages || s.kind !== 'page')
    .sort((a, b) => KIND_ORDER[a.kind] - KIND_ORDER[b.kind])
  /* the import button names what goes: "Import design system + 3 components" */
  const repoCount = repoSelected.size
  const pickedOnlyComponents =
    repoCount === 1 ||
    visibleScreens
      .filter((s) => repoSelected.has(screenKey(s)))
      .every((s) => s.kind === 'component' || s.kind === 'story')
  const repoImportItems = [
    extractSystem ? t('canvas.repoPieceSystem') : '',
    repoCount
      ? pickedOnlyComponents
        ? t('canvas.repoPieceComponents', { count: repoCount })
        : t('canvas.repoPieceScreens', { count: repoCount })
      : '',
  ]
    .filter(Boolean)
    .join(' + ')

  return (
    <Modal size="lg" onClose={() => !busy && onClose()}>
      <>
        {repoReview ? (
          <>
            <ModalTitle context={`${repoReview.connection.repo}@${repoReview.connection.branch}`}>
              {t('canvas.repoTitle')}
            </ModalTitle>
            <ModalLede>
              {repoReview.manifest.framework
                ? `${t('canvas.repoFramework', { framework: repoReview.manifest.framework })} `
                : ''}
              {t('canvas.repoLede')}
            </ModalLede>
            <CheckboxCard
              checked={extractSystem}
              disabled={!!busy}
              onChange={setExtractSystem}
              title={t('canvas.extractTitle')}
              description={t('canvas.extractDescription')}
            />
            <SelectionBar
              className="mt-4"
              count={repoSelected.size}
              total={visibleScreens.length}
              actions={
                <>
                  <SelectionBarAction
                    disabled={!!busy}
                    onClick={() => setRepoSelected(new Set(visibleScreens.map(screenKey)))}
                  >
                    {t('canvas.selectAll')}
                  </SelectionBarAction>
                  <SelectionBarAction disabled={!!busy} onClick={() => setRepoSelected(new Set())}>
                    {t('canvas.clear')}
                  </SelectionBarAction>
                </>
              }
            />
            <div
              className={cn(
                'max-h-[calc(100dvh-390px)] overflow-y-auto rounded-card bg-fill transition-opacity sm:max-h-[min(350px,calc(100vh-390px))]',
                busy && 'opacity-[0.58]',
              )}
              role="group"
              aria-label={t('canvas.screensToImport')}
            >
              {visibleScreens.map((screen, index) => (
                <label
                  className="relative grid min-h-[58px] cursor-pointer grid-cols-[20px_24px_minmax(0,1fr)_auto] items-center gap-2.5 border-b border-line-soft px-3 py-[9px] last:border-b-0 hover:bg-fill-2"
                  key={screenKey(screen)}
                >
                  <Checkbox
                    checked={repoSelected.has(screenKey(screen))}
                    disabled={!!busy}
                    onChange={() => toggleScreen(screenKey(screen))}
                  />
                  <span className="text-meta text-ink-faint">{String(index + 1).padStart(2, '0')}</span>
                  <span className="min-w-0">
                    <b className="block overflow-hidden whitespace-nowrap text-ellipsis text-body text-ink">
                      {screen.title}
                    </b>
                    <span className="mt-[3px] block overflow-hidden whitespace-nowrap text-ellipsis text-meta text-ink-faint">
                      {screen.route}
                    </span>
                  </span>
                  <span
                    className={cn(
                      'rounded-row px-2 py-[3px] text-micro font-medium',
                      screen.source === 'placeholder' ? 'bg-fill text-ink-2' : 'bg-fill-2 text-ink',
                    )}
                  >
                    {kindLabel(screen)}
                  </span>
                </label>
              ))}
            </div>
            {pageCount > 0 && (
              <Button
                variant="bare"
                size="inline"
                className="mt-2 self-start text-ink-faint"
                disabled={!!busy}
                onClick={() => setShowPages((v) => !v)}
              >
                {showPages ? t('canvas.hidePages') : t('canvas.showPages', { count: pageCount })}
              </Button>
            )}
            {repoReview.manifest.truncated && <p className={importNoteCls}>{t('canvas.repoTruncated')}</p>}
            {busy === 'importing' && <p className={cn(importNoteCls, 'text-ink')}>{t('canvas.repoImporting')}</p>}
            {error && <FailureLine className="mt-2.5">{error}</FailureLine>}
            <ModalActions className="justify-between">
              <Button
                variant="ghost"
                disabled={!!busy}
                onClick={() => {
                  setRepoReview(null)
                  setError(null)
                }}
              >
                {t('common.back')}
              </Button>
              <Button
                variant="action"
                disabled={!!busy || (!repoSelected.size && !extractSystem)}
                onClick={importRepoScreens}
              >
                {busy === 'importing'
                  ? t('canvas.importing')
                  : repoImportItems && t('canvas.repoImport', { items: repoImportItems })}
              </Button>
            </ModalActions>
          </>
        ) : !discovery ? (
          <>
            {source === null ? (
              <>
                <SourcePicker onPick={setSource} sources={importSources()}>
                  <DialogFamilyTabs active="import" />
                </SourcePicker>
              </>
            ) : source === 'website' ? (
              <>
                <ImportStepHeader
                  icon={<AppIcon brand="website" size={40} />}
                  title={t('canvas.websiteTitle')}
                  lede={t('canvas.websiteLede')}
                />
                <Field className="mt-[22px]" label={t('canvas.websiteUrl')} htmlFor="import-url">
                  <Input
                    id="import-url"
                    variant="well"
                    inputSize="lg"

                    autoFocus
                    placeholder="https://example.com"
                    value={url}
                    disabled={!!busy}
                    onChange={(e) => {
                      setUrl(e.target.value)
                      setError(null)
                    }}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') {
                        if (wholeSite) void discover()
                        else void runSinglePage()
                      }
                    }}
                  />
                </Field>
                <CheckboxCard
                  checked={wholeSite}
                  disabled={!!busy}
                  onChange={(next) => {
                    setWholeSite(next)
                    setError(null)
                  }}
                  title={t('canvas.wholeSiteTitle')}
                  description={t('canvas.wholeSiteDescription')}
                />
                {error && <FailureLine className="mt-2.5">{error}</FailureLine>}
                <ImportStepFooter note={t('canvas.websiteNote')} onBack={() => setSource(null)} backDisabled={!!busy}>
                  <Button
                    variant="action"
                    disabled={!!busy || !url.trim()}
                    onClick={wholeSite ? discover : runSinglePage}
                  >
                    {busy === 'discovering'
                      ? t('canvas.findingPages')
                      : busy === 'importing'
                        ? t('canvas.importing')
                        : wholeSite
                          ? t('canvas.discoverPages')
                          : t('canvas.importPage')}
                  </Button>
                </ImportStepFooter>
              </>
            ) : source === 'liveapp' ? (
              <SyncKeysSection canvasId={canvasId} onBack={() => setSource(null)} />
            ) : source === 'live' ? (
              <LiveFrameSection
                canvasId={canvasId}
                onBack={() => setSource(null)}
                onCreated={(frame) => onDone([frame.id], 0)}
              />
            ) : source === 'built' ? (
              <BuiltHookSection canvasId={canvasId} onBack={() => setSource(null)} />
            ) : source === 'github' ? (
              <GithubSection
                canvasId={canvasId}
                installPass={installPass}
                installError={installError}
                onReview={openRepoReview}
                onBack={() => setSource(null)}
              />
            ) : null}
          </>
        ) : (
          <>
            <ModalTitle context={new URL(discovery.siteUrl).hostname}>{t('canvas.choosePages')}</ModalTitle>
            <ModalLede>{t('canvas.pagesFound', { count: discovery.pages.length })}</ModalLede>
            <SelectionBar
              className="mt-5"
              count={selectedCount}
              total={discovery.pages.length}
              actions={
                <>
                  <SelectionBarAction
                    disabled={!!busy}
                    onClick={() => setSelected(new Set(discovery.pages.map((p) => p.url)))}
                  >
                    {t('canvas.selectAll')}
                  </SelectionBarAction>
                  <SelectionBarAction disabled={!!busy} onClick={() => setSelected(new Set())}>
                    {t('canvas.clear')}
                  </SelectionBarAction>
                </>
              }
            />
            <div
              className={cn(
                'max-h-[calc(100dvh-390px)] overflow-y-auto rounded-card bg-fill transition-opacity sm:max-h-[min(350px,calc(100vh-390px))]',
                busy && 'opacity-[0.58]',
              )}
              role="group"
              aria-label={t('canvas.pagesToImport')}
            >
              {discovery.pages.map((page, index) => {
                const pageUrl = new URL(page.url)
                let pathname = pageUrl.pathname
                try {
                  pathname = decodeURIComponent(pathname)
                } catch {
                  /* Keep the encoded path when a site contains a malformed escape. */
                }
                const path = pathname + pageUrl.search
                return (
                  <label
                    className="relative grid min-h-[58px] cursor-pointer grid-cols-[20px_24px_minmax(0,1fr)] items-center gap-2.5 border-b border-line-soft px-3 py-[9px] last:border-b-0 hover:bg-fill-2"
                    key={page.url}
                  >
                    <Checkbox
                      checked={selected.has(page.url)}
                      disabled={!!busy}
                      onChange={() => togglePage(page.url)}
                    />
                    <span className="text-meta text-ink-faint">{String(index + 1).padStart(2, '0')}</span>
                    <span className="min-w-0">
                      <b className="block overflow-hidden whitespace-nowrap text-ellipsis text-body text-ink">
                        {page.title}
                      </b>
                      <span className="mt-[3px] block overflow-hidden whitespace-nowrap text-ellipsis text-meta text-ink-faint">
                        {path || '/'}
                      </span>
                    </span>
                  </label>
                )
              })}
            </div>
            {discovery.truncated && <p className={importNoteCls}>{t('canvas.pagesTruncated')}</p>}
            {busy === 'importing' && (
              <p className={cn(importNoteCls, 'text-ink')}>{t('canvas.capturingPages', { count: selectedCount })}</p>
            )}
            {error && <FailureLine className="mt-2.5">{error}</FailureLine>}
            <ModalActions className="justify-between">
              <Button
                variant="ghost"
                disabled={!!busy}
                onClick={() => {
                  setDiscovery(null)
                  setError(null)
                }}
              >
                {t('common.back')}
              </Button>
              <Button variant="action" disabled={!!busy || !selectedCount} onClick={importSelected}>
                {busy === 'importing'
                  ? t('canvas.importingCount', { count: selectedCount })
                  : t('canvas.importPages', { count: selectedCount })}
              </Button>
            </ModalActions>
          </>
        )}
      </>
    </Modal>
  )
}

/** Your display name, the identity on your cursor and in the feed. It lives on
 *  the account, so saving it updates the account and rejoins the canvas. */
function RenameSelfModal({ current, onClose }: { current: string; onClose: () => void }) {
  const t = useT()
  const [draft, setDraft] = useState(current)
  const [busy, setBusy] = useState(false)
  const clean = draft.trim()

  function save() {
    if (!clean || clean === current || busy) return onClose()
    setBusy(true)
    authClient.updateUser({ name: clean }).then(
      () => {
        setName(clean)
        location.reload()
      },
      (err: unknown) => {
        console.error(err)
        setBusy(false)
      },
    )
  }

  return (
    <Modal size="sm" onClose={onClose}>
      <>
        <ModalTitle>{t('canvas.displayNameTitle')}</ModalTitle>
        <ModalLede>{t('canvas.displayNameLede')}</ModalLede>
        <Field className="mt-5" label={t('canvas.name')} htmlFor="display-name">
          <Input
            id="display-name"
            autoFocus
            value={draft}
            maxLength={60}
            disabled={busy}
            onChange={(e) => setDraft(e.target.value)}
            onKeyDown={(e) => e.key === 'Enter' && save()}
          />
        </Field>
        <ModalActions>
          <Button variant="ghost" disabled={busy} onClick={onClose}>
            {t('common.cancel')}
          </Button>
          <Button variant="action" disabled={busy || !clean || clean === current} onClick={save}>
            {busy ? t('canvas.saving') : t('canvas.saveName')}
          </Button>
        </ModalActions>
      </>
    </Modal>
  )
}

/* Design sync: mint write-only snippet keys so an app pushes its live screens
   onto this canvas — the import path for products behind SSO/VPN where the
   server-side importer can't go. */

function SyncKeysSection({ canvasId, onBack }: { canvasId: string; onBack: () => void }) {
  const t = useT()
  const [keys, setKeys] = useState<SyncKeyInfo[] | null>(null)
  const [name, setAppName] = useState('')
  const [busy, setBusy] = useState(false)
  const [copiedId, setCopiedId] = useState<string | null>(null)
  /* keys are owner/member-only (durable access) — link-edit visitors get a
     403 and shouldn't see the section at all */
  const [forbidden, setForbidden] = useState(false)

  useEffect(() => {
    api
      .listSyncKeys(canvasId)
      .then(setKeys)
      .catch((e) => {
        if (e instanceof ApiError && e.status === 403) setForbidden(true)
        setKeys([])
      })
  }, [canvasId])

  /* key in the src query string — the one attribute tag managers never strip */
  const snippetFor = (secret: string) =>
    `<script async src="${location.origin}/doop-sync.js?key=${secret}"></` + `script>`

  async function create() {
    if (busy || !name.trim()) return
    setBusy(true)
    try {
      const key = await api.createSyncKey(canvasId, name.trim())
      setKeys((k) => [key, ...(k ?? [])])
      setAppName('')
      posthog.capture('sync_key_created')
    } catch (e) {
      console.error(e)
    }
    setBusy(false)
  }

  function revoke(keyId: string) {
    api.deleteSyncKey(canvasId, keyId).catch(console.error)
    setKeys((k) => k?.filter((x) => x.id !== keyId) ?? null)
  }

  async function copySnippet(key: SyncKeyInfo) {
    await navigator.clipboard.writeText(snippetFor(key.secret))
    setCopiedId(key.id)
    setTimeout(() => setCopiedId(null), 1500)
  }

  if (forbidden) {
    return (
      <>
        <ImportStepHeader
          icon={<AppIcon brand="live-app" size={40} />}
          title={t('canvas.syncTitle')}
          lede={t('canvas.syncForbidden')}
        />
        <ImportStepFooter onBack={onBack} />
      </>
    )
  }
  return (
    <>
      <ImportStepHeader
        icon={<AppIcon brand="live-app" size={40} />}
        title={t('canvas.syncTitle')}
        lede={t('canvas.syncLede')}
      />
      {(keys ?? []).map((k) => (
        <div key={k.id} className="flex flex-col gap-1.5">
          <div className="flex items-center gap-2 text-body">
            <b className="font-medium">{k.name}</b>
            <Note className="mr-auto">
              {k.frames
                ? t('canvas.screens', { count: k.frames })
                : k.lastUsedAt
                  ? t('canvas.synced')
                  : t('canvas.neverSynced')}
            </Note>
            <Button
              variant="bare"
              size="icon-sm"
              className="-mr-1.5 hover:text-danger"
              title={t('canvas.revokeKey')}
              aria-label={t('canvas.revokeKey')}
              onClick={() => revoke(k.id)}
            >
              <XIcon size={14} />
            </Button>
          </div>
          <div className="relative">
            <Textarea
              className="resize-none pr-[84px] md:pr-[84px] font-label text-ink-faint focus:text-ink md:text-meta [word-break:break-all]"
              readOnly
              rows={4}
              value={snippetFor(k.secret)}
              onFocus={(e) => e.target.select()}
            />
            <Button
              size="sm"
              className="absolute top-3 right-3.5 gap-1.5 px-2.5 text-meta"
              onClick={() => copySnippet(k)}
            >
              {copiedId === k.id ? (
                t('canvas.copiedBang')
              ) : (
                <>
                  <CopyIcon className="size-3.5" />
                  {t('common.copy')}
                </>
              )}
            </Button>
          </div>
        </div>
      ))}
      <div className="mt-4 flex flex-col items-stretch gap-2 sm:flex-row">
        <Field className="flex-1" label={t('canvas.appName')} htmlFor="sync-app-name">
          <Input
            id="sync-app-name"
            variant="well"
            inputSize="lg"
            placeholder={t('canvas.appNamePlaceholder')}
            value={name}
            disabled={busy}
            onChange={(e) => setAppName(e.target.value)}
            onKeyDown={(e) => e.key === 'Enter' && create()}
          />
        </Field>
        <Button
          variant="action"
          className="justify-center self-end sm:h-12"
          disabled={busy || !name.trim()}
          onClick={create}
        >
          {t('canvas.createKey')}
        </Button>
      </div>
      <ol className="mt-3 flex flex-col divide-y divide-line-soft rounded-control border border-line">
        {[
          [t('canvas.syncStep1Title'), t('canvas.syncStep1Detail')],
          [t('canvas.syncStep2Title'), t('canvas.syncStep2Detail')],
          [t('canvas.syncStep3Title'), t('canvas.syncStep3Detail')],
        ].map(([title, detail], i) => (
          <li key={title} className="flex gap-3.5 px-3.5 py-3">
            <span className="text-meta text-ink-faint">0{i + 1}</span>
            <span className="min-w-0">
              <b className="block text-body font-medium">{title}</b>
              <span className="text-body text-ink-soft">{detail}</span>
            </span>
          </li>
        ))}
      </ol>
      <ImportStepFooter note={t('canvas.syncNote')} onBack={onBack} />
    </>
  )
}

/* GitHub as an import source: one click installs the doop GitHub App on the
   repos you pick and you land back here on a repo picker — no tokens to
   copy. Pasting a fine-grained PAT stays as the fallback when the app isn't
   configured (self-hosters) or someone prefers it. Credentials stay on the
   server either way — this section only ever sees connection metadata.
   Same durable-access rule as sync keys. */
function GithubSection({
  canvasId,
  installPass,
  installError,
  onReview,
  onBack,
}: {
  canvasId: string
  installPass: string | null
  installError: string | null
  onReview: (connection: GithubConnectionInfo, manifest: RepoManifest) => void
  onBack: () => void
}) {
  const t = useT()
  const [connections, setConnections] = useState<GithubConnectionInfo[] | null>(null)
  const [appEnabled, setAppEnabled] = useState(false)
  const [showTokenForm, setShowTokenForm] = useState(false)
  const [pickerRepos, setPickerRepos] = useState<InstallationRepo[] | null>(null)
  const [repo, setRepo] = useState('')
  const [token, setToken] = useState('')
  const [busy, setBusy] = useState<'connecting' | string | null>(null)
  const [error, setError] = useState<string | null>(installError)
  const [forbidden, setForbidden] = useState(false)

  useEffect(() => {
    api
      .listGithubConnections(canvasId)
      .then(setConnections)
      .catch((e) => {
        if (e instanceof ApiError && e.status === 403) setForbidden(true)
        setConnections([])
      })
    api
      .githubAppInfo()
      .then((info) => setAppEnabled(info.enabled))
      .catch(() => setAppEnabled(false))
  }, [canvasId])

  /* back from GitHub: swap the pass for the repo list */
  useEffect(() => {
    if (!installPass) return
    api
      .listInstallationRepos(canvasId, installPass)
      .then(setPickerRepos)
      .catch((e) => failed(e, translate('canvas.errListRepos')))
  }, [canvasId, installPass])

  function failed(caught: unknown, fallback: string) {
    setError(errorMessage(caught, fallback))
    setBusy(null)
  }

  async function startInstall() {
    if (busy) return
    setBusy('connecting')
    setError(null)
    try {
      const { url } = await api.startGithubInstall(canvasId)
      posthog.capture('github_app_install_started')
      location.href = url
    } catch (e) {
      failed(e, t('canvas.errStartInstall'))
    }
  }

  async function connectInstalledRepo(fullName: string) {
    if (busy || !installPass) return
    setBusy('connecting')
    setError(null)
    try {
      const conn = await api.connectGithub(canvasId, { repo: fullName, pass: installPass })
      setConnections((c) => [conn, ...(c ?? [])])
      setBusy(null)
      posthog.capture('github_repo_connected', { via: 'app' })
    } catch (e) {
      failed(e, t('canvas.errConnectRepo'))
    }
  }

  async function connectRepo() {
    if (busy || !repo.trim() || !token.trim()) return
    setBusy('connecting')
    setError(null)
    try {
      const conn = await api.connectGithub(canvasId, {
        repo: repo.trim(),
        token: token.trim(),
      })
      setConnections((c) => [conn, ...(c ?? [])])
      setRepo('')
      setToken('')
      setBusy(null)
      posthog.capture('github_repo_connected', { via: 'token' })
    } catch (e) {
      failed(e, t('canvas.errConnectRepo'))
    }
  }

  async function analyze(conn: GithubConnectionInfo) {
    if (busy) return
    setBusy(conn.id)
    setError(null)
    try {
      const manifest = await api.analyzeGithub(canvasId, conn.id)
      posthog.capture('github_screens_found', {
        screen_count: manifest.screens.length,
        framework: manifest.framework,
      })
      setBusy(null)
      onReview(conn, manifest)
    } catch (e) {
      failed(e, t('canvas.errAnalysis'))
    }
  }

  function disconnect(connId: string) {
    api.deleteGithubConnection(canvasId, connId).catch(console.error)
    setConnections((c) => c?.filter((x) => x.id !== connId) ?? null)
  }

  /* the picker offers what this canvas has not connected yet */
  const unconnectedRepos = pickerRepos?.filter(
    (r) => !connections?.some((conn) => conn.repo.toLowerCase() === r.fullName.toLowerCase()),
  )

  if (forbidden) {
    return (
      <>
        <ImportStepHeader
          icon={<AppIcon brand="github" size={40} />}
          title={t('canvas.githubTitle')}
          lede={t('canvas.githubForbidden')}
        />
        <ImportStepFooter onBack={onBack} />
      </>
    )
  }
  return (
    <>
      <ImportStepHeader
        icon={<AppIcon brand="github" size={40} />}
        title={t('canvas.githubTitle')}
        lede={t('canvas.githubLede')}
      />
      <div className="mt-[22px] flex flex-col gap-2.5">
        {(connections ?? []).map((conn) => (
          <div key={conn.id} className="flex flex-col gap-1.5">
            <div className="flex items-center gap-2 text-body">
              <b className="min-w-0 overflow-hidden text-ellipsis whitespace-nowrap font-medium">
                {conn.repo}
                <span className="font-normal text-ink-faint">@{conn.branch}</span>
              </b>
              <Note className="mr-auto shrink-0">
                {conn.frames ? t('canvas.screens', { count: conn.frames }) : t('canvas.nothingImported')}
              </Note>
              <Button size="sm" className="px-2.5 text-meta" disabled={!!busy} onClick={() => analyze(conn)}>
                {busy === conn.id ? t('canvas.analyzing') : t('canvas.analyze')}
              </Button>
              <Button
                variant="bare"
                size="icon-sm"
                className="-mr-1.5 hover:text-danger"
                title={t('canvas.disconnectRepo')}
                aria-label={t('canvas.disconnectRepo')}
                onClick={() => disconnect(conn.id)}
              >
                <XIcon size={14} />
              </Button>
            </div>
          </div>
        ))}
        {unconnectedRepos && (
          <div className="flex flex-col gap-1.5 rounded-card bg-fill p-2.5">
            <b className="text-meta text-ink-soft">{t('canvas.pickRepo')}</b>
            {unconnectedRepos.map((r) => (
              <div key={r.fullName} className="flex items-center gap-2 text-body">
                <GithubIcon width={13} height={13} className="shrink-0 text-ink-faint" />
                <span className="min-w-0 flex-1 overflow-hidden text-ellipsis whitespace-nowrap text-meta">
                  {r.fullName}
                  {r.private && <span className="ml-1.5 text-meta text-ink-faint">{t('canvas.private')}</span>}
                </span>
                <Button
                  size="sm"
                  className="px-2.5 text-meta"
                  disabled={!!busy}
                  onClick={() => connectInstalledRepo(r.fullName)}
                >
                  {busy === 'connecting' ? t('canvas.connecting') : t('canvas.connect')}
                </Button>
              </div>
            ))}
            {!unconnectedRepos.length && <Note>{t('canvas.allConnected')}</Note>}
            <div className="flex items-center gap-3 pt-1">
              <Button variant="bare" size="inline" className="text-ink-faint" asChild>
                <a href={`/api/canvases/${canvasId}/github/app/install`} target="_blank" rel="noreferrer">
                  {t('canvas.addRepos')}
                </a>
              </Button>
              {/* asks GitHub again rather than re-reading the pass: an
                  installation made in the other tab is only in a new one */}
              <Button variant="bare" size="inline" className="text-ink-faint" disabled={!!busy} onClick={startInstall}>
                {t('canvas.refreshRepos')}
              </Button>
            </div>
          </div>
        )}
        {appEnabled && !pickerRepos && (
          <Button variant="action" className="justify-center self-start" disabled={!!busy} onClick={startInstall}>
            {busy === 'connecting' ? t('canvas.openingGithub') : t('canvas.connectGithub')}
          </Button>
        )}
        {appEnabled && !showTokenForm && (
          <Button
            variant="bare"
            size="inline"
            className="self-start text-ink-faint"
            onClick={() => setShowTokenForm(true)}
          >
            {t('canvas.pasteToken')}
          </Button>
        )}
        {(!appEnabled || showTokenForm) && (
          <div className="flex flex-col gap-2">
            <div className="flex flex-col items-stretch gap-2 sm:flex-row">
              <Input
                variant="well"
                className="flex-1"
                placeholder={t('canvas.repoPlaceholder')}
                value={repo}
                disabled={!!busy}
                onChange={(e) => {
                  setRepo(e.target.value)
                  setError(null)
                }}
              />
              <Input
                variant="well"
                className="flex-1 font-label"
                type="password"
                placeholder={t('canvas.tokenPlaceholder')}
                value={token}
                disabled={!!busy}
                onChange={(e) => {
                  setToken(e.target.value)
                  setError(null)
                }}
                onKeyDown={(e) => e.key === 'Enter' && connectRepo()}
              />
            </div>
            <Button
              variant="action"
              className="justify-center self-start"
              disabled={!!busy || !repo.trim() || !token.trim()}
              onClick={connectRepo}
            >
              {busy === 'connecting' ? t('canvas.connecting') : t('canvas.connect')}
            </Button>
          </div>
        )}
        {error && <FailureLine className="mt-2.5">{error}</FailureLine>}
      </div>
      <ImportStepFooter
        note={appEnabled ? t('canvas.githubNoteApp') : t('canvas.githubNoteToken')}
        onBack={onBack}
        backDisabled={!!busy}
      />
    </>
  )
}
