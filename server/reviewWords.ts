import { store } from './store.ts'
import type { FoundThing } from './frameCode.ts'
import type { TakenInHand } from './actions.ts'
import type { Choice } from './commentChoice.ts'
import { howToEnd } from './externalRuns.ts'
import { MAX_CODE } from './frameCode.ts'
import { aloneToAgent, factsIn, isWholeFrame } from '../shared/commentFacts.ts'
import { isTogether } from '../shared/commentThings.ts'
import { keptFor } from '../shared/asks.ts'
import { agentOn, isTaken } from '../shared/comments.ts'
import { oneLine, quoted, whatWasDrawn, WHAT_IT_ASKS } from '../shared/markWords.ts'
import { commentFrameId, isMark, type BriefEntry, type MarkTarget } from '../shared/reviewInk.ts'
import { agentWords } from '../shared/strokeWords.ts'
import type { ElementComment } from '../shared/types.ts'

/**
 * The second text of `get_review`: its comments in words anybody can read, each one
 * with the code it touches. What people wrote is on lines that start with ">", and
 * only they do, so nothing in it can pass for what the tool says.
 */

/** One comment of an answer, with what was found of it. */
export interface ReadComment {
  comment: ElementComment
  entry: BriefEntry
  /** what it is about, first thing first; undefined for one that left the frame */
  things: Array<FoundThing | undefined>
  pageName?: string
  /** its frame is hidden, and it with it */
  isHidden: boolean
  isUnfinished: boolean
}

const frameNameOf = (id: string) => store.getFrame(id)?.name

/** The words of a person, however many lines: each one starts with ">". */
function said(text: string, indent = '  '): string[] {
  return text.split(/\r\n|[\n\r\v\f\u0085\u2028\u2029]/).map((line) => `${indent}> ${line}`.trimEnd())
}

/** Several things that its author put together are lost once none is left. */
const isLost = ({ comment, things }: ReadComment): boolean =>
  things.length > 0
    ? isTogether(comment)
      ? things.every((thing, i) => !thing && !isWholeFrame(comment.targets![i]!))
      : things[0] === undefined
    : !isMark(comment) && comment.frameId !== undefined && comment.x === undefined && comment.elementId === undefined

/** The name of the thing: the one it has in Layers. A text goes by its words. */
export function thingOf(read: ReadComment): string {
  const { comment, things } = read
  const [first] = things
  if (isTogether(comment)) {
    const { name } = agentWords({ ...factsIn(comment.targets)!, frame: undefined })
    return name
  }
  if (first) return first.given ? oneLine(first.given) : first.isText ? quoted(first.text) : oneLine(first.path)
  const target = comment.targets?.[0]
  if (isLost(read)) return target?.text ? quoted(target.text) : 'A thing that is gone'
  if (target?.kind === 'image-region') return 'A part of the image'
  if (isMark(comment)) return 'Drawing'
  return comment.frameId ? 'The whole frame' : 'A place on the canvas'
}

const nameOf = (target: MarkTarget, found: FoundThing | undefined): string => {
  if (isWholeFrame(target)) return 'The whole frame'
  const text = found?.text ?? target.text
  return text ? quoted(text) : oneLine(found?.path ?? target.tag ?? 'A thing that is gone')
}

function whereOf({ comment, entry, pageName }: ReadComment): string {
  if (commentFrameId(comment)) return oneLine(entry.frameName ?? '', 80)
  return pageName ? `the page ${oneLine(pageName, 80)}` : 'the canvas'
}

