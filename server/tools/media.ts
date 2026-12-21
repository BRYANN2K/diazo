import { z } from 'zod'
import { env } from '../env.ts'
import { store } from '../store.ts'
import { capture } from '../analytics.ts'
import * as assets from '../assets.ts'
import * as backgrounds from '../backgrounds.ts'
import * as imageGen from '../imageGen.ts'
import * as imageSearch from '../imageSearch.ts'
import { previewToolMeta } from '../chatgptApp.ts'
import { normalizeImportUrl } from '../importer.ts'
import {
  describeInspiration,
  INSPIRATION_NO_MATCH_NOTE,
  INSPIRATION_UNAVAILABLE_NOTE,
  INSPIRATION_USAGE_NOTE,
  inspirationSearchEnabled,
  searchInspiration,
} from '../inspiration.ts'
import { createImportedWebpageFrame, findImportedWebpageFrame } from '../webpageImport.ts'
import { viewWebsite } from '../website.ts'
import { websiteAccessErrorMessage } from '../websiteAccess.ts'
import { frameSummary } from './frameSummary.ts'
import { agentName, failure, isFailure, prettyJson, textReply } from './reply.ts'
import { READ, WRITE, defineTool } from './define.ts'
import type { ToolBlock, ToolContext, ToolDefinition, ToolFailure, ToolReply } from './types.ts'

/* What an agent brings onto a canvas from outside: inspiration, photos, icons, logos, backgrounds, generated images, web pages. */

/* enough for a hero plus a retry or two; a run that wants more is looping */
export const MAX_IMAGES_PER_RUN = 4

/** An optional canvas a search is for: over MCP it lets human feedback reach the agent. */
const forCanvas = z.string().optional().describe('The canvas you are designing on (lets human feedback reach you)')

/**
 * A search's answer, with the feedback notice MCP adds when the agent named
 * its canvas. A search does not check that canvas: it reads nothing from it.
 */
function found(ctx: ToolContext, reply: ToolReply, canvasId: string | undefined, agent: string): ToolReply {
  if (canvasId) ctx.notes.feedbackNotice(reply, canvasId, ctx.actor(agent))
  return reply
}

/**
 * A tool that threw. A resident run handles it itself (server/resident.ts
 * execTool: a website that refused access ends the run's web work), so it is
 * thrown on; over MCP it is the tool's error.
 */
function thrown(ctx: ToolContext, e: unknown, fallback: string): ToolFailure {
  if (ctx.surface === 'resident') throw e
  return failure(websiteAccessErrorMessage(e, 'connected-agent') ?? (e instanceof Error ? e.message : fallback))
}

/** Whether a metered call may go ahead; the refusal names what is metered. */
function metered(ctx: ToolContext, bucket: 'search' | 'generate' | 'import', agent: string, refusal: string) {
  return ctx.allow(bucket, agent) ? undefined : failure(refusal)
}

/** The resident has always been refused an empty query before the search; MCP sends it as given. */
function residentQuery(ctx: ToolContext, query: string): string | ToolFailure {
  if (ctx.surface !== 'resident') return query
  return query.trim() || failure('query must be a non-empty string')
}

