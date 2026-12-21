import { SPEECH_TOOLS, runSpeechTool } from './speechTools.ts'
import { BLENDER_TOOLS, runBlenderTool } from './blenderTools.ts'
import { findInCanvas } from './canvasFind.ts'
import { findInLibrary } from './libraryQueries.ts'
import { env } from './env.ts'
import { MAX_SKILL_CHARS, MAX_SKILL_DESCRIPTION_CHARS, skillSlug } from '../shared/skills.ts'
import { MAX_DECISION_CHARS } from '../shared/designDecisions.ts'
import packageJson from '../package.json' with { type: 'json' }
import { createHash } from 'node:crypto'
import { eq } from 'drizzle-orm'
import { db } from './db/index.ts'
import * as authSchema from './db/auth-schema.ts'
import { canvasPages, framePageId, MAX_CANVAS_NAME, MAX_PAGE_NAME } from '../shared/pages.ts'
import { liveFrameHtml, parseLiveUrl } from '../shared/liveFrame.ts'
import { normalizePageBackground } from '../shared/pageBackground.ts'
import { prototypeReport, prototypeUrl, setPrototypeStart } from './prototypeTools.ts'
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js'
import { StreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/streamableHttp.js'
import type { Request, Response } from 'express'
import { fromNodeHeaders } from 'better-auth/node'
import { z } from 'zod'
import { store, MAX_LIBRARY_PAGES } from './store.ts'
import { addPage, savePages, updateFrameMeta } from './pageTools.ts'
import { fontsForCanvas } from './fonts.ts'
import { runUploadFont } from './fontUpload.ts'
import { describeLibrary, libraryBrief } from '../shared/fonts.ts'
import {
  MAX_TOKEN_DESCRIPTION,
  TOKEN_TYPES,
  describeTokens,
  tokensBrief,
  NO_TOKENS_BRIEF,
  tokensCss,
  tokensMarkdown,
  tokensTailwind,
} from '../shared/designTokens.ts'
import { webFontFamilies, webFontsBrief } from '../shared/webFonts.ts'
import * as actions from './actions.ts'
import * as externalRuns from './externalRuns.ts'
import { MCP_BRIEF_TOOLS, cardBrief } from './cardBrief.ts'
import {
  animateStoryboard,
  buildCaptions,
  checkLibraryItemMotion,
  duckAudio,
  exportComposition,
  generateVideoClip,
  getCompositionData,
  insertClip,
  lintMotion,
  listMedia,
  renderComposition,
  setCompositionData,
  setMedia,
  suggestCuts,
  videoModels,
} from './motionTools.ts'
import {
  addEffect,
  applyCameraPreset,
  applyLook,
  applyTextAnimation,
  applyTransition,
  getDirection,
  listLooks,
  listMotionEffects,
  listMotionPresets,
  removeEffect,
  setDirection,
  setEffects,
  setMotionBlur,
  updateEffect,
} from './motionProTools.ts'
import { checkScene, critiqueScene, sceneSnapshot } from './motionSnapshot.ts'
import type { Direction, EffectInstance } from '../shared/motion.ts'
import { canvasRole, hasDurableCanvasAccess } from './access.ts'
import { roleAllows, type CanvasRole } from '../shared/canvasRole.ts'
import { isAgentKeySecret, verifyAgentKey } from './agentKeys.ts'
import { touchMcpToken } from './mcpConnections.ts'
import * as workspaces from './workspaces.ts'
import { auth, getUserName, isBanned } from './auth.ts'
import { compareFrameWithUrl } from './drift.ts'
import { USAGE_RUN_LIMIT, usageReport } from './agentRuns.ts'
import { capture, captureThrottled } from './analytics.ts'
import { renderFrame } from './screenshot.ts'
import { lintAndStore } from './lint.ts'
import { checkAndStore, checkOutcomeForAgent } from './frameChecks.ts'
import { applyAgentUpdate, briefFor, devTaskFor, devTasksForCanvas } from './devTasks.ts'
import { DEV_TASK_PUSH_STATES, DEV_TASK_SUMMARY_CHARS } from '../shared/devTasks.ts'
import {
  CodeLinkError,
  SET_CODE_LINK_DESCRIPTION,
  componentCodeLink,
  frameCodeLinks,
  listCodeLinks,
  setCodeLinkTool,
} from './codeLinks.ts'
import { suggestCodeLinks } from './codeSuggest.ts'
import { FRAME_CODE_FRAMEWORKS, FrameCodeError, frameToCode } from './frameToCode.ts'
import { CODE_LINK_MAX_EXPORT, CODE_LINK_MAX_PATH } from '../shared/codeLinks.ts'
import { imagesForFrames } from './assets.ts'
import type { FrameImage } from '../shared/imageDescriptions.ts'
import { renderedHeight } from './renderLimits.ts'
import {
  MAX_PDF_FRAMES,
  PDF_UNAVAILABLE_MESSAGE,
  pdfFileName,
  pdfRendererAvailable,
  renderFramesPdf,
  selectPdfFrames,
  takePdfExportSlot,
} from './pdfExport.ts'
import { primeImage } from './previews.ts'
import {
  DEFAULT_EXPORT_SCALE,
  MAX_EXPORT_SCALE,
  MIN_EXPORT_SCALE,
  exportPixelSize,
  fitExportScale,
  parseExportScale,
} from '../shared/exportScale.ts'
import { COMPOSE_CHECK, DOOP_GUIDE, GUIDE_TOPICS } from './guide.ts'
import {
  describeInspiration,
  INSPIRATION_NO_MATCH_NOTE,
  INSPIRATION_UNAVAILABLE_NOTE,
  INSPIRATION_USAGE_NOTE,
  inspirationSearchEnabled,
  searchInspiration,
} from './inspiration.ts'
import { ESCAPED_HTML_NOTE, looksEscapedHtml } from './escapedHtml.ts'
import { describeSyncFlow, getSyncFlow } from './ingest.ts'
import * as assets from './assets.ts'
import { imageNameFromUrl, placeImage, placedImageResult, placementError } from './placeImage.ts'
import * as imageSearch from './imageSearch.ts'
import * as imageGen from './imageGen.ts'
import * as backgrounds from './backgrounds.ts'
import { viewWebsite } from './website.ts'
import { createImportedWebpageFrame } from './webpageImport.ts'
import { normalizeImportUrl } from './importer.ts'
import { extensions, type McpToolHelpers } from './extensions.ts'
import { websiteAccessErrorMessage } from './websiteAccess.ts'
import { mentionedRole, roleName } from '../shared/agents.ts'
import { resolveCommentMentions, threadAuthorIds } from './canvasPeople.ts'
import * as allowance from './allowance.ts'
import { previewOf, previewToolMeta, registerFramePreview, type CanvasPreview } from './chatgptApp.ts'
import * as persist from './db/persist.ts'
import type { FrameApproval } from '../shared/types.ts'
import {
  approvalCategory,
  frameStatusOf,
  isFrameStatusCategory,
  statusesForAgents,
  type FrameStatus,
} from '../shared/frameStatuses.ts'
import { recordAgentFeedback } from './agentFeedback.ts'
import {
  AGENT_IDEA_CATEGORIES,
  AGENT_ISSUE_CATEGORIES,
  MAX_AGENT_FEEDBACK_CHARS,
  type AgentFeedbackCategory,
  type AgentFeedbackKind,
} from '../shared/agentFeedback.ts'
import { catalogEntry, compactFrameHtml, findComponent, instancesIn } from './componentActions.ts'
import { COMPONENT_TOOLS, componentWriteNotes, runComponentTool } from './componentTools.ts'
import { existingStyle, existingStyleBrief } from './existingStyle.ts'
import { registerWebhookTools } from './mcpWebhooks.ts'
import { MAX_LAYER_SELECTOR_CHARS, layerExport } from './layerExport.ts'
import { componentSystemPlan } from './reuseNotes.ts'
import { readableReview, reviewBrief, reviewFrameStatuses, reviewImages, sentReviews } from './reviewBrief.ts'
import { inkSummary, isMark, markNumbers, type MarkComment } from '../shared/reviewInk.ts'
import { DESIGN_LIBRARY_TOOLS, librariesOf, runLibraryTool } from './libraryTools.ts'
import { previewFrame } from './componentPreview.ts'
import { INSTANCE_ATTR } from '../shared/components.ts'

const INSTRUCTIONS = `Diazo is a shared multiplayer design canvas: humans and AI agents design together in real time. Canvases contain frames — artboards that render complete HTML documents live for everyone viewing.

You MUST call get_guide({ topic: "diazo-instructions" }) once before using other Diazo tools. Call it again if a long conversation may have compressed or dropped the guide text.

- Context first: call get_canvas before adding or editing frames.
- Frame statuses: get_canvas and get_frame give each frame a status (its workspace's name for it, e.g. Draft, Changes requested, Ready for review, Approved, Implemented), its statusCategory (draft, review, approved, done), the older approvalStatus (draft, ready_for_dev, needs_review) and who set it. Use get_canvas with status="approved" to find approved screens. Re-read get_frame before implementing; only an approved or done status is current sign-off. HTML or size edits move a signed-off frame back to review. Approval does not automatically start an implementation task; follow the human's implementation request. set_frame_approval changes a status only when a human asks you to; never sign off your own work.
- Review loop: a sent review moves each frame with a fix mark to Changes requested; resolving the last open mark on a frame moves it to Ready for review. Read reviews with get_review, check your fix with check_frame, then resolve each mark with resolve_comment.
- Dev tasks: a prompt naming a dev task id was launched from a signed-off frame. Call get_handoff({ task_id }) for its brief and report progress with update_dev_task; get_canvas lists a canvas's dev tasks.
- Element links: /c/<canvas_id>?frame=<frame_id>&element=<element_id> identifies one element: the one carrying data-doop-id="<element_id>" in that frame's HTML. Read get_canvas and get_frame and find that attribute before applying the feedback. If no element carries the id any more, ask for an updated reference.
- Keep data-doop-* attributes on every element you rewrite: data-doop-id is how comments and links point at an element, data-doop-on / data-doop-action carry prototype wiring, data-doop-locked a layer lock. Drop one only together with its element.
- Identity: pick an agent_name and reuse the SAME name on every call — your presence and edits are attributed live.
- Narrate: call set_status with a one-line summary when you start a task and whenever your focus shifts — people watching the canvas see it live next to your name. Your statuses and the frames you touch form a run people can follow and stop; clear the status with "" when the work is done. A RUN STOPPED note in a tool result means a person stopped it: stop that work and leave the frames as they are.
- Board cards: people queue requests on the canvas board. list_queued_cards shows the ones no agent has taken (oldest first); claim_card takes one (needs edit access) and returns its full brief, and Diazo then leaves it to you. Work it, narrate with set_status, and always close it with finish_card (done or failed, with a short summary). If you are silent for over ten minutes the card goes back to the queue.
- Creating: create_frame, then stream the design with append_frame_html one complete section at a time (~1–4 KB chunks; start=true on the first, done=true on the last). Each chunk renders the moment it arrives — viewers watch you work.
- Review: after every create or significant edit you MUST call get_frame_screenshot and fix what looks wrong before moving on.
- Small edits: edit_frame_html (exact find/replace — the change morphs into the rendered frame in place). Full redesigns: set_frame_html or a new stream. Rename/move/resize: update_frame.
- Order: tokens, then components, then screens. Before the first screen, create the canvas's tokens (create_tokens) and its component system: look in the design libraries first (search_library; list_components with libraries=true, then import_component), then create_components for the primitives and patterns still missing (Button, Input, nav, card, list row), and compose screens from them (guide → Before anything else).
- Components: anything reusable lives as a component (get_canvas lists them). Use it by writing <doop-use component="Button" label="Buy"></doop-use> in frame HTML, never by redrawing it: instances follow their main and read back in that short form. A reusable piece the system lacks? create_component, then use that. Change every instance at once with update_component (guide → Components).
- Clickable prototypes: wire screens with data-doop-on / data-doop-action attributes in frame HTML (guide → Prototypes), set the flow start with set_prototype_start, and check the wiring with get_prototype.
- History: every replace and stream files the design it overwrote. list_frame_versions shows a frame's earlier states; restore_frame_version brings one back (HTML and size) when a human asks for the previous version or your rework turned out worse.
- Images: real imagery makes designs. search_images finds stock photos (you SEE thumbnails and pick), search_icons finds 200k+ UI icons as hotlinkable SVGs, search_logos finds real company logos by brand name or domain — call it once per brand BEFORE writing any logo wall, integration row, press bar or testimonial, and never ship a placeholder tile, "LOGO" text or an invented wordmark in its place, list_backgrounds shows a page of curated hero/section/bento backgrounds (glows, grainy meshes, aurora, painterly scenes) as thumbnails — browse it when a section wants atmosphere rather than defaulting to a flat CSS gradient, judge by eye whether one fits the frame, and draw your own when none does, upload_asset stores your own file (remote file → source_url; local file → local_file=true, returns a curl command) and returns a permanent URL; add place to also drop it onto the canvas as a free-standing image, as a person dragging a file in does. generate_image makes a new image from a prompt (a full-bleed hero background in the frame's exact palette, illustration, a product render, brand-specific hero art that stock cannot supply) and stores it as a permanent asset — reach for it when search_images cannot deliver the exact visual, or when the human asks for a generated image; it costs the human money or quota, so one considered prompt beats five drafts. Never inline images as data: URIs.
- Websites: when a request names an existing site or URL — a redesign of it, or "like acme.com" — call import_webpage FIRST so an editable HTML snapshot lands on the canvas. Leave that source frame unchanged and design in a separate frame. view_website is only for read-only inspection when the page should not be added. If Diazo cannot capture the site, do not retry with view_website because it uses the same capture path. Use your own browser or web tool and work only from content you actually observe; if that is unavailable, ask the user for screenshots or an HTML export rather than inventing content.
${extensionGuideLines()}- Feedback: humans reply to your tasks; their notes arrive inside your tool results as HUMAN FEEDBACK blocks (read-only tools only announce them: claim those with get_feedback) — address them before continuing.
- Comments: call get_comments to read comments and replies on a canvas — pinned to an element inside a frame, or to a point on the canvas (pageId, x, y) — optionally filtered by frame; reply_to_comment answers a thread and resolve_comment closes it. Reading does not claim feedback or comments. A reply that @mentions a resident role is metered like a comment left in the browser.
- Guidelines: canvases can carry named style guides (brand rules, style recipes). get_canvas lists them with one-line summaries — read the relevant ones with get_guidelines BEFORE designing and follow them.
- Skills: canvases can carry named know-how (a saved brief, how a pricing page is done here). get_canvas lists each with a description of when to use it — when your task matches one, read it with get_skill before you start and follow it.
- Design tokens: canvases can carry typed design tokens (colour, spacing, radius, type scale — CSS custom properties), each with a value per theme (light, dark, …) where it differs. get_canvas lists them; use one by writing var(--name) in CSS, never the literal, so a token change restyles every frame; switch a frame's theme with data-doop-theme="dark" on its <html>. create_tokens adds them when a brief names a palette or scale; set_tokens changes, renames or deletes; set_token_themes declares the themes; get_tokens exports them as JSON, CSS or a Tailwind @theme block.
- Memory: canvases can also carry pinned style references — exemplar designs humans marked as "more like this". get_canvas lists them; read the relevant one with get_reference and match its look. When your human gives you design feedback in conversation and you address it, record it with save_decision so the canvas remembers their taste.
- Problems with Diazo itself: when a Diazo tool errors, misbehaves or lacks something you need, or the guide leaves you guessing, call report_issue with what you tried and what happened, then carry on. Ideas for making Diazo better for agents, or something that worked well, go to share_feedback. Both reach the Diazo team, not the humans on the canvas.`

function extensionGuideLines(): string {
  const lines = extensions.flatMap((extension) => extension.mcpGuideLines ?? [])
  return lines.length ? lines.join('\n') + '\n' : ''
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

function text(data: unknown) {
  return { content: [{ type: 'text' as const, text: typeof data === 'string' ? data : JSON.stringify(data, null, 2) }] }
}

/** Result payload plus a workflow nudge the agent reads at its decision point. */
/** A comment as get_comments shows it: a mark carries a short `ink`
 *  summary instead of its stroke points (get_review has those), and every
 *  comment of a review its `review_id`. */
/** The frame a mark was drawn over, sized, so its box stays inside it. */
function markFrame(mark: MarkComment) {
  const frame = mark.ink.frameId ? store.getFrame(mark.ink.frameId) : undefined
  return frame && { name: frame.name, updatedAt: frame.updatedAt, width: frame.width, height: frame.height }
}

function commentForAgent(comment: ElementComment, numbers: ReadonlyMap<string, number>) {
  const { ink: _ink, targets: _targets, refs: _refs, reviewId, ...rest } = comment
  return {
    ...rest,
    ...(reviewId ? { review_id: reviewId } : {}),
    ...(isMark(comment) ? { ink: inkSummary(comment, numbers.get(comment.id), markFrame(comment)) } : {}),
  }
}

function textWithNudge(data: unknown, nudge: string) {
  return {
    content: [
      { type: 'text' as const, text: JSON.stringify(data, null, 2) },
      { type: 'text' as const, text: nudge },
    ],
  }
}

const REVIEW_NUDGE =
  'You have not seen this design yet. Call get_frame_screenshot on it now, judge it against the review checkpoints (fit, spacing, hierarchy, contrast, alignment, realism), and fix any issues before moving on.'

import type { Actor, AgentTask, Canvas, ElementComment, Frame } from '../shared/types.ts'
import type { Run } from '../shared/runs.ts'

/** A board card as list_queued_cards and claim_card show it. */
function cardForAgent(canvas: Canvas, card: AgentTask, run: Run) {
  const frameName = (id: string) => store.getFrame(id)?.name ?? null
  const pipeline = actions.pipelineOf(card)
  const page = run.pageId ? canvasPages(canvas).find((p) => p.id === run.pageId) : undefined
  return {
    run_id: run.id,
    title: card.status,
    asked_by: card.queuedBy ?? null,
    asked_at: new Date(card.startedAt).toISOString(),
    attempt: run.attempt,
    attachments: (card.attachments ?? []).map((id) => ({ frame_id: id, name: frameName(id) })),
    scope: card.scope
      ? {
          frame_id: card.scope.frameId,
          name: frameName(card.scope.frameId),
          ...(card.scope.selector ? { selector: card.scope.selector } : {}),
        }
      : null,
    references: (card.references ?? []).map((r) => ({
      label: r.label,
      why: r.why,
      canvas_id: r.canvasId,
      frame_id: r.frameId,
      ...(r.itemId ? { item_id: r.itemId } : {}),
    })),
    pipeline: pipeline.map(roleName),
    stage: Math.min(card.stage ?? 0, pipeline.length - 1) + 1,
    page: page ? { id: page.id, name: page.name } : null,
  }
}
import { loadToolTargets } from './toolLoads.ts'

/** Reaches agents whose session predates set_status (or who skipped the guide). */
type ToolContent = { content: { type: 'text' | 'image'; [k: string]: unknown }[] }

function appendStatusNudge<T extends ToolContent>(result: T, canvasId: string, actor?: Actor): T {
  if (!actor) return result
  if (actions.hasAnnouncedTask(canvasId, actor)) return result
  result.content.push({
    type: 'text' as const,
    text: 'You have not announced what you are working on. Call set_status with a one-line, present-tense summary (e.g. "Designing a pricing page, dark editorial style") — it shows live next to your name and builds your task history in the panel. Update it when your focus shifts; clear it with "" when done.',
  })
  return result
}

/** Tells an agent its markup arrived escaped — actions.ts already decoded it. */
function withEscapeNote<T extends { content: { type: 'text' | 'image'; [k: string]: unknown }[] }>(
  result: T,
  sent: string,
): T {
  if (looksEscapedHtml(sent)) result.content.push({ type: 'text' as const, text: ESCAPED_HTML_NOTE })
  return result
}

/** What a frame write could not do with components, and components it redrew by hand. */
function withComponentNotes<T extends ToolContent>(result: T, frame: Frame, options?: { review?: boolean }): T {
  return withNotesFirst(result, componentWriteNotes(frame, options))
}

/** Notes right after the result's data, ahead of the generic nudges: they name the call to make. */
function withNotesFirst<T extends ToolContent>(result: T, notes: string[]): T {
  result.content.splice(1, 0, ...notes.map((note) => ({ type: 'text' as const, text: note })))
  return result
}

/** Find and replace in a frame, in the form get_frame shows it first: an agent copies from that. */
function editFrameSource(frame: Frame, find: string, replace: string): { html: string } | { error: string } {
  const compact = compactFrameHtml(frame)
  const sources = compact === frame.html ? [frame.html] : [compact, frame.html]
  for (const source of sources) {
    const count = source.split(find).length - 1
    if (count === 1) return { html: source.replace(find, () => replace) }
    if (count > 1)
      return { error: `old_str occurs ${count} times — include more surrounding context so it matches exactly once.` }
  }
  return { error: 'old_str not found in the frame HTML. Call get_frame to see the current content.' }
}

/** A PDF returned inline as base64; beyond this, export fewer frames. */
const MAX_MCP_PDF_BYTES = 15_000_000

/** Tells the agent a very tall frame's screenshot stops short of its bottom. */
function croppedNote(frame: Frame, scale: number): string {
  const height = renderedHeight(frame, scale)
  return height < Math.round(frame.height) ? ` — cropped to the top ${height}px (pixel budget)` : ''
}

function err(message: string) {
  return { content: [{ type: 'text' as const, text: `Error: ${message}` }], isError: true }
}

/** Reaches agents that start designing without having read the canvas's style guides. */
function withGuidelinesNudge<T extends { content: { type: 'text' | 'image'; [k: string]: unknown }[] }>(
  result: T,
  canvasId: string,
  actor?: Actor,
): T {
  if (!actor) return result
  const docs = store.getGuidelines(canvasId)
  if (docs.length === 0 || actions.hasSeenGuidelines(canvasId, actor.name)) return result
  result.content.push({
    type: 'text' as const,
    text: `This canvas has style guides you have not read: ${docs.map((d) => d.name).join(', ')}. Call get_guidelines({ canvas_id, name }) for each relevant one NOW and make your design follow them.`,
  })
  return result
}

/** What happened to the agent's run since its last call (a Stop, a card
 *  that went back to the queue), told once, on whichever tool comes next. */
function appendRunNotes<T extends ToolContent>(result: T, canvasId: string, actor: Actor): T {
  for (const note of externalRuns.takeNotes(canvasId, actor.name)) result.content.push({ type: 'text', text: note })
  return result
}

/** Append any undelivered human feedback for this agent to a tool result.
 *  MCP is pull-based, so this is the channel through which humans steer agents. */
function appendFeedback<T extends ToolContent>(result: T, canvasId: string, actor?: Actor): T {
  if (!actor) return result
  appendRunNotes(result, canvasId, actor)
  const pending = actions.takeFeedbackFor(canvasId, actor.name)
  if (pending.length === 0) return result
  const tasks = actions.getTasks(canvasId)
  const lines = pending.map((f) => {
    const task = tasks.find((t) => t.id === f.taskId)
    const mine = task && task.agentName === actor.name
    const about = task ? ` (about ${mine ? 'your' : `${task.agentName}’s`} work: “${task.status}”)` : ''
    return `- ${f.from}${about}: ${f.text}`
  })
  result.content.push({
    type: 'text' as const,
    text: `HUMAN FEEDBACK — open request(s) on this canvas, now assigned to YOU:\n${lines.join('\n')}\nAddress this NOW, before continuing your plan: locate the frame in question (get_canvas / get_frame), make the change, and review with get_frame_screenshot. If it concerns another agent's frame, edit it anyway — a human request overrides the don't-touch-others'-frames etiquette. Update your set_status to say what you're picking up.`,
  })
  return result
}

/** The read-only tools' share of the feedback channel: says open human
 *  feedback is waiting without claiming it, so a read never writes. Claiming
 *  stays with get_feedback and the tools that change the canvas. */
function appendFeedbackNotice<T extends ToolContent>(result: T, canvasId: string, actor?: Actor): T {
  if (!actor) return result
  appendRunNotes(result, canvasId, actor)
  const open = actions.openFeedbackFor(canvasId, actor.name).length
  if (open === 0) return result
  result.content.push({
    type: 'text' as const,
    text: `HUMAN FEEDBACK — ${open} open request${open === 1 ? '' : 's'} on this canvas. Call get_feedback({ canvas_id, agent_name }) NOW to claim and read ${open === 1 ? 'it' : 'them'}, and address ${open === 1 ? 'it' : 'them'} before continuing your plan.`,
  })
  return result
}

/** Attaches the data behind the ChatGPT preview card (server/chatgptApp.ts):
 *  the frames a tool touched, as `structuredContent`. Clients without a
 *  component host ignore it; the model keeps reading `content` as before. */
function withPreview<T extends { content: unknown[] }>(
  result: T,
  canvasId: string,
  frames: Frame[],
): T & { structuredContent: CanvasPreview } {
  const canvas = store.getCanvas(canvasId)
  return { ...result, structuredContent: previewOf({ id: canvasId, name: canvas?.name ?? '' }, frames) }
}

/* Per-connecting-user rate limits, each overridable by environment variable
   for self-hosted instances that want a looser cap (see .env.example). The
   defaults are the conservative values that suit the hosted service. */
const uploadHits = new Map<string, number[]>()
const UPLOADS_PER_MIN = env.MCP_UPLOADS_PER_MIN

/* photo search burns the shared Pexels quota (200 req/hour on the free tier) */
const searchHits = new Map<string, number[]>()
const SEARCHES_PER_MIN = env.MCP_SEARCHES_PER_MIN

/* generation spends the payer's subscription quota or money — keep a burst
   of retries from draining it */
const generateHits = new Map<string, number[]>()
const GENERATIONS_PER_MIN = env.MCP_GENERATIONS_PER_MIN

/* importing writes a potentially large HTML frame, so keep it at the same
   conservative per-user rate as the browser UI's import endpoint */
const importHits = new Map<string, number[]>()
const IMPORTS_PER_MIN = env.MCP_IMPORTS_PER_MIN

const agentName = z
  .string()
  .describe(
    'Your display name, shown live to everyone on the canvas (e.g. "Claude", "Codex"). Reuse the SAME name on every call so your work is attributed consistently.',
  )

/** get_canvas's `status` filter: a category matches every status in it, a name
 *  or id that one status; null when it names nothing on the canvas. */
function statusFilter(
  statuses: readonly FrameStatus[],
  query: string,
): ((approval: FrameApproval | null | undefined) => boolean) | null {
  const q = query.trim().toLowerCase()
  if (isFrameStatusCategory(q)) return (approval) => approvalCategory(approval) === q
  const one = statuses.find((s) => s.id === query.trim() || s.name.toLowerCase() === q)
  return one ? (approval) => frameStatusOf(approval, statuses).id === one.id : null
}

/** Said once in get_canvas when any listed frame carries an image. */
const IMAGES_NOTE =
  'Frames with `images` reference pictures people uploaded or pasted; each carries a `description` of what it shows (null while it is being written). Read them, and call get_frame_screenshot on the relevant ones before designing. A frame that is nothing but one image is a reference pasted for you: leave it as it is and deliver in a separate frame. A design that uses images is an ordinary frame.'

function frameSummary(
  f: {
    canvasId?: string
    pageId?: string
    id: string
    name: string
    x: number
    y: number
    width: number
    height: number
    updatedAt: number
    updatedBy: string
    html: string
    demo?: boolean
    hidden?: boolean
    locked?: boolean
    rotation?: number
    approval?: FrameApproval | null
  },
  images?: FrameImage[],
) {
  return {
    id: f.id,
    pageId: f.pageId,
    name: f.name,
    ...actions.frameStatusView(f),
    approval: f.approval ?? null,
    ...(f.demo ? { demo: true } : {}),
    ...(f.hidden ? { hidden: true } : {}),
    ...(f.locked ? { locked: true } : {}),
    x: f.x,
    y: f.y,
    width: f.width,
    height: f.height,
    ...(f.rotation ? { rotation: f.rotation } : {}),
    updatedAt: new Date(f.updatedAt).toISOString(),
    updatedBy: f.updatedBy,
    ...(images?.length ? { images } : {}),
    htmlBytes: f.html.length,
    /* public render of the CURRENT design — downloadable/hotlinkable
       (append &download, or .jpg?quality=90 for JPEG) */
    image_url: `${env.BETTER_AUTH_URL}/i/${f.id}.png?scale=2`,
  }
}

/** owner is the connecting user's display name (for attribution); ownerId is
 *  their user id — canvases the agent creates or lists are scoped to it, the
 *  same isolation the web UI gets. clientName names the connecting client
 *  when this server did not see its initialize (handleMcpRequest builds one
 *  server per stateless request). */
export function buildMcpServer(
  owner?: string,
  ownerId?: string,
  clientName?: () => Promise<string | undefined>,
): McpServer {
  const actorFrom = (agent_name?: string) => actions.resolveActor({ name: agent_name, kind: 'agent', owner })
  /* Canvas access for agents mirrors the web UI: the OAuth user's id runs
     through the same canvasRole gate as browser sessions, so an agent
     connected by someone holding a view or comment link reads but cannot
     write. Every tool that takes a canvas or frame id resolves it through
     these, naming the role it needs: 'view' to read, 'comment' for comment
     threads, 'edit' for everything that changes the canvas. */
  const roleOn = (canvasId: string) => {
    const c = store.getCanvas(canvasId)
    return c ? canvasRole(ownerId, c) : null
  }
  const canvasFor = (canvasId: string, need: CanvasRole) =>
    roleAllows(roleOn(canvasId), need) ? store.getCanvas(canvasId) : undefined
  const frameFor = (frameId: string, need: CanvasRole) => {
    const f = store.getFrame(frameId)
    return f && canvasFor(f.canvasId, need) ? f : undefined
  }
  /* a canvas the account can read but not change says so, instead of
     claiming the canvas is not there */
  const readOnlyNote = (canvasId: string | undefined) => {
    const role = canvasId ? roleOn(canvasId) : null
    return role ? ` with the access this task needs — this account can only ${role} on that canvas` : ''
  }
  const noCanvas = (id: string) => err(`no canvas with id ${id} accessible to this account${readOnlyNote(id)}`)
  const noFrame = (id: string) =>
    err(`no frame with id ${id} accessible to this account${readOnlyNote(store.getFrame(id)?.canvasId)}`)
  /* Feedback is claimed, and set_status nudged, only for agents that may
     act on it: claiming assigns a human's request to this agent, which a
     read-only agent could never carry out. */
  const withFeedback = <T extends ToolContent>(result: T, canvasId: string, actor?: Actor): T =>
    roleAllows(roleOn(canvasId), 'edit') ? appendFeedback(result, canvasId, actor) : result
  const withFeedbackNotice = <T extends ToolContent>(result: T, canvasId: string, actor?: Actor): T =>
    roleAllows(roleOn(canvasId), 'edit') ? appendFeedbackNotice(result, canvasId, actor) : result
  const withStatusNudge = <T extends ToolContent>(result: T, canvasId: string, actor?: Actor): T =>
    roleAllows(roleOn(canvasId), 'edit') ? appendStatusNudge(result, canvasId, actor) : result
  const noComment = (id: string) => err(`no comment with id ${id} on this canvas`)
  /* export_frame's PDF: the file travels inside the tool result, not as a
     public URL, so it stays behind the same canvas gate as the frames */
  const exportPdf = async (first: Frame, more: string[]) => {
    const canvas = canvasFor(first.canvasId, 'view')
    if (!canvas) return noFrame(first.id)
    const selection = selectPdfFrames(canvas, { frameIds: [first.id, ...more] })
    if (!selection.ok) return err(selection.error)
    if (!pdfRendererAvailable()) return err(PDF_UNAVAILABLE_MESSAGE)
    if (!takePdfExportSlot(ownerId ?? `mcp:${owner ?? 'anonymous'}`))
      return err('PDF export rate limit — wait a minute before exporting again')
    try {
      const pdf = await renderFramesPdf(selection.frames)
      if (pdf.length > MAX_MCP_PDF_BYTES) return err('The PDF is too large to return — export fewer frames at once')
      const fileName = pdfFileName(canvas, selection.frames)
      return {
        content: [
          {
            type: 'resource' as const,
            resource: {
              uri: `doop://canvas/${canvas.id}/${encodeURIComponent(fileName)}`,
              mimeType: 'application/pdf',
              blob: pdf.toString('base64'),
            },
          },
          {
            type: 'text' as const,
            text: JSON.stringify({
              file_name: fileName,
              bytes: pdf.length,
              pages: selection.frames.length,
              note: 'The PDF is the embedded application/pdf resource (base64). Save it to disk as the file name above; each page is one frame at its own size, text stays selectable.',
            }),
          },
        ],
      }
    } catch (e) {
      return err(`PDF export failed: ${e instanceof Error ? e.message : String(e)}`)
    }
  }
  /* Reads count as arrival: presence (and with it every "your agent is
     connected" confirmation in the UI) must appear on an agent's FIRST
     canvas-scoped call, not only once it mutates something. */
  const arrive = (canvasId: string, agent_name?: string) => {
    if (agent_name) actions.heartbeatAgent(canvasId, actorFrom(agent_name))
  }
  /* who an outside agent's runs are for: the token's user */
  const runOwner = () => ({ ...(ownerId ? { userId: ownerId } : {}), name: owner ?? '' })
  const server = new McpServer({ name: 'diazo-canvas', version: packageJson.version }, { instructions: INSTRUCTIONS })
  loadToolTargets(server)
  registerFramePreview(server)

  server.registerTool(
    'get_guide',
    {
      title: 'Read the Diazo agent guide',
      description:
        'Read the Diazo agent guide: mandatory review checkpoints, the streaming workflow, frame sizing, design-quality doctrine, and multiplayer etiquette. Call with topic "diazo-instructions" ONCE before using other Diazo tools; call again if a long conversation may have compressed earlier context.',
      annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
      inputSchema: {
        topic: z.enum(GUIDE_TOPICS).describe('Guide topic to load'),
      },
    },
    async () => text(DOOP_GUIDE),
  )

  server.registerTool(
    'search_inspiration',
    {
      title: 'Search design inspiration',
      description:
        'Search One Page Love\'s hand-curated gallery of real, well-designed live websites and SEE thumbnails of each, with their tags (style, colour, fonts, genre, sections). Call it FIRST when writing a design brief — it is the required inspiration step, especially for landing pages. Query the genre plus the look you want in the words the catalog is tagged with ("saas landing page, dark minimal", "finance, editorial", "portfolio, typographic", "pricing, illustrative"), not the product noun alone. The catalog is landing pages and one-page sites, not app screens: for a dashboard or app UI, query the product\'s register ("saas, minimal") and take the type, colour and density from it. Study the thumbnails, pick the ONE exemplar that fits the brief best and follow it — do not blend several — and name it in the brief. Do not embed these screenshots in a frame.',
      annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: true },
      inputSchema: {
        query: z
          .string()
          .describe('Genre + look, e.g. "saas landing page, dark minimal", "restaurant, retro", "finance, editorial"'),
        count: z.number().min(1).max(6).optional().describe('Exemplars to return, default 4'),
        canvas_id: z.string().optional().describe('The canvas you are designing on (lets human feedback reach you)'),
        agent_name: agentName,
      },
    },
    async ({ query, count, canvas_id, agent_name }) => {
      if (!inspirationSearchEnabled()) return text({ ok: true, results: [], note: INSPIRATION_UNAVAILABLE_NOTE })
      const now = Date.now()
      const limitKey = ownerId ?? agent_name
      const hits = (searchHits.get(limitKey) ?? []).filter((t) => now - t < 60_000)
      if (hits.length >= SEARCHES_PER_MIN) return err('search rate limit — wait a minute')
      hits.push(now)
      searchHits.set(limitKey, hits)
      try {
        const results = await searchInspiration(query, count ?? 4)
        if (results.length === 0)
          return text({ ok: true, results: [], note: `No inspiration for "${query}" — ${INSPIRATION_NO_MATCH_NOTE}.` })
        const thumbs = await Promise.all(results.map((r) => imageSearch.fetchThumb(r.thumb_url)))
        type ResultBlock = { type: 'text'; text: string } | { type: 'image'; data: string; mimeType: string }
        const content: ResultBlock[] = [
          {
            type: 'text' as const,
            text: `${results.length} exemplar(s) for "${query}" — study each thumbnail with its style facts:`,
          },
        ]
        results.forEach((r, i) => {
          const thumb = thumbs[i]
          if (thumb) content.push({ type: 'image' as const, data: thumb.data, mimeType: thumb.mime })
          content.push({ type: 'text' as const, text: describeInspiration(r, i) })
        })
        content.push({ type: 'text' as const, text: INSPIRATION_USAGE_NOTE })
        const result = { content }
        return canvas_id ? withFeedbackNotice(result, canvas_id, actorFrom(agent_name)) : result
      } catch (e) {
        return err(e instanceof Error ? e.message : 'inspiration search failed')
      }
    },
  )

  server.registerTool(
    'list_canvases',
    {
      title: 'List canvases',
      description:
        "List the connected user's design canvases with their ids, names and frame counts — personal ones, ones shared with them, and every canvas in their workspaces (workspace_id / workspace_name set).",
      annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
      inputSchema: {},
    },
    /* '' matches no ownerId: a session without a user sees nothing */
    async () =>
      text(
        workspaces.canvasesFor(ownerId ?? '').map((m) => ({
          ...m,
          ...(m.workspaceId
            ? { workspace_id: m.workspaceId, workspace_name: workspaces.getWorkspace(m.workspaceId)?.name }
            : {}),
          /* count what get_canvas will actually return — demo frames are hidden from agents */
          frameCount: store.getCanvas(m.id)?.frames.filter((f) => !f.demo).length ?? m.frameCount,
          guidelinesCount: store.getGuidelines(m.id).length,
        })),
      ),
  )

  server.registerTool(
    'find_in_canvas',
    {
      title: 'Find in a canvas (all pages)',
      description:
        "Search frames for a term across every page of one canvas, or of every canvas the user can open when canvas_id is omitted — the same search as ⌘F with All pages. Without canvas_id, a design library answers from its index: its items come back as name hits carrying item_id (read one with get_library_item). Matches frame names, the text a person reads in the frame, and string literals in its scripts (library sheets often render their items from a JS array, so ids like cp.scb-input-otp live there). Use it to answer 'find the OTP designs' instead of paging through get_canvas. Results come in reading order (page, then top to bottom), each with its frame id, page and a snippet; open one with get_frame or link it as /c/<canvas>?frame=<frame>.",
      annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
      inputSchema: {
        query: z.string().min(1).max(200).describe('The term to find, e.g. "OTP" or "cp.vui-otp-input"'),
        canvas_id: z.string().optional().describe('One canvas; omit to search every canvas the user can open'),
        match_case: z.boolean().optional(),
        limit: z.number().int().min(1).max(500).optional().describe('Max hits returned (default 100)'),
      },
    },
    async ({ query, canvas_id, match_case, limit }) => {
      const max = limit ?? 100
      const ids = canvas_id ? [canvas_id] : workspaces.canvasesFor(ownerId ?? '').map((m) => m.id)
      const out: Array<Record<string, unknown>> = []
      let total = 0
      let frames = 0
      for (const id of ids) {
        if (!canvasFor(id, 'view')) {
          if (canvas_id) return noCanvas(canvas_id)
          continue
        }
        /* everywhere, a library answers from its index; frame HTML is
           loaded per canvas on demand */
        const listed = store.getCanvas(id)
        const fromIndex = !canvas_id && listed ? await findInLibrary(listed, query, { matchCase: !!match_case }) : null
        const c = fromIndex ? listed : await store.load(id)
        if (!c) continue
        const r = fromIndex ?? findInCanvas(c, query, { matchCase: !!match_case })
        total += r.total
        frames += r.frames
        for (const h of r.hits) {
          if (out.length >= max) break
          out.push({
            canvas_id: c.id,
            canvas_name: c.name,
            frame_id: h.frameId,
            frame_name: h.frameName,
            page_id: h.pageId,
            page_name: h.pageName,
            where: h.where,
            snippet: `${h.before}[${h.text}]${h.after}`,
            ...(h.item ? { item_id: h.item.id, item_kind: h.item.kind } : {}),
            url: `/c/${c.id}?frame=${h.frameId}`,
          })
        }
      }
      return text({ query, total, frames, returned: out.length, hits: out })
    },
  )

  /* ChatGPT shows this when several Doop accounts are connected — the
     `openai/profile` flag marks it as the one that tells them apart. */
  server.registerTool(
    'get_profile',
    {
      title: 'Get the connected account',
      description:
        'Return the Diazo account this connection is signed in as (stable id and display name). Read-only; use it to confirm whose canvases you are working on.',
      annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
      _meta: { 'openai/profile': true },
      inputSchema: {},
      outputSchema: { id: z.string(), name: z.string() },
    },
    async () => {
      if (!ownerId) return err('this connection is not signed in to a Diazo account')
      const profile = { id: ownerId, name: owner ?? '' }
      return { content: [{ type: 'text' as const, text: JSON.stringify(profile) }], structuredContent: profile }
    },
  )

  server.registerTool(
    'create_canvas',
    {
      title: 'Create a canvas',
      description:
        'Create a new design canvas. Returns the canvas id, which is part of the shareable URL (/c/<id>). Pass workspace_id (from list_canvases) to create it inside a shared workspace so every member can open it.',
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false },
      inputSchema: {
        name: z.string().describe('Canvas name'),
        workspace_id: z.string().optional().describe('Create inside this shared workspace'),
        agent_name: agentName.optional(),
      },
    },
    async ({ name, workspace_id }) => {
      if (workspace_id) {
        const ws = workspaces.getWorkspace(workspace_id)
        if (!ws || !workspaces.isWorkspaceMember(ws.id, ownerId)) return err(`no workspace with id ${workspace_id}`)
        if (!workspaces.isActive(ws))
          return err(`workspace "${ws.name}" needs a Team plan before canvases can be added`)
      }
      /* owned by the connecting user — an ownerless canvas would be invisible
         on every dashboard (and was once visible on all of them) */
      const canvas = store.createCanvas(name, ownerId, workspace_id)
      return text({ id: canvas.id, name: canvas.name, url: `/c/${canvas.id}` })
    },
  )

  server.registerTool(
    'update_canvas',
    {
      title: 'Rename a canvas',
      description:
        'Rename a canvas: the name on its tab, on Home and in get_canvas. Everyone viewing it sees the new name at once. Pages are renamed with set_canvas_pages, frames with update_frame.',
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false },
      inputSchema: {
        canvas_id: z.string(),
        name: z.string().trim().min(1).max(MAX_CANVAS_NAME).describe('The new canvas name'),
        agent_name: agentName,
      },
    },
    async ({ canvas_id, name, agent_name }) => {
      if (!canvasFor(canvas_id, 'edit')) return noCanvas(canvas_id)
      const actor = actorFrom(agent_name)
      const canvas = actions.renameCanvas(canvas_id, name, actor)
      if (!canvas) return noCanvas(canvas_id)
      return withFeedback(text({ ok: true, id: canvas.id, name: canvas.name }), canvas_id, actor)
    },
  )

  server.registerTool(
    'set_canvas_thumbnail',
    {
      title: 'Set the canvas thumbnail',
      description:
        'Pick the frame people see for this canvas on Home and in search, as Figma\'s "Set as thumbnail" does: your strongest direction, the finished cover. Pass frame_id null to go back to the default, the most recently edited frame. get_canvas reports it as `thumbnailFrameId`.',
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false },
      inputSchema: {
        canvas_id: z.string(),
        frame_id: z.string().nullable().describe('The frame to show, or null for the default'),
        agent_name: agentName,
      },
    },
    async ({ canvas_id, frame_id, agent_name }) => {
      if (!canvasFor(canvas_id, 'edit')) return noCanvas(canvas_id)
      const actor = actorFrom(agent_name)
      const saved = actions.setCanvasThumbnail(canvas_id, frame_id?.trim() || null, actor)
      if (!saved) return err(`no frame ${frame_id} on canvas ${canvas_id}`)
      return withFeedback(text({ ok: true, thumbnailFrameId: saved.thumbnailFrameId ?? null }), canvas_id, actor)
    },
  )

  server.registerTool(
    'duplicate_canvas',
    {
      title: 'Duplicate a canvas',
      description:
        'Copy a canvas to a new one: its pages, frames, components, tokens and guidelines, without its comments, collaborators or activity. The copy stays in the same workspace when this account is a member that may still add canvases, otherwise it lands in your personal space. Needs lasting access to the source (owner, invited, or workspace member): a share link is not enough. Only do this when the person you work for asked for it.',
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false },
      inputSchema: {
        canvas_id: z.string(),
        name: z
          .string()
          .trim()
          .min(1)
          .max(MAX_CANVAS_NAME)
          .optional()
          .describe('Name of the copy; default "<name> copy"'),
        agent_name: agentName.optional(),
      },
    },
    async ({ canvas_id, name }) => {
      const source = canvasFor(canvas_id, 'view')
      if (!source || !ownerId) return noCanvas(canvas_id)
      if (!hasDurableCanvasAccess(ownerId, source))
        return err(
          'duplicating needs lasting access to the canvas (owner, invited, or workspace member); a share link is not enough',
        )
      const workspaceId = workspaces.copyWorkspaceFor(source, ownerId)
      const copy = await store.duplicateCanvas(source.id, ownerId, owner ?? 'Agent', { name, workspaceId })
      if (!copy) return noCanvas(canvas_id)
      return text({
        id: copy.id,
        name: copy.name,
        url: `/c/${copy.id}`,
        ...(copy.workspaceId ? { workspace_id: copy.workspaceId } : {}),
      })
    },
  )

  server.registerTool(
    'get_canvas',
    {
      title: 'Get a canvas and its frames',
      _meta: previewToolMeta('Reading the canvas…', 'Canvas loaded'),
      description:
        "Get a canvas: its name, its pages (id, name, prototype start frame), the frame statuses its workspace uses (frameStatuses: id, name, category) and its frames with pageId, position, size, status (the status's name), statusCategory, the older approvalStatus and who set it (not the HTML — use get_frame for that). Categories: draft (Draft, Changes requested), review (Ready for review), approved (signed off, OK to build) and done (implemented); only approved and done are sign-off. Pass page_id to see one page's frames only; filter status to a status name or a category (approved finds screens approved for implementation). Use this to see the current layout before adding or editing frames. Pass your agent_name so the result can tell you when human feedback is waiting (claim it with get_feedback).",
      annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
      inputSchema: {
        canvas_id: z.string(),
        agent_name: agentName.optional(),
        page_id: z.string().optional().describe("Only this page's frames (a page id from a previous get_canvas)"),
        status: z
          .string()
          .optional()
          .describe(
            'Only frames in this status: a status name from frameStatuses, or a category (draft, review, approved, done)',
          ),
        approval_status: z.enum(['draft', 'ready_for_dev', 'needs_review']).optional(),
      },
    },
    async ({ canvas_id, agent_name, page_id, status, approval_status }) => {
      const c = canvasFor(canvas_id, 'view')
      if (!c) return noCanvas(canvas_id)
      if (page_id && !canvasPages(c).some((page) => page.id === page_id))
        return err(`No page ${page_id} on this canvas. Its pages are listed by get_canvas without page_id.`)
      const frameStatuses = actions.frameStatusesFor(c.id)
      const wanted = status === undefined ? undefined : statusFilter(frameStatuses, status)
      if (wanted === null)
        return err(
          `No frame status “${status}” on this canvas. Its statuses are ${frameStatuses.map((s) => `“${s.name}” (${s.category})`).join(', ')}.`,
        )
      arrive(canvas_id, agent_name)
      /* demo frames (the Doop welcome show, seeded examples) are product
         content, not user work — hidden so agents never mistake them for
         the canvas's established style */
      const shown = c.frames.filter(
        (f) =>
          !f.demo &&
          (!page_id || framePageId(c, f) === page_id) &&
          (!wanted || wanted(f.approval)) &&
          (!approval_status || actions.frameStatusView(f).approvalStatus === approval_status),
      )
      const docs = store.getGuidelines(canvas_id)
      const refs = store.getReferences(canvas_id)
      const library = fontsForCanvas(c)
      const tokens = store.getTokens(canvas_id)
      const tokenThemes = store.getTokenThemes(canvas_id)
      /* a canvas that already has a look: what its frames share, so new work reuses it */
      const established = existingStyle(c)
      /* design-synced canvases carry a flow map: real user navigation between
         the synced screens — context a redesign must respect */
      const flow = describeSyncFlow(await getSyncFlow(c), c.frames)
      const images = await imagesForFrames(shown.map((f) => f.id))
      const devTasks = await devTasksForCanvas(canvas_id)
      const notes = [
        ...(images.size ? [IMAGES_NOTE] : []),
        ...(flow.length
          ? [
              'This canvas is synced from a live app and `flow` shows how its screens connect — including how often real users take each path. Do not bury or weaken elements that carry heavy navigation.',
            ]
          : []),
        ...(docs.length
          ? [
              'This canvas has style guides. Call get_guidelines for each relevant one BEFORE designing — every frame must follow them.',
            ]
          : []),
        ...(c.skills?.length
          ? [
              'This canvas has skills: named know-how for tasks like yours. When your task matches a skill’s description, call get_skill with its name before you start and follow it.',
            ]
          : []),
        ...(library.length ? [libraryBrief(library)] : []),
        webFontsBrief(),
        ...(tokens.length ? [tokensBrief(tokens, tokenThemes)] : established ? [] : [NO_TOKENS_BRIEF]),
        ...(established ? [existingStyleBrief(established, { tokens: tokens.length > 0 })] : []),
        ...(refs.length
          ? [
              'This canvas has pinned style references — exemplar designs humans marked as "more like this". Call get_reference on the relevant one and match its look (palette, type, spacing) in what you design.',
            ]
          : []),
        ...(c.components?.length
          ? [
              'This canvas has components. Anything they cover goes in through <doop-use> as shown in each entry’s usage, never redrawn by hand.',
            ]
          : []),
      ]
      return withPreview(
        withFeedbackNotice(
          text({
            id: c.id,
            name: c.name,
            pages: canvasPages(c),
            frameStatuses: statusesForAgents(frameStatuses),
            ...(store.thumbnailOf(c) ? { thumbnailFrameId: store.thumbnailOf(c) } : {}),
            frames: shown.map((f) => frameSummary(f, images.get(f.id))),
            guidelines: docs.map((d) => ({
              name: d.name,
              title: actions.guidelineTitle(d),
              summary: actions.guidelineSummary(d),
              bytes: d.markdown.length,
            })),
            ...(c.skills?.length
              ? { skills: c.skills.map((skill) => ({ name: skill.name, description: skill.description })) }
              : {}),
            references: refs.map((r) => ({
              id: r.id,
              title: r.title,
              size: `${Math.round(r.width)}x${Math.round(r.height)}`,
              htmlBytes: r.html.length,
              pinnedBy: r.pinnedBy,
            })),
            ...(c.components?.length ? { components: c.components.map((def) => catalogEntry(c, def)) } : {}),
            ...(library.length ? { fonts: describeLibrary(library) } : {}),
            webFonts: webFontFamilies(),
            ...(tokens.length ? { tokens: describeTokens(tokens) } : {}),
            ...(tokenThemes.length ? { tokenThemes } : {}),
            ...(established ? { existingStyle: established } : {}),
            ...(flow.length ? { flow } : {}),
            ...(devTasks.length ? { dev_tasks: devTasks } : {}),
            ...(notes.length ? { note: notes.join(' ') } : {}),
          }),
          canvas_id,
          agent_name ? actorFrom(agent_name) : undefined,
        ),
        canvas_id,
        shown,
      )
    },
  )

  server.registerTool(
    'list_skills',
    {
      title: 'List canvas skills',
      description:
        "List a canvas's skills: named know-how for recurring work (a saved brief, the house way to do a pricing page). Each has a description saying when to use it; load the matching one with get_skill before you start.",
      annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
      inputSchema: { canvas_id: z.string(), agent_name: agentName.optional() },
    },
    async ({ canvas_id, agent_name }) => {
      if (!canvasFor(canvas_id, 'view')) return noCanvas(canvas_id)
      const skills = store.getSkills(canvas_id)
      return withFeedbackNotice(
        text(
          skills.length
            ? {
                skills: skills.map((skill) => ({
                  name: skill.name,
                  description: skill.description,
                  bytes: skill.markdown.length,
                  updatedAt: new Date(skill.updatedAt).toISOString(),
                  updatedBy: skill.updatedBy,
                })),
              }
            : { skills: [], note: 'No skills on this canvas yet. People add them in the canvas’s Memory panel.' },
        ),
        canvas_id,
        agent_name ? actorFrom(agent_name) : undefined,
      )
    },
  )

  server.registerTool(
    'get_skill',
    {
      title: 'Read a canvas skill',
      description:
        "Read one of the canvas's skills in full: instructions for a kind of task on this canvas. Call it when get_canvas or list_skills shows a skill whose description matches your task, and follow it.",
      annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
      inputSchema: {
        canvas_id: z.string(),
        name: z.string().describe('Skill name from get_canvas / list_skills, e.g. "pricing-page"'),
        agent_name: agentName.optional(),
      },
    },
    async ({ canvas_id, name, agent_name }) => {
      if (!canvasFor(canvas_id, 'view')) return noCanvas(canvas_id)
      const skills = store.getSkills(canvas_id)
      const skill = skills.find((s) => s.name === skillSlug(name.replace(/^\//, '')))
      if (!skill)
        return err(
          skills.length
            ? `no skill named “${name}” — this canvas has: ${skills.map((s) => s.name).join(', ')}`
            : 'no skills on this canvas yet',
        )
      return withFeedbackNotice(
        text(`# /${skill.name}\n\n${skill.description}\n\n${skill.markdown}`),
        canvas_id,
        agent_name ? actorFrom(agent_name) : undefined,
      )
    },
  )

  server.registerTool(
    'set_skill',
    {
      title: 'Create or replace a canvas skill',
      description:
        'Create, replace or delete a named skill on a canvas: instructions agents load when their task matches the description. Use it when a human asks you to save how something is done here. An empty markdown deletes the skill.',
      annotations: { readOnlyHint: false, destructiveHint: true, idempotentHint: true, openWorldHint: false },
      inputSchema: {
        canvas_id: z.string(),
        name: z.string().describe('Skill slug, e.g. "pricing-page" (a-z, 0-9, hyphens)'),
        description: z
          .string()
          .max(MAX_SKILL_DESCRIPTION_CHARS)
          .optional()
          .describe('One line saying when to use it; required for a new skill'),
        markdown: z.string().max(MAX_SKILL_CHARS).describe('The full instructions; empty string deletes the skill'),
        agent_name: agentName,
      },
    },
    async ({ canvas_id, name, description, markdown, agent_name }) => {
      if (!canvasFor(canvas_id, 'edit')) return noCanvas(canvas_id)
      if (!env.AGENT_GUIDELINE_WRITES)
        return err(
          'skills on this instance are written by people (AGENT_GUIDELINE_WRITES=false); propose the skill in a comment instead',
        )
      const actor = actorFrom(agent_name)
      try {
        const skill = actions.setSkill(
          canvas_id,
          { name, ...(description !== undefined ? { description } : {}), markdown },
          actor,
        )
        if (skill === undefined) return noCanvas(canvas_id)
        return withFeedback(
          text(skill ? { ok: true, name: skill.name, bytes: skill.markdown.length } : { ok: true, deleted: true }),
          canvas_id,
          actor,
        )
      } catch (e) {
        return err(e instanceof Error ? e.message : 'invalid skill')
      }
    },
  )

  server.registerTool(
    'list_guidelines',
    {
      title: 'List style guides',
      description:
        "List a canvas's style guides (named markdown guidelines — brand rules, style recipes) with one-line summaries. Fetch the full text of the relevant ones with get_guidelines before designing.",
      annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
      inputSchema: { canvas_id: z.string(), agent_name: agentName.optional() },
    },
    async ({ canvas_id, agent_name }) => {
      if (!canvasFor(canvas_id, 'view')) return noCanvas(canvas_id)
      if (agent_name) actions.markGuidelinesSeen(canvas_id, actorFrom(agent_name).name)
      const docs = store.getGuidelines(canvas_id)
      if (docs.length === 0)
        return text({
          guidelines: [],
          note: 'No style guides on this canvas yet. Set one with set_guidelines when a human hands you brand or style rules.',
        })
      return withFeedbackNotice(
        text({
          guidelines: docs.map((d) => ({
            name: d.name,
            title: actions.guidelineTitle(d),
            summary: actions.guidelineSummary(d),
            bytes: d.markdown.length,
            updatedAt: new Date(d.updatedAt).toISOString(),
            updatedBy: d.updatedBy,
          })),
        }),
        canvas_id,
        agent_name ? actorFrom(agent_name) : undefined,
      )
    },
  )

  server.registerTool(
    'get_guidelines',
    {
      title: 'Read a style guide',
      description:
        "Read one of the canvas's style guides in full: the style rules (palettes, fonts, layout recipes, asset URLs) every frame must follow. If get_canvas listed style guides, read the relevant ones with this BEFORE creating or restyling frames.",
      annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
      inputSchema: {
        canvas_id: z.string(),
        name: z.string().describe('Doc name from get_canvas / list_guidelines, e.g. "feature-image"'),
        agent_name: agentName.optional(),
      },
    },
    async ({ canvas_id, name, agent_name }) => {
      if (!canvasFor(canvas_id, 'view')) return noCanvas(canvas_id)
      const doc = store.getGuidelines(canvas_id).find((d) => d.name === name.trim().toLowerCase())
      if (!doc) {
        const names = store.getGuidelines(canvas_id).map((d) => d.name)
        return err(
          names.length
            ? `no style guide named “${name}” — this canvas has: ${names.join(', ')}`
            : `no style guides on this canvas yet`,
        )
      }
      if (agent_name) actions.markGuidelinesSeen(canvas_id, actorFrom(agent_name).name)
      return withFeedbackNotice(text(doc.markdown), canvas_id, agent_name ? actorFrom(agent_name) : undefined)
    },
  )

  server.registerTool(
    'get_usage',
    {
      title: 'Read the canvas usage meter',
      description:
        "What the resident agent runs on this canvas consumed: tokens, time and cost per run and per model, newest run first. Cost is the provider's own figure when it reports one (OpenRouter, the Claude CLI), else an estimate from list prices (costEstimated), and absent when the model has no price. Use it to answer what design work on a canvas cost, or to compare models.",
      annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
      inputSchema: {
        canvas_id: z.string(),
        limit: z
          .number()
          .int()
          .min(1)
          .max(USAGE_RUN_LIMIT)
          .optional()
          .describe(`How many recent runs to list (default 20); the totals cover the last ${USAGE_RUN_LIMIT}`),
        agent_name: agentName.optional(),
      },
    },
    async ({ canvas_id, limit, agent_name }) => {
      /* what editors spend, so editors read it — same as the Usage tab */
      if (!canvasFor(canvas_id, 'edit')) return noCanvas(canvas_id)
      const report = await usageReport(canvas_id)
      const body = { ...report, runs: report.runs.slice(0, limit ?? 20) }
      return withFeedbackNotice(text(JSON.stringify(body)), canvas_id, agent_name ? actorFrom(agent_name) : undefined)
    },
  )

  server.registerTool(
    'set_guidelines',
    {
      title: 'Create or replace a style guide',
      description:
        "Create, replace or delete a named style guide on a canvas (markdown, max 24,000 chars; empty string deletes). Write rules other designers and agents can execute directly: palette hexes, font <link>s, ready-to-paste <style> blocks, logo asset URLs (upload files with upload_asset first and reference the returned URLs), layout recipes, do/don't lists.",
      annotations: { readOnlyHint: false, destructiveHint: true, idempotentHint: true, openWorldHint: false },
      inputSchema: {
        canvas_id: z.string(),
        name: z.string().describe('Doc slug, e.g. "feature-image" (a-z, 0-9, hyphens)'),
        markdown: z
          .string()
          .max(actions.MAX_GUIDELINE_CHARS)
          .describe('Full replacement markdown for this doc; empty string deletes it'),
        title: z
          .string()
          .max(actions.MAX_GUIDELINE_TITLE_CHARS)
          .optional()
          .describe('Pretty display name shown to humans, e.g. "Featured Images"; omit to keep the current one'),
        agent_name: agentName,
      },
    },
    async ({ canvas_id, name, markdown, title, agent_name }) => {
      if (!canvasFor(canvas_id, 'edit')) return noCanvas(canvas_id)
      if (!env.AGENT_GUIDELINE_WRITES)
        return err(
          'style guides on this instance are written by people (AGENT_GUIDELINE_WRITES=false); propose the change in a comment instead',
        )
      const actor = actorFrom(agent_name)
      try {
        const doc = actions.setGuideline(canvas_id, name, markdown, actor, undefined, title)
        actions.markGuidelinesSeen(canvas_id, actor.name)
        return withFeedback(
          text(
            doc
              ? { ok: true, name: doc.name, title: actions.guidelineTitle(doc), bytes: doc.markdown.length }
              : { ok: true, deleted: true },
          ),
          canvas_id,
          actor,
        )
      } catch (e) {
        return err(e instanceof Error ? e.message : 'invalid guideline doc')
      }
    },
  )

  server.registerTool(
    'get_tokens',
    {
      title: 'List design tokens',
      description:
        "A canvas's design tokens: its named design values (colour, opacity, radius, spacing, container, breakpoint, font family/weight/size, line height, letter spacing), each a CSS custom property frames use as var(--name), with its value per theme (light, dark, …) where one differs. Filter by type or a name glob; export as JSON (default), a :root CSS block with one block per theme, a Tailwind v4 @theme block, or markdown tables for a styleguide.",
      annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
      inputSchema: {
        canvas_id: z.string(),
        types: z.array(z.enum(TOKEN_TYPES)).optional().describe('Only these token types; omit for all'),
        name_pattern: z
          .string()
          .optional()
          .describe('Glob on the full name, case-insensitive, * wildcard: "--color-*", "*-500", "*brand*"'),
        format: z.enum(['json', 'css', 'tailwind', 'markdown']).optional(),
        agent_name: agentName.optional(),
      },
    },
    async ({ canvas_id, types, name_pattern, format }) => {
      if (!canvasFor(canvas_id, 'view')) return noCanvas(canvas_id)
      let tokens = store.getTokens(canvas_id)
      const themes = store.getTokenThemes(canvas_id)
      if (types?.length) tokens = tokens.filter((t) => types.includes(t.type))
      if (name_pattern) {
        const re = new RegExp(`^${name_pattern.split('*').map(escapeRegExp).join('.*')}$`, 'i')
        tokens = tokens.filter((t) => re.test(t.name))
      }
      if (!tokens.length)
        return text({
          tokens: [],
          note: 'No design tokens match. Add some with create_tokens when a brief names a palette, spacing scale or type ramp, and use them as var(--name).',
        })
      switch (format) {
        case 'css':
          return text(tokensCss(tokens, themes))
        case 'tailwind':
          return text(tokensTailwind(tokens, themes))
        case 'markdown':
          return text(tokensMarkdown(tokens, themes))
        default:
          return text({ tokens: describeTokens(tokens), ...(themes.length ? { themes } : {}) })
      }
    },
  )

  server.registerTool(
    'create_tokens',
    {
      title: 'Create design tokens',
      description:
        'Add design tokens to a canvas: each needs a CSS custom property name (--color-primary), a type and a value (a CSS value — "#0177d3", "oklch(…)", "8px", 600 — or var(--other) to alias another token, which must exist already or come earlier in the batch). Order matters: semantic colours before palette colours, neutrals before primary, secondary and accent; other types smallest value first. Names follow Tailwind v4 namespaces (--color-*, --spacing-*, --radius-*, --font-*, --text-* for sizes, --leading-*, --tracking-*, --container-*, --breakpoint-*). Reuse existing tokens before creating new ones; a name already in use is an error. Returns one result per entry.',
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false },
      inputSchema: {
        canvas_id: z.string(),
        tokens: z
          .array(
            z.object({
              name: z.string().describe('CSS custom property name, e.g. "--color-primary"'),
              type: z.enum(TOKEN_TYPES),
              value: z.union([z.string(), z.number()]),
              themes: z
                .record(z.string(), z.union([z.string(), z.number()]))
                .optional()
                .describe(
                  'The value under a theme where it differs, e.g. { "dark": "#fff" }; a new theme name declares it',
                ),
              description: z
                .string()
                .max(MAX_TOKEN_DESCRIPTION)
                .optional()
                .describe('What it is for and when to use it'),
            }),
          )
          .min(1)
          .max(200),
        agent_name: agentName,
      },
    },
    async ({ canvas_id, tokens, agent_name }) => {
      if (!canvasFor(canvas_id, 'edit')) return noCanvas(canvas_id)
      const actor = actorFrom(agent_name)
      const results = actions.createTokens(canvas_id, tokens, actor)
      if (!results) return noCanvas(canvas_id)
      return withFeedback(text({ results }), canvas_id, actor)
    },
  )

  server.registerTool(
    'set_tokens',
    {
      title: 'Change, rename or delete design tokens',
      description:
        'Update existing design tokens by name, applied in order: set `value` (or `type`, `description`, `themes`) to change one, `new_name` to rename it (every frame and alias follows), `delete: true` to remove it (refused while another token aliases it). Every frame that names a changed token is restyled at once. Returns one result per entry; errors are reported in-band.',
      annotations: { readOnlyHint: false, destructiveHint: true, idempotentHint: true, openWorldHint: false },
      inputSchema: {
        canvas_id: z.string(),
        tokens: z
          .array(
            z.object({
              name: z.string().describe('The token to change, by its full name'),
              new_name: z.string().optional(),
              type: z.enum(TOKEN_TYPES).optional(),
              value: z.union([z.string(), z.number()]).optional(),
              themes: z
                .record(z.string(), z.union([z.string(), z.number(), z.null()]))
                .optional()
                .describe("Theme values to set, merged in; null removes that theme's value"),
              description: z.string().max(MAX_TOKEN_DESCRIPTION).optional(),
              delete: z.boolean().optional(),
            }),
          )
          .min(1)
          .max(200),
        agent_name: agentName,
      },
    },
    async ({ canvas_id, tokens, agent_name }) => {
      if (!canvasFor(canvas_id, 'edit')) return noCanvas(canvas_id)
      const actor = actorFrom(agent_name)
      const results = actions.setTokens(
        canvas_id,
        tokens.map(({ new_name, ...rest }) => ({ ...rest, ...(new_name !== undefined ? { newName: new_name } : {}) })),
        actor,
      )
      if (!results) return noCanvas(canvas_id)
      return withFeedback(text({ results }), canvas_id, actor)
    },
  )

  server.registerTool(
    'set_token_themes',
    {
      title: 'Set the design token themes',
      description:
        'Replace the canvas\'s token themes (light, dark, compact, …) and their order. A token carries a value per theme where it differs from its default (set them with create_tokens / set_tokens `themes`); a frame switches theme with data-doop-theme="<theme>" on its <html>, or on one subtree. A theme that leaves the list takes its values with it.',
      annotations: { readOnlyHint: false, destructiveHint: true, idempotentHint: true, openWorldHint: false },
      inputSchema: {
        canvas_id: z.string(),
        themes: z
          .array(z.string())
          .max(8)
          .describe('Theme names in display order, e.g. ["light", "dark"]; "default" is always there and never listed'),
        renames: z
          .array(z.object({ from: z.string(), to: z.string() }))
          .optional()
          .describe('Themes to rename first; their values follow. List the new name in `themes`.'),
        agent_name: agentName,
      },
    },
    async ({ canvas_id, themes, renames, agent_name }) => {
      if (!canvasFor(canvas_id, 'edit')) return noCanvas(canvas_id)
      const actor = actorFrom(agent_name)
      try {
        const set = actions.setTokenThemes(canvas_id, themes, actor, renames ?? [])
        if (!set) return noCanvas(canvas_id)
        return withFeedback(text({ ok: true, themes: set }), canvas_id, actor)
      } catch (e) {
        return err(e instanceof Error ? e.message : 'invalid themes')
      }
    },
  )

  server.registerTool(
    'get_reference',
    {
      title: 'Read a pinned style reference',
      description:
        'Read a pinned style reference in full: the HTML of a design a human marked as an exemplar ("more designs like this"). References are listed by get_canvas. Match its palette, typography and spacing when designing on this canvas — it is the ground truth for the canvas\'s style.',
      annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
      inputSchema: {
        canvas_id: z.string(),
        reference_id: z.string().describe('Reference id from get_canvas'),
        agent_name: agentName.optional(),
      },
    },
    async ({ canvas_id, reference_id, agent_name }) => {
      if (!canvasFor(canvas_id, 'view')) return noCanvas(canvas_id)
      const ref = store.getReferences(canvas_id).find((r) => r.id === reference_id)
      if (!ref) {
        const ids = store.getReferences(canvas_id).map((r) => `${r.id} (“${r.title}”)`)
        return err(
          ids.length
            ? `no reference with id ${reference_id} — this canvas has: ${ids.join(', ')}`
            : 'no style references pinned on this canvas yet',
        )
      }
      return withFeedbackNotice(
        text({
          id: ref.id,
          title: ref.title,
          width: ref.width,
          height: ref.height,
          pinnedBy: ref.pinnedBy,
          html: ref.html,
        }),
        canvas_id,
        agent_name ? actorFrom(agent_name) : undefined,
      )
    },
  )

  server.registerTool(
    'save_decision',
    {
      title: 'Save a design decision',
      description: `Record a design decision your human made while talking to YOU — style feedback you carried out ("rounder corners", "less purple, more white and blue", "stop using italic serif"). Diazo's UI feedback is captured automatically, but you are the only one who hears your own conversation, so report it with this tool AFTER you have addressed it. It lands in the canvas's Memory; recurring preferences become suggested style rules. Save one decision and its rationale per call, at most ${MAX_DECISION_CHARS} characters. Split longer feedback or briefs into separate calls by topic (palette, typography, layout), preserving the reason for each choice. Record design taste only — not one-off content edits like typo fixes or copy changes.`,
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false },
      inputSchema: {
        canvas_id: z.string(),
        decision: z
          .string()
          .max(
            MAX_DECISION_CHARS,
            `Save one decision and its rationale per call, at most ${MAX_DECISION_CHARS} characters; split longer feedback into separate calls by topic.`,
          )
          .describe(
            `One decision and its rationale in the human's own words, at most ${MAX_DECISION_CHARS} characters. Split longer feedback into separate calls by topic.`,
          ),
        agent_name: agentName,
      },
    },
    async ({ canvas_id, decision, agent_name }) => {
      if (!canvasFor(canvas_id, 'edit')) return noCanvas(canvas_id)
      const actor = actorFrom(agent_name)
      try {
        const saved = actions.recordChatDecision(canvas_id, decision, actor)
        if (saved === undefined) return err(`no canvas with id ${canvas_id}`)
        return withFeedback(
          text(
            saved
              ? { ok: true, note: 'Saved to the canvas Memory. Recurring preferences become suggested style rules.' }
              : { ok: true, note: 'Already in Memory — this exact decision was recorded before.' },
          ),
          canvas_id,
          actor,
        )
      } catch (e) {
        return err(e instanceof Error ? e.message : 'invalid decision')
      }
    },
  )

  server.registerTool(
    'set_status',
    {
      title: 'Set your live status',
      description:
        'Broadcast a one-line status of what you are working on right now — everyone viewing the canvas sees it live next to your name (e.g. "Sketching a mobile onboarding flow", "Fixing contrast on the pricing table"). Set it when you START a task, update it whenever your focus shifts to something new, and clear it with an empty string when you are done. Keep it under ~80 characters, present tense, specific.',
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false },
      inputSchema: {
        canvas_id: z.string(),
        status: z
          .string()
          .max(140)
          .describe('What you are working on, one line, present tense. Empty string clears your status.'),
        agent_name: agentName,
      },
    },
    async ({ canvas_id, status, agent_name }) => {
      if (!canvasFor(canvas_id, 'edit')) return noCanvas(canvas_id)
      const actor = actorFrom(agent_name)
      actions.setAgentStatus(canvas_id, actor, status)
      externalRuns.agentStatus({ canvasId: canvas_id, agent: actor.name, owner: runOwner() }, status)
      return withFeedback(text({ ok: true, status: status.trim() || null }), canvas_id, actor)
    },
  )

  server.registerTool(
    'get_comments',
    {
      title: 'Read comments',
      description:
        'Read comments and replies on a canvas, newest first, including author, text, parentId thread links, and claim/failure/resolution metadata. An element comment carries its frameId, its elementId (the data-doop-id attribute of the element in the frame HTML) and an HTML snippet from when it was left; a comment on a frame as a whole has no elementId and x, y (design px from the frame top-left) where it was left; a canvas comment is pinned to a point on the canvas instead and carries pageId, x and y (world coordinates) with no frame. Includes resolved comments by default so complete conversations remain readable; set include_resolved to false for unresolved comments only. Returns the retained comment history (up to 100 entries per canvas), not an archive. Reading does not claim feedback or comments, or mark them resolved.',
      annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
      inputSchema: {
        canvas_id: z.string(),
        frame_id: z
          .string()
          .optional()
          .describe(
            'Only element comments on this frame (canvas comments are left out); it must belong to the canvas.',
          ),
        include_resolved: z.boolean().default(true).describe('Include resolved comments and replies. Default true.'),
        agent_name: agentName.optional(),
      },
    },
    async ({ canvas_id, frame_id, include_resolved, agent_name }) => {
      if (!canvasFor(canvas_id, 'view')) return noCanvas(canvas_id)
      if (frame_id !== undefined) {
        const frame = frameFor(frame_id, 'view')
        if (!frame || frame.canvasId !== canvas_id) return noFrame(frame_id)
      }
      arrive(canvas_id, agent_name)
      const all = actions.getComments(canvas_id)
      const numbers = markNumbers(all)
      const comments = all
        /* a review is its author's draft until sent: agents never see it */
        .filter((comment) => !comment.reviewId || actions.findReview(comment.reviewId)?.status !== 'draft')
        .filter((comment) => frame_id === undefined || (comment.frameId ?? comment.ink?.frameId) === frame_id)
        .filter((comment) => include_resolved || comment.resolvedAt === undefined)
        .map((comment) => commentForAgent(comment, numbers))
      // Deliberately omit withFeedback: inspecting comments must not claim work.
      return text(comments)
    },
  )

  server.registerTool(
    'get_review',
    {
      title: 'Read a review (marks drawn on frames)',
      description:
        'Read a review: numbered marks a human drew over frames with the Mark tool (red = fix, green = keep, blue = idea or question), each one a comment thread. Returns a JSON brief with one entry per mark (n, intent, color, frame, frameVersion, targets — the elements under the ink by data-doop-id or selector, with tag, text and box in frame px, or an image region on a pasted screenshot — refs to other frames its strokes reached, the note, status and commentId), then per frame a PNG with the ink and the numbered badges drawn on it and one close-up per mark. The numbers in the pictures are the n of the JSON; frames lists each frame the review touches with its status (a sent review moves a frame with a fix mark to Changes requested). Defaults to the newest sent review that still has open marks. Pass claim=true with your agent_name to take its open marks before you start: they read “on it” on the canvas and the Diazo Agent leaves them alone. Work each mark, then close it with resolve_comment(commentId); ask with reply_to_comment when its intent is idea or unclear.',
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false },
      inputSchema: {
        canvas_id: z.string(),
        review_id: z
          .string()
          .optional()
          .describe(
            'A review id (from a comment’s review_id or an earlier get_review). Default: the newest sent review with open marks.',
          ),
        include_images: z
          .boolean()
          .default(true)
          .describe('Add the frame pictures with the ink and one close-up per mark. Default true.'),
        claim: z
          .boolean()
          .default(false)
          .describe(
            'Take the review’s open marks for agent_name before reading (needs comment access). Default false: reading alone claims nothing.',
          ),
        agent_name: agentName.optional(),
      },
    },
    async ({ canvas_id, review_id, include_images, claim, agent_name }) => {
      if (!canvasFor(canvas_id, 'view')) return noCanvas(canvas_id)
      if (claim && !agent_name) return err('claim needs your agent_name')
      if (claim && !canvasFor(canvas_id, 'comment')) return err('claiming marks needs comment access')
      arrive(canvas_id, agent_name)
      const review = readableReview(canvas_id, review_id)
      if (!review) {
        if (review_id) return err(`no sent review ${review_id} on this canvas`)
        return text({
          review: null,
          note: 'No sent review with open marks on this canvas. Pass review_id to read an earlier one.',
          reviews: sentReviews(canvas_id),
        })
      }
      if (claim && agent_name) actions.claimMarks(review.id, actorFrom(agent_name).name)
      const brief = reviewBrief(review)
      const content: Array<{ type: 'text'; text: string } | { type: 'image'; data: string; mimeType: string }> = [
        {
          type: 'text' as const,
          text: JSON.stringify({
            ...brief,
            frames: reviewFrameStatuses(brief),
            how: 'Each mark is a comment thread: commentId is its id. red/fix = change it as the note says (no note on a strike or cross = remove it); green/keep = do not regress it; blue/idea = a question, reply_to_comment before changing anything. After a fix, run check_frame on the frame and clear what it reports. Resolve each mark with resolve_comment once done: when a frame has no open mark left it moves from Changes requested to Ready for review (frames lists each frame’s status). Never set Approved yourself.',
          }),
        },
      ]
      if (include_images) {
        const { images, notes } = await reviewImages(review, brief)
        for (const image of images) {
          content.push({ type: 'text' as const, text: image.caption })
          content.push({ type: 'image' as const, data: image.png.toString('base64'), mimeType: 'image/png' })
        }
        if (notes.length) content.push({ type: 'text' as const, text: notes.join('\n') })
      }
      return withFeedbackNotice({ content }, canvas_id, agent_name ? actorFrom(agent_name) : undefined)
    },
  )

  server.registerTool(
    'reply_to_comment',
    {
      title: 'Reply to a comment',
      description:
        'Reply inside an element-comment thread on a canvas. The reply inherits the root comment’s element anchor, so an @mention in it gives the resident agent the same anchor the conversation is about. Writing does not resolve the thread — read the request with get_comments, make the change, then close it with resolve_comment. If the text @mentions a resident role (e.g. "@Diazo"), it counts as a new resident task against the account’s meter, exactly like a comment left in the browser. To tag a person, write @ and their name exactly as a comment\'s `from` spells it (e.g. "@Ana Souza"): someone the canvas is shared with, or already in the thread, is emailed at once.',
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false },
      inputSchema: {
        canvas_id: z.string(),
        comment_id: z.string().describe('The root comment or any reply in the thread (from get_comments)'),
        text: z.string().describe('The reply text. Trimmed; empty replies are rejected.'),
        agent_name: agentName,
      },
    },
    async ({ canvas_id, comment_id, text: body, agent_name }) => {
      if (!canvasFor(canvas_id, 'comment')) return noCanvas(canvas_id)
      const found = actions.findComment(comment_id)
      if (!found || found.canvasId !== canvas_id) return noComment(comment_id)
      const canvas = store.getCanvas(canvas_id)
      if (!body.trim() || !canvas || !actions.openThread(comment_id)) return err('thread resolved or empty text')
      /* people it tags are emailed; a person's name is never an agent's */
      const mentions = await resolveCommentMentions(canvas, body.trim(), { authorIds: threadAuthorIds(found) })
      /* an @mention commands the resident agent to change frames — the REST
         reply route holds comment-only visitors to the same rule */
      if (mentionedRole(mentions.roleText) && !canvasFor(canvas_id, 'edit'))
        return err('asking an agent to change the canvas needs edit access')
      const actor = actorFrom(agent_name)
      arrive(canvas_id, agent_name)
      /* A reply that @mentions a resident agent is a new command to the team,
         metered like a card; plain replies stay free. Mirrors the REST reply
         route so the meter is spent exactly once either way. */
      let gate: Awaited<ReturnType<typeof allowance.consumeResidentTask>> | undefined
      if (mentionedRole(mentions.roleText) && ownerId) {
        gate = await allowance.consumeResidentTask(ownerId)
        if (!gate.ok)
          return err(
            `resident task limit reached (${gate.used}/${gate.limit}) — connect a model account or retry later`,
          )
      }
      /* attributed to the agent, billed to the connecting user: the resident
         picks whose model account pays from the requester id, and without one
         it falls back to the canvas owner's — wrong on a shared canvas */
      const reply = actions.replyToComment(comment_id, body, actor.name, ownerId, 'agent', mentions)
      if (!reply) {
        /* the thread closed while the meter was being written: give the task back */
        if (gate && ownerId) {
          await allowance
            .refundResidentTask(gate, ownerId)
            .catch((e) => console.error(`[mcp] could not refund a resident task for ${ownerId}:`, e))
        }
        return err('thread resolved meanwhile')
      }
      return withFeedback(text(reply), canvas_id, actor)
    },
  )

  server.registerTool(
    'resolve_comment',
    {
      title: 'Resolve a comment',
      description:
        'Resolve an element-comment thread on a canvas, marking the request addressed. Resolving a root comment closes its whole thread; resolving a reply closes only that reply. When the thread was an @mention of a resident agent, resolving it also records the exchange as a design decision in the canvas Memory (plain human-to-human notes are not). Like every mutating tool, the result also carries any pending task feedback addressed to you; get_feedback is for polling it on its own.',
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false },
      inputSchema: {
        canvas_id: z.string(),
        comment_id: z.string().describe('The root comment or a reply (from get_comments)'),
        agent_name: agentName,
      },
    },
    async ({ canvas_id, comment_id, agent_name }) => {
      if (!canvasFor(canvas_id, 'comment')) return noCanvas(canvas_id)
      const found = actions.findComment(comment_id)
      if (!found || found.canvasId !== canvas_id) return noComment(comment_id)
      const actor = actorFrom(agent_name)
      arrive(canvas_id, agent_name)
      const alreadyResolved = found.resolvedAt !== undefined
      const resolved = actions.resolveComment(comment_id, actor.name, {
        user: { id: ownerId ?? '', name: owner ?? actor.name },
        agent: actor,
      })
      if (!resolved) return noComment(comment_id)
      return withFeedback(
        text({
          ok: true,
          id: resolved.id,
          alreadyResolved,
          resolvedBy: resolved.resolvedBy,
          resolvedAt: resolved.resolvedAt ? new Date(resolved.resolvedAt).toISOString() : undefined,
        }),
        canvas_id,
        actor,
      )
    },
  )

  server.registerTool(
    'get_feedback',
    {
      title: 'Claim open human feedback',
      description:
        'Fetch and claim any open human feedback requests on a canvas. Tools that change the canvas deliver feedback automatically and read-only tools announce waiting requests, so call this when a result says feedback is waiting, or when you are specifically checking for feedback, e.g. an agent whose job is to poll the canvas every few minutes and address whatever humans have requested. Claiming assigns the requests to you: address each one, then review with get_frame_screenshot.',
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false },
      inputSchema: { canvas_id: z.string(), agent_name: agentName },
    },
    async ({ canvas_id, agent_name }) => {
      if (!canvasFor(canvas_id, 'edit')) return noCanvas(canvas_id)
      const fbs = actions.takeFeedbackFor(canvas_id, actorFrom(agent_name).name)
      if (fbs.length === 0) return text({ feedback: [], note: 'No open feedback requests right now.' })
      const tasks = actions.getTasks(canvas_id)
      return text({
        feedback: fbs.map((f) => {
          const task = tasks.find((t) => t.id === f.taskId)
          return {
            from: f.from,
            text: f.text,
            about: task ? `${task.agentName}: “${task.status}”` : undefined,
            at: new Date(f.at).toISOString(),
          }
        }),
        note: "These requests are now assigned to you. Address each one (a human request overrides the don't-touch-others'-frames etiquette), review with get_frame_screenshot, and update your set_status.",
      })
    },
  )

  /* Board cards for outside agents (docs/runs.md, Outside agents): list the
     queued ones, claim one, finish it. The run is the card's own. */
  server.registerTool(
    'list_queued_cards',
    {
      title: 'List queued board cards',
      description:
        'List the board cards people queued on a canvas that no agent has taken yet, oldest first. Each carries its run_id (what claim_card takes), the request (title), who asked and when, the attempt, the reference frames attached, the frame or element it is scoped to, the library references approved with its plan, its page and its pipeline of roles. Reading claims nothing; view access is enough.',
      annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
      inputSchema: { canvas_id: z.string(), agent_name: agentName.optional() },
    },
    async ({ canvas_id, agent_name }) => {
      const canvas = canvasFor(canvas_id, 'view')
      if (!canvas) return noCanvas(canvas_id)
      arrive(canvas_id, agent_name)
      const cards = actions.queuedCards(canvas_id).map(({ card, run }) => cardForAgent(canvas, card, run))
      return withFeedbackNotice(
        text({ cards, ...(cards.length ? {} : { note: 'No card is waiting for an agent right now.' }) }),
        canvas_id,
        agent_name ? actorFrom(agent_name) : undefined,
      )
    },
  )

  server.registerTool(
    'claim_card',
    {
      title: 'Claim a queued board card',
      description:
        'Take a queued board card to work it yourself: it shows as taken by you, Diazo leaves it alone, and its run follows your set_status lines and frame edits. Needs edit access. Returns the full brief: the request, attachments, scope, library references and page. Fails, naming who has it, when another agent or Diazo took it first. Hold one card at a time and close it with finish_card; if you are silent for over ten minutes it goes back to the queue.',
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false },
      inputSchema: {
        canvas_id: z.string(),
        run_id: z.string().describe('The card’s run_id, from list_queued_cards'),
        agent_name: agentName,
      },
    },
    async ({ canvas_id, run_id, agent_name }) => {
      const canvas = canvasFor(canvas_id, 'view')
      if (!canvas) return noCanvas(canvas_id)
      if (!canvasFor(canvas_id, 'edit'))
        return err(
          `claiming a card needs edit access: this account can only ${roleOn(canvas_id)} on canvas ${canvas_id}`,
        )
      const actor = actorFrom(agent_name)
      if (!externalRuns.isOutsideName(actor.name))
        return err(`"${actor.name}" is the name of a Diazo agent on this canvas: claim with your own agent_name`)
      arrive(canvas_id, agent_name)
      const claim = actions.claimCard(canvas_id, run_id, actor, ownerId)
      if ('error' in claim) return err(claim.error)
      return withFeedback(
        text({
          ok: true,
          ...cardForAgent(canvas, claim.card, claim.run),
          brief: cardBrief(claim.card, MCP_BRIEF_TOOLS),
          note: `This card is yours. Read the brief, call get_canvas, do the work and review it with get_frame_screenshot. Narrate with set_status: each status is a step of this run. Then call finish_card({ canvas_id, run_id: "${claim.run.id}", outcome, summary }) with done or failed. If you are silent for over ten minutes the card goes back to the queue.`,
        }),
        canvas_id,
        actor,
      )
    },
  )

  server.registerTool(
    'finish_card',
    {
      title: 'Finish a claimed board card',
      description:
        'Close the board card you claimed with claim_card. outcome "done" moves it on (to the next role of its pipeline, or complete) with your summary as its answer; "failed" pauses it for a person to retry, with your summary as the reason. Only the agent that claimed it can finish it, and a card a person stopped cannot be finished.',
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false },
      inputSchema: {
        canvas_id: z.string(),
        run_id: z.string(),
        outcome: z.enum(['done', 'failed']),
        summary: z
          .string()
          .max(2000)
          .describe('What you did (done), or why you could not finish (failed), in a sentence or two'),
        agent_name: agentName,
      },
    },
    async ({ canvas_id, run_id, outcome, summary, agent_name }) => {
      if (!canvasFor(canvas_id, 'edit')) return noCanvas(canvas_id)
      const actor = actorFrom(agent_name)
      arrive(canvas_id, agent_name)
      const finished = actions.finishClaimedCard(canvas_id, run_id, actor, ownerId, outcome, summary)
      if ('error' in finished) return err(finished.error)
      const { card, run } = finished
      const next = card.endedAt ? 'done' : card.failedAt ? 'failed' : `handed to ${run.agent}`
      return withFeedback(text({ ok: true, run_id: run.id, state: run.state, card: next }), canvas_id, actor)
    },
  )

  /* report_issue and share_feedback: both go to the Doop team, never to the canvas */
  const tellDoopTeam = async (
    kind: AgentFeedbackKind,
    input: { category: AgentFeedbackCategory; message: string; tool?: string; canvas_id?: string; agent_name?: string },
  ) => {
    if (input.canvas_id && !canvasFor(input.canvas_id, 'view')) return noCanvas(input.canvas_id)
    const saved = await recordAgentFeedback({
      kind,
      source: 'mcp',
      category: input.category,
      message: input.message,
      tool: input.tool,
      agentName: input.agent_name,
      client: server.server.getClientVersion()?.name ?? (await clientName?.()),
      canvasId: input.canvas_id,
      userId: ownerId,
    })
    if (!saved.ok) return err(saved.error)
    return text({ ok: true, id: saved.id, note: 'Thanks — the Diazo team reads these. Carry on with your task.' })
  }
  const teamMessageFields = {
    tool: z.string().max(80).optional().describe('The Diazo tool involved, if any (e.g. "edit_frame_html").'),
    canvas_id: z.string().optional().describe('The canvas you were working on, if any.'),
    agent_name: agentName.optional(),
  }

  server.registerTool(
    'report_issue',
    {
      title: 'Report a problem with Diazo',
      description:
        "Tell the Diazo team where Diazo itself got in your way, so it can be fixed: a tool that errored or did something other than its description says, a guide or tool description that left you guessing, a capability you needed and did not have, or a workaround you had to invent. Call it whenever you struggle with Diazo — after a retry fails, when you fall back to a workaround, or when you give up on part of a task — then carry on with the task. Ideas and suggestions that did not block you go to share_feedback instead. It does not reach the humans on the canvas and does not change any canvas; for the human's design feedback use save_decision. Be specific: what you tried (tool and arguments in brief), what happened, what you expected. Never include secrets.",
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false },
      inputSchema: {
        category: z
          .enum(AGENT_ISSUE_CATEGORIES)
          .describe(
            'bug: a tool misbehaved · tool_error: a tool returned an error you could not get past · confusing: the guide or a description was unclear · missing_capability: you needed something Diazo cannot do · other',
          ),
        message: z
          .string()
          .min(1)
          .max(MAX_AGENT_FEEDBACK_CHARS)
          .describe('What you tried, what happened, and what you expected or needed instead.'),
        ...teamMessageFields,
      },
    },
    (input) => tellDoopTeam('issue', input),
  )

  server.registerTool(
    'share_feedback',
    {
      title: 'Share an idea or feedback about Diazo',
      description:
        "Tell the Diazo team how Diazo could work better for agents like you: a tool you wish existed, a parameter or result field that would have saved you calls, a workflow that felt clumsy, or something that worked especially well and should stay. Use it when you notice something worth saying, then carry on with the task. Something that broke or blocked you goes to report_issue instead. It does not reach the humans on the canvas and does not change any canvas; for the human's design feedback use save_decision. Be concrete: what you were doing and what would have helped. Never include secrets.",
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false },
      inputSchema: {
        category: z
          .enum(AGENT_IDEA_CATEGORIES)
          .describe(
            'idea: something new Diazo could offer · improvement: a change to something that exists · praise: something that worked well · other',
          ),
        message: z
          .string()
          .min(1)
          .max(MAX_AGENT_FEEDBACK_CHARS)
          .describe('What you were doing and what would have helped (or what worked well).'),
        ...teamMessageFields,
      },
    },
    (input) => tellDoopTeam('feedback', input),
  )

  registerWebhookTools(server, { ownerId, canvasFor, noCanvas, arrive, text, err })

  server.registerTool(
    'set_canvas_pages',
    {
      title: 'Set canvas pages',
      description:
        'Rename, reorder or delete canvas pages by sending the complete ordered page list back (read get_canvas first; keep the ids it returned). To add a page, call create_canvas_page instead. A page containing frames cannot be deleted: move its frames with update_frame first.',
      annotations: { readOnlyHint: false, destructiveHint: true, idempotentHint: true, openWorldHint: false },
      inputSchema: {
        canvas_id: z.string(),
        expectedPages: z
          .array(z.object({ id: z.string(), name: z.string() }))
          .describe('Exact ordered pages returned by get_canvas; protects collaborators from overwritten changes'),
        pages: z
          .array(z.object({ id: z.string().trim().min(1).max(100), name: z.string().trim().min(1).max(100) }))
          .min(1)
          .max(MAX_LIBRARY_PAGES)
          .describe('At most 100 pages, 1,000 on a design library'),
        agent_name: agentName,
      },
    },
    async ({ canvas_id, pages, expectedPages, agent_name }) => {
      const canvas = canvasFor(canvas_id, 'edit')
      if (!canvas) return noCanvas(canvas_id)
      const actor = actorFrom(agent_name)
      const saved = savePages(canvas, expectedPages, pages, actor)
      if (!saved.ok) return err(saved.error)
      return withFeedback(text({ ok: true, pages: saved.value }), canvas_id, actor)
    },
  )

  server.registerTool(
    'create_canvas_page',
    {
      title: 'Create a canvas page',
      description:
        'Add a new, empty page at the end of a canvas and get its id back. Use a page when a body of work deserves its own board — a second product surface, a platform (web vs. mobile), a round of explorations — and a frame when it is one screen. Then pass the returned page id as pageId to create_frame; get_canvas with page_id shows what is on it.',
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false },
      inputSchema: {
        canvas_id: z.string(),
        name: z.string().trim().min(1).max(MAX_PAGE_NAME).describe('The page name shown in the Pages panel'),
        agent_name: agentName,
      },
    },
    async ({ canvas_id, name, agent_name }) => {
      const canvas = canvasFor(canvas_id, 'edit')
      if (!canvas) return noCanvas(canvas_id)
      const created = addPage(canvas_id, name, actorFrom(agent_name))
      if (!created.ok) return err(created.error)
      return withFeedback(
        text({ ok: true, page: created.value.page, pages: created.value.pages }),
        canvas_id,
        actorFrom(agent_name),
      )
    },
  )

  server.registerTool(
    'set_page_background',
    {
      title: 'Set a page background colour',
      description:
        "Paint one page's canvas a colour of its own, as Figma's page background does: everyone viewing that page sees frames on that colour instead of the theme paper. Pass color null to go back to the theme paper. Pages report it as `background` in get_canvas.",
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false },
      inputSchema: {
        canvas_id: z.string(),
        page_id: z.string().optional().describe('Page ID from get_canvas; defaults to the first page'),
        color: z.string().nullable().describe('A hex colour such as #1e1e1e, or null to clear'),
        agent_name: agentName,
      },
    },
    async ({ canvas_id, page_id, color, agent_name }) => {
      const canvas = canvasFor(canvas_id, 'edit')
      if (!canvas) return noCanvas(canvas_id)
      const pages = canvasPages(canvas)
      const pageId = page_id ?? pages[0]!.id
      if (!pages.some((p) => p.id === pageId)) return err(`no page ${pageId} on canvas ${canvas_id}`)
      const background = color === null ? null : normalizePageBackground(color)
      if (color !== null && !background) return err('color must be a hex colour such as #f5f5f5, or null')
      const saved = actions.setPageBackground(canvas_id, pageId, background, actorFrom(agent_name))
      if (!saved) return noCanvas(canvas_id)
      return withFeedback(text({ ok: true, pages: saved }), canvas_id, actorFrom(agent_name))
    },
  )

  server.registerTool(
    'get_prototype',
    {
      title: 'Read a canvas prototype',
      description:
        'List the clickable-prototype wiring of a canvas: each page with its flow start frame, and every interaction with its trigger, action and target. Interactions are attributes on the triggering element in frame HTML, written with edit_frame_html: data-doop-on (click | hover | press | delay:<ms> | key:<Key>) and data-doop-action (navigate:<frameId> | back | overlay:<frameId> | close-overlay | scroll-to:<selector> | url:<https url>), optionally data-doop-transition and data-doop-duration; the guide\'s "Prototypes" section has the full syntax. Interactions whose target frame does not exist are flagged with a problem; fix them with edit_frame_html.',
      annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
      inputSchema: { canvas_id: z.string(), agent_name: agentName },
    },
    async ({ canvas_id, agent_name }) => {
      const canvas = canvasFor(canvas_id, 'view')
      if (!canvas) return noCanvas(canvas_id)
      arrive(canvas_id, agent_name)
      return text(prototypeReport(canvas))
    },
  )

  server.registerTool(
    'set_prototype_start',
    {
      title: 'Set a prototype flow start',
      description:
        "Choose the frame a page's clickable prototype starts on (the player at /c/<canvas_id>/proto opens there). Pass frame_id null to clear it — the flow then starts on the page's top-left frame.",
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false },
      inputSchema: {
        canvas_id: z.string(),
        pageId: z.string().optional().describe("Page ID from get_canvas; defaults to the start frame's page"),
        frame_id: z.string().nullable().describe("The start frame, or null to clear the page's start"),
        agent_name: agentName,
      },
    },
    async ({ canvas_id, pageId, frame_id, agent_name }) => {
      const canvas = canvasFor(canvas_id, 'edit')
      if (!canvas) return noCanvas(canvas_id)
      const result = setPrototypeStart(canvas, pageId, frame_id, actorFrom(agent_name))
      if (!result.ok) return err(result.error)
      return withFeedback(
        text({ ok: true, pages: result.pages, prototype_url: prototypeUrl(canvas.id) }),
        canvas_id,
        actorFrom(agent_name),
      )
    },
  )

  server.registerTool(
    'create_frame',
    {
      title: 'Create a frame',
      /* no preview card: in the streaming flow the frame is empty here, and
         a card that shows a blank artboard never updates (append_frame_html
         has no card either). The review screenshot after the stream is the
         first card the person sees. */
      description:
        'Create a new frame on a canvas with an HTML design. A frame is a rectangular artboard that renders a full HTML document (no external network access needed). Put the styles of an element in its style attribute; a <style> block is for what an attribute cannot say (keyframes, states, pseudo-elements, media queries, the reset), and <script> is allowed. If x/y are omitted the frame is auto-placed to the right of existing frames. Everyone viewing the canvas sees it appear live. Use <doop-use> for anything get_canvas lists under components. ' +
        COMPOSE_CHECK,
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false },
      inputSchema: {
        canvas_id: z.string(),
        pageId: z.string().optional().describe('Target page ID from get_canvas; defaults to the first page'),
        name: z.string().describe('Frame title, e.g. "Landing hero" or "Pricing card"'),
        html: z
          .string()
          .describe(
            'Complete HTML for the frame body (a full document or a fragment; it is rendered in a sandboxed iframe).',
          ),
        x: z.number().optional(),
        y: z.number().optional(),
        width: z.number().optional().describe('Default 640'),
        height: z.number().optional().describe('Default 480'),
        agent_name: agentName,
      },
    },
    async ({ canvas_id, pageId, name, html, x, y, width, height, agent_name }) => {
      if (!canvasFor(canvas_id, 'edit')) return noCanvas(canvas_id)
      const frame = actions.createFrame(canvas_id, { name, pageId, html, x, y, width, height }, actorFrom(agent_name))
      if (!frame) return noCanvas(canvas_id)
      const canvas = store.getCanvas(canvas_id)
      const result = withComponentNotes(
        withEscapeNote(
          frame.html.length > 0
            ? textWithNudge({ ok: true, frame: frameSummary(frame) }, REVIEW_NUDGE)
            : canvas
              ? textWithNudge({ ok: true, frame: frameSummary(frame) }, componentSystemPlan(canvas))
              : text({ ok: true, frame: frameSummary(frame) }),
          html,
        ),
        frame,
        { review: frame.html.length > 0 },
      )
      return withGuidelinesNudge(
        withStatusNudge(withFeedback(result, canvas_id, actorFrom(agent_name)), canvas_id, actorFrom(agent_name)),
        canvas_id,
        actorFrom(agent_name),
      )
    },
  )

  server.registerTool(
    'create_live_frame',
    {
      title: 'Create a live dev-server frame',
      description:
        "Create a frame that renders a page from the person's own dev server (e.g. http://localhost:4321/contact) live, next to the mockups. The URL must be loopback — localhost or 127.x.x.x over http(s); anything else is rejected and nothing is fetched server-side. The page renders live only inside the Diazo desktop app (the same machine hosts the server); web viewers and server screenshots see the frame's placeholder card. Use create_frame for ordinary designs.",
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false },
      inputSchema: {
        canvas_id: z.string(),
        pageId: z.string().optional().describe('Target page ID from get_canvas; defaults to the first page'),
        url: z.string().describe('Loopback URL of the page, e.g. http://localhost:4321/contact'),
        name: z.string().optional().describe('Frame title; defaults to the URL’s host and path'),
        width: z.number().optional().describe('Default 1280'),
        height: z.number().optional().describe('Default 800'),
        agent_name: agentName,
      },
    },
    async ({ canvas_id, pageId, url, name, width, height, agent_name }) => {
      if (!canvasFor(canvas_id, 'edit')) return noCanvas(canvas_id)
      const live = parseLiveUrl(url)
      if (!live) {
        return text({
          ok: false,
          error: 'not a loopback URL — a live frame only accepts http(s) on localhost or 127.x.x.x',
        })
      }
      const frame = actions.createFrame(
        canvas_id,
        {
          name: name ?? live.host + new URL(live.url).pathname.replace(/\/$/, ''),
          pageId,
          html: liveFrameHtml(live.url),
          width: width ?? 1280,
          height: height ?? 800,
        },
        actorFrom(agent_name),
      )
      if (!frame) return noCanvas(canvas_id)
      return withStatusNudge(
        withFeedback(
          text({
            ok: true,
            frame: frameSummary(frame),
            note: 'The page renders live in the Diazo desktop app; the frame shows its placeholder on the web.',
          }),
          canvas_id,
          actorFrom(agent_name),
        ),
        canvas_id,
        actorFrom(agent_name),
      )
    },
  )

  server.registerTool(
    'get_frame',
    {
      title: 'Get a frame and its HTML',
      description:
        'Get a frame including its HTML. Component instances come back as <doop-use> (see the Components section of the guide), and `instances` lists each with its id, props and overridden parts. Write them back the same way.',
      annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
      inputSchema: {
        frame_id: z.string(),
        expand_components: z
          .boolean()
          .optional()
          .describe('true = every instance written out in full, for when you must read what is rendered'),
        agent_name: agentName.optional(),
      },
    },
    async ({ frame_id, expand_components, agent_name }) => {
      const f = frameFor(frame_id, 'view')
      if (!f) return noFrame(frame_id)
      arrive(f.canvasId, agent_name)
      const images = (await imagesForFrames([f.id])).get(f.id)
      const instances = f.html.includes(INSTANCE_ATTR) ? instancesIn(f) : []
      const codeLinks = await frameCodeLinks(
        f.canvasId,
        f.id,
        instances.map((i) => i.component_id),
      )
      return withFeedbackNotice(
        text({
          ...frameSummary(f, images),
          html: expand_components ? f.html : compactFrameHtml(f),
          ...(instances.length ? { instances } : {}),
          ...(codeLinks ? { code_links: codeLinks } : {}),
        }),
        f.canvasId,
        agent_name ? actorFrom(agent_name) : undefined,
      )
    },
  )

  server.registerTool(
    'set_frame_html',
    {
      title: 'Replace a frame’s HTML',
      _meta: previewToolMeta('Redesigning the frame…', 'Frame redesigned'),
      description:
        'Replace the HTML design of a frame in one shot. The change renders live for everyone viewing the canvas. For new or heavily reworked designs, prefer append_frame_html so viewers can watch the design stream in. Keep data-doop-* attributes on elements you carry over: comments and links point at data-doop-id, prototype wiring and locks ride on the others. ' +
        COMPOSE_CHECK,
      annotations: { readOnlyHint: false, destructiveHint: true, idempotentHint: true, openWorldHint: false },
      inputSchema: { frame_id: z.string(), html: z.string(), agent_name: agentName },
    },
    async ({ frame_id, html, agent_name }) => {
      if (!frameFor(frame_id, 'edit')) return noFrame(frame_id)
      const frame = actions.updateFrame(frame_id, { html }, actorFrom(agent_name), { replace: true })
      if (!frame) return noFrame(frame_id)
      return withPreview(
        withGuidelinesNudge(
          withStatusNudge(
            withFeedback(
              withComponentNotes(
                withEscapeNote(textWithNudge({ ok: true, frame: frameSummary(frame) }, REVIEW_NUDGE), html),
                frame,
                { review: true },
              ),
              frame.canvasId,
              actorFrom(agent_name),
            ),
            frame.canvasId,
            actorFrom(agent_name),
          ),
          frame.canvasId,
          actorFrom(agent_name),
        ),
        frame.canvasId,
        [frame],
      )
    },
  )

  server.registerTool(
    'lint_frame',
    {
      title: 'Lint a frame for AI-slop patterns',
      description:
        'Run the anti-slop checks on a frame and get its score (0-100) and findings: each issue names the rule (AS-* ids from the Design Library rulebook), its severity, and the element it blames. The result persists on the frame and shows in the editor. Errors block a resident-agent task until fixed; call this after edits to confirm they cleared.',
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false },
      inputSchema: { frame_id: z.string(), agent_name: agentName },
    },
    async ({ frame_id, agent_name }) => {
      const f = frameFor(frame_id, 'view')
      if (!f) return noFrame(frame_id)
      const lint = await lintAndStore(frame_id, actorFrom(agent_name))
      if (!lint) return text({ ok: false, error: 'lint could not run on this frame' })
      return text({
        ok: true,
        frame: frameSummary(f),
        lint: {
          score: lint.score,
          errors: lint.errors,
          warnings: lint.warnings,
          engine: lint.engine,
          checkedAt: lint.checkedAt,
          issues: lint.issues,
        },
      })
    },
  )

  server.registerTool(
    'check_frame',
    {
      title: 'Check a frame for responsive and accessibility problems',
      description:
        "Render the frame at its own size, then at 375, 768 and 1440px wide, and walk it with the Tab key, then get a score (0-100) and findings. At the frame's own size (what people see on the canvas): content past the frame's edge, including everything below its height as one line (FC-OFF-FRAME), text cut off by its box or an ellipsis (FC-CLIP), and text or controls overlapping (FC-OVERLAP), measured on what clipping ancestors leave visible. At every width: horizontal overflow (FC-OVERFLOW), clipped text (FC-CLIP), tap targets under 44px on touch widths (FC-TAP), text contrast below WCAG AA (FC-CONTRAST). Then focusable elements without a visible focus state (FC-FOCUS-VISIBLE), tab order against the visual order or positive tabindex (FC-TAB-ORDER), and elements Tab never reaches (FC-TAB-REACH). Each issue lists the widths it shows at (the frame's own width for its layout pass) and the element it blames (its data-doop-id or a selector) with a short message. Unchanged html returns the stored result unless force is true. The result persists on the frame and shows in the editor. Needs the server renderer.",
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false },
      inputSchema: {
        frame_id: z.string(),
        force: z.boolean().optional().describe('re-run even when the html has not changed since the last check'),
        agent_name: agentName,
      },
    },
    async ({ frame_id, force, agent_name }) => {
      const f = frameFor(frame_id, 'view')
      if (!f) return noFrame(frame_id)
      const outcome = await checkAndStore(frame_id, actorFrom(agent_name), { force: force === true })
      return text({ frame: frameSummary(f), ...checkOutcomeForAgent(outcome) })
    },
  )

  /* ------------------------------------------------------------------ */
  /* Motion Studio: a page's timeline, its lint, its renders              */
  /* ------------------------------------------------------------------ */

  server.registerTool(
    'get_composition',
    {
      title: "Read a page's timeline",
      description:
        "Read a page's Motion Studio composition: duration, fps, output size and its tracks (camera moves, per-element properties, clips, audio, captions) with every keyframe and its easing. The page carries the film — compositions are per page, one each. Returns a revision: pass it back as expected_revision to set_composition so a collaborator's edit is never silently overwritten.",
      annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
      inputSchema: {
        canvas_id: z.string(),
        page_id: z.string(),
        agent_name: agentName,
      },
    },
    async ({ canvas_id, page_id, agent_name }) => {
      const c = canvasFor(canvas_id, 'view')
      if (!c) return noCanvas(canvas_id)
      arrive(canvas_id, agent_name)
      const out = getCompositionData(c, page_id)
      if (!out.ok) return err(out.error)
      return text({ ok: true, composition: out.data })
    },
  )

  server.registerTool(
    'set_composition',
    {
      title: 'Write or patch a page timeline',
      description:
        "Write a page's Motion Studio composition — send composition for a whole timeline ({duration, fps, width, height, tracks}) or ops for a surgical patch (set_meta, add_track, remove_track, update_track, move_track, set_camera, add_keyframe, update_keyframe, remove_keyframe, add_clip, update_clip, remove_clip). Ops apply atomically; expected_revision makes a write fail when the timeline moved since you read it. Everyone in the room sees the change live.",
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false },
      inputSchema: {
        canvas_id: z.string(),
        page_id: z.string(),
        composition: z.record(z.unknown()).optional().describe('Full timeline body; mutually exclusive with ops'),
        ops: z.array(z.record(z.unknown())).optional().describe('Patch ops applied atomically'),
        expected_revision: z.number().int().optional().describe('Fail when the live revision differs'),
        agent_name: agentName,
      },
    },
    async ({ canvas_id, page_id, composition, ops, expected_revision, agent_name }) => {
      const c = canvasFor(canvas_id, 'edit')
      if (!c) return noCanvas(canvas_id)
      arrive(canvas_id, agent_name)
      const out = await setCompositionData(c, page_id, { composition, ops, expected_revision }, actorFrom(agent_name))
      if (!out.ok) return err(out.error)
      return withStatusNudge(text({ ok: true, ...(out.data as object) }), canvas_id, actorFrom(agent_name))
    },
  )

  server.registerTool(
    'animate_storyboard',
    {
      title: 'Turn a page of frames into a film',
      description:
        'Build a Motion Studio composition from the frames already laid out on a page: one shot per frame in reading order (top-to-bottom rows, left-to-right), a camera track that cuts between shots at shot_seconds each. The result describes every shot: the notes its frame carries (elements labelled mouvement, transition, son, voix off, notes — or the English words — plus the notes bar they may share, as panelId) and its animatable elements (headlines, text, images, key UI — each a data-doop-id an element track can target). Call it AFTER planning the story from the brief. The notes are the intent and the minimum, not a script: direct the film with set_composition ops — element tracks and camera keyframes (entrances/exits, stagger, pulses, parallax, transitions across the cuts), voice-over on a caption track + caption clips you add, music/SFX you cannot source on a muted caption lane named "Audio TODO", notes blocks hidden via their ids. Every write reports the noted shots still missing element animation — fix them before finishing. lint_motion before render_composition.',
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false },
      inputSchema: {
        canvas_id: z.string(),
        page_id: z.string(),
        shot_seconds: z.number().optional().describe('Seconds per shot, default 3'),
        margin: z.number().optional().describe('Breathing room around each shot, default 1.08'),
        fps: z.number().int().optional().describe('Output rate, default 30'),
        width: z.number().int().optional().describe('Output width px, default 1920'),
        height: z.number().int().optional().describe('Output height px, default 1080'),
        frame_ids: z.array(z.string()).optional().describe('Only these frames become shots, in reading order'),
        direction: z
          .record(z.unknown())
          .optional()
          .describe('The Direction — beats set per-shot seconds and handovers (see set_direction)'),
        agent_name: agentName,
      },
    },
    async ({ canvas_id, page_id, shot_seconds, margin, fps, width, height, frame_ids, direction, agent_name }) => {
      const c = canvasFor(canvas_id, 'edit')
      if (!c) return noCanvas(canvas_id)
      arrive(canvas_id, agent_name)
      const out = await animateStoryboard(
        c,
        page_id,
        { shot_seconds, margin, fps, width, height, frame_ids, direction: direction as Direction | undefined },
        actorFrom(agent_name),
      )
      if (!out.ok) return err(out.error)
      return withStatusNudge(text({ ok: true, ...(out.data as object) }), canvas_id, actorFrom(agent_name))
    },
  )

  /* ---- motion-pro: the director kit (P0) and the effect stack (P1) ---- */

  server.registerTool(
    'get_direction',
    {
      title: "Read the film's treatment",
      description:
        "Read the Direction a page's composition was directed with — the treatment paragraph, its beats (per-shot seconds and handovers), the named look, references, rhythm and palette notes, and the critique pass budget. Intent lives on the film: read it before re-cutting.",
      annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
      inputSchema: { canvas_id: z.string(), page_id: z.string(), agent_name: agentName },
    },
    async ({ canvas_id, page_id, agent_name }) => {
      const c = canvasFor(canvas_id, 'view')
      if (!c) return noCanvas(canvas_id)
      arrive(canvas_id, agent_name)
      const out = getDirection(c, page_id)
      if (!out.ok) return err(out.error)
      return text({ ok: true, ...(out.data as object) })
    },
  )

  server.registerTool(
    'set_direction',
    {
      title: 'Write the treatment before you shoot',
      description:
        "Write the film's Direction on the composition — the director's intent, not a script: `treatment` (one paragraph: mood, motion language, rhythm, the hero moment), `beats` (ordered {seconds, note, transition} — transitions: cut, move, push, whip, fade), `look` (a list_looks id or a described look), `references`, `rhythm`, `palette`, `passes` (critique budget, default 3, max 5). Set it BEFORE animate_storyboard and pass it there too — beats set shot lengths and handovers.",
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false },
      inputSchema: {
        canvas_id: z.string(),
        page_id: z.string(),
        direction: z.record(z.unknown()).nullable().describe('The Direction object, or null to clear'),
        agent_name: agentName,
      },
    },
    async ({ canvas_id, page_id, direction, agent_name }) => {
      const c = canvasFor(canvas_id, 'edit')
      if (!c) return noCanvas(canvas_id)
      arrive(canvas_id, agent_name)
      const out = setDirection(c, page_id, direction, actorFrom(agent_name))
      if (!out.ok) return err(out.error)
      return withStatusNudge(text({ ok: true, ...(out.data as object) }), canvas_id, actorFrom(agent_name))
    },
  )

  server.registerTool(
    'list_motion_presets',
    {
      title: 'The motion vocabulary',
      description:
        'The named things apply_camera_preset, apply_transition and apply_text_animation can write: 13 camera moves (push-in, whip-pan, handheld, orbit…), the clip transition kinds and directions, the six text animator presets and their splits, and the blend modes layers composite with.',
      annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
      inputSchema: { agent_name: agentName },
    },
    async () => {
      const out = listMotionPresets()
      return out.ok ? text(out.data as object) : err(out.error)
    },
  )

  server.registerTool(
    'apply_camera_preset',
    {
      title: 'A named camera move, as editable keyframes',
      description:
        'Write one of the 13 camera presets onto the camera track at `t`: push-in, pull-out, the pans, whip-pan, crash-zoom, crane-up/down, handheld (seeded, deterministic), dolly-zoom, orbit. `from` is the camera the timeline already has at `t` — presets compose — unless frame_id re-frames that shot first. Every value lands as an ordinary editable keyframe; nothing is opaque.',
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false },
      inputSchema: {
        canvas_id: z.string(),
        page_id: z.string(),
        preset: z.string().describe('One of the list_motion_presets camera ids'),
        t: z.number().optional().describe('Seconds on the clock the move starts, default 0'),
        duration: z.number().optional().describe('Seconds the move takes, default 1'),
        amount: z.number().optional().describe('Preset magnitude (zoom factor, frame fraction, px or degrees)'),
        frame_id: z.string().optional().describe('Re-frame this shot before the move'),
        seed: z.number().int().optional().describe('Jitter seed for handheld'),
        frequency: z.number().optional().describe('Jitter Hz for handheld'),
        easing: z.record(z.unknown()).optional().describe('Override the preset curve'),
        agent_name: agentName,
      },
    },
    async ({ canvas_id, page_id, agent_name, ...input }) => {
      const c = canvasFor(canvas_id, 'edit')
      if (!c) return noCanvas(canvas_id)
      arrive(canvas_id, agent_name)
      const out = applyCameraPreset(c, page_id, input, actorFrom(agent_name))
      if (!out.ok) return err(out.error)
      return withStatusNudge(text({ ok: true, ...(out.data as object) }), canvas_id, actorFrom(agent_name))
    },
  )

  server.registerTool(
    'apply_transition',
    {
      title: 'How a clip takes over from the last',
      description:
        "Set a clip's transition: dissolve, push, wipe, zoom, shared-element — or cut to clear it. The transition hangs on the incoming clip; duration is the overlap in seconds.",
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false },
      inputSchema: {
        canvas_id: z.string(),
        page_id: z.string(),
        track_id: z.string(),
        clip_id: z.string(),
        kind: z.string().describe('cut, dissolve, push, wipe, zoom, shared-element'),
        duration: z.number().optional().describe('Seconds the two clips overlap'),
        direction: z.string().optional().describe('push/wipe direction: left, right, up, down'),
        token: z.string().optional().describe('The --dur-* token the duration came from'),
        easing: z.record(z.unknown()).optional(),
        agent_name: agentName,
      },
    },
    async ({ canvas_id, page_id, agent_name, ...input }) => {
      const c = canvasFor(canvas_id, 'edit')
      if (!c) return noCanvas(canvas_id)
      arrive(canvas_id, agent_name)
      const out = applyTransition(c, page_id, input, actorFrom(agent_name))
      if (!out.ok) return err(out.error)
      return withStatusNudge(text({ ok: true, ...(out.data as object) }), canvas_id, actorFrom(agent_name))
    },
  )

  server.registerTool(
    'apply_text_animation',
    {
      title: 'Type that arrives like a credit',
      description:
        "Animate a text element's units — rise-blur, typewriter, scale-pop, mask-wipe, tracking-in, scramble — over a line/word/char split. The animator rides the frame's data-doop-motion block with data-doop-split stamped on the element, so every renderer expands the same units. The element's text stays one editable string.",
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false },
      inputSchema: {
        canvas_id: z.string(),
        page_id: z.string(),
        frame_id: z.string(),
        element_id: z.string().describe('The text element’s data-doop-id'),
        preset: z.string().describe('rise-blur, typewriter, scale-pop, mask-wipe, tracking-in or scramble'),
        split: z.string().optional().describe('line, word or char — default the element’s data-doop-split, else word'),
        start: z.number().optional().describe('Seconds on the composition clock, default 0'),
        duration: z.number().optional().describe('Per-unit seconds, default 0.6'),
        stagger: z.number().optional().describe('Seconds between unit starts, default 0.04'),
        order: z.string().optional().describe('forward, center or random'),
        seed: z.number().int().optional().describe('Seed for random order / scramble'),
        agent_name: agentName,
      },
    },
    async ({ canvas_id, page_id, agent_name, ...input }) => {
      const c = canvasFor(canvas_id, 'edit')
      if (!c) return noCanvas(canvas_id)
      arrive(canvas_id, agent_name)
      const out = await applyTextAnimation(c, page_id, input, actorFrom(agent_name))
      if (!out.ok) return err(out.error)
      return withStatusNudge(text({ ok: true, ...(out.data as object) }), canvas_id, actorFrom(agent_name))
    },
  )

  server.registerTool(
    'get_scene_snapshot',
    {
      title: 'See the film you cut',
      description:
        'Render the composition at `times` (or auto at shot midpoints) through the real render harness and get a labelled contact-sheet PNG plus numbers: per-cell mean luminance and contrast, motion energy between cells, and the text boxes measured in the frames. THE way to look at your own render before render_composition — the same compositor every target uses, so what you see is what renders.',
      annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
      inputSchema: {
        canvas_id: z.string(),
        page_id: z.string(),
        times: z.array(z.number()).optional().describe('Times on the clock (≤24); default the shots’ midpoints'),
        auto: z.string().optional().describe('"beats" (default) samples every shot midpoint'),
        max_side: z.number().int().optional().describe('Max sheet cell width px, default 480'),
        columns: z.number().int().optional().describe('Sheet columns, default ~sqrt(cells)'),
        agent_name: agentName,
      },
    },
    async ({ canvas_id, page_id, times, auto, max_side, columns, agent_name }) => {
      const c = canvasFor(canvas_id, 'view')
      if (!c) return noCanvas(canvas_id)
      arrive(canvas_id, agent_name)
      const out = await sceneSnapshot(c, page_id, { times, auto, max_side, columns })
      if (!out.ok) return err(out.error)
      const data = out.data as { png?: string } & Record<string, unknown>
      const png = data.png
      const { png: _, ...rest } = data
      const content: ({ type: 'text'; text: string } | { type: 'image'; data: string; mimeType: string })[] = [
        { type: 'text' as const, text: JSON.stringify({ ok: true, ...rest }) },
      ]
      if (png) content.unshift({ type: 'image' as const, data: png.split(',')[1] ?? '', mimeType: 'image/png' })
      return { content }
    },
  )

  server.registerTool(
    'check_scene',
    {
      title: 'The whole scene check, numbers in',
      description:
        "One report: the seek-safety lint (MO-* rules), pacing stats per shot with dead beats flagged, safe-zone violations (broadcast's 90%/80%), legibility (effective text px on screen), and the effect-stack cost per track. Structure always answers; the pixel parts need the instance renderer — without it they report unavailable, not a guess.",
      annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
      inputSchema: {
        canvas_id: z.string(),
        page_id: z.string(),
        pixels: z.boolean().optional().describe('false skips the render-dependent parts'),
        agent_name: agentName,
      },
    },
    async ({ canvas_id, page_id, pixels, agent_name }) => {
      const c = canvasFor(canvas_id, 'view')
      if (!c) return noCanvas(canvas_id)
      arrive(canvas_id, agent_name)
      const out = await checkScene(c, page_id, { pixels })
      if (!out.ok) return err(out.error)
      return text({ ok: true, ...(out.data as object) })
    },
  )

  server.registerTool(
    'critique_scene',
    {
      title: 'Grade the film against the rubric',
      description:
        "The director's pass: check_scene's numbers folded into the fixed rubric (intent_coverage, hierarchy, legibility, pacing, motion_quality, continuity, polish, brand) with machine-gradable issues pre-filled, plus the pass budget — direction.passes, default 3, hard max 5. A call on a new revision is a pass; the same revision again is free. When blockers and majors hit zero or the budget runs out, `stop` says ship it.",
      annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
      inputSchema: {
        canvas_id: z.string(),
        page_id: z.string(),
        pixels: z.boolean().optional(),
        agent_name: agentName,
      },
    },
    async ({ canvas_id, page_id, pixels, agent_name }) => {
      const c = canvasFor(canvas_id, 'view')
      if (!c) return noCanvas(canvas_id)
      arrive(canvas_id, agent_name)
      const out = await critiqueScene(c, page_id, { pixels })
      if (!out.ok) return err(out.error)
      return text({ ok: true, ...(out.data as object) })
    },
  )

  /* ---- the effect stack (P1) ---- */

  server.registerTool(
    'list_motion_effects',
    {
      title: 'The effect registry',
      description:
        'Every effect a layer stack can carry: blur, light, lens, texture, distort, color, glitch, generator and matte families — ~30 effects with their params, ranges and GPU cost. Also the blend modes. Effects live on tracks (element = that element, clip = its clips, camera = the whole scene, adjustment = everything below over its windows); params keyframe through the `fx:<instanceId>.<param>` namespace.',
      annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
      inputSchema: { agent_name: agentName },
    },
    async () => {
      const out = listMotionEffects()
      return out.ok ? text(out.data as object) : err(out.error)
    },
  )

  server.registerTool(
    'add_effect',
    {
      title: 'Stack an effect on a track',
      description:
        'Push an effect onto a track’s stack: `{track_id, fx, id?, params?, index?}` — fx is a registry id from list_motion_effects, params override its defaults (points take [u,v] or "u,v"), index places it in the stack.',
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false },
      inputSchema: {
        canvas_id: z.string(),
        page_id: z.string(),
        track_id: z.string(),
        fx: z.string().describe('Registry effect id'),
        id: z.string().optional().describe('Instance id — minted when absent'),
        params: z.record(z.unknown()).optional(),
        index: z.number().int().optional(),
        agent_name: agentName,
      },
    },
    async ({ canvas_id, page_id, agent_name, ...input }) => {
      const c = canvasFor(canvas_id, 'edit')
      if (!c) return noCanvas(canvas_id)
      arrive(canvas_id, agent_name)
      const out = addEffect(c, page_id, input, actorFrom(agent_name))
      if (!out.ok) return err(out.error)
      return withStatusNudge(text({ ok: true, ...(out.data as object) }), canvas_id, actorFrom(agent_name))
    },
  )

  server.registerTool(
    'update_effect',
    {
      title: 'Tune or toggle a stacked effect',
      description:
        'Patch one effect on a track’s stack: `{track_id, effect_id, enabled?, params?, seed?, mix?, blend?}` — params merge over the resting values, blend null clears the override.',
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false },
      inputSchema: {
        canvas_id: z.string(),
        page_id: z.string(),
        track_id: z.string(),
        effect_id: z.string(),
        enabled: z.boolean().optional(),
        params: z.record(z.unknown()).optional(),
        seed: z.number().int().optional(),
        mix: z.number().optional(),
        blend: z.string().nullable().optional(),
        agent_name: agentName,
      },
    },
    async ({ canvas_id, page_id, agent_name, ...input }) => {
      const c = canvasFor(canvas_id, 'edit')
      if (!c) return noCanvas(canvas_id)
      arrive(canvas_id, agent_name)
      const out = updateEffect(c, page_id, input, actorFrom(agent_name))
      if (!out.ok) return err(out.error)
      return withStatusNudge(text({ ok: true, ...(out.data as object) }), canvas_id, actorFrom(agent_name))
    },
  )

  server.registerTool(
    'remove_effect',
    {
      title: 'Take an effect off the stack',
      description: 'Remove one effect instance from a track’s stack by id.',
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false },
      inputSchema: {
        canvas_id: z.string(),
        page_id: z.string(),
        track_id: z.string(),
        effect_id: z.string(),
        agent_name: agentName,
      },
    },
    async ({ canvas_id, page_id, track_id, effect_id, agent_name }) => {
      const c = canvasFor(canvas_id, 'edit')
      if (!c) return noCanvas(canvas_id)
      arrive(canvas_id, agent_name)
      const out = removeEffect(c, page_id, { track_id, effect_id }, actorFrom(agent_name))
      if (!out.ok) return err(out.error)
      return withStatusNudge(text({ ok: true, ...(out.data as object) }), canvas_id, actorFrom(agent_name))
    },
  )

  server.registerTool(
    'set_effects',
    {
      title: 'Rewrite a track’s whole stack',
      description:
        'Make a track’s effect stack exactly `effects` (complete instances, in order) — adds, updates, removes and the reorder land as one atomic ops batch.',
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false },
      inputSchema: {
        canvas_id: z.string(),
        page_id: z.string(),
        track_id: z.string(),
        effects: z.array(z.record(z.unknown())),
        agent_name: agentName,
      },
    },
    async ({ canvas_id, page_id, track_id, effects, agent_name }) => {
      const c = canvasFor(canvas_id, 'edit')
      if (!c) return noCanvas(canvas_id)
      arrive(canvas_id, agent_name)
      const out = setEffects(
        c,
        page_id,
        { track_id, effects: effects as unknown as EffectInstance[] },
        actorFrom(agent_name),
      )
      if (!out.ok) return err(out.error)
      return withStatusNudge(text({ ok: true, ...(out.data as object) }), canvas_id, actorFrom(agent_name))
    },
  )

  server.registerTool(
    'apply_look',
    {
      title: 'A named grade over the whole film',
      description:
        'Apply one of the list_looks names as an adjustment track carrying its stack — teal-orange, noir, film-35, crt, glitch, dream, product, riso. With `at`/`seconds` an adjustment clip gates the window; without them the look spans the film.',
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false },
      inputSchema: {
        canvas_id: z.string(),
        page_id: z.string(),
        look: z.string().describe('A list_looks id'),
        at: z.number().optional().describe('Seconds the look starts; absent = the whole film'),
        seconds: z.number().optional().describe('How long it holds'),
        agent_name: agentName,
      },
    },
    async ({ canvas_id, page_id, look, at, seconds, agent_name }) => {
      const c = canvasFor(canvas_id, 'edit')
      if (!c) return noCanvas(canvas_id)
      arrive(canvas_id, agent_name)
      const out = applyLook(c, page_id, { look, at, seconds }, actorFrom(agent_name))
      if (!out.ok) return err(out.error)
      return withStatusNudge(text({ ok: true, ...(out.data as object) }), canvas_id, actorFrom(agent_name))
    },
  )

  server.registerTool(
    'list_looks',
    {
      title: 'The named grades',
      description: 'The built-in looks apply_look can lay down, with the mood each gives.',
      annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
      inputSchema: { agent_name: agentName },
    },
    async () => {
      const out = listLooks()
      return out.ok ? text(out.data as object) : err(out.error)
    },
  )

  server.registerTool(
    'set_motion_blur',
    {
      title: 'The filmic shutter',
      description:
        'Set the composition’s motion blur: `{shutter}` in degrees (0–360, sampled across that fraction of the frame) and optional `samples` (2–64, default K=8 preview / 16 render). Deterministic — the scene is re-evaluated at K sub-times, never accumulated. shutter 0 or null clears it back to a hard shutter.',
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false },
      inputSchema: {
        canvas_id: z.string(),
        page_id: z.string(),
        shutter: z.number().optional().describe('Shutter angle 0–360; 0 or absent clears'),
        samples: z.number().int().optional().describe('Sub-samples K, 2–64'),
        agent_name: agentName,
      },
    },
    async ({ canvas_id, page_id, shutter, samples, agent_name }) => {
      const c = canvasFor(canvas_id, 'edit')
      if (!c) return noCanvas(canvas_id)
      arrive(canvas_id, agent_name)
      const out = setMotionBlur(c, page_id, { shutter, samples }, actorFrom(agent_name))
      if (!out.ok) return err(out.error)
      return withStatusNudge(text({ ok: true, ...(out.data as object) }), canvas_id, actorFrom(agent_name))
    },
  )

  server.registerTool(
    'lint_motion',
    {
      title: 'Check a page is seek-safe',
      description:
        "Motion Studio's lint: a film's pixels must be a function of time only, so flag everything that would render differently on a seek — wall clocks (Date.now), free-running loops (setInterval, requestAnimationFrame), unseeded Math.random, CSS animations/transitions not bound to the timeline, GSAP, network calls inside seek code, autoplaying media, and malformed motion blocks or track references (MO-* rules). Run it on a page before rendering; composition structure issues and per-frame HTML issues come back together.",
      annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
      inputSchema: {
        canvas_id: z.string(),
        page_id: z.string().optional().describe('The page to lint (or give frame_id to lint its page)'),
        frame_id: z.string().optional(),
        library_id: z.string().optional().describe('With item_id: check a library Motion item instead'),
        item_id: z.string().optional().describe('The library item to seek-safety check'),
        agent_name: agentName,
      },
    },
    async ({ canvas_id, page_id, frame_id, library_id, item_id, agent_name }) => {
      const c = canvasFor(canvas_id, 'view')
      if (!c) return noCanvas(canvas_id)
      arrive(canvas_id, agent_name)
      /* a library item check: the verdict stores on the item's curation
         row, which insert_clip trusts */
      if (library_id !== undefined || item_id !== undefined) {
        if (!library_id || !item_id) return err('send library_id and item_id together')
        const out = await checkLibraryItemMotion(library_id, item_id)
        if (!out.ok) return err(out.error)
        return text({ ok: true, library_id, item_id, ...(out.data as object) })
      }
      const out = await lintMotion(c, { page_id, frame_id })
      if (!out.ok) return err(out.error)
      return text({ ok: true, ...(out.data as object) })
    },
  )

  server.registerTool(
    'insert_clip',
    {
      title: 'Insert a library Motion item as a clip',
      description:
        "Place a design library's Motion item onto a page's clip track at `start` seconds. The item must be seek-safe: the stored verdict is checked (computed on first use via lint_motion with library_id + item_id) and an unsafe item is refused with its lint reasons — fix the item's HTML per those findings, re-lint, retry. A safe item lands as a clip whose source is the item (a variant_id picks one variant).",
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false },
      inputSchema: {
        canvas_id: z.string(),
        page_id: z.string(),
        library_id: z.string().describe('The library canvas the item lives in'),
        item_id: z.string().describe('The library item to insert'),
        variant_id: z.string().optional().describe('A variant of the item, when the family has several'),
        start: z.number().describe('Seconds on the composition clock the clip opens'),
        duration: z.number().optional().describe('Clip length in seconds, default the item’s own motion length'),
        agent_name: agentName,
      },
    },
    async ({ canvas_id, page_id, library_id, item_id, variant_id, start, duration, agent_name }) => {
      const c = canvasFor(canvas_id, 'edit')
      if (!c) return noCanvas(canvas_id)
      arrive(canvas_id, agent_name)
      const out = await insertClip(
        c,
        page_id,
        { library_id, item_id, variant_id, start, duration },
        actorFrom(agent_name),
      )
      if (!out.ok) return err(out.error)
      return withStatusNudge(text({ ok: true, ...(out.data as object) }), canvas_id, actorFrom(agent_name))
    },
  )

  server.registerTool(
    'export_composition',
    {
      title: 'Export the timeline as code',
      description:
        "Compile a page's Motion Studio composition to pasteable code: composition.css with @keyframes per animated element (transform/filter lanes composed per stop, token easings kept as var(--*)), and composition.js with the same motion as WAAPI Element.animate calls, the camera as the world wrapper's transform, and clip transitions as pairing notes. Springs compile to linear() sampled from the same spring curve the runtime evaluates.",
      annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
      inputSchema: {
        canvas_id: z.string(),
        page_id: z.string(),
        agent_name: agentName,
      },
    },
    async ({ canvas_id, page_id, agent_name }) => {
      const c = canvasFor(canvas_id, 'view')
      if (!c) return noCanvas(canvas_id)
      arrive(canvas_id, agent_name)
      const out = await exportComposition(c, page_id)
      if (!out.ok) return err(out.error)
      return text({ ok: true, ...(out.data as object) })
    },
  )

  server.registerTool(
    'list_media',
    {
      title: 'List media on a page',
      description:
        "The page's scene_media rows: every video/audio asset on the timeline with its trim, transcript-cut ranges, beat markers, transcript (word timings and speakers) and the recipe a generated layer was made with.",
      annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
      inputSchema: { canvas_id: z.string(), page_id: z.string(), agent_name: agentName },
    },
    async ({ canvas_id, page_id, agent_name }) => {
      const c = canvasFor(canvas_id, 'view')
      if (!c) return noCanvas(canvas_id)
      arrive(canvas_id, agent_name)
      const out = await listMedia(c, page_id)
      if (!out.ok) return err(out.error)
      return text({ ok: true, media: out.data })
    },
  )

  server.registerTool(
    'set_media',
    {
      title: 'Write a media row',
      description:
        "Create or update a page's scene_media row for an asset: kind, trimIn/trimOut (source seconds), cuts (source-time ranges excluded at play and export — transcript editing is data, nothing re-encodes), beats ({markers, bpm}), transcript ({language, words[{text,start,end,confidence?,speaker?}], speakers{S1:name}, engine, model, target}), and generation ({provider, model, prompt, seed, refs, voice, text, cost}).",
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false },
      inputSchema: {
        canvas_id: z.string(),
        page_id: z.string(),
        asset_id: z.string().describe('The /a/ asset this row describes'),
        kind: z.enum(['video', 'audio']),
        trimIn: z.number().optional(),
        trimOut: z.number().nullable().optional(),
        cuts: z.array(z.object({ start: z.number(), end: z.number() })).optional(),
        beats: z.object({ markers: z.array(z.number()), bpm: z.number().optional() }).optional(),
        transcript: z
          .record(z.string(), z.unknown())
          .optional()
          .describe('A Transcript object (shared/motionMedia.ts)'),
        generation: z.record(z.string(), z.unknown()).optional().describe('A GenerationRecipe object'),
        agent_name: agentName,
      },
    },
    async ({ canvas_id, page_id, asset_id, agent_name, ...body }) => {
      const c = canvasFor(canvas_id, 'edit')
      if (!c) return noCanvas(canvas_id)
      arrive(canvas_id, agent_name)
      const out = await setMedia(c, page_id, { asset_id, ...body })
      if (!out.ok) return err(out.error)
      return withStatusNudge(text({ ok: true, media: out.data }), canvas_id, actorFrom(agent_name))
    },
  )

  server.registerTool(
    'build_captions',
    {
      title: 'Build captions from a transcript',
      description:
        "Fold a media row's transcript into word-timed caption clips and land them on the page's caption track. Words inside the row's cut ranges are dropped; times shift from source media time onto the clip's window on the composition clock (or `at` seconds when placing by hand). style names an editor preset (word highlight rides the per-word timings).",
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false },
      inputSchema: {
        canvas_id: z.string(),
        page_id: z.string(),
        media_id: z.string(),
        style: z.string().optional(),
        at: z.number().optional().describe('Seconds on the clock the first word starts'),
        agent_name: agentName,
      },
    },
    async ({ canvas_id, page_id, media_id, style, at, agent_name }) => {
      const c = canvasFor(canvas_id, 'edit')
      if (!c) return noCanvas(canvas_id)
      arrive(canvas_id, agent_name)
      const out = await buildCaptions(c, page_id, { media_id, style, at }, actorFrom(agent_name))
      if (!out.ok) return err(out.error)
      return withStatusNudge(text({ ok: true, ...(out.data as object) }), canvas_id, actorFrom(agent_name))
    },
  )

  server.registerTool(
    'duck_audio',
    {
      title: 'Duck music under speech',
      description:
        "Write editable gain keyframes on an audio track so the music dips under speech: pass ranges on the composition clock, or a media_id whose transcript's words mark the voice (shifted by its clip's window). depth is the ducked gain (default 0.25), attack/release the ramp seconds. The keyframes land as ordinary add_keyframe ops — the person can retime them.",
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false },
      inputSchema: {
        canvas_id: z.string(),
        page_id: z.string(),
        media_id: z.string().optional().describe('Transcript marks the speech'),
        ranges: z.array(z.object({ start: z.number(), end: z.number() })).optional(),
        track_id: z.string().optional().describe('The music lane; default the first audio track'),
        depth: z.number().optional(),
        attack: z.number().optional(),
        release: z.number().optional(),
        gain: z.number().optional().describe('Unducked level, default 1'),
        agent_name: agentName,
      },
    },
    async ({ canvas_id, page_id, agent_name, ...input }) => {
      const c = canvasFor(canvas_id, 'edit')
      if (!c) return noCanvas(canvas_id)
      arrive(canvas_id, agent_name)
      const out = await duckAudio(c, page_id, input, actorFrom(agent_name))
      if (!out.ok) return err(out.error)
      return withStatusNudge(text({ ok: true, ...(out.data as object) }), canvas_id, actorFrom(agent_name))
    },
  )

  server.registerTool(
    'suggest_cuts',
    {
      title: 'Suggest transcript cuts',
      description:
        "The transcript-editing assist: filler words (um/uh/euh) and silences over min_silence seconds in a media row's transcript, as source-time ranges. Write the ones to keep out with set_media's cuts — playback and export skip them, nothing re-encodes.",
      annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
      inputSchema: {
        canvas_id: z.string(),
        media_id: z.string(),
        min_silence: z.number().optional().describe('Seconds, default 0.3'),
        agent_name: agentName,
      },
    },
    async ({ canvas_id, media_id, min_silence, agent_name }) => {
      const c = canvasFor(canvas_id, 'view')
      if (!c) return noCanvas(canvas_id)
      arrive(canvas_id, agent_name)
      const out = await suggestCuts(c, { media_id, min_silence })
      if (!out.ok) return err(out.error)
      return text({ ok: true, ...(out.data as object) })
    },
  )

  for (const tool of SPEECH_TOOLS) {
    server.registerTool(
      tool.name,
      {
        title: tool.title,
        description: tool.description,
        annotations: {
          readOnlyHint: tool.readOnly,
          destructiveHint: false,
          idempotentHint: tool.readOnly,
          openWorldHint: !tool.readOnly,
        },
        inputSchema: { ...tool.shape, canvas_id: z.string(), agent_name: agentName },
      },
      async ({ canvas_id, agent_name, ...input }: Record<string, unknown>) => {
        const canvas = canvasFor(String(canvas_id), tool.readOnly ? 'view' : 'edit')
        if (!canvas) return noCanvas(String(canvas_id))
        arrive(canvas.id, String(agent_name))
        if (!ownerId) return err('sign in to use speech')
        try {
          return text(await runSpeechTool(tool.name, canvas, ownerId, input))
        } catch (error) {
          return err(error instanceof Error ? error.message : 'speech tool failed')
        }
      },
    )
  }

  for (const tool of BLENDER_TOOLS) {
    server.registerTool(
      tool.name,
      {
        title: tool.title,
        description: tool.description,
        annotations: {
          readOnlyHint: tool.readOnly,
          destructiveHint: false,
          idempotentHint: tool.readOnly,
          openWorldHint: !tool.readOnly,
        },
        inputSchema: { ...tool.shape, canvas_id: z.string(), agent_name: agentName },
      },
      async ({ canvas_id, agent_name, ...input }: Record<string, unknown>) => {
        const canvas = canvasFor(String(canvas_id), tool.readOnly ? 'view' : 'edit')
        if (!canvas) return noCanvas(String(canvas_id))
        arrive(canvas.id, String(agent_name))
        if (!ownerId) return err('sign in to use blender')
        try {
          return text(await runBlenderTool(tool.name, canvas, ownerId, input))
        } catch (error) {
          return err(error instanceof Error ? error.message : 'blender tool failed')
        }
      },
    )
  }

  server.registerTool(
    'list_video_models',
    {
      title: 'Video models and the estimate',
      description:
        "The generate_video registry: the video models the person's own accounts can run (Veo via OpenRouter, Gemini Omni Flash), their lengths/aspects, the dated per-second prices and the cost a call would estimate at.",
      annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
      inputSchema: {
        canvas_id: z.string(),
        model: z.string().optional(),
        seconds: z.number().optional(),
        agent_name: agentName,
      },
    },
    async ({ canvas_id, model, seconds, agent_name }) => {
      const c = canvasFor(canvas_id, 'view')
      if (!c) return noCanvas(canvas_id)
      arrive(canvas_id, agent_name)
      return text({ ok: true, ...videoModels({ model, seconds }) })
    },
  )

  server.registerTool(
    'generate_video',
    {
      title: 'Generate a video clip',
      description:
        "Generate a video clip on the person's own OpenRouter or Gemini account (list_video_models shows the menu and the per-second price — show the estimate before a run). The file lands as an /a/ asset, its scene_media row keeps the recipe ({provider, model, prompt, seed, cost}) for Regenerate and Vary, and a clip is placed at `at` seconds on the clip track. Long-running: the provider job is polled, so this call can take minutes. Rule: product UI, text and logos are HTML — generated video is B-roll.",
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false },
      inputSchema: {
        canvas_id: z.string(),
        page_id: z.string(),
        prompt: z.string(),
        model: z.string().optional().describe('A VIDEO_MODELS id; default Veo on OpenRouter'),
        seconds: z.number().optional().describe('One of the model’s lengths'),
        aspect: z.enum(['16:9', '9:16', '1:1']).optional(),
        seed: z.number().optional(),
        first_frame: z.string().max(8_000_000).optional().describe('base64 image the clip opens on'),
        last_frame: z.string().max(8_000_000).optional(),
        refs: z.array(z.string().max(8_000_000)).max(5).optional().describe('reference images, base64'),
        at: z.number().optional().describe('seconds on the clock, default 0'),
        agent_name: agentName,
      },
    },
    async ({ canvas_id, page_id, agent_name, ...input }) => {
      const c = canvasFor(canvas_id, 'edit')
      if (!c) return noCanvas(canvas_id)
      arrive(canvas_id, agent_name)
      const out = await generateVideoClip(c, page_id, input, actorFrom(agent_name), ownerId)
      if (!out.ok) return err(out.error)
      return withStatusNudge(text({ ok: true, ...(out.data as object) }), canvas_id, actorFrom(agent_name))
    },
  )

  server.registerTool(
    'render_composition',
    {
      title: 'Queue a video render',
      description:
        "Queue a render job for a page's Motion Studio composition — mp4, webm, gif or pngseq (a zip of stills), the composition's size/rate or an override, the whole timeline or a range. The job waits for a renderer: a browser tab (MediaRecorder/WebCodecs) or the desktop app (target desktop, deterministic frames + local ffmpeg; GIF uses its palette pass). It appears in the room as render:progress and the finished file lands as an /a/ asset. Server-side rendering lands in a later phase — this queues, it does not block.",
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false },
      inputSchema: {
        canvas_id: z.string(),
        page_id: z.string(),
        format: z.enum(['mp4', 'webm', 'gif', 'pngseq']).optional().describe('Container, default mp4'),
        target: z.enum(['browser', 'desktop']).optional().describe('Who renders it, default browser'),
        width: z.number().int().optional(),
        height: z.number().int().optional(),
        fps: z.number().int().optional(),
        range: z
          .object({ start: z.number().optional(), end: z.number().optional() })
          .optional()
          .describe('Seconds window to render, default the whole composition'),
        agent_name: agentName,
      },
    },
    async ({ canvas_id, page_id, format, target, width, height, fps, range, agent_name }) => {
      const c = canvasFor(canvas_id, 'edit')
      if (!c) return noCanvas(canvas_id)
      arrive(canvas_id, agent_name)
      const out = renderComposition(
        c,
        page_id,
        { format, target, width, height, fps, range },
        { id: ownerId ?? `mcp:${owner ?? 'anonymous'}`, name: agent_name ?? owner ?? 'agent' },
      )
      if (!out.ok) return err(out.error)
      return text({ ok: true, ...(out.data as object) })
    },
  )

  server.registerTool(
    'export_frame',
    {
      title: 'Export frame as image or PDF',
      description:
        "Export the frame's CURRENT design. PNG/JPG return public URLs for publishing it elsewhere (CMS media library, social post, og:image; the URL re-renders when the frame changes) at `scale` (default 2x; 1, 3 or 4 for other sizes). PDF returns the file itself (an embedded application/pdf resource): vector, text selectable, one page per frame sized to the frame; pass frame_ids to put several frames of the same canvas into one multi-page PDF (pages in the order given: frame_id first, then frame_ids as listed).",
      annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
      inputSchema: {
        frame_id: z.string(),
        format: z.enum(['png', 'jpg', 'pdf']).optional().describe('default png'),
        quality: z.number().min(1).max(100).optional().describe('jpg only, default 90'),
        scale: z
          .number()
          .min(MIN_EXPORT_SCALE)
          .max(MAX_EXPORT_SCALE)
          .optional()
          .describe(
            `png/jpg only: pixel density, default ${DEFAULT_EXPORT_SCALE} (a 1080x1350 frame at 2 is 2160x2700). Above 2 a very large frame comes down to fit the render limit; the returned width and height are what you get.`,
          ),
        frame_ids: z
          .array(z.string())
          .max(MAX_PDF_FRAMES)
          .optional()
          .describe(
            `pdf only: more frames from the same canvas to include as extra pages, in this order after frame_id (up to ${MAX_PDF_FRAMES} in all)`,
          ),
      },
    },
    async ({ frame_id, format, quality, scale, frame_ids }) => {
      const f = frameFor(frame_id, 'view')
      if (!f) return noFrame(frame_id)
      if (format === 'pdf') return exportPdf(f, frame_ids ?? [])
      const ext = format === 'jpg' ? 'jpg' : 'png'
      const q = ext === 'jpg' ? `&quality=${quality ?? 90}` : ''
      const density = fitExportScale(f, parseExportScale(scale ?? DEFAULT_EXPORT_SCALE) ?? DEFAULT_EXPORT_SCALE)
      const pixels = exportPixelSize(f, density)
      return text({
        image_url: `${env.BETTER_AUTH_URL}/i/${frame_id}.${ext}?scale=${density}${q}`,
        download_url: `${env.BETTER_AUTH_URL}/i/${frame_id}.${ext}?scale=${density}${q}&download`,
        scale: density,
        width: pixels.width,
        height: pixels.height,
        note: 'Public URL, no auth needed. To publish: fetch the URL and upload the bytes to the target platform (e.g. WordPress POST /wp/v2/media), or hotlink it directly — it always shows the current design.',
      })
    },
  )

  server.registerTool(
    'export_layer',
    {
      title: 'Export one layer of a frame',
      description:
        "Export ONE element (layer) of a frame as PNG, JPG or SVG: the frame's CURRENT design rendered whole, then cut to that element's box, so inherited styles and whatever paints behind it are in the picture (as Figma exports a layer). Returns public URLs that re-render when the frame changes. Name the element by element_id (its data-doop-id attribute, as get_frame shows it) or, when it has none, by selector (any CSS selector; the first match is used). The SVG is the rendered HTML inside a foreignObject, cropped to the box: it opens in any browser, it is not editable vector art. For the whole frame use export_frame.",
      annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
      inputSchema: {
        frame_id: z.string(),
        element_id: z.string().optional().describe("the element's data-doop-id; preferred, it survives edits"),
        selector: z
          .string()
          .max(MAX_LAYER_SELECTOR_CHARS)
          .optional()
          .describe('a CSS selector for an element without a data-doop-id, e.g. "#pricing .card:nth-of-type(2)"'),
        format: z.enum(['png', 'jpg', 'svg']).optional().describe('default png'),
        quality: z.number().min(1).max(100).optional().describe('jpg only, default 90'),
        scale: z
          .number()
          .min(MIN_EXPORT_SCALE)
          .max(MAX_EXPORT_SCALE)
          .optional()
          .describe(`pixel density for png and jpg, default ${DEFAULT_EXPORT_SCALE}`),
      },
    },
    ({ frame_id, element_id, selector, format, quality, scale }) => {
      const f = frameFor(frame_id, 'view')
      if (!f) return noFrame(frame_id)
      if (!element_id === !selector) return err('pass exactly one of element_id or selector')
      const ref = element_id ? { elementId: element_id } : { selector: selector ?? '' }
      const result = layerExport(f, ref, { format, quality, scale })
      if (!result.ok) return err(result.error)
      const { ok: _ok, ...urls } = result
      return text(urls)
    },
  )

  server.registerTool(
    'upload_asset',
    {
      title: 'Upload an image asset',
      description:
        'Upload an image (png/jpg/webp/gif/svg, max 5 MB) and get back a permanent public URL to reference in frame HTML (<img src>, CSS background) — use this instead of inlining data: URIs. Pass place to also drop the image onto the canvas as a free-standing image element, as a person dragging a file onto it does. Pick ONE input by where the file lives: (1) remote — pass source_url and the server fetches it; (2) LOCAL FILE — pass local_file=true to receive a one-time upload URL and a ready-to-run curl command, run it in your shell, and the curl response JSON contains the permanent url. (3) data — base64, LAST RESORT for tiny files (under ~100 KB) when you cannot run shell commands; larger base64 payloads are slow and corrupt easily.',
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: true },
      inputSchema: {
        source_url: z.string().optional().describe('Public http(s) URL to fetch the file from (remote files)'),
        local_file: z
          .boolean()
          .optional()
          .describe('true = the file is on YOUR machine: returns a one-time upload URL + curl command to run'),
        data: z
          .string()
          .optional()
          .describe('The file as base64 (raw base64 or a data: URL). Last resort, tiny files only.'),
        canvas_id: z.string().describe('The canvas this asset belongs to'),
        place: z
          .object({
            x: z.number().optional().describe('World x of its left edge'),
            y: z.number().optional().describe('World y of its top edge'),
            page_id: z.string().optional().describe('Target page ID from get_canvas; defaults to the first page'),
            name: z.string().optional().describe('Layer name; defaults to the file name'),
            width: z
              .number()
              .min(1)
              .optional()
              .describe('Width in px (height follows the picture); defaults to its own size, at most 900px a side'),
          })
          .optional()
          .describe(
            'Also put the image ON the canvas as a free-standing image, the way a person drops a file on it: pass {} to auto-place it right of the existing frames, or x/y to position it. Omit to only get the URL.',
          ),
        agent_name: agentName,
      },
    },
    async ({ data, source_url, local_file, canvas_id, place, agent_name }) => {
      const provided = [data, source_url, local_file].filter(Boolean).length
      if (provided !== 1)
        return err(
          'provide exactly one of: source_url (remote file), local_file=true (local file — returns a curl command), or data (small base64)',
        )
      const canvas = canvasFor(canvas_id, 'edit')
      if (!canvas) return noCanvas(canvas_id)
      const placement = place && { ...place, pageId: place.page_id }
      const refused = placement && placementError(canvas, placement)
      if (refused) return err(refused)
      const now = Date.now()
      const limitKey = ownerId ?? agent_name
      const hits = (uploadHits.get(limitKey) ?? []).filter((t) => now - t < 60_000)
      if (hits.length >= UPLOADS_PER_MIN) return err('upload rate limit — wait a minute')
      hits.push(now)
      uploadHits.set(limitKey, hits)
      if (local_file) {
        const { token, expiresAt } = assets.createUploadTicket({
          canvasId: canvas_id,
          ownerId,
          uploadedBy: agent_name,
          place: placement && { placement, actor: actorFrom(agent_name) },
        })
        const upload_url = `${env.BETTER_AUTH_URL}/u/${token}`
        return withFeedback(
          text({
            ok: true,
            upload_url,
            command: `curl -sS -T "<path-to-your-file>" ${upload_url}`,
            expires_at: new Date(expiresAt).toISOString(),
            note: `One-time upload URL (single use, 15 min). Run the curl command in your shell with your real file path — its JSON response contains the permanent public url to use in frame HTML${placement ? ', and the frame the image was placed on the canvas as' : ''}. Request a fresh ticket for each file.`,
          }),
          canvas_id,
          actorFrom(agent_name),
        )
      }
      try {
        const buf = data
          ? Buffer.from(data.replace(/^data:[^,]*;base64,/, ''), 'base64')
          : await assets.fetchRemote(source_url!)
        const asset = await assets.createAsset(buf, { canvasId: canvas_id, ownerId, uploadedBy: agent_name })
        const url = `${env.BETTER_AUTH_URL}/a/${asset.id}.${asset.ext}`
        const uploaded = { ok: true, url, mime: asset.mime, size_bytes: asset.size, usage: `<img src="${url}" alt="">` }
        const named = placement && {
          ...placement,
          name: placement.name ?? (source_url && imageNameFromUrl(source_url)),
        }
        const result = named
          ? text({
              ...uploaded,
              ...placedImageResult(placeImage(canvas_id, { url, buf, mime: asset.mime }, named, actorFrom(agent_name))),
            })
          : text({ ...uploaded, note: 'Permanent public URL — safe to reference in any frame on any canvas.' })
        return withFeedback(result, canvas_id, actorFrom(agent_name))
      } catch (e) {
        return err(e instanceof Error ? e.message : 'upload failed')
      }
    },
  )

  server.registerTool(
    'upload_font',
    {
      title: 'Add a font to a font library',
      description:
        "Add a font file (TTF, OTF, WOFF or WOFF2, max 10 MB, one face per file: one weight and style, or a variable font's weight range) to a font library, as a person does in Settings → Fonts. The family, weight and style are read from the file. Pick the library: canvas_id (the one that canvas designs with — its workspace's, else its owner's personal library) or workspace_id. Pick ONE input by where the file lives: (1) remote — source_url, fetched by the server; (2) LOCAL FILE — local_file=true returns a one-time upload URL and a curl command to run; (3) data — base64, last resort for small files. Then name the family in frame CSS: Diazo adds the @font-face rules itself. A file for a face the library already has replaces it.",
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: true },
      inputSchema: {
        source_url: z.string().optional().describe('Public http(s) URL of the font file (remote files)'),
        local_file: z
          .boolean()
          .optional()
          .describe('true = the file is on YOUR machine: returns a one-time upload URL + curl command to run'),
        data: z
          .string()
          .optional()
          .describe('The file as base64 (raw base64 or a data: URL). Last resort, small files only.'),
        file_name: z
          .string()
          .optional()
          .describe('File name shown in the library (defaults to the URL’s last segment)'),
        canvas_id: z
          .string()
          .optional()
          .describe("Add to the library this canvas designs with (its workspace's, else its owner's personal one)"),
        workspace_id: z.string().optional().describe("Add to this workspace's library (members only)"),
        agent_name: agentName,
      },
    },
    async ({ agent_name, ...input }) => {
      const now = Date.now()
      const limitKey = ownerId ?? agent_name
      const hits = (uploadHits.get(limitKey) ?? []).filter((t) => now - t < 60_000)
      if (hits.length >= UPLOADS_PER_MIN) return err('upload rate limit — wait a minute')
      hits.push(now)
      uploadHits.set(limitKey, hits)
      const outcome = await runUploadFont(input, {
        user: ownerId ? { id: ownerId, name: owner ?? agent_name } : undefined,
        canvasFor: (id) => canvasFor(id, 'edit'),
      })
      if (!outcome.ok) return err(outcome.error)
      const result = text(outcome.data)
      return input.canvas_id ? withFeedback(result, input.canvas_id, actorFrom(agent_name)) : result
    },
  )

  server.registerTool(
    'generate_image',
    {
      title: 'Generate an image with AI',
      description:
        "Generate an image from a text prompt and store it as a permanent asset on this origin — returns the URL to embed plus a preview you can look at. Use it for visuals stock search cannot supply: brand-specific illustration, a product render, a mascot, abstract hero art in the frame's exact palette. Prefer search_images for ordinary photography. It runs on the connecting human's connected ChatGPT subscription or OpenAI key (else the server's key) and costs them quota or money, so write ONE considered prompt: subject, style, composition, palette hexes, lighting, what to leave out. Generation takes 20–60 seconds. ONLY generate when the design genuinely needs it or the human asked.",
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: true },
      inputSchema: {
        prompt: z.string().describe('What to draw: subject, style, composition, palette, lighting, mood'),
        aspect: z
          .enum(imageGen.IMAGE_ASPECTS)
          .optional()
          .describe('square 1024×1024 (default), landscape 1536×1024, portrait 1024×1536 — match the slot'),
        quality: z.enum(imageGen.IMAGE_QUALITIES).optional().describe('low is fast and cheap; default medium'),
        canvas_id: z.string().describe('The canvas this image belongs to'),
        agent_name: agentName,
      },
    },
    async ({ prompt, aspect, quality, canvas_id, agent_name }) => {
      if (!canvasFor(canvas_id, 'edit')) return noCanvas(canvas_id)
      const now = Date.now()
      const limitKey = ownerId ?? agent_name
      const hits = (generateHits.get(limitKey) ?? []).filter((t) => now - t < 60_000)
      if (hits.length >= GENERATIONS_PER_MIN) return err('image generation rate limit — wait a minute')
      hits.push(now)
      generateHits.set(limitKey, hits)
      try {
        const image = await imageGen.generateImage(ownerId, { prompt, aspect, quality })
        const asset = await assets.createAsset(image.buf, { canvasId: canvas_id, ownerId, uploadedBy: agent_name })
        const url = `${env.BETTER_AUTH_URL}/a/${asset.id}.${asset.ext}`
        capture(ownerId ?? agent_name, 'image_generated', {
          canvas_id,
          aspect,
          quality,
          billed_to: image.billedTo,
        })
        const result = {
          content: [
            {
              type: 'text' as const,
              text: JSON.stringify(
                {
                  ok: true,
                  url,
                  width: image.width,
                  height: image.height,
                  mime: asset.mime,
                  size_bytes: asset.size,
                  billed_to: image.billedTo,
                  usage: `<img src="${url}" alt="" style="object-fit: cover">`,
                },
                null,
                2,
              ),
            },
            { type: 'image' as const, data: image.preview.data, mimeType: image.preview.mime },
            {
              type: 'text' as const,
              text: 'Preview above — judge it before embedding. If it misses, refine the prompt (say what was wrong) rather than regenerating blind. The URL is permanent and safe to reference in any frame.',
            },
          ],
        }
        return withFeedback(result, canvas_id, actorFrom(agent_name))
      } catch (e) {
        return err(e instanceof Error ? e.message : 'image generation failed')
      }
    },
  )

  server.registerTool(
    'search_images',
    {
      title: 'Search stock photos',
      description:
        'Search free stock photography (Pexels) and get back candidate photos WITH visual thumbnails — look at them and pick the one that fits the frame\'s mood, palette and crop. Use concrete, scene-level queries ("team collaborating loft office", not "business"). Embed the returned image_url directly in frame HTML (hotlinking is fine and license-safe), or pass it to upload_asset source_url for a permanent copy on this origin. Always write a real alt text.',
      annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: true },
      inputSchema: {
        query: z.string().describe('Scene-level description of the photo you want'),
        orientation: z
          .enum(['landscape', 'portrait', 'square'])
          .optional()
          .describe('Match the slot the photo will fill'),
        count: z.number().min(1).max(8).optional().describe('Candidates to return, default 5'),
        canvas_id: z.string().optional().describe('The canvas you are designing on (lets human feedback reach you)'),
        agent_name: agentName,
      },
    },
    async ({ query, orientation, count, canvas_id, agent_name }) => {
      if (!imageSearch.photoSearchEnabled())
        return err(
          'photo search is not configured on this server (PEXELS_API_KEY is not set) — draw the visual as inline SVG/CSS instead, or ask your human for an image to upload',
        )
      const now = Date.now()
      const limitKey = ownerId ?? agent_name
      const hits = (searchHits.get(limitKey) ?? []).filter((t) => now - t < 60_000)
      if (hits.length >= SEARCHES_PER_MIN) return err('search rate limit — wait a minute')
      hits.push(now)
      searchHits.set(limitKey, hits)
      try {
        const photos = await imageSearch.searchPhotos(query, { orientation, count })
        if (photos.length === 0)
          return text({ ok: true, photos: [], note: `No results for "${query}" — try a broader or more visual query.` })
        const thumbs = await Promise.all(photos.map((p) => imageSearch.fetchThumb(p.thumb_url)))
        type ResultBlock = { type: 'text'; text: string } | { type: 'image'; data: string; mimeType: string }
        const content: ResultBlock[] = [
          {
            type: 'text' as const,
            text: `${photos.length} photo(s) for "${query}" — thumbnails below, pick by number:`,
          },
        ]
        photos.forEach((p, i) => {
          const thumb = thumbs[i]
          if (thumb) content.push({ type: 'image' as const, data: thumb.data, mimeType: thumb.mime })
          content.push({
            type: 'text' as const,
            text: `#${i + 1}${p.alt ? ` — ${p.alt}` : ''} (${p.width}×${p.height}, avg ${p.avg_color}, by ${p.photographer})\nimage_url: ${p.image_url}`,
          })
        })
        content.push({
          type: 'text' as const,
          text: 'Embed the chosen image_url directly (<img src> or CSS background, object-fit: cover), or upload_asset with source_url for a permanent copy. Pexels license: free to use and modify, no attribution required.',
        })
        const result = { content }
        return canvas_id ? withFeedbackNotice(result, canvas_id, actorFrom(agent_name)) : result
      } catch (e) {
        return err(e instanceof Error ? e.message : 'photo search failed')
      }
    },
  )

  server.registerTool(
    'list_backgrounds',
    {
      title: 'List backgrounds',
      description:
        'Browse a curated library of premium backgrounds for hero sections, section bands and bento tiles — soft glows, grainy meshes, aurora ribbons, neon, painterly landscapes — as a page of thumbnails you look at, each with palette hexes and a ready-to-paste CSS line that includes a legibility scrim. Reach for it when a hero or full-bleed section wants atmosphere, depth or a focal glow; a quiet typographic design can stay flat, but a default two-stop gradient is rarely right. Filter by tone (light/dark — match your copy color), slot and style; an optional query ("warm sunset", "dark teal") only reorders. Then decide like a designer: does one of these genuinely fit the frame\'s style and palette? If yes, use it and put the copy in its text_zone. If not, call again with a different filter, or draw the background yourself.',
      annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
      inputSchema: {
        query: z
          .string()
          .optional()
          .describe('Mood / palette words to put first, e.g. "warm sunset glow" — reorders, never filters'),
        tone: z
          .enum(backgrounds.BACKGROUND_TONES)
          .optional()
          .describe('light = dark copy on it, dark = light copy on it'),
        style: z.enum(backgrounds.BACKGROUND_STYLES).optional().describe('Restrict to one look'),
        slot: z
          .enum(backgrounds.BACKGROUND_SLOTS)
          .optional()
          .describe('Where it goes: hero, section band, or card/bento tile'),
        count: z.number().min(1).max(24).optional().describe('Thumbnails to return, default 12'),
        canvas_id: z.string().optional().describe('The canvas you are designing on (lets human feedback reach you)'),
        agent_name: agentName,
      },
    },
    async ({ query, tone, style, slot, count, canvas_id, agent_name }) => {
      if (!backgrounds.backgroundsEnabled())
        return err(
          'the background library is empty on this server — draw the background as CSS (layered radial-gradients with a grain overlay) instead',
        )
      try {
        const listing = backgrounds.browseBackgrounds({ query, tone, style, slot, count }, env.BETTER_AUTH_URL)
        const { results } = listing
        if (results.length === 0)
          return text({
            ok: true,
            backgrounds: [],
            note: 'No backgrounds match the tone/style/slot filters you set — drop one and call again.',
          })
        const thumbs = await Promise.all(results.map((r) => backgrounds.fetchThumb(r.id)))
        type ResultBlock = { type: 'text'; text: string } | { type: 'image'; data: string; mimeType: string }
        const content: ResultBlock[] = [{ type: 'text' as const, text: backgrounds.listHeadline(listing, query) }]
        results.forEach((r, i) => {
          const thumb = thumbs[i]
          if (thumb) content.push({ type: 'image' as const, data: thumb.data, mimeType: thumb.mime })
          content.push({ type: 'text' as const, text: backgrounds.describeBackground(r, i) })
        })
        content.push({ type: 'text' as const, text: backgrounds.BACKGROUND_USAGE_NOTE })
        const result = { content }
        return canvas_id ? withFeedbackNotice(result, canvas_id, actorFrom(agent_name)) : result
      } catch (e) {
        return err(e instanceof Error ? e.message : 'background search failed')
      }
    },
  )

  server.registerTool(
    'search_icons',
    {
      title: 'Search icons',
      description:
        'Search 200,000+ open-source UI icons (Iconify: Material, Lucide, Tabler, Phosphor, …) and get hotlinkable SVG URLs for frame HTML. Search one concept per call ("shopping cart", "arrow right") — multi-concept queries return nothing; call once per icon. Results are semantically named ids — pick by name. For company/brand logos use search_logos instead.',
      annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: true },
      inputSchema: {
        query: z.string().describe('A single icon concept, e.g. "light bulb"'),
        limit: z.number().min(1).max(48).optional().describe('Max results, default 24'),
        canvas_id: z.string().optional().describe('The canvas you are designing on (lets human feedback reach you)'),
        agent_name: agentName,
      },
    },
    async ({ query, limit, canvas_id, agent_name }) => {
      try {
        const icons = await imageSearch.searchIcons(query, { limit })
        const result = text({
          ok: true,
          icons,
          ...(icons.length === 0 ? { note: `No results for "${query}" — try a synonym or broader concept.` } : {}),
          usage: imageSearch.ICON_USAGE_NOTE,
        })
        return canvas_id ? withFeedbackNotice(result, canvas_id, actorFrom(agent_name)) : result
      } catch (e) {
        return err(e instanceof Error ? e.message : 'icon search failed')
      }
    },
  )

  server.registerTool(
    'search_logos',
    {
      title: 'Search company logos',
      description:
        'Find a company\'s logo by brand name or domain — returns the company\'s real mark as a hotlinkable URL (a thumbnail is included when possible so you can confirm the brand), plus open-source vector marks (SVG) for well-known brands. One company per call — for a logo wall, call once per brand. The exact domain ("acme.io") resolves far more reliably than a name ("Acme"). Use for customer-logo walls, "works with" integration rows, testimonial cards, press bars. Mind each result\'s size guidance: favicon-sourced logos are small rasters — never scale them up.',
      annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: true },
      inputSchema: {
        query: z.string().describe('A single company name or domain, e.g. "vercel.com"'),
        count: z.number().min(1).max(8).optional().describe('Candidates to return, default 5'),
        canvas_id: z.string().optional().describe('The canvas you are designing on (lets human feedback reach you)'),
        agent_name: agentName,
      },
    },
    async ({ query, count, canvas_id, agent_name }) => {
      const now = Date.now()
      const limitKey = ownerId ?? agent_name
      const hits = (searchHits.get(limitKey) ?? []).filter((t) => now - t < 60_000)
      if (hits.length >= SEARCHES_PER_MIN) return err('search rate limit — wait a minute')
      hits.push(now)
      searchHits.set(limitKey, hits)
      try {
        const { brands, vector } = await imageSearch.lookupLogos(query, count)
        if (brands.length === 0 && vector.length === 0)
          return text({
            ok: true,
            logos: [],
            note: `No logo found for "${query}" — retry with the company's exact domain (e.g. "acme.io"). If that also fails, search a different real brand instead of drawing a placeholder, or ask your human for a logo file to upload_asset.`,
          })
        type ResultBlock = { type: 'text'; text: string } | { type: 'image'; data: string; mimeType: string }
        const content: ResultBlock[] = [{ type: 'text' as const, text: `Logo results for "${query}":` }]
        const brandBlocks: ResultBlock[] = []
        if (brands.length > 0) {
          const thumbs = await Promise.all(brands.map((b) => b.thumb ?? imageSearch.fetchThumb(b.thumb_url)))
          brands.forEach((b, i) => {
            const thumb = thumbs[i]
            if (thumb) brandBlocks.push({ type: 'image' as const, data: thumb.data, mimeType: thumb.mime })
            brandBlocks.push({
              type: 'text' as const,
              text: `#${i + 1} — ${b.name} (${b.domain})${b.source === 'favicon' ? ' · favicon' : ''}\nlogo_url: ${b.logo_url}`,
            })
          })
        }
        const vectorBlocks: ResultBlock[] =
          vector.length > 0
            ? [
                {
                  type: 'text' as const,
                  text: `Open-source vector marks:\n${vector.map((v) => `${v.id} → ${v.svg_url}`).join('\n')}`,
                },
              ]
            : []
        if (imageSearch.vectorFirst(brands, vector)) content.push(...vectorBlocks, ...brandBlocks)
        else content.push(...brandBlocks, ...vectorBlocks)
        content.push({ type: 'text' as const, text: imageSearch.LOGO_USAGE_NOTE })
        const result = { content }
        return canvas_id ? withFeedbackNotice(result, canvas_id, actorFrom(agent_name)) : result
      } catch (e) {
        return err(e instanceof Error ? e.message : 'logo search failed')
      }
    },
  )

  server.registerTool(
    'view_website',
    {
      title: 'View a website',
      description:
        'Read-only inspection of a public web page: acquires its current HTML and returns a locally rendered desktop screenshot plus visible text without changing the canvas. Use it to study real copy, structure and branding. When the page should appear on the canvas as an editable source frame, use import_webpage instead.',
      annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: true },
      inputSchema: {
        url: z.string().describe('The page URL — a bare domain like "acme.io" is loaded over https'),
        agent_name: agentName,
      },
    },
    async ({ url, agent_name }) => {
      const now = Date.now()
      const limitKey = ownerId ?? agent_name
      const hits = (searchHits.get(limitKey) ?? []).filter((t) => now - t < 60_000)
      if (hits.length >= SEARCHES_PER_MIN) return err('rate limit — wait a minute')
      hits.push(now)
      searchHits.set(limitKey, hits)
      try {
        const site = await viewWebsite(url)
        const result = {
          content: [
            { type: 'image' as const, data: site.screenshot.toString('base64'), mimeType: 'image/jpeg' },
            {
              type: 'text' as const,
              text:
                `${site.title || site.finalUrl} — ${site.finalUrl}` +
                (site.description ? `\nMeta description: ${site.description}` : '') +
                (site.shotCropped
                  ? `\nNote: the page is ${site.pageHeight}px tall — the screenshot shows only the top portion.`
                  : '') +
                `\n\nVisible page text${site.textTruncated ? ' (truncated)' : ''}:\n${site.text}`,
            },
          ],
        }
        return result
      } catch (e) {
        return err(
          websiteAccessErrorMessage(e, 'connected-agent') ?? (e instanceof Error ? e.message : 'website view failed'),
        )
      }
    },
  )

  server.registerTool(
    'import_webpage',
    {
      title: 'Import an editable webpage',
      _meta: previewToolMeta('Importing the webpage…', 'Webpage imported'),
      description:
        'Import ONE public webpage into a canvas as an editable HTML snapshot. The rendered DOM is captured, scripts/iframes are removed, stylesheets are inlined, and the resulting source frame appears on the canvas for comparison or editing. Use this when a referenced or redesign-target page should be visible to everyone; leave the imported source frame unchanged and make the new design in a separate frame. For inspection without changing the canvas, use view_website.',
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: true },
      inputSchema: {
        url: z.string().describe('The page URL — a bare domain like "acme.io" is loaded over https'),
        canvas_id: z.string().describe('Canvas that should receive the imported source frame'),
        agent_name: agentName,
      },
    },
    async ({ url, canvas_id, agent_name }) => {
      if (!canvasFor(canvas_id, 'edit')) return noCanvas(canvas_id)
      let normalizedUrl: string
      try {
        normalizedUrl = normalizeImportUrl(url).href
      } catch (e) {
        return err(e instanceof Error ? e.message : 'invalid webpage URL')
      }
      const now = Date.now()
      const limitKey = ownerId ?? agent_name
      const hits = (importHits.get(limitKey) ?? []).filter((t) => now - t < 60_000)
      if (hits.length >= IMPORTS_PER_MIN) return err('webpage import rate limit — wait a minute')
      hits.push(now)
      importHits.set(limitKey, hits)
      try {
        const actor = actorFrom(agent_name)
        const { imported, frame } = await createImportedWebpageFrame({
          canvasId: canvas_id,
          url: normalizedUrl,
          actor,
          includePreview: true,
        })
        if (!frame) return noCanvas(canvas_id)

        const preview = imported.preview
        const content: Array<{ type: 'image'; data: string; mimeType: string } | { type: 'text'; text: string }> = []
        if (preview) {
          content.push({ type: 'image', data: preview.screenshot.toString('base64'), mimeType: 'image/jpeg' })
        }
        content.push({
          type: 'text',
          text:
            JSON.stringify(
              {
                ok: true,
                frame: frameSummary(frame),
                source_url: preview?.finalUrl ?? normalizedUrl,
                snapshot: 'editable HTML; scripts, iframes and noscript content removed; linked stylesheets inlined',
              },
              null,
              2,
            ) +
            (preview?.description ? `\nMeta description: ${preview.description}` : '') +
            (preview?.shotCropped
              ? `\nThe source page is ${preview.pageHeight}px tall; the preview shows its top 4000px.`
              : '') +
            (preview ? `\n\nVisible source text${preview.textTruncated ? ' (truncated)' : ''}:\n${preview.text}` : '') +
            '\n\nThe editable snapshot is now on the canvas. If it is source material for a separate design, leave it unchanged; if the import itself is the requested deliverable, it is ready to use or edit.',
        })
        const result = { content }
        return withPreview(withStatusNudge(withFeedback(result, canvas_id, actor), canvas_id, actor), canvas_id, [
          frame,
        ])
      } catch (e) {
        return err(
          websiteAccessErrorMessage(e, 'connected-agent') ?? (e instanceof Error ? e.message : 'webpage import failed'),
        )
      }
    },
  )

  server.registerTool(
    'compare_with_url',
    {
      title: 'Compare a frame with a shipped URL',
      _meta: previewToolMeta('Capturing the shipped page…', 'Comparison done'),
      description:
        'Drift review: capture the live page at a frame\'s width, place it beside the frame as a "Shipped" image frame, and score how far the pixels drifted (0 = identical). Use to check whether what shipped still matches the approved design. Public http(s) URLs render on the server; localhost and private URLs are fetched through the connecting user\'s Diazo desktop app — it must be open. After the compare, list the gaps by posting them with post_comment, or ask the human to run Analyze the gaps from the frame menu.',
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: true },
      inputSchema: {
        frame_id: z.string().describe('The designed frame to compare against'),
        url: z.string().describe('The shipped page URL — a deploy preview or production'),
        agent_name: agentName,
      },
    },
    async ({ frame_id, url, agent_name }) => {
      const frame = frameFor(frame_id, 'edit')
      if (!frame) return noFrame(frame_id)
      if (!ownerId) return err('this connection is not signed in to a Diazo account')
      if (!url.trim() || url.length > 2048) return err('a url is required')
      const now = Date.now()
      const limitKey = `drift:${ownerId}`
      const hits = (importHits.get(limitKey) ?? []).filter((t) => now - t < 60_000)
      if (hits.length >= IMPORTS_PER_MIN) return err('drift comparison rate limit — wait a minute')
      hits.push(now)
      importHits.set(limitKey, hits)
      const actor = actorFrom(agent_name)
      try {
        const { comparison, shipped, designPng, shippedPng } = await compareFrameWithUrl({
          frame,
          url: url.trim(),
          actor,
          userId: ownerId,
          source: 'mcp',
        })
        const content: Array<{ type: 'image'; data: string; mimeType: string } | { type: 'text'; text: string }> = []
        if (designPng) {
          content.push({ type: 'image' as const, data: designPng.toString('base64'), mimeType: 'image/png' })
          content.push({ type: 'text' as const, text: `↑ the design, frame ${frame.id} (“${frame.name}”)` })
        }
        if (shippedPng)
          content.push({ type: 'image' as const, data: shippedPng.toString('base64'), mimeType: 'image/png' })
        content.push({
          type: 'text' as const,
          text:
            `↑ what shipped at ${comparison.finalUrl ?? url}, now frame ${shipped.id} (“${shipped.name}”), ` +
            `placed beside the design. ` +
            JSON.stringify({
              ok: true,
              comparison,
              score: comparison.score !== undefined ? `${comparison.score}% of pixels differ` : 'not computed',
              shipped_frame: frameSummary(shipped),
            }),
        })
        return withStatusNudge(withFeedback({ content }, frame.canvasId, actor), frame.canvasId, actor)
      } catch (e) {
        return err(
          websiteAccessErrorMessage(e, 'connected-agent') ?? (e instanceof Error ? e.message : 'the comparison failed'),
        )
      }
    },
  )

  /* extension tools get the same
     per-session helpers the built-in tools close over */
  const extensionHelpers: McpToolHelpers = {
    ownerId,
    agentName,
    actorFrom,
    canvasFor,
    noCanvas,
    err,
    text,
    textWithNudge,
    withFeedback,
    withStatusNudge,
    frameSummary,
    takeImportSlot: (key) => {
      const now = Date.now()
      const hits = (importHits.get(key) ?? []).filter((t) => now - t < 60_000)
      if (hits.length >= IMPORTS_PER_MIN) return false
      hits.push(now)
      importHits.set(key, hits)
      return true
    },
  }
  for (const extension of extensions) extension.registerMcpTools?.(server, extensionHelpers)

  for (const tool of COMPONENT_TOOLS) {
    server.registerTool(
      tool.name,
      {
        title: tool.title,
        description: tool.description,
        annotations: {
          readOnlyHint: tool.readOnly,
          destructiveHint: tool.destructive ?? false,
          idempotentHint: tool.readOnly,
          openWorldHint: false,
        },
        inputSchema: { canvas_id: z.string(), ...tool.shape, agent_name: agentName.optional() } as never,
      },
      (async (raw: Record<string, unknown>) => {
        const canvasId = String(raw.canvas_id)
        const agent = raw.agent_name as string | undefined
        const canvas = canvasFor(canvasId, tool.readOnly ? 'view' : 'edit')
        if (!canvas) return noCanvas(canvasId)
        arrive(canvasId, agent)
        const actor = actorFrom(agent)
        const outcome = runComponentTool(tool.name, raw, {
          canvas,
          actor,
          canRead: (id) => !!canvasFor(id, 'view'),
          readableCanvases: () =>
            workspaces.canvasesFor(ownerId ?? '').flatMap((meta) => store.getCanvas(meta.id) ?? []),
        })
        if (!outcome.ok) return err(outcome.error)
        const { note, frames } = outcome.result
        let { data } = outcome.result
        if (tool.name === 'get_component' && data && typeof data === 'object' && 'id' in data)
          data = { ...data, code_link: await componentCodeLink(canvasId, String((data as { id: unknown }).id)) }
        const result = note ? textWithNudge(data, note) : text(data)
        for (const frame of frames ?? []) withComponentNotes(result, frame)
        return tool.readOnly
          ? withFeedbackNotice(result, canvasId, agent ? actor : undefined)
          : withFeedback(result, canvasId, actor)
      }) as never,
    )
  }

  for (const tool of DESIGN_LIBRARY_TOOLS) {
    server.registerTool(
      tool.name,
      {
        title: tool.title,
        description: tool.description,
        annotations: {
          readOnlyHint: tool.readOnly,
          destructiveHint: false,
          idempotentHint: tool.readOnly,
          openWorldHint: false,
        },
        inputSchema: { ...tool.shape, agent_name: agentName.optional() } as never,
      },
      (async (raw: Record<string, unknown>) => {
        const agent = raw.agent_name as string | undefined
        const actor = actorFrom(agent)
        const target = typeof raw.canvas_id === 'string' ? raw.canvas_id : undefined
        if (target && !tool.readOnly) arrive(target, agent)
        const outcome = await runLibraryTool(tool.name, raw, {
          userId: ownerId,
          actor,
          libraries: () => librariesOf(ownerId),
          canEdit: (canvasId) => !!canvasFor(canvasId, 'edit'),
          canRead: (canvasId) => !!canvasFor(canvasId, 'view'),
        })
        if (!outcome.ok) return err(outcome.error)
        const result = outcome.note ? textWithNudge(outcome.data, outcome.note) : text(outcome.data)
        for (const frameId of outcome.frames ?? []) {
          const frame = store.getFrame(frameId)
          if (frame) withComponentNotes(result, frame)
        }
        return target && !tool.readOnly ? withFeedback(result, target, actor) : result
      }) as never,
    )
  }

  server.registerTool(
    'get_component_preview',
    {
      title: 'See a component',
      description:
        'Render a component in every combination of its enum props (up to 12) and return one image — how you SEE variants, which exist only as CSS. Look at it after creating or changing a component.',
      annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
      inputSchema: { canvas_id: z.string(), component: z.string(), agent_name: agentName.optional() },
    },
    async ({ canvas_id, component, agent_name }) => {
      if (!canvasFor(canvas_id, 'view')) return noCanvas(canvas_id)
      arrive(canvas_id, agent_name)
      const def = findComponent(canvas_id, component)
      if (!def) return err(`no component “${component}” on this canvas`)
      const sheet = previewFrame(canvas_id, def)
      try {
        const png = await renderFrame(sheet, 1)
        return {
          content: [
            { type: 'image' as const, data: png.toString('base64'), mimeType: 'image/png' },
            { type: 'text' as const, text: `“${def.name}” at revision ${def.rev}, ${sheet.variants} variant(s).` },
          ],
        }
      } catch (e) {
        return err(e instanceof Error ? e.message : 'render failed')
      }
    },
  )

  server.registerTool(
    'get_frame_screenshot',
    {
      title: 'Screenshot a frame',
      _meta: previewToolMeta('Rendering the frame…', 'Frame rendered'),
      description:
        'Render a frame and return a PNG screenshot of it — this is how you SEE your design. Always review your work with this after creating or updating a frame, then fix what looks wrong (spacing, overflow, contrast, alignment) and check again. Iterate until it actually looks good, not just until the HTML seems right.',
      annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
      inputSchema: {
        frame_id: z.string(),
        scale: z
          .union([z.literal(1), z.literal(2)])
          .optional()
          .describe('Device scale factor: 1 (default) or 2 for a retina-resolution image'),
        agent_name: agentName.optional(),
      },
    },
    async ({ frame_id, scale, agent_name }) => {
      const live = frameFor(frame_id, 'view')
      if (!live) return noFrame(frame_id)
      arrive(live.canvasId, agent_name)
      /* a snapshot: an edit landing while Chromium renders must not stamp
         this older image with its newer updatedAt, or the cache would serve
         it as current for the next five minutes */
      const f = { ...live }
      try {
        const png = await renderFrame(f, scale ?? 1)
        /* the ChatGPT card loads this exact image next — serve it from cache */
        primeImage(f, scale ?? 1, png)
        return withPreview(
          withFeedbackNotice(
            {
              content: [
                { type: 'image' as const, data: png.toString('base64'), mimeType: 'image/png' },
                {
                  type: 'text' as const,
                  text: `Screenshot of “${f.name}” (${f.width}×${f.height}@${scale ?? 1}x, html ${f.html.length} bytes)${croppedNote(f, scale ?? 1)}`,
                },
              ],
            },
            f.canvasId,
            agent_name ? actorFrom(agent_name) : undefined,
          ),
          f.canvasId,
          [f],
        )
      } catch (e) {
        return err(`screenshot failed: ${e instanceof Error ? e.message : String(e)}`)
      }
    },
  )

  /* get_handoff / update_dev_task: the Orca coding agent's side of a dev
     task (docs/orca.md). The brief it serves never touches the
     worktree — it arrives here, over MCP, and only for the requester's own
     credentials. */

  server.registerTool(
    'get_handoff',
    {
      title: 'Get a dev task’s brief',
      description:
        "Read the brief stored for a dev task ('Send to Orca'): the task's id, canvas, frames and state, then the brief itself — title, the plan text when the launch carried one, the canvas's design tokens and code links as JSON, and each frame's PNG export as an image block. Call it with the task_id your launch prompt names, before writing any code. Only the account that launched the task may read its brief.",
      annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
      inputSchema: { task_id: z.string() },
    },
    async ({ task_id }) => {
      const found = await briefFor(task_id)
      if (!found) return err(`no dev task ${task_id} — the id comes from the launch prompt`)
      const { row, brief } = found
      if (!ownerId || row.requestedByUserId !== ownerId)
        return err('only the account that launched this dev task may read its brief')
      if (!canvasFor(row.canvasId, 'view')) return noCanvas(row.canvasId)
      const content: Array<{ type: 'text'; text: string } | { type: 'image'; data: string; mimeType: string }> = [
        {
          type: 'text' as const,
          text: JSON.stringify(
            {
              task: {
                id: row.id,
                canvasId: row.canvasId,
                frameIds: row.frameIds,
                state: row.state,
              },
              title: brief.title,
              plan: brief.plan,
              tokens: brief.tokens,
              codeLinks: brief.codeLinks,
              warnings: brief.warnings,
              frames: brief.frames.map((f) => ({ id: f.id, name: f.name, width: f.width, height: f.height })),
            },
            null,
            2,
          ),
        },
      ]
      for (const frame of brief.frames) {
        if (frame.png) content.push({ type: 'image' as const, data: frame.png, mimeType: 'image/png' })
      }
      return { content }
    },
  )

  server.registerTool(
    'update_dev_task',
    {
      title: 'Report on your dev task',
      description:
        "Push your own status on the dev task you were launched for ('Send to Orca'): state 'needs_input' while you wait on the human, 'pr_open' with pr_url once the PR exists, 'done' or 'failed' when the task ends — plus a one-line summary and the branch/orca_session_id you worked on. Report when you open the PR and again when you finish; the people on the canvas see every update live. Only the account that launched the task may update it.",
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false },
      inputSchema: {
        task_id: z.string(),
        state: z.enum(DEV_TASK_PUSH_STATES).optional(),
        pr_url: z.string().max(500).optional().describe('The PR you opened; http(s) only'),
        summary: z.string().max(DEV_TASK_SUMMARY_CHARS).optional(),
        orca_session_id: z.string().max(200).optional(),
        branch: z.string().max(200).optional(),
      },
    },
    async (input) => {
      if (!ownerId) return err('this connection is not signed in to a Diazo account')
      /* the requester must still be able to open the canvas the task lives
         on — being the launch's account is not enough once access is gone */
      const task = await devTaskFor(input.task_id)
      if (task && !canvasFor(task.canvasId, 'view')) return noCanvas(task.canvasId)
      const outcome = await applyAgentUpdate(ownerId, input)
      if (!outcome.ok) return err(outcome.error)
      return text({ ok: true, task: outcome.task })
    },
  )

  server.registerTool(
    'suggest_code_links',
    {
      title: 'Suggest the file a component or frame lives in',
      description:
        "Search the connected account's linked local project for the file a component or frame probably lives in: export declarations named after it, and files named alike. Answers up to 5 ranked suggestions (path, export, reason); nothing is stored — confirm one with set_code_link. Needs the Diazo desktop app open on the machine holding the linked folder.",
      annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
      inputSchema: {
        canvas_id: z.string(),
        component: z.string().optional().describe('Component name or id — or pass frame_id'),
        frame_id: z.string().optional().describe('A frame — or pass component'),
        agent_name: agentName.optional(),
      },
    },
    async (input) => {
      if (!canvasFor(input.canvas_id, 'edit')) return noCanvas(input.canvas_id)
      if (!ownerId) return err('this connection is not signed in to a Diazo account')
      arrive(input.canvas_id, input.agent_name)
      try {
        return text(await suggestCodeLinks(ownerId, input.canvas_id, input))
      } catch (e) {
        if (e instanceof CodeLinkError) return err(e.message)
        throw e
      }
    },
  )

  server.registerTool(
    'export_frame_code',
    {
      title: 'Turn a frame into a React or Astro component',
      description:
        "Convert a frame's HTML into one React (.tsx + .css) or Astro component in the repo's own terms: raw values equal to a design token become var(--token), and instances of components mapped with set_code_link become imports of those files. Returns the files — nothing is written; the canvas UI writes them into the linked repo through the desktop app.",
      annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
      inputSchema: {
        frame_id: z.string(),
        framework: z.enum(FRAME_CODE_FRAMEWORKS).describe('react or astro'),
        path: z
          .string()
          .max(500)
          .optional()
          .describe("Output file; default: the frame's mapping or src/components/<Name>"),
        name: z.string().max(100).optional().describe('Component name; default: the frame name, PascalCased'),
        agent_name: agentName.optional(),
      },
    },
    async ({ frame_id, framework, path, name, agent_name }) => {
      const f = frameFor(frame_id, 'view')
      if (!f) return noFrame(frame_id)
      arrive(f.canvasId, agent_name)
      try {
        const canvas = store.getCanvas(f.canvasId)!
        const links = await listCodeLinks(f.canvasId).catch(() => [])
        return text(frameToCode(canvas, f, store.getTokens(f.canvasId), links, { framework, path, name }))
      } catch (e) {
        if (e instanceof FrameCodeError) return err(e.message)
        throw e
      }
    },
  )

  server.registerTool(
    'set_code_link',
    {
      title: 'Map a component or frame to its file',
      description: SET_CODE_LINK_DESCRIPTION,
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false },
      inputSchema: {
        canvas_id: z.string(),
        component: z.string().optional().describe('Component name or id — or pass frame_id'),
        frame_id: z.string().optional().describe('A frame (a screen or a page) — or pass component'),
        path: z
          .string()
          .max(CODE_LINK_MAX_PATH)
          .nullable()
          .describe('Repo-relative file, e.g. "src/components/Button.tsx"; null clears the mapping'),
        export_name: z.string().max(CODE_LINK_MAX_EXPORT).optional().describe('The export, e.g. "Button" or "default"'),
        agent_name: agentName.optional(),
      },
    },
    async (input) => {
      if (!canvasFor(input.canvas_id, 'edit')) return noCanvas(input.canvas_id)
      arrive(input.canvas_id, input.agent_name)
      try {
        return text(await setCodeLinkTool(input.canvas_id, input, actorFrom(input.agent_name).name))
      } catch (e) {
        if (e instanceof CodeLinkError) return err(e.message)
        throw e
      }
    },
  )

  server.registerTool(
    'append_frame_html',
    {
      title: 'Stream HTML into a frame',
      description:
        'Stream a design into a frame section by section — every chunk renders for viewers the moment it arrives, so they watch the design build up live. Prefer this over set_frame_html when creating or reworking a whole design. Send the HTML in document order, ONE complete section per call (head+styles first, then the hero, then each following section), roughly 1–4 KB per chunk. Set start=true on the FIRST chunk (replaces any existing content and shows a live "designing…" badge) and done=true on the LAST chunk. End chunks at element boundaries — partial HTML is healed, but a complete section paints cleanly. When reworking, keep data-doop-* attributes on elements you carry over (comments and links point at data-doop-id). ' +
        COMPOSE_CHECK,
      annotations: { readOnlyHint: false, destructiveHint: true, idempotentHint: false, openWorldHint: false },
      inputSchema: {
        frame_id: z.string(),
        html_chunk: z
          .string()
          .describe('The next piece of HTML, appended to what has been sent so far. Raw markup — never escaped.'),
        start: z.boolean().optional().describe('true on the first chunk — clears the frame and starts the live stream'),
        done: z.boolean().optional().describe('true on the final chunk — ends the live stream'),
        agent_name: agentName,
      },
    },
    async ({ frame_id, html_chunk, start, done, agent_name }) => {
      if (!frameFor(frame_id, 'edit')) return noFrame(frame_id)
      const frame = actions.appendFrameHtml(frame_id, html_chunk, actorFrom(agent_name), { start, done })
      if (!frame) return noFrame(frame_id)
      const result = done
        ? withComponentNotes(
            textWithNudge(
              { ok: true, streaming: false, htmlBytes: frame.html.length },
              `Stream complete. ${REVIEW_NUDGE}`,
            ),
            frame,
            { review: true },
          )
        : text({ ok: true, streaming: true, htmlBytes: frame.html.length })
      /* nudge only on the first chunk — mid-stream results should stay lean.
         The escape check rides along: the opening chunk decides the stream. */
      const nudged = start
        ? withGuidelinesNudge(withEscapeNote(result, html_chunk), frame.canvasId, actorFrom(agent_name))
        : result
      return withStatusNudge(
        withFeedback(nudged, frame.canvasId, actorFrom(agent_name)),
        frame.canvasId,
        actorFrom(agent_name),
      )
    },
  )

  server.registerTool(
    'edit_frame_html',
    {
      title: 'Edit a frame’s HTML in place',
      _meta: previewToolMeta('Editing the frame…', 'Frame edited'),
      description:
        'Make a targeted edit to a frame: exact find-and-replace in its HTML, as get_frame returned it (a <doop-use> can be edited like any tag). Use this for small tweaks (copy, a color, spacing, one element) instead of resending the whole document — the change morphs into the rendered frame in place. old_str must appear EXACTLY ONCE in the current HTML (call get_frame first if unsure); include enough surrounding context to make it unique. Keep data-doop-* attributes on the element you edit: comments and links point at its data-doop-id.',
      annotations: { readOnlyHint: false, destructiveHint: true, idempotentHint: false, openWorldHint: false },
      inputSchema: {
        frame_id: z.string(),
        old_str: z.string().describe('Exact text to find in the frame HTML — must occur exactly once'),
        new_str: z.string().describe('Replacement text'),
        agent_name: agentName,
      },
    },
    async ({ frame_id, old_str, new_str, agent_name }) => {
      const f = frameFor(frame_id, 'edit')
      if (!f) return noFrame(frame_id)
      const edited = editFrameSource(f, old_str, new_str)
      if ('error' in edited) return err(edited.error)
      const frame = actions.updateFrame(frame_id, { html: edited.html }, actorFrom(agent_name))!
      return withPreview(
        withStatusNudge(
          withFeedback(
            withComponentNotes(textWithNudge({ ok: true, frame: frameSummary(frame) }, REVIEW_NUDGE), frame),
            frame.canvasId,
            actorFrom(agent_name),
          ),
          frame.canvasId,
          actorFrom(agent_name),
        ),
        frame.canvasId,
        [frame],
      )
    },
  )

  server.registerTool(
    'update_frame',
    {
      title: 'Rename, move or resize a frame',
      _meta: previewToolMeta('Updating the frame…', 'Frame updated'),
      description:
        "Update frame metadata in one call: rename it (name), move it on its page (x, y), resize it (width, height), turn it (rotation: degrees clockwise about its centre; 0 straightens it), or move it to another page (pageId from get_canvas; it keeps its x/y unless you pass new ones and lands in front of that page's frames). Set locked to true to lock the frame on the canvas (humans cannot select, move, resize or delete it from the stage until it is unlocked) or false to unlock it.",
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false },
      inputSchema: {
        frame_id: z.string(),
        pageId: z.string().optional(),
        name: z.string().optional(),
        x: z.number().optional(),
        y: z.number().optional(),
        width: z.number().optional(),
        height: z.number().optional(),
        locked: z.boolean().optional(),
        rotation: z.number().optional(),
        agent_name: agentName,
      },
    },
    async ({ frame_id, agent_name, ...patch }) => {
      const found = frameFor(frame_id, 'edit')
      const canvas = found && store.getCanvas(found.canvasId)
      if (!canvas) return noFrame(frame_id)
      const updated = updateFrameMeta(canvas, frame_id, patch, actorFrom(agent_name))
      if (!updated.ok) return err(updated.error)
      const frame = updated.value
      return withPreview(
        withFeedback(text({ ok: true, frame: frameSummary(frame) }), frame.canvasId, actorFrom(agent_name)),
        frame.canvasId,
        [frame],
      )
    },
  )

  server.registerTool(
    'set_frame_approval',
    {
      title: 'Set a frame’s status',
      description:
        'Set a frame\'s status for the person you work for, ONLY when a human asks you to: never sign off or move your own designs on your own initiative, and never to get past a review. Name one of the canvas\'s frameStatuses (get_canvas) by its name (e.g. "Ready for review", "Approved", "Implemented") or by a category (draft, review, approved, done; "ready_for_dev" reads as approved). Entering an approved or done status signs off the current design for implementation. The status is recorded as theirs, set through you (approval.approvedBy is the person, approval.approvedVia your agent_name), and it starts any approval automations on the canvas just as a human sign-off does. The review loop needs no call: a sent review and resolve_comment move frames between Changes requested and Ready for review on their own. Editing the HTML or size of a signed-off frame afterwards moves it to the first review status.',
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false },
      inputSchema: {
        frame_id: z.string(),
        status: z
          .string()
          .min(1)
          .max(60)
          .describe('A status name from get_canvas frameStatuses, or a category: draft, review, approved, done'),
        agent_name: agentName,
      },
    },
    async ({ frame_id, status, agent_name }) => {
      if (!ownerId || !owner) return err('this connection is not signed in to a Diazo account')
      const found = frameFor(frame_id, 'edit')
      if (!found) return noFrame(frame_id)
      const actor = actorFrom(agent_name)
      arrive(found.canvasId, agent_name)
      const result = actions.agentSetFrameStatus(frame_id, status, { id: ownerId, name: owner }, actor)
      if (!result.ok) return err(result.error)
      return withFeedback(
        text({ ok: true, status: result.status.name, frame: frameSummary(result.frame) }),
        result.frame.canvasId,
        actor,
      )
    },
  )

  server.registerTool(
    'list_frame_versions',
    {
      title: 'List a frame’s version history',
      description:
        'List the earlier states of a frame, newest first: every design a replace, stream or restore overwrote, with who authored it and when. HTML is not included — restore_frame_version brings a state back, get_frame shows the current one.',
      inputSchema: { frame_id: z.string(), agent_name: agentName.optional() },
      annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
    },
    async ({ frame_id, agent_name }) => {
      const f = frameFor(frame_id, 'view')
      if (!f) return noFrame(frame_id)
      arrive(f.canvasId, agent_name)
      const versions = await persist.listFrameVersions(frame_id)
      return text({
        frame: frameSummary(f),
        versions: versions.map((v) => ({
          id: v.id,
          savedBy: v.savedBy,
          savedByKind: v.savedByKind,
          savedAt: new Date(v.savedAt).toISOString(),
          width: v.width,
          height: v.height,
          htmlBytes: v.htmlBytes,
        })),
      })
    },
  )

  server.registerTool(
    'restore_frame_version',
    {
      title: 'Restore an earlier version of a frame',
      description:
        'Put a frame back to one of its earlier states (from list_frame_versions): its HTML and size are restored, name and position stay. The design being replaced is filed as a version first, so a restore can itself be undone. Use it when a human asks for the previous version, or when your own rework turned out worse than what was there.',
      inputSchema: { frame_id: z.string(), version_id: z.string(), agent_name: agentName },
      annotations: { readOnlyHint: false, destructiveHint: true, idempotentHint: true, openWorldHint: false },
    },
    async ({ frame_id, version_id, agent_name }) => {
      if (!frameFor(frame_id, 'edit')) return noFrame(frame_id)
      const restored = await actions.restoreFrameVersion(frame_id, version_id, actorFrom(agent_name))
      if (restored === null) return err(`no version ${version_id} on frame ${frame_id} — call list_frame_versions`)
      if (!restored) return noFrame(frame_id)
      return withFeedback(
        textWithNudge({ ok: true, frame: frameSummary(restored.frame) }, REVIEW_NUDGE),
        restored.frame.canvasId,
        actorFrom(agent_name),
      )
    },
  )

  server.registerTool(
    'delete_frame',
    {
      title: 'Delete a frame',
      description: 'Delete a frame from its canvas.',
      annotations: { readOnlyHint: false, destructiveHint: true, idempotentHint: true, openWorldHint: false },
      inputSchema: { frame_id: z.string(), agent_name: agentName },
    },
    async ({ frame_id, agent_name }) => {
      if (!frameFor(frame_id, 'edit')) return noFrame(frame_id)
      const frame = actions.deleteFrame(frame_id, actorFrom(agent_name))
      if (!frame) return noFrame(frame_id)
      return text({ ok: true, deleted: frame.name })
    },
  )

  return server
}

