import { framePageId } from '../../shared/pages'
import { MAX_LOAD_FRAME_IDS } from '../../shared/frameHtml'
import type { CommentStanding } from '../../shared/comments'
import type { Actor, ClientMessage, Frame, ServerMessage } from '../../shared/types'
import { isPeerViewport } from '../../shared/viewport'
import { roleAllows } from '../../shared/canvasRole'
import { getIdentity } from './identity'
import type { Somebody } from './presence'
import { setConnection } from './connection'
import { useStore } from './store'
import { useMotionStore } from './motion/store'
import { withShownBackgrounds } from './pageEdits'
import { agentBegan, agentEnded, agentWrote, agentsDrawing } from './agentMoves'
import { forgetHands, receiveHand } from './otherHands'
import { isBeforeOurSave } from './pageSaves'
import { receiveRunEvent, receiveRuns } from './runSync'
import { sliderAsksMet } from './sliderAsks'

let socket: WebSocket | null = null
let currentCanvasId: string | null = null
/* joined without a session, as a guest on a link-shared canvas */
let joinedAsGuest = false
let retryTimer: number | null = null
/* the server build this page first connected under; survives reconnects */
let loadedBuild: string | null = null

/* the frames whose HTML this connection has asked for, so a store change
   never asks twice; every `init` starts the count again */
const requested = new Set<string>()
let stopLoading: (() => void) | null = null

export function connect(canvasId: string, guest = false) {
  currentCanvasId = canvasId
  joinedAsGuest = guest
  /* a fresh attempt for a (possibly different) id — any not-found from a
     previous canvas must not leak into this one */
  useStore.getState().setCanvasNotFound(false)
  useStore.getState().setCanvasForbidden(false)
  stopLoading?.()
  stopLoading = watchOpenPage()
  open()
}

export function disconnect() {
  currentCanvasId = null
  if (retryTimer) window.clearTimeout(retryTimer)
  stopLoading?.()
  stopLoading = null
  requested.clear()
  forgetHands()
  setConnection({ room: true })
  socket?.close()
  socket = null
}

/** false when the socket is not open: the message went nowhere */
export function sendWs(msg: ClientMessage): boolean {
  if (socket?.readyState !== WebSocket.OPEN) return false
  socket.send(JSON.stringify(msg))
  return true
}

/** Whether this tab looks at the canvas without an account. */
export const isGuestHere = () => joinedAsGuest

/* the comments whose standing was asked for, and who waits for the word */
const standings = new Map<string, (is?: CommentStanding) => void>()
const STANDING_WAIT_MS = 5000

/** Ask the room where a comment stands, for a guest, who is sent none. Undefined when no
 *  answer comes: the network is gone, or the server is older than this page. */
export function askCommentStanding(id: string): Promise<CommentStanding | undefined> {
  return new Promise((resolve) => {
    if (!sendWs({ type: 'comment:standing', id })) return resolve(undefined)
    const timer = setTimeout(() => standings.get(id)?.(), STANDING_WAIT_MS)
    standings.set(id, (is) => {
      clearTimeout(timer)
      standings.delete(id)
      resolve(is)
    })
  })
}

/** An actor names a tab; the roster knows the account behind it. */
function inRoom(actor: Actor): Somebody {
  return (actor.clientId && useStore.getState().presences[actor.clientId]) || actor
}

/** Ask the room for the HTML of frames that arrived deferred (`htmlDeferred`);
 *  it lands through `mergeFrameHtml`. A frame already asked for is not asked
 *  again. Everything that needs the HTML of a frame off the open page (the
 *  prototype player) calls this; the open page loads itself. */
export function requestFrameHtml(frameIds: readonly string[]) {
  const wanted = frameIds.filter((id) => !requested.has(id))
  for (let i = 0; i < wanted.length; i += MAX_LOAD_FRAME_IDS) {
    const batch = wanted.slice(i, i + MAX_LOAD_FRAME_IDS)
    if (!sendWs({ type: 'frames:load', frameIds: batch })) return
    for (const id of batch) requested.add(id)
  }
}

/* The open page always has its HTML: switching to a page (or landing on one
   by a link, a comment, a followed peer) is what loads it. */
function watchOpenPage(): () => void {
  return useStore.subscribe((s, prev) => {
    const { canvas, activePageId } = s
    if (!canvas || !activePageId || !s.connected) return
    if (canvas === prev.canvas && activePageId === prev.activePageId && s.connected === prev.connected) return
    requestFrameHtml(
      canvas.frames.filter((f) => f.htmlDeferred && framePageId(canvas, f) === activePageId).map((f) => f.id),
    )
  })
}

/* The join says what this client is about to look at, so the room sends that
   page's HTML with the canvas and defers the rest: the page it is on when it
   reconnects, else the page or frame a link names (`?page=`, `?frame=`). */