export const MEDIA_TOOLS: ToolDefinition[] = [
  defineTool({
    name: 'search_inspiration',
    title: 'Search design inspiration',
    description:
      'Search One Page Love\'s hand-curated gallery of real, well-designed live websites and SEE thumbnails of each, with their tags (style, colour, fonts, genre, sections). Call it FIRST when writing a design brief — it is the required inspiration step, especially for landing pages. Query the genre plus the look you want in the words the catalog is tagged with ("saas landing page, dark minimal", "finance, editorial", "portfolio, typographic", "pricing, illustrative"), not the product noun alone. The catalog is landing pages and one-page sites, not app screens: for a dashboard or app UI, query the product\'s register ("saas, minimal") and take the type, colour and density from it. Study the thumbnails, pick the ONE exemplar that fits the brief best and follow it — do not blend several — and name it in the brief. Do not embed these screenshots in a frame.',
    access: 'view',
    annotations: { ...READ, openWorldHint: true },
    input: {
      query: z
        .string()
        .describe('Genre + look, e.g. "saas landing page, dark minimal", "restaurant, retro", "finance, editorial"'),
      count: z.number().min(1).max(6).optional().describe('Exemplars to return, default 4'),
      canvas_id: forCanvas,
      agent_name: agentName,
    },
    async handler(ctx, { query: given, count, canvas_id, agent_name }) {
      const query = residentQuery(ctx, given)
      if (isFailure(query)) return query
      const resident = ctx.surface === 'resident'
      if (!inspirationSearchEnabled())
        return resident
          ? textReply(INSPIRATION_UNAVAILABLE_NOTE)
          : prettyJson({ ok: true, results: [], note: INSPIRATION_UNAVAILABLE_NOTE })
      const limited = metered(ctx, 'search', agent_name, 'search rate limit — wait a minute')
      if (limited) return limited
      try {
        const results = await searchInspiration(query, count ?? 4)
        if (results.length === 0)
          return resident
            ? textReply(`no inspiration for "${query}" — ${INSPIRATION_NO_MATCH_NOTE}`)
            : prettyJson({
                ok: true,
                results: [],
                note: `No inspiration for "${query}" — ${INSPIRATION_NO_MATCH_NOTE}.`,
              })
        const thumbs = await Promise.all(results.map((r) => imageSearch.fetchThumb(r.thumb_url)))
        const content: ToolBlock[] = [
          {
            type: 'text',
            text: `${results.length} exemplar(s) for "${query}" — study each thumbnail with its style facts:`,
          },
        ]
        results.forEach((r, i) => {
          const thumb = thumbs[i]
          if (thumb) content.push({ type: 'image', data: thumb.data, mimeType: thumb.mime })
          content.push({ type: 'text', text: describeInspiration(r, i) })
        })
        content.push({ type: 'text', text: INSPIRATION_USAGE_NOTE })
        return found(ctx, { content }, canvas_id, agent_name)
      } catch (e) {
        return thrown(ctx, e, 'inspiration search failed')
      }
    },
  }),
  defineTool({
    name: 'generate_image',
    title: 'Generate an image with AI',
    description:
      "Generate an image from a text prompt and store it as a permanent asset on this origin — returns the URL to embed plus a preview you can look at. Use it for visuals stock search cannot supply: brand-specific illustration, a product render, a mascot, abstract hero art in the frame's exact palette. Prefer search_images for ordinary photography. It runs on the connecting human's connected ChatGPT subscription or OpenAI key (else the server's key) and costs them quota or money, so write ONE considered prompt: subject, style, composition, palette hexes, lighting, what to leave out. Generation takes 20–60 seconds. ONLY generate when the design genuinely needs it or the human asked.",
    residentNote: `In a run it is billed to the person who asked, at most ${MAX_IMAGES_PER_RUN} images per task; refine a near miss by prompt.`,
    access: 'edit',
    annotations: { ...WRITE, openWorldHint: true },
    input: {
      prompt: z.string().describe('What to draw: subject, style, composition, palette, lighting, mood'),
      aspect: z
        .enum(imageGen.IMAGE_ASPECTS)
        .optional()
        .describe('square 1024×1024 (default), landscape 1536×1024, portrait 1024×1536 — match the slot'),
      quality: z.enum(imageGen.IMAGE_QUALITIES).optional().describe('low is fast and cheap; default medium'),
      canvas_id: z.string().describe('The canvas this image belongs to'),
      agent_name: agentName,
    },
    async handler(ctx, { prompt: given, aspect, quality, canvas_id, agent_name }) {
      const canvas = ctx.canvas(canvas_id)
      if (isFailure(canvas)) return canvas
      const resident = ctx.surface === 'resident'
      const prompt = resident ? given.trim() : given
      if (resident && !prompt) return failure('prompt must be a non-empty string')
      if (ctx.run && ctx.run.imagesGenerated() >= MAX_IMAGES_PER_RUN)
        return failure(
          `this task has already generated ${MAX_IMAGES_PER_RUN} images — use one of them, or finish and let your human ask for more`,
        )
      const limited = metered(ctx, 'generate', agent_name, 'image generation rate limit — wait a minute')
      if (limited) return limited
      const uploadedBy = resident ? ctx.actor().name : agent_name
      try {
        const image = await imageGen.generateImage(ctx.userId, { prompt, aspect, quality })
        const asset = await assets.createAsset(image.buf, {
          canvasId: canvas.id,
          ...(ctx.userId ? { ownerId: ctx.userId } : {}),
          uploadedBy,
        })
        const url = `${env.BETTER_AUTH_URL}/a/${asset.id}.${asset.ext}`
        const usage = `<img src="${url}" alt="" style="object-fit: cover">`
        const preview: ToolBlock = { type: 'image', data: image.preview.data, mimeType: image.preview.mime }
        if (ctx.run) {
          /* counted once an image actually exists: a refusal or a transient
             failure spent nothing and must not lock the tool for the run */
          ctx.run.imageGenerated()
          return {
            content: [
              preview,
              {
                type: 'text',
                text: `Generated ${image.width}×${image.height} (${asset.mime}, billed to ${image.billedTo}) — preview above, judge it before embedding.\nurl: ${url}\nusage: ${usage}`,
              },
            ],
          }
        }
        capture(ctx.userId ?? agent_name, 'image_generated', {
          canvas_id: canvas.id,
          aspect,
          quality,
          billed_to: image.billedTo,
        })
        const reply: ToolReply = {
          content: [
            {
              type: 'text',
              text: JSON.stringify(
                {
                  ok: true,
                  url,
                  width: image.width,
                  height: image.height,
                  mime: asset.mime,
                  size_bytes: asset.size,
                  billed_to: image.billedTo,
                  usage,
                },
                null,
                2,
              ),
            },
            preview,
            {
              type: 'text',
              text: 'Preview above — judge it before embedding. If it misses, refine the prompt (say what was wrong) rather than regenerating blind. The URL is permanent and safe to reference in any frame.',
            },
          ],
        }
        ctx.notes.feedback(reply, canvas.id, ctx.actor(agent_name))
        return reply
      } catch (e) {
        return thrown(ctx, e, 'image generation failed')
      }
    },
  }),
  defineTool({
    name: 'search_images',
    title: 'Search stock photos',
    description:
      'Search free stock photography (Pexels) and get back candidate photos WITH visual thumbnails — look at them and pick the one that fits the frame\'s mood, palette and crop. Use concrete, scene-level queries ("team collaborating loft office", not "business"). Embed the returned image_url directly in frame HTML (hotlinking is fine and license-safe), or pass it to upload_asset source_url for a permanent copy on this origin. Always write a real alt text.',
    access: 'view',
    annotations: { ...READ, openWorldHint: true },
    input: {
      query: z.string().describe('Scene-level description of the photo you want'),
      orientation: z
        .enum(['landscape', 'portrait', 'square'])
        .optional()
        .describe('Match the slot the photo will fill'),
      count: z.number().min(1).max(8).optional().describe('Candidates to return, default 5'),
      canvas_id: forCanvas,
      agent_name: agentName,
    },
    async handler(ctx, { query: given, orientation, count, canvas_id, agent_name }) {
      const resident = ctx.surface === 'resident'
      if (!imageSearch.photoSearchEnabled())
        return failure(
          resident
            ? 'photo search is not configured on this server — draw the visual as inline SVG/CSS instead'
            : 'photo search is not configured on this server (PEXELS_API_KEY is not set) — draw the visual as inline SVG/CSS instead, or ask your human for an image to upload',
        )
      const query = residentQuery(ctx, given)
      if (isFailure(query)) return query
      const limited = metered(ctx, 'search', agent_name, 'search rate limit — wait a minute')
      if (limited) return limited
      try {
        const photos = await imageSearch.searchPhotos(query, { orientation, count })
        if (photos.length === 0)
          return resident
            ? textReply(`no results for "${query}" — try a broader or more visual query`)
            : prettyJson({
                ok: true,
                photos: [],
                note: `No results for "${query}" — try a broader or more visual query.`,
              })
        const thumbs = await Promise.all(photos.map((p) => imageSearch.fetchThumb(p.thumb_url)))
        const content: ToolBlock[] = [
          { type: 'text', text: `${photos.length} photo(s) for "${query}" — thumbnails below, pick by number:` },
        ]
        photos.forEach((p, i) => {
          const thumb = thumbs[i]
          if (thumb) content.push({ type: 'image', data: thumb.data, mimeType: thumb.mime })
          content.push({
            type: 'text',
            text: `#${i + 1}${p.alt ? ` — ${p.alt}` : ''} (${p.width}×${p.height}, avg ${p.avg_color}, by ${p.photographer})\nimage_url: ${p.image_url}`,
          })
        })
        /* the resident has no upload_asset; its prompt says how to embed a photo */
        if (!resident)
          content.push({
            type: 'text',
            text: 'Embed the chosen image_url directly (<img src> or CSS background, object-fit: cover), or upload_asset with source_url for a permanent copy. Pexels license: free to use and modify, no attribution required.',
          })
        return found(ctx, { content }, canvas_id, agent_name)
      } catch (e) {
        return thrown(ctx, e, 'photo search failed')
      }
    },
  }),
  defineTool({
    name: 'list_backgrounds',
    title: 'List backgrounds',
    description:
      'Browse a curated library of premium backgrounds for hero sections, section bands and bento tiles — soft glows, grainy meshes, aurora ribbons, neon, painterly landscapes — as a page of thumbnails you look at, each with palette hexes and a ready-to-paste CSS line that includes a legibility scrim. Reach for it when a hero or full-bleed section wants atmosphere, depth or a focal glow; a quiet typographic design can stay flat, but a default two-stop gradient is rarely right. Filter by tone (light/dark — match your copy color), slot and style; an optional query ("warm sunset", "dark teal") only reorders. Then decide like a designer: does one of these genuinely fit the frame\'s style and palette? If yes, use it and put the copy in its text_zone. If not, call again with a different filter, or draw the background yourself.',
    access: 'view',
    annotations: READ,
    input: {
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
      canvas_id: forCanvas,
      agent_name: agentName,
    },
    async handler(ctx, { query: given, tone, style, slot, count, canvas_id, agent_name }) {
      const resident = ctx.surface === 'resident'
      if (!backgrounds.backgroundsEnabled())
        return failure(
          resident
            ? 'the background library is empty on this server — draw the background as layered CSS gradients instead'
            : 'the background library is empty on this server — draw the background as CSS (layered radial-gradients with a grain overlay) instead',
        )
      const query = resident ? given?.trim() || undefined : given
      try {
        const listing = backgrounds.browseBackgrounds({ query, tone, style, slot, count }, env.BETTER_AUTH_URL)
        const { results } = listing
        if (results.length === 0)
          return resident
            ? textReply('no backgrounds match the tone/style/slot filters you set — drop one and call again')
            : prettyJson({
                ok: true,
                backgrounds: [],
                note: 'No backgrounds match the tone/style/slot filters you set — drop one and call again.',
              })
        const thumbs = await Promise.all(results.map((r) => backgrounds.fetchThumb(r.id)))
        const content: ToolBlock[] = [{ type: 'text', text: backgrounds.listHeadline(listing, query) }]
        results.forEach((r, i) => {
          const thumb = thumbs[i]
          if (thumb) content.push({ type: 'image', data: thumb.data, mimeType: thumb.mime })
          content.push({ type: 'text', text: backgrounds.describeBackground(r, i) })
        })
        content.push({ type: 'text', text: backgrounds.BACKGROUND_USAGE_NOTE })
        return found(ctx, { content }, canvas_id, agent_name)
      } catch (e) {
        return thrown(ctx, e, 'background search failed')
      }
    },
  }),
  defineTool({
    name: 'search_icons',
    title: 'Search icons',
    description:
      'Search 200,000+ open-source UI icons (Iconify: Material, Lucide, Tabler, Phosphor, …) and get hotlinkable SVG URLs for frame HTML. Search one concept per call ("shopping cart", "arrow right") — multi-concept queries return nothing; call once per icon. Results are semantically named ids — pick by name. For company/brand logos use search_logos instead.',
    access: 'view',
    annotations: { ...READ, openWorldHint: true },
    input: {
      query: z.string().describe('A single icon concept, e.g. "light bulb"'),
      limit: z.number().min(1).max(48).optional().describe('Max results, default 24'),
      canvas_id: forCanvas,
      agent_name: agentName,
    },
    async handler(ctx, { query: given, limit, canvas_id, agent_name }) {
      const query = residentQuery(ctx, given)
      if (isFailure(query)) return query
      try {
        const icons = await imageSearch.searchIcons(query, { limit })
        if (ctx.surface === 'resident')
          return textReply(
            icons.length === 0
              ? `no results for "${query}" — try a synonym or broader concept`
              : `${icons.length} icon(s):\n${icons.map((icon) => `${icon.id} → ${icon.svg_url}`).join('\n')}\n\n${imageSearch.ICON_USAGE_NOTE}`,
          )
        const reply = prettyJson({
          ok: true,
          icons,
          ...(icons.length === 0 ? { note: `No results for "${query}" — try a synonym or broader concept.` } : {}),
          usage: imageSearch.ICON_USAGE_NOTE,
        })
        return found(ctx, reply, canvas_id, agent_name)
      } catch (e) {
        return thrown(ctx, e, 'icon search failed')
      }
    },
  }),
  defineTool({
    name: 'search_logos',
    title: 'Search company logos',
    description:
      'Find a company\'s logo by brand name or domain — returns the company\'s real mark as a hotlinkable URL (a thumbnail is included when possible so you can confirm the brand), plus open-source vector marks (SVG) for well-known brands. One company per call — for a logo wall, call once per brand. The exact domain ("acme.io") resolves far more reliably than a name ("Acme"). Use for customer-logo walls, "works with" integration rows, testimonial cards, press bars. Mind each result\'s size guidance: favicon-sourced logos are small rasters — never scale them up.',
    access: 'view',
    annotations: { ...READ, openWorldHint: true },
    input: {
      query: z.string().describe('A single company name or domain, e.g. "vercel.com"'),
      count: z.number().min(1).max(8).optional().describe('Candidates to return, default 5'),
      canvas_id: forCanvas,
      agent_name: agentName,
    },
    async handler(ctx, { query: given, count, canvas_id, agent_name }) {
      const query = residentQuery(ctx, given)
      if (isFailure(query)) return query
      const limited = metered(ctx, 'search', agent_name, 'search rate limit — wait a minute')
      if (limited) return limited
      try {
        const { brands, vector } = await imageSearch.lookupLogos(query, count)
        if (brands.length === 0 && vector.length === 0)
          return ctx.surface === 'resident'
            ? textReply(
                `no logo found for "${query}" — retry with the company's exact domain (e.g. "acme.io"); if that also fails, search a different real brand instead of drawing a placeholder or guessing a logo URL`,
              )
            : prettyJson({
                ok: true,
                logos: [],
                note: `No logo found for "${query}" — retry with the company's exact domain (e.g. "acme.io"). If that also fails, search a different real brand instead of drawing a placeholder, or ask your human for a logo file to upload_asset.`,
              })
        const content: ToolBlock[] = [{ type: 'text', text: `Logo results for "${query}":` }]
        const brandBlocks: ToolBlock[] = []
        if (brands.length > 0) {
          const thumbs = await Promise.all(brands.map((b) => b.thumb ?? imageSearch.fetchThumb(b.thumb_url)))
          brands.forEach((b, i) => {
            const thumb = thumbs[i]
            if (thumb) brandBlocks.push({ type: 'image', data: thumb.data, mimeType: thumb.mime })
            brandBlocks.push({
              type: 'text',
              text: `#${i + 1} — ${b.name} (${b.domain})${b.source === 'favicon' ? ' · favicon' : ''}\nlogo_url: ${b.logo_url}`,
            })
          })
        }
        const vectorBlocks: ToolBlock[] =
          vector.length > 0
            ? [
                {
                  type: 'text',
                  text: `Open-source vector marks:\n${vector.map((v) => `${v.id} → ${v.svg_url}`).join('\n')}`,
                },
              ]
            : []
        if (imageSearch.vectorFirst(brands, vector)) content.push(...vectorBlocks, ...brandBlocks)
        else content.push(...brandBlocks, ...vectorBlocks)
        content.push({ type: 'text', text: imageSearch.LOGO_USAGE_NOTE })
        return found(ctx, { content }, canvas_id, agent_name)
      } catch (e) {
        return thrown(ctx, e, 'logo search failed')
      }
    },
  }),
  defineTool({
    name: 'view_website',
    title: 'View a website',
    description:
      'Read-only inspection of a public web page: acquires its current HTML and returns a locally rendered desktop screenshot plus visible text without changing the canvas. Use it to study real copy, structure and branding. When the page should appear on the canvas as an editable source frame, use import_webpage instead.',
    access: 'view',
    annotations: { ...READ, openWorldHint: true },
    input: {
      url: z.string().describe('The page URL — a bare domain like "acme.io" is loaded over https'),
      agent_name: agentName,
    },
    async handler(ctx, { url: given, agent_name }) {
      const resident = ctx.surface === 'resident'
      const url = resident ? given.trim() : given
      if (resident && !url) return failure('url must be a non-empty string')
      const limited = metered(ctx, 'search', agent_name, 'rate limit — wait a minute')
      if (limited) return limited
      try {
        const site = await viewWebsite(url)
        return {
          content: [
            { type: 'image', data: site.screenshot.toString('base64'), mimeType: 'image/jpeg' },
            {
              type: 'text',
              text:
                `${site.title || site.finalUrl} — ${site.finalUrl}` +
                (site.description ? `\nMeta description: ${site.description}` : '') +
                (site.shotCropped
                  ? `\nNote: the page is ${site.pageHeight}px tall — the screenshot shows only the top portion.`
                  : '') +
                `\n\nVisible page text${site.textTruncated ? ' (truncated)' : ''}:\n${site.text}` +
                (resident ? '\n\nRead-only view — nothing was added to the canvas.' : ''),
            },
          ],
        }
      } catch (e) {
        return thrown(ctx, e, 'website view failed')
      }
    },
  }),
  defineTool({
    name: 'import_webpage',
    title: 'Import an editable webpage',
    mcpMeta: previewToolMeta('Importing the webpage…', 'Webpage imported'),
    description:
      'Import ONE public webpage into a canvas as an editable HTML snapshot. The rendered DOM is captured, scripts/iframes are removed, stylesheets are inlined, and the resulting source frame appears on the canvas for comparison or editing. Use this when a referenced or redesign-target page should be visible to everyone; leave the imported source frame unchanged and make the new design in a separate frame. For inspection without changing the canvas, use view_website.',
    residentNote:
      'Set as_reference=true when it is source material for a separate design; matching reference snapshots are reused across pipeline stages. Set it false when importing or editing the snapshot itself is the deliverable; that creates a fresh deliverable copy. Call screenshot_frame on the returned frame.',
    access: 'edit',
    annotations: { ...WRITE, openWorldHint: true },
    input: {
      url: z.string().describe('The page URL — a bare domain like "acme.io" is loaded over https'),
      canvas_id: z.string().describe('Canvas that should receive the imported source frame'),
      agent_name: agentName,
    },
    residentInput: {
      as_reference: z
        .boolean({
          required_error:
            'as_reference must be true for source material or false when the import itself is the deliverable',
        })
        .describe(
          'True for source material that must remain unchanged; false when the imported snapshot itself is the deliverable',
        ),
    },
    async handler(ctx, { url, canvas_id, agent_name, as_reference }) {
      const canvas = ctx.canvas(canvas_id)
      if (isFailure(canvas)) return canvas
      if (ctx.run) return importForRun(ctx, canvas.id, url.trim(), as_reference === true)
      let normalizedUrl: string
      try {
        normalizedUrl = normalizeImportUrl(url).href
      } catch (e) {
        return failure(e instanceof Error ? e.message : 'invalid webpage URL')
      }
      const limited = metered(ctx, 'import', agent_name, 'webpage import rate limit — wait a minute')
      if (limited) return limited
      try {
        const actor = ctx.actor(agent_name)
        const { imported, frame } = await createImportedWebpageFrame({
          canvasId: canvas.id,
          url: normalizedUrl,
          actor,
          includePreview: true,
        })
        if (!frame) return ctx.noCanvas(canvas.id)
        const preview = imported.preview
        const content: ToolBlock[] = []
        if (preview)
          content.push({ type: 'image', data: preview.screenshot.toString('base64'), mimeType: 'image/jpeg' })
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
        const reply: ToolReply = { content }
        ctx.notes.feedback(reply, canvas.id, actor)
        ctx.notes.status(reply, canvas.id, actor)
        return ctx.notes.preview(reply, canvas.id, [frame])
      } catch (e) {
        return thrown(ctx, e, 'webpage import failed')
      }
    },
  }),
]