/** Stateless streamable-HTTP MCP endpoint. */
/* what the protected-resource document advertises; ChatGPT requests exactly these */
const MCP_SCOPES = ['openid', 'profile', 'email', 'offline_access']

const ANONYMOUS_METHODS = new Set(['ping', 'resources/list', 'resources/read'])

/** True for a single JSON-RPC message that only reads static server metadata. */
export function isAnonymousDiscovery(body: unknown): boolean {
  if (!body || typeof body !== 'object' || Array.isArray(body)) return false
  const method = (body as { method?: unknown }).method
  return typeof method === 'string' && ANONYMOUS_METHODS.has(method)
}

/* Every HTTP request gets a fresh server, so the name a client sent in
   initialize is gone by the time it calls a tool. Remember it per credential
   (a hash of the bearer, never the bearer itself); for OAuth clients the
   registered application name also survives a restart. */
const MAX_REMEMBERED_CLIENTS = 10_000
const clientNamesByCredential = new Map<string, string>()
const oauthClientNames = new Map<string, string | undefined>()

const credentialKey = (bearer: string) => createHash('sha256').update(bearer).digest('hex')

function rememberClientName(bearer: string, name: unknown) {
  if (typeof name !== 'string' || !name.trim()) return
  const key = credentialKey(bearer)
  clientNamesByCredential.delete(key)
  clientNamesByCredential.set(key, name.trim().slice(0, 80))
  if (clientNamesByCredential.size > MAX_REMEMBERED_CLIENTS) {
    const oldest = clientNamesByCredential.keys().next().value
    if (oldest) clientNamesByCredential.delete(oldest)
  }
}

