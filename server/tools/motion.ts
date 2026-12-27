import { z } from 'zod'
import type { Actor, Canvas } from '../../shared/types.ts'
import type { Direction, EffectInstance } from '../../shared/motion.ts'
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
} from '../motionTools.ts'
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
  tryEffects,
  updateEffect,
} from '../motionProTools.ts'
import { checkScene, critiqueScene, sceneSnapshot } from '../motionSnapshot.ts'
import { agentName, compactJson, failure, isFailure, prettyJson } from './reply.ts'
import { READ, WRITE, defineTool, omit } from './define.ts'
import type { ToolAccess, ToolAnnotations, ToolContext, ToolDefinition, ToolOutcome } from './types.ts'

/* Motion Studio: a page's composition, its direction, effects, media and renders. */

type Outcome = { ok: true; data: unknown } | { ok: false; error: string }

/** A track's list of effects, as the save and the check both take it. */
const effectList = z.array(z.record(z.unknown()))

interface PageTool<S extends z.ZodRawShape> {
  name: string
  title: string
  description: string
  residentNote?: string
  access: ToolAccess
  annotations?: ToolAnnotations
  input: S
  run(
    canvas: Canvas,
    input: z.objectOutputType<S, z.ZodTypeAny>,
    actor: Actor,
    ctx: ToolContext,
  ): Outcome | Promise<Outcome>
  /** what MCP prints around the data; { ok: true, ...data } unless set */
  mcp?: (data: unknown) => unknown
  /** whether MCP nudges set_status after it (every write but a queued render) */
  nudge?: boolean
}

const okData = (data: unknown) => ({ ok: true, ...(data as object) })

/** A tool on one canvas: MCP prints `{ ok, ...data }` indented and nudges after a write; the resident reads the data on one line. */
function pageTool<S extends z.ZodRawShape>(spec: PageTool<S>): ToolDefinition {
  return defineTool({
    name: spec.name,
    title: spec.title,
    description: spec.description,
    ...(spec.residentNote ? { residentNote: spec.residentNote } : {}),
    access: spec.access,
    annotations: spec.annotations ?? (spec.access === 'edit' ? WRITE : READ),
    input: spec.input,
    async handler(ctx, input): Promise<ToolOutcome> {
      const { canvas_id, agent_name } = input as { canvas_id: string; agent_name?: string }
      const canvas = ctx.canvas(canvas_id)
      if (isFailure(canvas)) return canvas
      ctx.arrive(canvas.id, agent_name)
      const actor = ctx.actor(agent_name)
      const out = await spec.run(canvas, input, actor, ctx)
      if (!out.ok) return failure(out.error)
      if (ctx.surface === 'resident') return compactJson(out.data)
      const reply = prettyJson((spec.mcp ?? okData)(out.data))
      if (spec.nudge ?? spec.access === 'edit') ctx.notes.status(reply, canvas.id, actor)
      return reply
    },
  })
}

/** A catalogue that needs no canvas: printed as is over MCP, on one line for the resident. */
function catalogue(spec: { name: string; title: string; description: string; list: () => Outcome }): ToolDefinition {
  return defineTool({
    name: spec.name,
    title: spec.title,
    description: spec.description,
    access: 'view',
    annotations: READ,
    input: { agent_name: agentName },
    handler(ctx) {
      const out = spec.list()
      if (!out.ok) return failure(out.error)
      return ctx.surface === 'resident' ? compactJson(out.data) : prettyJson(out.data as object)
    },
  })
}

const easing = z.record(z.unknown())