function joinMessage(canvasId: string, clientId: string, name: string): ClientMessage {
  const open = useStore.getState()
  const link = new URLSearchParams(location.search)
  const pageId = (open.canvas?.id === canvasId ? open.activePageId : null) ?? link.get('page')
  const frameId = link.get('frame')
  return {
    type: 'join',
    canvasId,
    clientId,
    name,
    kind: 'user',
    deferHtml: true,
    ...(pageId ? { pageId } : {}),
    ...(frameId ? { frameId } : {}),
  }
}

function open() {
  if (!currentCanvasId) return
  const proto = location.protocol === 'https:' ? 'wss' : 'ws'
  const s = new WebSocket(`${proto}://${location.host}/ws`)
  socket = s
  const canvasId = currentCanvasId

  s.onopen = () => {
    if (socket !== s) return
    const { clientId, name } = getIdentity()
    /* join first: flipping `connected` makes the Stage announce its camera,
       and the server drops anything sent before the socket has a canvas */
    sendWs(joinMessage(canvasId, clientId, name))
    useStore.getState().setConnected(true)
    setConnection({ room: true })
  }

  s.onmessage = (ev) => {
    if (socket !== s) return
    let msg: ServerMessage
    try {
      msg = JSON.parse(ev.data)
    } catch {
      return
    }
    handle(msg)
  }

  s.onclose = (ev) => {
    /* a superseded socket must not trigger reconnects */
    if (socket !== s) return
    useStore.getState().setConnected(false)
    forgetHands()
    if (joinedAsGuest && (ev.code === 4401 || ev.code === 4403)) {
      /* a guest may not look (any more): App swaps in the sign-in form at
         this same URL, rather than reloading into the same refusal */
      currentCanvasId = null
      useStore.getState().setSignInRequired(true)
      return
    }
    if (ev.code === 4401) {
      /* session expired or missing — reload lands on the sign-in page */
      currentCanvasId = null
      location.reload()
      return
    }
    if (ev.code === 4403) {
      /* the owner locked this canvas, or it was never shared with this
         account — retrying would loop forever. CanvasPage says so and offers
         the way back to Home. */
      currentCanvasId = null
      useStore.getState().setCanvasForbidden(true)
      return
    }
    if (ev.code === 4404) {
      /* no such canvas — a typo'd id, or one that was just deleted. Stop
         retrying (there is nothing to reconnect to) and let CanvasPage show
         a not-found screen instead of an unresponsive, empty canvas UI. */
      currentCanvasId = null
      useStore.getState().setCanvasNotFound(true)
      return
    }
    if (currentCanvasId) {
      setConnection({ room: false })
      retryTimer = window.setTimeout(open, 1200)
    }
  }
}

/** The frame as the room has it after a save of ours, but for a page older than
 *  the one we are saving, or have saved: that one stays on the screen. */
function withOurPage(frame: Frame): Frame {
  const held = useStore.getState().canvas?.frames.find((f) => f.id === frame.id)
  const { html, updatedAt } = frame
  const show = () => useStore.getState().patchFrameLocal(frame.id, { html, updatedAt })
  return held && isBeforeOurSave(frame, show) ? { ...frame, html: held.html, updatedAt: held.updatedAt } : frame
}

