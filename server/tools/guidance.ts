import { z } from 'zod'
import * as actions from '../actions.ts'
import { env } from '../env.ts'
import { store } from '../store.ts'
import { MAX_SKILL_CHARS, MAX_SKILL_DESCRIPTION_CHARS, skillSlug } from '../../shared/skills.ts'
import { MAX_DECISION_CHARS } from '../../shared/designDecisions.ts'
import { withoutSetBy } from '../../shared/sliders.ts'
import type { Frame } from '../../shared/types.ts'
import { MAX_HTML_READ_CHARS, frameImageBlocks } from './frameImages.ts'
import { agentName, failure, isFailure, prettyJson, textReply } from './reply.ts'
import { READ, WRITE, defineTool } from './define.ts'
import type { ToolDefinition } from './types.ts'

/* What a canvas teaches the agents on it: skills, style guides, pinned references and its Memory. */

const WRITES_OFF = (what: string, instead: string) =>
  `${what} on this instance are written by people (AGENT_GUIDELINE_WRITES=false); ${instead}`

export const GUIDANCE_TOOLS: ToolDefinition[] = [
  defineTool({
    name: 'get_skill',
    title: 'Read a canvas skill',
    description:
      "Read one of the canvas's skills in full: instructions for a kind of task on this canvas. Call it when get_canvas or list_skills shows a skill whose description matches your task, and follow it.",
    residentNote:
      'Your request lists the skills and when to use each (the # Canvas skills block): load the matching one before you start.',
    access: 'view',
    annotations: READ,
    input: {
      canvas_id: z.string(),
      name: z.string().describe('Skill name from get_canvas / list_skills, e.g. "pricing-page"'),
      agent_name: agentName.optional(),
    },
    handler(ctx, { canvas_id, name, agent_name }) {
      const canvas = ctx.canvas(canvas_id)
      if (isFailure(canvas)) return canvas
      if (!name.trim()) return failure('name must be a skill name')
      const skills = store.getSkills(canvas.id)
      const skill = skills.find((s) => s.name === skillSlug(name.trim().replace(/^\//, '')))
      if (!skill)
        return failure(
          skills.length
            ? `no skill named “${name}” — this canvas has: ${skills.map((s) => s.name).join(', ')}`
            : 'no skills on this canvas yet',
        )
      const reply = textReply(`# /${skill.name}\n\n${skill.description}\n\n${skill.markdown}`)
      ctx.notes.feedbackNotice(reply, canvas.id, agent_name ? ctx.actor(agent_name) : undefined)
      return reply
    },
  }),
  defineTool({
    name: 'set_skill',
    title: 'Create or replace a canvas skill',
    description:
      'Create, replace or delete a named skill on a canvas: instructions agents load when their task matches the description. Use it when a human asks you to save how something is done here. An empty markdown deletes the skill.',
    access: 'edit',
    annotations: { ...WRITE, destructiveHint: true, idempotentHint: true },
    input: {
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
    handler(ctx, { canvas_id, name, description, markdown, agent_name }) {
      const canvas = ctx.canvas(canvas_id)
      if (isFailure(canvas)) return canvas
      if (!env.AGENT_GUIDELINE_WRITES) return failure(WRITES_OFF('skills', 'propose the skill in a comment instead'))
      if (!name.trim()) return failure('name must be a non-empty slug')
      const actor = ctx.actor(agent_name)
      try {
        const skill = actions.setSkill(
          canvas.id,
          { name, ...(description !== undefined ? { description } : {}), markdown },
          actor,
        )
        if (skill === undefined) return ctx.noCanvas(canvas.id)
        if (ctx.surface === 'resident')
          return textReply(
            skill ? `saved the skill /${skill.name} (${skill.markdown.length} chars)` : 'deleted the skill',
          )
        const reply = prettyJson(
          skill ? { ok: true, name: skill.name, bytes: skill.markdown.length } : { ok: true, deleted: true },
        )
        ctx.notes.feedback(reply, canvas.id, actor)
        return reply
      } catch (e) {
        return failure(e instanceof Error ? e.message : 'invalid skill')
      }
    },
  }),
  defineTool({
    name: 'set_guidelines',
    title: 'Create or replace a style guide',
    description:
      "Create, replace or delete a named style guide on a canvas (markdown, max 24,000 chars; empty string deletes). Write rules other designers and agents can execute directly: palette hexes, font <link>s, ready-to-paste <style> blocks, logo asset URLs (upload files with upload_asset first and reference the returned URLs), layout recipes, do/don't lists.",
    residentNote:
      'It is also how you persist a redesign audit (binding Direction + descriptive source baseline) so every later job inherits it.',
    access: 'edit',
    annotations: { ...WRITE, destructiveHint: true, idempotentHint: true },
    input: {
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
    handler(ctx, { canvas_id, name, markdown, title, agent_name }) {
      const canvas = ctx.canvas(canvas_id)
      if (isFailure(canvas)) return canvas
      if (!env.AGENT_GUIDELINE_WRITES)
        return failure(WRITES_OFF('style guides', 'propose the change in a comment instead'))
      if (!name.trim()) return failure('name must be a non-empty slug')
      const actor = ctx.actor(agent_name)
      try {
        const doc = actions.setGuideline(canvas.id, name, markdown, actor, undefined, title)
        if (doc === undefined) return ctx.noCanvas(canvas.id)
        if (ctx.surface === 'resident')
          return textReply(
            doc
              ? `saved design guide "${actions.guidelineTitle(doc)}" (${doc.name}, ${doc.markdown.length} chars) — every actor on this canvas now inherits it`
              : `deleted design guide ${name.trim().toLowerCase()}`,
          )
        actions.markGuidelinesSeen(canvas.id, actor.name)
        const reply = prettyJson(
          doc
            ? { ok: true, name: doc.name, title: actions.guidelineTitle(doc), bytes: doc.markdown.length }
            : { ok: true, deleted: true },
        )
        ctx.notes.feedback(reply, canvas.id, actor)
        return reply
      } catch (e) {
        return failure(e instanceof Error ? e.message : 'invalid guideline doc')
      }
    },
  }),
  defineTool({
    name: 'get_reference',
    title: 'Read a pinned style reference',
    description:
      'Read a pinned style reference in full: the HTML of a design a human marked as an exemplar ("more designs like this"). References are listed by get_canvas. Match its palette, typography and spacing when designing on this canvas — it is the ground truth for the canvas\'s style.',
    residentNote: "You get it as a rendered screenshot plus its HTML; your request lists the canvas's references.",
    access: 'view',
    annotations: READ,
    input: {
      canvas_id: z.string(),
      reference_id: z.string().describe('Reference id from get_canvas'),
      agent_name: agentName.optional(),
    },
    async handler(ctx, { canvas_id, reference_id, agent_name }) {
      const canvas = ctx.canvas(canvas_id)
      if (isFailure(canvas)) return canvas
      const refs = store.getReferences(canvas.id)
      const ref = refs.find((r) => r.id === reference_id)
      const resident = ctx.surface === 'resident'
      if (!ref) {
        const ids = refs.map((r) => (resident ? `${r.id} ("${r.title}")` : `${r.id} (“${r.title}”)`))
        return failure(
          ids.length
            ? `no reference with id ${reference_id} — this canvas has: ${ids.join(', ')}`
            : `no style references pinned on this canvas${resident ? '' : ' yet'}`,
        )
      }
      const html = withoutSetBy(ref.html)
      if (!resident) {
        const reply = prettyJson({
          id: ref.id,
          title: ref.title,
          width: ref.width,
          height: ref.height,
          pinnedBy: ref.pinnedBy,
          html,
        })
        ctx.notes.feedbackNotice(reply, canvas.id, agent_name ? ctx.actor(agent_name) : undefined)
        return reply
      }
      /* the resident sees it rendered, then reads the head of its HTML */
      const snapshot: Frame = {
        id: `reference-${ref.id}`,
        canvasId: canvas.id,
        name: ref.title,
        x: 0,
        y: 0,
        width: ref.width,
        height: ref.height,
        html: ref.html,
        createdAt: ref.pinnedAt,
        updatedAt: ref.pinnedAt,
        updatedBy: ref.pinnedBy,
      }
      const blocks = await frameImageBlocks(snapshot)
      const truncated = html.length > MAX_HTML_READ_CHARS
      blocks.push({
        type: 'text',
        text:
          `"${ref.title}" (${Math.round(ref.width)}x${Math.round(ref.height)}, pinned by ${ref.pinnedBy}) — match its palette, typography and spacing.\n\n` +
          `HTML${truncated ? ` (first ${MAX_HTML_READ_CHARS} of ${html.length} characters — lift the design tokens from the <style> head and the screenshot)` : ''}:\n${html.slice(0, MAX_HTML_READ_CHARS)}`,
      })
      return { content: blocks }
    },
  }),
  defineTool({
    name: 'save_decision',
    title: 'Save a design decision',
    description: `Record a design decision your human made while talking to YOU — style feedback you carried out ("rounder corners", "less purple, more white and blue", "stop using italic serif"). Diazo's UI feedback is captured automatically, but you are the only one who hears your own conversation, so report it with this tool AFTER you have addressed it. It lands in the canvas's Memory; recurring preferences become suggested style rules. Save one decision and its rationale per call, at most ${MAX_DECISION_CHARS} characters. Split longer feedback or briefs into separate calls by topic (palette, typography, layout), preserving the reason for each choice. Record design taste only — not one-off content edits like typo fixes or copy changes.`,
    residentNote:
      'It is also how you post your design brief (mood, the one exemplar followed, palette roles, type), one topic per call, so humans and later agents see what was committed to.',
    access: 'edit',
    annotations: { ...WRITE, idempotentHint: true },
    input: {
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
    handler(ctx, { canvas_id, decision, agent_name }) {
      const canvas = ctx.canvas(canvas_id)
      if (isFailure(canvas)) return canvas
      const actor = ctx.actor(agent_name)
      const resident = ctx.surface === 'resident'
      try {
        const saved = actions.recordChatDecision(canvas.id, decision, actor)
        if (saved === undefined) return failure(resident ? 'canvas not found' : `no canvas with id ${canvas.id}`)
        if (resident)
          return textReply(
            saved ? 'saved to the canvas Memory' : 'already in Memory — this exact decision was recorded before',
          )
        const reply = prettyJson(
          saved
            ? { ok: true, note: 'Saved to the canvas Memory. Recurring preferences become suggested style rules.' }
            : { ok: true, note: 'Already in Memory — this exact decision was recorded before.' },
        )
        ctx.notes.feedback(reply, canvas.id, actor)
        return reply
      } catch (e) {
        return failure(e instanceof Error ? e.message : 'invalid decision')
      }
    },
  }),
]