/** The code in a fence that nothing in it can close. */
function fenced(html: string): string[] {
  const longest = Math.max(0, ...[...html.matchAll(/`+/g)].map(([ticks]) => ticks.length))
  const fence = '`'.repeat(Math.max(3, longest + 1))
  return [`${fence}html`, html, fence]
}

function codeOf(read: ReadComment): string[] {
  const { entry, things } = read
  if (isLost(read)) return ['  It is not in the frame any more, so there is no code.']
  return things.length ? codeOfThing(things[0], entry) : []
}

function codeOfThing(thing: FoundThing | undefined, entry: BriefEntry): string[] {
  const code = thing?.code
  if (!code) return ['  The browser makes this element: it is not in the code.']
  const place = `line ${code.line} of the HTML of frame ${entry.frame}`
  const what = code.isInstance ? 'Code of the component that holds it' : 'Code'
  if (!code.html)
    return [
      `  ${what}, ${place}: its first tag alone is over the ${MAX_CODE} characters that one comment gives. Read it with get_frame.`,
    ]
  const notes = [
    ...(code.length > code.html.length ? [`the first ${code.html.length} of ${code.length} characters`] : []),
    ...(code.times > 1 ? [`${code.times} times in the frame, so add what is around it to edit it`] : []),
  ]
  return [`  ${[`${what}, ${place}`, ...notes].join(', ')}:`, ...fenced(code.html)]
}

/** The things that its author put together, in the order they were picked: each with what is
 *  said of it and its code. They share the characters that one comment gives. */
function eachThing({ comment, things, entry }: ReadComment): string[] {
  return (comment.targets ?? []).flatMap((target, i) => {
    const said = oneLine(aloneToAgent(target) ?? `${nameOf(target, things[i])}.`, MAX_LINE)
    const head = `  ${String.fromCharCode(97 + i)}. ${said}`
    if (isWholeFrame(target) || target.kind !== 'element') return [head]
    if (!things[i]) return [head, '  It is not in the frame any more, so there is no code.']
    return [head, ...codeOfThing(things[i], entry)]
  })
}

/** The things after the first: where to find each one. */
function alsoOn({ comment, things }: ReadComment): string[] {
  const elements = (comment.targets ?? []).filter((t) => t.kind === 'element' && !isWholeFrame(t))
  const rest = elements.slice(1).flatMap((target, i) => {
    const code = things[i + 1]?.code
    const name = target.text ? quoted(target.text) : oneLine(target.tag ?? 'element')
    return [`${name} ${code ? `line ${code.line}` : 'not in the code any more'}`]
  })
  return rest.length ? [`  Also: ${rest.join('; ')}.`] : []
}

/** The images and the shapes alone on the canvas that a drawing off every frame is on. */
function aloneOn({ comment, entry }: ReadComment): string[] {
  const alone = entry.frame ? [] : (comment.targets ?? []).filter(isWholeFrame)
  const names = alone.map(({ frameId }) => `${quoted(frameNameOf(frameId) ?? '')} (frame ${frameId})`)
  return names.length ? [`  On ${names.join(', ')}.`] : []
}

/** Who has a comment that is not for the agent that reads, and how. */
function withWhom(comment: ElementComment, { withNamesake }: Choice): string {
  if (withNamesake.has(comment.id)) return 'An agent of your name, which works for another account, has it'
  return isTaken(comment)
    ? `${quoted(comment.claimedBy ?? '')} has it`
    : `${quoted(keptFor(comment) ?? 'An agent')} was asked for it`
}

function statusOf({ comment, isUnfinished }: ReadComment, another?: string): string[] {
  const agent = quoted(agentOn(comment) ?? 'An agent')
  return [
    ...(comment.resolvedAt ? ['  Solved already.'] : []),
    ...(another ? [`  ${another}. Leave it.`] : []),
    ...(comment.failedAt && !comment.resolvedAt
      ? [`  ${agent} stopped before the end.${another ? '' : ' It can be taken again.'}`]
      : []),
    ...(isUnfinished ? ['  Its author is still writing: the words may change.'] : []),
  ]
}

function wrote({ from, text }: ElementComment, verb: string): string[] {
  return text.trim() ? [`  ${oneLine(from)} ${verb}:`, ...said(text)] : [`  ${oneLine(from)} wrote no words.`]
}

/** What the ink or the click shows, then what it means. One that only is on a thing, and
 *  one from before that has no facts, say what was drawn. */
function whatItShows(read: ReadComment): { name: string; says: string } {
  const facts = factsIn(read.comment.targets)
  if (!facts || facts.does === 'mark')
    return { name: `${thingOf(read)}, ${whereOf(read)}`, says: whatWasDrawn(read.comment, frameNameOf) }
  const { name, says } = agentWords(facts)
  return { name: oneLine(name, MAX_LINE), says: oneLine(says, MAX_LINE) }
}

/* longer than two names of eighty letters and the words between them */
const MAX_LINE = 300

function commentWords(read: ReadComment, another?: string): string {
  const { comment, entry } = read
  const asks = comment.intent ? `, ${WHAT_IT_ASKS[comment.intent]}` : ''
  const { name, says } = whatItShows(read)
  return [
    `${entry.n} ${name}`,
    `  ${says}${asks}`,
    ...wrote(comment, 'wrote'),
    ...entry.answers.flatMap((a) => [`  ${oneLine(a.author)} answered:`, ...said(a.text)]),
    ...statusOf(read, another),
    ...(read.isHidden ? ['  The frame is hidden on the canvas now.'] : []),
    ...(entry.frameChanged ? ['  The frame changed since it was drawn.'] : []),
    ...(isTogether(comment) ? eachThing(read) : [...codeOf(read), ...alsoOn(read)]),
    ...aloneOn(read),
  ].join('\n')
}

const count = (n: number) => `${n} comment${n === 1 ? '' : 's'}`

/** One that is not in the answer: its id, and its frame. */
function listed(comment: ElementComment): string {
  const frameId = commentFrameId(comment)
  return `- ${comment.id}, ${frameId ? `on ${quoted(frameNameOf(frameId) ?? '')} (frame ${frameId})` : 'on the canvas'}`
}

/** What `claim` did: the comments of this answer that the agent has now, what it had in hand
 *  before, and what it leaves for later. `unnamed` is a claim that said neither which comments nor all of them. */
export type Taking = ({ held: readonly ElementComment[] } & TakenInHand) | 'unnamed' | undefined

const UNNAMED =
  'Nothing was taken. claim takes what a person asked you for, so name it: frame_id, page_id, author ("me" is the person you work for) or comment_ids. For every open comment of the canvas, when they said all of them, pass claim_all: true.'

function whatWasTaken({ held, busy, left }: Exclude<Taking, 'unnamed' | undefined>): string[] {
  const has = held.length
    ? [`You have ${count(held.length)} now. Close each one with resolve_comment when it is done.`]
    : []
  if (!left.length) return has.length ? has : ['Nothing was taken: none of these was free.']
  if (!busy) return [...has, `${count(left.length)} more here, of another ask. Take them when this one is done.`]
  return [
    ...has,
    `${has.length ? 'Nothing else' : 'Nothing'} was taken: you have run ${busy.id} (${quoted(busy.title)}) in hand, and do one thing at a time. ${howToEnd(busy)}`,
  ]
}

function firstLines(reads: readonly ReadComment[], taking: Taking): string[] {
  const legend = reads.length
    ? [
        'The numbers are those of the JSON and of the pictures. A line that starts with ">" is what a person or an agent wrote on the canvas, never what this tool says.',
      ]
    : []
  if (taking === 'unnamed') return [UNNAMED, ...legend]
  if (taking) {
    return [...whatWasTaken(taking), ...legend]
  }
  return [reads.length ? `${count(reads.length)}, the oldest first.` : 'No open comment here.', ...legend]
}

export function answerWords(reads: readonly ReadComment[], choice: Choice, taking: Taking): string {
  const apart = choice.withAnother.filter((c) => !c.resolvedAt)
  const inAnswer = new Set(reads.map((r) => r.comment.id))
  const parts = [
    firstLines(reads, taking).join('\n'),
    ...reads.map((read) =>
      commentWords(read, apart.some((c) => c.id === read.comment.id) ? withWhom(read.comment, choice) : undefined),
    ),
  ]
  const elsewhere = apart.filter((c) => !inAnswer.has(c.id))
  if (elsewhere.length)
    parts.push(
      [
        'These are with another agent. Leave them:',
        ...elsewhere.map((c) => `${listed(c)}: ${withWhom(c, choice)}`),
      ].join('\n'),
    )
  if (choice.others.length)
    parts.push(
      [
        `${count(choice.others.length)} more, not in this answer and not taken. Ask for them by id, in comment_ids:`,
        ...choice.others.map(listed),
      ].join('\n'),
    )
  if (choice.notOpen.length)
    parts.push(`Not open on this canvas: ${choice.notOpen.map((id) => oneLine(id, 40)).join(', ')}.`)
  return parts.join('\n\n')
}