function handle(msg: ServerMessage) {
  const s = useStore.getState()
  const me = getIdentity().clientId
  switch (msg.type) {
    case 'init':
      useMotionStore.getState().seed(msg.canvas.compositions ?? [])
      /* a reconnect that lands on a different build means this page is
         running a stale bundle — offer a reload instead of forcing one,
         so in-progress work is never yanked away */
      if (msg.serverBuild !== 'dev') {
        if (loadedBuild === null) loadedBuild = msg.serverBuild
        else if (loadedBuild !== msg.serverBuild) s.setUpdateReady(true)
      }
      {
        const firstJoin = s.canvas?.id !== msg.canvas.id
        /* a new canvas state: nothing asked for before it is still on its way */
        requested.clear()
        s.setCanvas(msg.canvas, msg.pageId)
        /* drops a tool the role does not allow, e.g. on a rejoin after the
         owner turned the link to view-only */
        s.setRole(msg.canvas.role ?? 'edit')
        /* someone who cannot edit came to look: they start on the Hand tool,
         the way Figma opens a file for a viewer. A reconnect keeps their pick. */
        if (firstJoin && !roleAllows(msg.canvas.role ?? 'edit', 'edit')) s.setTool('hand')
      }
      s.setPresences(msg.presences)
      s.setActivity(msg.activity)
      s.setTasks(msg.tasks)
      s.setFeedback(msg.feedback)
      s.setComments(msg.comments)
      s.setUnfinishedComments(msg.unfinishedComments ?? [])
      s.setReviews(msg.reviews ?? [])
      s.setChat(msg.chat)
      receiveRuns(msg.canvas.id, msg.runs ?? [])
      sliderAsksMet(msg.canvas.id, msg.runs ?? [])
      s.setFrameWork({ pendingFrames: msg.pendingFrames ?? {}, streams: msg.streams ?? {} })
      agentsDrawing(msg.streams ?? {})
      s.setDecisions(msg.decisions)
      s.setProposals(msg.proposals)
      break
    case 'frames:html':
      s.mergeFrameHtml(msg.frames)
      break
    case 'role':
      s.setRole(msg.role)
      break
    case 'presence:join':
      if (msg.presence.clientId !== me) s.upsertPresence(msg.presence)
      break
    case 'presence:leave':
      s.removePresence(msg.clientId)
      break
    case 'cursor':
      s.setCursor(msg.clientId, msg.x, msg.y)
      break
    case 'viewport':
      if (isPeerViewport(msg.viewport)) s.setPeerViewport(msg.clientId, msg.viewport)
      break
    case 'editing':
      s.setEditing(msg.clientId, msg.frameId)
      break
    case 'status':
      s.setStatus(msg.clientId, msg.status)
      break
    case 'task':
      s.upsertTask(msg.task)
      break
    case 'feedback':
      s.upsertFeedback(msg.feedback)
      break
    case 'comment':
      s.upsertComment(msg.comment)
      break
    case 'comment:deleted':
      s.removeComment(msg.id)
      break
    case 'comment:standing':
      standings.get(msg.id)?.(msg.is)
      break
    case 'comments:unfinished':
      s.setUnfinishedComments(msg.ids)
      break
    case 'review':
      s.upsertReview(msg.review)
      break
    case 'chat':
      s.upsertChat(msg.message)
      break
    case 'run':
      s.upsertRun(msg.run)
      break
    case 'run:event':
      receiveRunEvent(msg.event)
      break
    case 'run:frame':
      s.markPendingFrame(msg)
      break
    case 'frame:drag':
      s.patchFrameLocal(msg.frameId, {
        x: msg.x,
        y: msg.y,
        width: msg.width,
        height: msg.height,
        ...(msg.rotation !== undefined ? { rotation: msg.rotation } : {}),
      })
      break
    case 'frame:created':
      s.upsertFrame(msg.frame)
      if (msg.actor.clientId !== me) s.flash(msg.frame.id, inRoom(msg.actor))
      break
    case 'frame:updated':
      if (msg.actor.kind === 'agent') agentWrote(msg.frame, msg.actor.name)
      s.upsertFrame(msg.actor.clientId === me ? withOurPage(msg.frame) : msg.frame)
      /* during a live stream the marching border replaces per-chunk flashes */
      if (!msg.annotation && msg.actor.clientId !== me && !s.streams[msg.frame.id])
        s.flash(msg.frame.id, inRoom(msg.actor))
      break
    case 'frame:streaming':
      if (msg.active) agentBegan(msg.frameId, msg.actor.name)
      s.setStream(msg.frameId, msg.active ? { name: msg.actor.name } : null)
      if (!msg.active) agentEnded(msg.frameId)
      break
    case 'frame:lint':
      s.patchFrameLocal(msg.frameId, { lint: msg.lint })
      break
    case 'frame:checks':
      s.patchFrameLocal(msg.frameId, { checks: msg.checks })
      break
    case 'frame:deleted':
      s.removeFrame(msg.frameId)
      break
    case 'canvas:pages':
      if (s.canvas) s.setPages(withShownBackgrounds(s.canvas.id, msg.pages))
      break
    case 'guide':
      s.setGuideLocal(msg.id, msg.guide)
      break
    /* Motion Studio: a page's timeline written or removed, and where each
       collaborator's playhead is */
    case 'composition':
      useMotionStore.getState().setComposition(msg.pageId, msg.composition)
      break
    case 'composition:playhead':
      if (msg.clientId !== me) useMotionStore.getState().setPlayhead(msg)
      break
    case 'slider:pull':
      receiveHand(msg)
      break
    case 'canvas:renamed':
      s.renameCanvasLocal(msg.name)
      break
    case 'canvas:thumbnail':
      s.setThumbnailLocal(msg.frameId)
      break
    case 'component':
      s.setComponentLocal(msg.id, msg.component)
      break
    case 'library':
      s.setLibraryLocal(msg.library)
      break
    case 'guidelines':
      s.setGuidelineLocal(msg.name, msg.doc)
      break
    case 'skill':
      s.setSkillLocal(msg.name, msg.skill)
      break
    case 'tokens':
      s.setTokensLocal(msg.tokens, msg.themes)
      break
    case 'frame-statuses':
      s.setFrameStatusesLocal(msg.statuses)
      break
    case 'reference':
      s.setReferenceLocal(msg.id, msg.reference)
      break
    case 'decision':
      s.pushDecision(msg.decision)
      break
    case 'proposal':
      s.upsertProposal(msg.proposal)
      break
    case 'canvas:deleted':
      /* the room only receives this for the canvas it's viewing */
      location.href = '/'
      break
    case 'activity':
      s.pushActivity(msg.item)
      break
  }
}