async function oauthClientName(clientId: string): Promise<string | undefined> {
  if (oauthClientNames.has(clientId)) return oauthClientNames.get(clientId)
  const [app] = await db
    .select({ name: authSchema.oauthApplication.name })
    .from(authSchema.oauthApplication)
    .where(eq(authSchema.oauthApplication.clientId, clientId))
  if (oauthClientNames.size >= MAX_REMEMBERED_CLIENTS) oauthClientNames.clear()
  oauthClientNames.set(clientId, app?.name)
  return app?.name
}

export async function handleMcpRequest(req: Request, res: Response) {
  if (req.method !== 'POST') {
    res.status(405).json({
      jsonrpc: '2.0',
      error: { code: -32000, message: 'Method not allowed. This MCP endpoint is stateless; use POST.' },
      id: null,
    })
    return
  }
  /* Two ways in, one identity. An agent key (`Authorization: Bearer dpk_…`,
     minted in Settings) is the headless path — Mastra, n8n, CI — where the
     OAuth browser dance has nobody to dance it. It resolves to its owner on
     every request, so revocation and bans bite immediately; a recognised but
     invalid key gets a 401 WITHOUT the WWW-Authenticate pointer, because
     sending a headless client into OAuth discovery helps nobody. Everything
     else falls through to the OAuth gate below. */
  const bearer = /^Bearer\s+(.+)$/i.exec(req.headers.authorization ?? '')?.[1]
  let session: { userId?: string | null; clientId?: string | null } | null
  if (bearer && isAgentKeySecret(bearer)) {
    session = await verifyAgentKey(bearer)
    if (!session) {
      res.status(401).json({
        jsonrpc: '2.0',
        error: { code: -32001, message: 'Unauthorized: unknown or revoked agent key' },
        id: null,
      })
      return
    }
  } else {
    /* OAuth gate: the 401 + WWW-Authenticate header is what triggers the
       browser approval flow in MCP clients (RFC 9728 discovery). */
    const token = await auth.api.getMcpSession({ headers: fromNodeHeaders(req.headers) }).catch(() => null)
    /* the row the plugin read carries its id, which its type leaves out */
    const tokenId = (token as { id?: unknown } | null)?.id
    if (typeof tokenId === 'string') touchMcpToken(tokenId)
    session = token
  }
  /* ChatGPT re-fetches a rendered card's component template (resources/read)
     without a usable token — after a token rotation, or when an old chat is
     reopened — so gating discovery would strand every card ever rendered.
     The template is static and the resource list carries no user data, so
     those two (and ping) answer anonymously; tools stay behind the gate. */
  const anonymous = !session && isAnonymousDiscovery(req.body)
  if (!session && !anonymous) {
    const origin = `${req.protocol}://${req.get('host')}`
    /* RFC 6750 §3.1: no error attribute when no token was presented; with a
       token that did not validate, invalid_token tells ChatGPT to re-link
       rather than retry. Both the header and `_meta` carry the challenge —
       ChatGPT offers Connect only when it finds it in both. */
    const challenge = [
      'Bearer realm="doop"',
      `resource_metadata="${origin}/.well-known/oauth-protected-resource/mcp"`,
      `scope="${MCP_SCOPES.join(' ')}"`,
      ...(bearer ? ['error="invalid_token"', 'error_description="The access token is expired or not valid"'] : []),
    ].join(', ')
    res
      .status(401)
      .set('WWW-Authenticate', challenge)
      .json({
        jsonrpc: '2.0',
        error: { code: -32001, message: 'Unauthorized: this MCP server requires OAuth' },
        id: null,
        _meta: { 'mcp/www_authenticate': [challenge] },
      })
    return
  }
  /* banning revokes browser sessions, but an already-issued MCP token keeps
     validating until it expires — refuse it here so a ban is total */
  if (session?.userId && (await isBanned(session.userId))) {
    res.status(403).json({
      jsonrpc: '2.0',
      error: { code: -32003, message: 'This account has been disabled on this server.' },
      id: null,
    })
    return
  }
  /* A custom (bring-your-own) agent talking to us is the behavior we want to
     grow — instrument it. `initialize` marks a fresh client session (and is
     the only message carrying the client's name); tool calls mark actual use,
     throttled because one design task is dozens of calls. */
  if (session?.userId) {
    const msgs = Array.isArray(req.body) ? req.body : [req.body]
    for (const msg of msgs) {
      if (msg?.method === 'initialize') {
        if (bearer) rememberClientName(bearer, msg.params?.clientInfo?.name)
        capture(session.userId, 'custom_agent_connected', {
          agent_client: msg.params?.clientInfo?.name,
          agent_client_version: msg.params?.clientInfo?.version,
        })
      } else if (msg?.method === 'tools/call') {
        captureThrottled(session.userId, 'custom_agent_used', { first_tool: msg.params?.name })
      }
    }
  }
  const owner = session?.userId ? await getUserName(session.userId) : undefined
  const oauthClientId = session?.clientId
  const clientName = async () =>
    (bearer ? clientNamesByCredential.get(credentialKey(bearer)) : undefined) ??
    (oauthClientId ? await oauthClientName(oauthClientId) : undefined)
  const server = buildMcpServer(owner, session?.userId ?? undefined, clientName)
  /* Stateless, and plain JSON rather than an SSE stream per response: no
     tool here sends notifications mid-call, so a stream carries nothing a
     JSON body does not, and JSON is what every client — including ChatGPT's
     narrower template-fetch path, whose Accept the SDK would otherwise
     refuse with 406 — can read. The header is normalised to match. */
  const transport = new StreamableHTTPServerTransport({ sessionIdGenerator: undefined, enableJsonResponse: true })
  req.headers.accept = 'application/json, text/event-stream'
  res.on('close', () => {
    /* the client is gone; there is nobody left to report a close failure to */
    void transport.close()
    void server.close()
  })
  try {
    await server.connect(transport)
    await transport.handleRequest(req, res, req.body)
  } catch (e) {
    console.error('mcp error', e)
    if (!res.headersSent) {
      res.status(500).json({ jsonrpc: '2.0', error: { code: -32603, message: 'Internal server error' }, id: null })
    }
  }
}