/**
 * import_webpage in a resident run: a reference snapshot already on the canvas
 * is reused rather than imported twice, and what it imports is a source frame
 * the run must look at, or the deliverable itself.
 */
async function importForRun(
  ctx: ToolContext,
  canvasId: string,
  url: string,
  asReference: boolean,
): Promise<ToolReply | ToolFailure> {
  const run = ctx.run
  if (!run) return failure('import_webpage needs a run')
  if (!url) return failure('url must be a non-empty string')
  const existing = asReference ? findImportedWebpageFrame(store.getCanvas(canvasId)?.frames ?? [], url) : undefined
  if (existing) {
    run.sourceFrame(existing.id, true)
    run.verifyFrame(existing.id)
    return textReply(
      `Reusing the existing editable source snapshot ${existing.id} ("${existing.name}") for ${url}; no duplicate frame was added. Call screenshot_frame with frame_id=${existing.id}. Leave this source frame unchanged and deliver the new design separately.`,
    )
  }
  const actor = ctx.actor()
  const { frame: f } = await createImportedWebpageFrame({ canvasId, url, actor })
  if (!f) return ctx.noCanvas(canvasId)
  run.frameChanged(f.id)
  run.sourceFrame(f.id, asReference)
  /* a source frame's findings inform but never gate the card */
  const lint = await run.lintNote(f.id, actor)
  return textReply(
    `Imported ${url} as editable frame ${f.id} ("${f.name}", ${Math.round(f.width)}x${Math.round(f.height)}, ${f.html.length} HTML characters). Call screenshot_frame with frame_id=${f.id}.${
      asReference
        ? ' Leave this source frame unchanged and deliver the new design separately.'
        : ' This imported frame is the requested deliverable and may be edited directly.'
    }${lint}`,
  )
}