export const MOTION_TOOLS: ToolDefinition[] = [
  pageTool({
    name: 'get_composition',
    title: "Read a page's timeline",
    description:
      "Read a page's Motion Studio composition: duration, fps, output size and its tracks (camera moves, per-element properties, clips, audio, captions) with every keyframe and its easing. The page carries the film — compositions are per page, one each. Returns a revision: pass it back as expected_revision to set_composition so a collaborator's edit is never silently overwritten.",
    access: 'view',
    input: { canvas_id: z.string(), page_id: z.string(), agent_name: agentName },
    run: (canvas, { page_id }) => getCompositionData(canvas, page_id),
    mcp: (data) => ({ ok: true, composition: data }),
  }),
  pageTool({
    name: 'set_composition',
    title: 'Write or patch a page timeline',
    description:
      "Write a page's Motion Studio composition — send composition for a whole timeline ({duration, fps, width, height, tracks}) or ops for a surgical patch (set_meta, add_track, remove_track, update_track, move_track, set_camera, add_keyframe, update_keyframe, remove_keyframe, add_clip, update_clip, remove_clip). Ops apply atomically; expected_revision makes a write fail when the timeline moved since you read it. Everyone in the room sees the change live.",
    residentNote:
      "When the page's frames carry shot notes, the result's storyboard field reports every noted shot still without an element track: animate it before finishing.",
    access: 'edit',
    input: {
      canvas_id: z.string(),
      page_id: z.string(),
      composition: z.record(z.unknown()).optional().describe('Full timeline body; mutually exclusive with ops'),
      ops: z.array(z.record(z.unknown())).optional().describe('Patch ops applied atomically'),
      expected_revision: z.number().int().optional().describe('Fail when the live revision differs'),
      agent_name: agentName,
    },
    run: (canvas, { page_id, composition, ops, expected_revision }, actor) =>
      setCompositionData(canvas, page_id, { composition, ops, expected_revision }, actor),
  }),
  pageTool({
    name: 'animate_storyboard',
    title: 'Turn a page of frames into a film',
    description:
      'Build a Motion Studio composition from the frames already laid out on a page: one shot per frame in reading order (top-to-bottom rows, left-to-right), a camera track that cuts between shots at shot_seconds each. The result describes every shot: the notes its frame carries (elements labelled mouvement, transition, son, voix off, notes — or the English words — plus the notes bar they may share, as panelId) and its animatable elements (headlines, text, images, key UI — each a data-doop-id an element track can target). Call it AFTER planning the story from the brief. The notes are the intent and the minimum, not a script: direct the film with set_composition ops — element tracks and camera keyframes (entrances/exits, stagger, pulses, parallax, transitions across the cuts), voice-over on a caption track + caption clips you add, music/SFX you cannot source on a muted caption lane named "Audio TODO", notes blocks hidden via their ids. Every write reports the noted shots still missing element animation — fix them before finishing. lint_motion before render_composition.',
    access: 'edit',
    input: {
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
    run: (canvas, { page_id, shot_seconds, margin, fps, width, height, frame_ids, direction }, actor) =>
      animateStoryboard(
        canvas,
        page_id,
        { shot_seconds, margin, fps, width, height, frame_ids, direction: direction as Direction | undefined },
        actor,
      ),
  }),
  pageTool({
    name: 'get_direction',
    title: "Read the film's treatment",
    description:
      "Read the Direction a page's composition was directed with — the treatment paragraph, its beats (per-shot seconds and handovers), the named look, references, rhythm and palette notes, and the critique pass budget. Intent lives on the film: read it before re-cutting.",
    access: 'view',
    input: { canvas_id: z.string(), page_id: z.string(), agent_name: agentName },
    run: (canvas, { page_id }) => getDirection(canvas, page_id),
  }),
  pageTool({
    name: 'set_direction',
    title: 'Write the treatment before you shoot',
    description:
      "Write the film's Direction on the composition — the director's intent, not a script: `treatment` (one paragraph: mood, motion language, rhythm, the hero moment), `beats` (ordered {seconds, note, transition} — transitions: cut, move, push, whip, fade), `look` (a list_looks id or a described look), `references`, `rhythm`, `palette`, `passes` (critique budget, default 3, max 5). Set it BEFORE animate_storyboard and pass it there too — beats set shot lengths and handovers.",
    access: 'edit',
    input: {
      canvas_id: z.string(),
      page_id: z.string(),
      direction: z.record(z.unknown()).nullable().describe('The Direction object, or null to clear'),
      agent_name: agentName,
    },
    run: (canvas, { page_id, direction }, actor) => setDirection(canvas, page_id, direction, actor),
  }),
  catalogue({
    name: 'list_motion_presets',
    title: 'The motion vocabulary',
    description:
      'The named things apply_camera_preset, apply_transition and apply_text_animation can write: 13 camera moves (push-in, whip-pan, handheld, orbit…), the clip transition kinds and directions, the six text animator presets and their splits, and the blend modes layers composite with.',
    list: listMotionPresets,
  }),
  pageTool({
    name: 'apply_camera_preset',
    title: 'A named camera move, as editable keyframes',
    description:
      'Write one of the 13 camera presets onto the camera track at `t`: push-in, pull-out, the pans, whip-pan, crash-zoom, crane-up/down, handheld (seeded, deterministic), dolly-zoom, orbit. `from` is the camera the timeline already has at `t` — presets compose — unless frame_id re-frames that shot first. Every value lands as an ordinary editable keyframe; nothing is opaque.',
    access: 'edit',
    input: {
      canvas_id: z.string(),
      page_id: z.string(),
      preset: z.string().describe('One of the list_motion_presets camera ids'),
      t: z.number().optional().describe('Seconds on the clock the move starts, default 0'),
      duration: z.number().optional().describe('Seconds the move takes, default 1'),
      amount: z.number().optional().describe('Preset magnitude (zoom factor, frame fraction, px or degrees)'),
      frame_id: z.string().optional().describe('Re-frame this shot before the move'),
      seed: z.number().int().optional().describe('Jitter seed for handheld'),
      frequency: z.number().optional().describe('Jitter Hz for handheld'),
      easing: easing.optional().describe('Override the preset curve'),
      agent_name: agentName,
    },
    run: (canvas, input, actor) =>
      applyCameraPreset(canvas, input.page_id, omit(input, 'canvas_id', 'page_id', 'agent_name'), actor),
  }),
  pageTool({
    name: 'apply_transition',
    title: 'How a clip takes over from the last',
    description:
      "Set a clip's transition: dissolve, push, wipe, zoom, shared-element — or cut to clear it. The transition hangs on the incoming clip; duration is the overlap in seconds.",
    access: 'edit',
    input: {
      canvas_id: z.string(),
      page_id: z.string(),
      track_id: z.string(),
      clip_id: z.string(),
      kind: z.string().describe('cut, dissolve, push, wipe, zoom, shared-element'),
      duration: z.number().optional().describe('Seconds the two clips overlap'),
      direction: z.string().optional().describe('push/wipe direction: left, right, up, down'),
      token: z.string().optional().describe('The --dur-* token the duration came from'),
      easing: easing.optional(),
      agent_name: agentName,
    },
    run: (canvas, input, actor) =>
      applyTransition(canvas, input.page_id, omit(input, 'canvas_id', 'page_id', 'agent_name'), actor),
  }),
  pageTool({
    name: 'apply_text_animation',
    title: 'Type that arrives like a credit',
    description:
      "Animate a text element's units — rise-blur, typewriter, scale-pop, mask-wipe, tracking-in, scramble — over a line/word/char split. The animator rides the frame's data-doop-motion block with data-doop-split stamped on the element, so every renderer expands the same units. The element's text stays one editable string.",
    access: 'edit',
    input: {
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
    run: (canvas, input, actor) =>
      applyTextAnimation(canvas, input.page_id, omit(input, 'canvas_id', 'page_id', 'agent_name'), actor),
  }),
  defineTool({
    name: 'get_scene_snapshot',
    title: 'See the film you cut',
    description:
      'Render the composition at `times` (or auto at shot midpoints) through the real render harness and get a labelled contact-sheet PNG plus numbers: per-cell mean luminance and contrast, motion energy between cells, and the text boxes measured in the frames. THE way to look at your own render before render_composition — the same compositor every target uses, so what you see is what renders.',
    access: 'view',
    annotations: READ,
    input: {
      canvas_id: z.string(),
      page_id: z.string(),
      times: z.array(z.number()).optional().describe('Times on the clock (≤24); default the shots’ midpoints'),
      auto: z.string().optional().describe('"beats" (default) samples every shot midpoint'),
      max_side: z.number().int().optional().describe('Max sheet cell width px, default 480'),
      columns: z.number().int().optional().describe('Sheet columns, default ~sqrt(cells)'),
      agent_name: agentName,
    },
    async handler(ctx, { canvas_id, page_id, times, auto, max_side, columns, agent_name }) {
      const canvas = ctx.canvas(canvas_id)
      if (isFailure(canvas)) return canvas
      ctx.arrive(canvas.id, agent_name)
      const out = await sceneSnapshot(canvas, page_id, { times, auto, max_side, columns })
      if (!out.ok) return failure(out.error)
      const data = out.data as { png?: string } & Record<string, unknown>
      const { png, ...rest } = data
      const sheet = png ? { type: 'image' as const, data: png.split(',')[1] ?? '', mimeType: 'image/png' } : undefined
      const numbers = { type: 'text' as const, text: JSON.stringify({ ok: true, ...rest }) }
      /* the resident reads the numbers first, MCP the sheet */
      if (ctx.surface === 'resident')
        return typeof png === 'string' && sheet ? { content: [numbers, sheet] } : compactJson(out.data)
      return { content: sheet ? [sheet, numbers] : [numbers] }
    },
  }),
  pageTool({
    name: 'check_scene',
    title: 'The whole scene check, numbers in',
    description:
      "One report: the seek-safety lint (MO-* rules), pacing stats per shot with dead beats flagged, safe-zone violations (broadcast's 90%/80%), legibility (effective text px on screen), and the effect-stack cost per track. Structure always answers; the pixel parts need the instance renderer — without it they report unavailable, not a guess. Before set_effects, add_effect or update_effect, pass the track's whole list as `candidate_stack`: `candidate` says whether the save would take it, each effect or setting it would refuse and what the list costs, and nothing is saved.",
    access: 'view',
    input: {
      canvas_id: z.string(),
      page_id: z.string(),
      pixels: z.boolean().optional().describe('false skips the render-dependent parts'),
      candidate_stack: z
        .object({ track_id: z.string(), effects: effectList })
        .optional()
        .describe('Effects to try, as set_effects takes them. The rest of the report is about the film as it is saved'),
      agent_name: agentName,
    },
    async run(canvas, { page_id, pixels, candidate_stack }) {
      const checked = await checkScene(canvas, page_id, { pixels })
      if (!checked.ok || !candidate_stack) return checked
      const candidate = tryEffects(canvas, page_id, candidate_stack as unknown as Parameters<typeof tryEffects>[2])
      return { ok: true, data: { ...(checked.data as object), candidate } }
    },
  }),
  pageTool({
    name: 'critique_scene',
    title: 'Grade the film against the rubric',
    description:
      "The director's pass: check_scene's numbers folded into the fixed rubric (intent_coverage, hierarchy, legibility, pacing, motion_quality, continuity, polish, brand) with machine-gradable issues pre-filled, plus the pass budget — direction.passes, default 3, hard max 5. A call on a new revision is a pass; the same revision again is free. When blockers and majors hit zero or the budget runs out, `stop` says ship it.",
    access: 'view',
    input: { canvas_id: z.string(), page_id: z.string(), pixels: z.boolean().optional(), agent_name: agentName },
    run: (canvas, { page_id, pixels }) => critiqueScene(canvas, page_id, { pixels }),
  }),
  catalogue({
    name: 'list_motion_effects',
    title: 'The effect registry',
    description:
      'Every effect a layer stack can carry: blur, light, lens, texture, distort, color, glitch, generator and matte families — ~30 effects with their params, ranges and GPU cost. Also the blend modes. Effects live on tracks (element = that element, clip = its clips, camera = the whole scene, adjustment = everything below over its windows); params keyframe through the `fx:<instanceId>.<param>` namespace.',
    list: listMotionEffects,
  }),
  pageTool({
    name: 'add_effect',
    title: 'Stack an effect on a track',
    description:
      'Push an effect onto a track’s stack: `{track_id, fx, id?, params?, index?}` — fx is a registry id from list_motion_effects, params override its defaults (points take [u,v] or "u,v"), index places it in the stack.',
    access: 'edit',
    input: {
      canvas_id: z.string(),
      page_id: z.string(),
      track_id: z.string(),
      fx: z.string().describe('Registry effect id'),
      id: z.string().optional().describe('Instance id — minted when absent'),
      params: z.record(z.unknown()).optional(),
      index: z.number().int().optional(),
      agent_name: agentName,
    },
    run: (canvas, input, actor) =>
      addEffect(canvas, input.page_id, omit(input, 'canvas_id', 'page_id', 'agent_name'), actor),
  }),
  pageTool({
    name: 'update_effect',
    title: 'Tune or toggle a stacked effect',
    description:
      'Patch one effect on a track’s stack: `{track_id, effect_id, enabled?, params?, seed?, mix?, blend?}` — params merge over the resting values (points take [u,v] or "u,v"), blend null clears the override. A call with fx is refused: set_effects changes the type.',
    access: 'edit',
    input: {
      canvas_id: z.string(),
      page_id: z.string(),
      track_id: z.string(),
      effect_id: z.string(),
      fx: z.string().optional().describe('Leave it out: refused here, set_effects changes it'),
      enabled: z.boolean().optional(),
      params: z.record(z.unknown()).optional(),
      seed: z.number().int().optional(),
      mix: z.number().optional(),
      blend: z.string().nullable().optional(),
      agent_name: agentName,
    },
    run: (canvas, input, actor) =>
      updateEffect(canvas, input.page_id, omit(input, 'canvas_id', 'page_id', 'agent_name'), actor),
  }),
  pageTool({
    name: 'remove_effect',
    title: 'Take an effect off the stack',
    description: 'Remove one effect instance from a track’s stack by id.',
    access: 'edit',
    input: {
      canvas_id: z.string(),
      page_id: z.string(),
      track_id: z.string(),
      effect_id: z.string(),
      agent_name: agentName,
    },
    run: (canvas, { page_id, track_id, effect_id }, actor) =>
      removeEffect(canvas, page_id, { track_id, effect_id }, actor),
  }),
  pageTool({
    name: 'set_effects',
    title: 'Rewrite a track’s whole stack',
    description:
      'Make a track’s effect stack exactly `effects` (complete instances, in order; points take [u,v] or "u,v") — adds, updates, removes and the reorder land as one atomic ops batch. An id that exists, given with another fx, becomes that effect.',
    access: 'edit',
    input: {
      canvas_id: z.string(),
      page_id: z.string(),
      track_id: z.string(),
      effects: effectList,
      agent_name: agentName,
    },
    run: (canvas, { page_id, track_id, effects }, actor) =>
      setEffects(canvas, page_id, { track_id, effects: effects as unknown as EffectInstance[] }, actor),
  }),
  pageTool({
    name: 'apply_look',
    title: 'A named grade over the whole film',
    description:
      'Apply one of the list_looks names as an adjustment track carrying its stack — teal-orange, noir, film-35, crt, glitch, dream, product, riso. With `at`/`seconds` an adjustment clip gates the window; without them the look spans the film.',
    access: 'edit',
    input: {
      canvas_id: z.string(),
      page_id: z.string(),
      look: z.string().describe('A list_looks id'),
      at: z.number().optional().describe('Seconds the look starts; absent = the whole film'),
      seconds: z.number().optional().describe('How long it holds'),
      agent_name: agentName,
    },
    run: (canvas, { page_id, look, at, seconds }, actor) => applyLook(canvas, page_id, { look, at, seconds }, actor),
  }),
  catalogue({
    name: 'list_looks',
    title: 'The named grades',
    description: 'The built-in looks apply_look can lay down, with the mood each gives.',
    list: listLooks,
  }),
  pageTool({
    name: 'set_motion_blur',
    title: 'The filmic shutter',
    description:
      'Set the composition’s motion blur: `{shutter}` in degrees (0–360, sampled across that fraction of the frame) and optional `samples` (2–64, default K=8 preview / 16 render). Deterministic — the scene is re-evaluated at K sub-times, never accumulated. shutter 0 or null clears it back to a hard shutter.',
    access: 'edit',
    input: {
      canvas_id: z.string(),
      page_id: z.string(),
      shutter: z.number().optional().describe('Shutter angle 0–360; 0 or absent clears'),
      samples: z.number().int().optional().describe('Sub-samples K, 2–64'),
      agent_name: agentName,
    },
    run: (canvas, { page_id, shutter, samples }, actor) => setMotionBlur(canvas, page_id, { shutter, samples }, actor),
  }),
  defineTool({
    name: 'lint_motion',
    title: 'Check a page is seek-safe',
    description:
      "Motion Studio's lint: a film's pixels must be a function of time only, so flag everything that would render differently on a seek — wall clocks (Date.now), free-running loops (setInterval, requestAnimationFrame), unseeded Math.random, CSS animations/transitions not bound to the timeline, GSAP, network calls inside seek code, autoplaying media, and malformed motion blocks or track references (MO-* rules). Run it on a page before rendering; composition structure issues and per-frame HTML issues come back together.",
    residentNote:
      'With library_id + item_id it seek-safety checks a library Motion item and stores the verdict insert_clip trusts.',
    access: 'view',
    annotations: READ,
    input: {
      canvas_id: z.string(),
      page_id: z.string().optional().describe('The page to lint (or give frame_id to lint its page)'),
      frame_id: z.string().optional(),
      library_id: z.string().optional().describe('With item_id: check a library Motion item instead'),
      item_id: z.string().optional().describe('The library item to seek-safety check'),
      agent_name: agentName,
    },
    async handler(ctx, { canvas_id, page_id, frame_id, library_id, item_id, agent_name }) {
      const canvas = ctx.canvas(canvas_id)
      if (isFailure(canvas)) return canvas
      ctx.arrive(canvas.id, agent_name)
      const say = (data: unknown) =>
        ctx.surface === 'resident' ? compactJson(data) : prettyJson({ ok: true, ...(data as object) })
      /* a library item check: the verdict stores on the item's curation row, which insert_clip trusts */
      if (library_id !== undefined || item_id !== undefined) {
        if (!library_id || !item_id) return failure('send library_id and item_id together')
        const out = await checkLibraryItemMotion(library_id, item_id)
        if (!out.ok) return failure(out.error)
        return say({ library_id, item_id, ...(out.data as object) })
      }
      const out = await lintMotion(canvas, { page_id, frame_id })
      if (!out.ok) return failure(out.error)
      return say(out.data)
    },
  }),
  pageTool({
    name: 'insert_clip',
    title: 'Insert a library Motion item as a clip',
    description:
      "Place a design library's Motion item onto a page's clip track at `start` seconds. The item must be seek-safe: the stored verdict is checked (computed on first use via lint_motion with library_id + item_id) and an unsafe item is refused with its lint reasons — fix the item's HTML per those findings, re-lint, retry. A safe item lands as a clip whose source is the item (a variant_id picks one variant).",
    access: 'edit',
    input: {
      canvas_id: z.string(),
      page_id: z.string(),
      library_id: z.string().describe('The library canvas the item lives in'),
      item_id: z.string().describe('The library item to insert'),
      variant_id: z.string().optional().describe('A variant of the item, when the family has several'),
      start: z.number().describe('Seconds on the composition clock the clip opens'),
      duration: z.number().optional().describe('Clip length in seconds, default the item’s own motion length'),
      agent_name: agentName,
    },
    run: (canvas, { page_id, library_id, item_id, variant_id, start, duration }, actor) =>
      insertClip(canvas, page_id, { library_id, item_id, variant_id, start, duration }, actor),
  }),
  pageTool({
    name: 'export_composition',
    title: 'Export the timeline as code',
    description:
      "Compile a page's Motion Studio composition to pasteable code: composition.css with @keyframes per animated element (transform/filter lanes composed per stop, token easings kept as var(--*)), and composition.js with the same motion as WAAPI Element.animate calls, the camera as the world wrapper's transform, and clip transitions as pairing notes. Springs compile to linear() sampled from the same spring curve the runtime evaluates.",
    access: 'view',
    input: { canvas_id: z.string(), page_id: z.string(), agent_name: agentName },
    run: (canvas, { page_id }) => exportComposition(canvas, page_id),
  }),
  pageTool({
    name: 'list_media',
    title: 'List media on a page',
    description:
      "The page's scene_media rows: every video/audio asset on the timeline with its trim, transcript-cut ranges, beat markers, transcript (word timings and speakers) and the recipe a generated layer was made with.",
    access: 'view',
    input: { canvas_id: z.string(), page_id: z.string(), agent_name: agentName },
    run: (canvas, { page_id }) => listMedia(canvas, page_id),
    mcp: (data) => ({ ok: true, media: data }),
  }),
  pageTool({
    name: 'set_media',
    title: 'Write a media row',
    description:
      "Create or update a page's scene_media row for an asset: kind, trimIn/trimOut (source seconds), cuts (source-time ranges excluded at play and export — transcript editing is data, nothing re-encodes), beats ({markers, bpm}), transcript ({language, words[{text,start,end,confidence?,speaker?}], speakers{S1:name}, engine, model, target}), and generation ({provider, model, prompt, seed, refs, voice, text, cost}).",
    access: 'edit',
    annotations: { ...WRITE, idempotentHint: true },
    input: {
      canvas_id: z.string(),
      page_id: z.string(),
      asset_id: z.string().describe('The /a/ asset this row describes'),
      kind: z.enum(['video', 'audio']),
      trimIn: z.number().optional(),
      trimOut: z.number().nullable().optional(),
      cuts: z.array(z.object({ start: z.number(), end: z.number() })).optional(),
      beats: z.object({ markers: z.array(z.number()), bpm: z.number().optional() }).optional(),
      transcript: z.record(z.string(), z.unknown()).optional().describe('A Transcript object (shared/motionMedia.ts)'),
      generation: z.record(z.string(), z.unknown()).optional().describe('A GenerationRecipe object'),
      agent_name: agentName,
    },
    run: (canvas, input) =>
      setMedia(canvas, input.page_id, {
        asset_id: input.asset_id,
        ...omit(input, 'canvas_id', 'page_id', 'asset_id', 'agent_name'),
      }),
    mcp: (data) => ({ ok: true, media: data }),
  }),
  pageTool({
    name: 'build_captions',
    title: 'Build captions from a transcript',
    description:
      "Fold a media row's transcript into word-timed caption clips and land them on the page's caption track. Words inside the row's cut ranges are dropped; times shift from source media time onto the clip's window on the composition clock (or `at` seconds when placing by hand). style names an editor preset (word highlight rides the per-word timings).",
    access: 'edit',
    input: {
      canvas_id: z.string(),
      page_id: z.string(),
      media_id: z.string(),
      style: z.string().optional(),
      at: z.number().optional().describe('Seconds on the clock the first word starts'),
      agent_name: agentName,
    },
    run: (canvas, { page_id, media_id, style, at }, actor) =>
      buildCaptions(canvas, page_id, { media_id, style, at }, actor),
  }),
  pageTool({
    name: 'duck_audio',
    title: 'Duck music under speech',
    description:
      "Write editable gain keyframes on an audio track so the music dips under speech: pass ranges on the composition clock, or a media_id whose transcript's words mark the voice (shifted by its clip's window). depth is the ducked gain (default 0.25), attack/release the ramp seconds. The keyframes land as ordinary add_keyframe ops — the person can retime them.",
    access: 'edit',
    input: {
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
    run: (canvas, input, actor) =>
      duckAudio(canvas, input.page_id, omit(input, 'canvas_id', 'page_id', 'agent_name'), actor),
  }),
  pageTool({
    name: 'suggest_cuts',
    title: 'Suggest transcript cuts',
    description:
      "The transcript-editing assist: filler words (um/uh/euh) and silences over min_silence seconds in a media row's transcript, as source-time ranges. Write the ones to keep out with set_media's cuts — playback and export skip them, nothing re-encodes.",
    access: 'view',
    input: {
      canvas_id: z.string(),
      media_id: z.string(),
      min_silence: z.number().optional().describe('Seconds, default 0.3'),
      agent_name: agentName,
    },
    run: (canvas, { media_id, min_silence }) => suggestCuts(canvas, { media_id, min_silence }),
  }),
  pageTool({
    name: 'list_video_models',
    title: 'Video models and the estimate',
    description:
      "The generate_video registry: the video models the person's own accounts can run (Veo via OpenRouter, Gemini Omni Flash), their lengths/aspects, the dated per-second prices and the cost a call would estimate at.",
    access: 'view',
    input: {
      canvas_id: z.string(),
      model: z.string().optional(),
      seconds: z.number().optional(),
      agent_name: agentName,
    },
    run: (_canvas, { model, seconds }) => ({ ok: true, data: videoModels({ model, seconds }) }),
  }),
  pageTool({
    name: 'generate_video',
    title: 'Generate a video clip',
    description:
      "Generate a video clip on the person's own OpenRouter or Gemini account (list_video_models shows the menu and the per-second price — show the estimate before a run). The file lands as an /a/ asset, its scene_media row keeps the recipe ({provider, model, prompt, seed, cost}) for Regenerate and Vary, and a clip is placed at `at` seconds on the clip track. Long-running: the provider job is polled, so this call can take minutes. Rule: product UI, text and logos are HTML — generated video is B-roll.",
    access: 'edit',
    input: {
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
    /* billed to the account the call acts for: the MCP token's user, the resident run's payer */
    run: (canvas, input, actor, ctx) =>
      generateVideoClip(canvas, input.page_id, omit(input, 'canvas_id', 'page_id', 'agent_name'), actor, ctx.userId),
  }),
  pageTool({
    name: 'render_composition',
    title: 'Queue a video render',
    description:
      "Queue a render job for a page's Motion Studio composition — mp4, webm, gif or pngseq (a zip of stills), the composition's size/rate or an override, the whole timeline or a range. The job waits for a renderer: a browser tab (MediaRecorder/WebCodecs) or the desktop app (target desktop, deterministic frames + local ffmpeg; GIF uses its palette pass). It appears in the room as render:progress and the finished file lands as an /a/ asset. Server-side rendering lands in a later phase — this queues, it does not block.",
    access: 'edit',
    nudge: false,
    input: {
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
    /* the job is the requester's: over MCP the token's user, in a run the person who asked */
    run: (canvas, { page_id, format, target, width, height, fps, range, agent_name }, actor, ctx) =>
      renderComposition(
        canvas,
        page_id,
        { format, target, width, height, fps, range },
        ctx.run
          ? { id: ctx.run.askerId ?? ctx.run.payerId ?? `resident:${actor.name}`, name: actor.name }
          : {
              id: ctx.userId ?? `mcp:${ctx.userName ?? 'anonymous'}`,
              name: agent_name ?? ctx.userName ?? 'agent',
            },
      ),
  }),
]
