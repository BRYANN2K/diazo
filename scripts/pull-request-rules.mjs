#!/usr/bin/env node
// scripts/pull-request-rules.mjs
//
// Holds the rules of CONTRIBUTING.md for the name of a branch and the
// description of a pull request. Zero dependencies; Node 18+.
//
//   pre-push  .husky/pre-push. Reads on stdin the lines git gives the hook, one
//             per ref: local ref, local oid, remote ref, remote oid.
//   check     .github/workflows/pull-request.yml. Reads PR_NUMBER, PR_BASE,
//             PR_HEAD, PR_DRAFT and PR_BODY.
//
// Exits 1 when a rule is broken. Names and descriptions are written by anyone,
// and GitHub runs a log line that starts with "::" as a command: the check
// prints neither of them.

import { readFileSync } from 'node:fs'

// ================================= RULES =================================

const TYPES = ['feat', 'fix', 'perf', 'refactor', 'docs', 'test', 'ci', 'chore']
const LONG_LIVED_BRANCHES = ['dev', 'staging', 'main']
const RELEASE_PREFIX = 'release-please--'
const PARTS = ['Why', 'What changes', 'Pictures', 'Try it', 'Risk']

// The rules came after this pull request: it and the ones before it pass.
const LAST_EXEMPT_PULL_REQUEST = 132

// "dia-" and a digit always opens an issue number, so "feat/dia-90" has no
// topic, rather than the topic "dia-90".
const BRANCH_RE = new RegExp(`^(?:${TYPES.join('|')})/(?:dia-[1-9]\\d*-)?(?!dia-\\d)[a-z0-9]+(?:-[a-z0-9]+){1,4}$`)

const EXPECTED_NAME = `  Expected: type/dia-N-short-topic, or type/short-topic when there is no issue.
            type is ${TYPES.join(', ')}.
            The topic is two to five lowercase words, joined by hyphens.
  Example:  feat/dia-90-agent-colours`

const isRelease = (name) => name.startsWith(RELEASE_PREFIX)
const isAcceptedName = (name) => LONG_LIVED_BRANCHES.includes(name) || isRelease(name) || BRANCH_RE.test(name)

// ============================== DESCRIPTION ==============================

const FENCE_START_RE = /^(?:\s|>|[-*+]\s|\d{1,9}[.)]\s)*(`{3,}(?=[^`]*$)|~{3,})/
const FENCE_END_RE = /^[\s>]*(`{3,}|~{3,})\s*$/
const PART_RE = /^ {0,3}##[ \t]+(\S.*)$/
const ISSUE_LINE_RE = /^\s*fixes dia-(?:\d+|n)(?:,\s*dia-\d+)*\.?\s*$/i

// The pieces of an image. An address can sit between < and >; the description can
// hold one level of brackets, the address one level of parentheses.
const NOT_ESCAPED = String.raw`(?<!(?:^|[^\\])\\)`
const DESCRIPTION = String.raw`((?:\\.|[^\\[\]]|\[[^[\]]*\])*)`
const NAME = String.raw`((?:\\.|[^\\[\]])*)`
const ADDRESS = String.raw`(?:<[^<>\n]*[^<>\s]>|(?!<)(?:\\.|[^\s()\\]|\([^\s()]*\))+)`
const TITLE = String.raw`(?:\s+(?:"[^"]*"|'[^']*'|\([^()]*\)))?`

// ![description](address "title")
const IMAGE_RE = new RegExp(String.raw`${NOT_ESCAPED}!\[${DESCRIPTION}\]\(\s*${ADDRESS}${TITLE}\s*\)`)
// ![description][name], ![name][] or ![name], when a line of its own says [name]: address "title"
const NAMED_IMAGE_RE = new RegExp(String.raw`${NOT_ESCAPED}!\[${DESCRIPTION}\](?:\[${NAME}\])?`, 'g')
const DEFINITION_RE = new RegExp(String.raw`^[\s>]*\[${NAME}\]:\s*${ADDRESS}${TITLE}[ \t]*(?:\n|$)`)
// <img src="address">, among other attributes, whose quoted values are skipped
const IMAGE_TAG_RE =
  /(?<!(?:^|[^\\])\\)<img\s(?:[^<>"']|"[^"]*"|'[^']*')*?(?<=\s)src\s*=\s*(?:"\s*[^\s"][^"]*"|'\s*[^\s'][^']*'|[^\s"'<>]+)(?:[^<>"']|"[^"]*"|'[^']*')*>/i

// These start a block without a blank line before them.
const HEADING_RE = /^[\s>]*#{1,6}\s/
const TABLE_ROW_RE = /^[\s>]*\|/
// So do these tags. From them, or from any tag alone on the first line of a block,
// GitHub reads HTML and not Markdown, to the next blank line.
const HTML_RE = /^ {0,3}<\/?(?:details|summary|p|div|center|table|thead|tbody|tr|td|th|ul|ol|li|h[1-6])\b/i
const TAG_ALONE_RE = /^ {0,3}<\/?[a-z][^<>]*>\s*$/i
// Four spaces after a blank line make a code block, but can also continue a list item.
const INDENT_RE = /^(?: {4}|\t)/
const LIST_ITEM_RE = /^[\s>]*(?:[-*+]|\d{1,9}[.)])\s/

/**
 * What a reader sees of each line: `text` without the comments, and `markup`,
 * the same without the code, where a heading or an image counts. `isHtml` when
 * the line starts in a comment: GitHub does not read Markdown after it.
 */
function visibleLines(markdown) {
  let fence = ''
  let inComment = false
  return markdown.split(/\r\n|\r|\n/).map((line) => {
    if (fence) {
      const end = FENCE_END_RE.exec(line)?.[1]
      if (!end?.startsWith(fence)) return { text: line, markup: '' }
      fence = ''
      return { text: '', markup: '' }
    }
    fence = (!inComment && FENCE_START_RE.exec(line)?.[1]) || ''
    if (fence) return { text: '', markup: '' }

    const isHtml = inComment || /^ {0,3}<!--/.test(line)
    let text = ''
    let markup = ''
    let rest = line
    while (rest) {
      if (inComment) {
        const end = rest.indexOf('-->')
        if (end === -1) break
        inComment = false
        rest = rest.slice(end + 3)
        continue
      }
      const [plain] = /^(?:[^`<]|<(?!!--))*/.exec(rest)
      const [code] = /^(`+)(?!`).*?(?<!`)\1(?!`)|^`*/.exec(rest.slice(plain.length))
      text += plain + code
      markup += plain
      rest = rest.slice(plain.length + code.length)
      if (rest.startsWith('<!--')) {
        inComment = true
        rest = rest.slice(4)
      }
    }
    return { text, markup, isHtml }
  })
}

/** The parts of a description, in the order it has them: each `##` heading and the lines under it. */
function readParts(markdown) {
  const parts = []
  for (const line of visibleLines(markdown)) {
    const name = PART_RE.exec(line.markup)?.[1].trim()
    if (name) parts.push({ name, lines: [] })
    else parts.at(-1)?.lines.push(line)
  }
  return parts
}

/** The folded block and the issue line come after the five parts: they are not what the last one says. */
function withoutEnding(lines) {
  const fold = lines.findIndex((line) => /^\s*<details\b/i.test(line.markup))
  return fold === -1 ? lines : lines.slice(0, fold)
}

const saysSomething = (lines) =>
  lines.some(({ text }) => !ISSUE_LINE_RE.test(text) && /[\p{L}\p{N}]/u.test(text.replace(/^\s*\d+[.)]\s*$/, '')))

/** "None:", then why, on the same line: one word at least. */
const saysWhyNone = ({ text, markup }) => /^\s*None:/.test(markup) && /None:.*[\p{L}\p{N}]/u.test(text)

/** The blocks of a text, without its code: what a blank line cuts in two is no longer one image. */
function readBlocks(lines) {
  const blocks = []
  const start = (markup, isHtml = false) => blocks.push({ markup, isHtml })
  start('')
  let hasList = false
  let inCode = false
  for (const { text, markup, isHtml } of lines) {
    const block = blocks.at(-1)
    const isFirst = block.markup === ''
    hasList = !HEADING_RE.test(markup) && (hasList || LIST_ITEM_RE.test(text))
    inCode = INDENT_RE.test(text) && !hasList && (isFirst || inCode)

    if (/^[\s>]*$/.test(text)) start('')
    else if (inCode) continue
    else if (block.isHtml) block.markup += `${markup}\n`
    else if (isHtml || TABLE_ROW_RE.test(markup)) {
      start(markup, isHtml)
      start('')
    } else if (HTML_RE.test(markup) || (isFirst && TAG_ALONE_RE.test(markup))) start(`${markup}\n`, true)
    else if (HEADING_RE.test(markup)) start(`${markup}\n`)
    else block.markup += `${markup}\n`
  }
  return blocks
}

const sameName = (name) => name.trim().replace(/\s+/g, ' ').toLowerCase()

/** The names that have an address, `[name]: address`, wherever the description defines them. */
function definedNames(lines) {
  const names = new Set()
  for (const { markup, isHtml } of readBlocks(lines)) {
    let rest = isHtml ? '' : markup
    for (let found; (found = DEFINITION_RE.exec(rest)); rest = rest.slice(found[0].length))
      names.add(sameName(found[1]))
  }
  return names
}

const hasImage = (lines, names) =>
  readBlocks(lines).some(({ markup, isHtml }) => {
    if (IMAGE_TAG_RE.test(markup)) return true
    if (isHtml) return false
    if (IMAGE_RE.test(markup)) return true
    return [...markup.matchAll(NAMED_IMAGE_RE)].some(([, text, name]) => names.has(sameName(name || text)))
  })

/** The longest run of names that already follows PARTS: a name outside it is the one to move. */
function inOrder(names) {
  let best = []
  const endingAt = names.map(() => [])
  names.forEach((name, i) => {
    for (let j = 0; j < i; j++) {
      const follows = PARTS.indexOf(names[j]) < PARTS.indexOf(name)
      if (follows && endingAt[j].length > endingAt[i].length) endingAt[i] = endingAt[j]
    }
    endingAt[i] = [...endingAt[i], name]
    if (endingAt[i].length > best.length) best = endingAt[i]
  })
  return best
}

function descriptionProblems(markdown) {
  const found = new Map()
  for (const { name, lines } of readParts(markdown)) {
    if (PARTS.includes(name) && !found.has(name)) found.set(name, lines)
  }
  const names = [...found.keys()]
  const ordered = inOrder(names)

  return PARTS.flatMap((name, i) => {
    const heading = `"## ${name}"`
    if (!found.has(name)) return [`${heading} is missing.`]
    const problems = []
    if (!ordered.includes(name)) {
      const place = i > 0 ? `after "## ${PARTS[i - 1]}"` : `before "## ${PARTS[1]}"`
      problems.push(`${heading} is out of order: it goes ${place}.`)
    }
    const lines = name === names.at(-1) ? withoutEnding(found.get(name)) : found.get(name)
    if (!saysSomething(lines)) problems.push(`${heading} is empty, or holds only the hint of the template.`)
    else if (
      name === 'Pictures' &&
      !lines.some(saysWhyNone) &&
      !hasImage(lines, definedNames(visibleLines(markdown)))
    ) {
      problems.push(`${heading} has no image, and no line that starts with "None:" and says why.`)
    }
    return problems
  })
}

// ================================= HOOK ==================================

const NEW_NAME = 'type/dia-N-short-topic'
const HEADS = 'refs/heads/'

const isAbsent = (oid) => /^0+$/.test(oid)
const shellQuote = (value) => (/^[\w./-]+$/.test(value) ? value : `'${value.replaceAll("'", `'\\''`)}'`)

/** How to get a right name, whatever was pushed: a branch, HEAD, or a commit that no branch names. */
function renameCommand(localRef) {
  if (localRef.startsWith(HEADS)) return `git branch -m ${shellQuote(localRef.slice(HEADS.length))} ${NEW_NAME}`
  if (localRef === 'HEAD') return `git branch -m ${NEW_NAME}`
  return `git branch ${NEW_NAME} ${shellQuote(localRef)}`
}

function refusal({ localRef, remoteRef }) {
  const lines = [
    `The branch name ${shellQuote(remoteRef.slice(HEADS.length))} breaks the rule.`,
    EXPECTED_NAME,
    `  Rename:   ${renameCommand(localRef)}`,
  ]
  if (localRef.startsWith(HEADS) && localRef !== remoteRef) {
    lines.push('            Then push it without ":" and another name: the name on the remote is the one that counts.')
  }
  return lines.join('\n')
}

function prePush() {
  const refused = readFileSync(0, 'utf8')
    .split('\n')
    .filter(Boolean)
    .map((line) => {
      // From the right: what was typed as the local ref can hold spaces.
      const [remoteOid, remoteRef, localOid, ...local] = line.split(' ').reverse()
      return { localRef: local.reverse().join(' '), localOid, remoteRef, remoteOid }
    })
    .filter(({ localOid, remoteOid }) => isAbsent(remoteOid) && !isAbsent(localOid))
    .filter(({ remoteRef }) => remoteRef.startsWith(HEADS) && !isAcceptedName(remoteRef.slice(HEADS.length)))
  if (refused.length === 0) return 0
  console.error(
    `${refused.map(refusal).join('\n\n')}\n\nNothing was pushed. The rule is in CONTRIBUTING.md, "Branches".`,
  )
  return 1
}

// ================================= CHECK =================================

function check() {
  const { PR_NUMBER = '', PR_BASE = '', PR_HEAD = '', PR_DRAFT = '', PR_BODY = '' } = process.env
  if (!/^\d+$/.test(PR_NUMBER) || !PR_BASE || !PR_HEAD || !/^(?:true|false)$/.test(PR_DRAFT)) {
    console.error('PR_NUMBER, PR_BASE, PR_HEAD and PR_DRAFT must describe the pull request.')
    return 2
  }
  if (Number(PR_NUMBER) <= LAST_EXEMPT_PULL_REQUEST) {
    console.log(`Not checked: the rules start after pull request #${LAST_EXEMPT_PULL_REQUEST}.`)
    return 0
  }

  const nameIsRight = isAcceptedName(PR_HEAD)
  if (nameIsRight) console.log('Branch name: right.')
  else {
    console.log(`Branch name: it breaks the rule.\n${EXPECTED_NAME}`)
    console.log('  GitHub can close a pull request when its branch is renamed: push a new branch and open a new one.')
  }

  let problems = []
  if (PR_BASE !== 'dev') console.log('Description: not checked, the pull request does not go into dev.')
  else if (isRelease(PR_HEAD)) console.log('Description: not checked on a release.')
  else if (PR_DRAFT === 'true')
    console.log('Description: not checked on a draft. It is once the pull request is ready.')
  else {
    problems = descriptionProblems(PR_BODY)
    console.log(problems.length === 0 ? 'Description: right.' : 'Description: these parts need work.')
    for (const problem of problems) console.log(`  ${problem}`)
    if (problems.length > 0) console.log(`  The order is: ${PARTS.join(', ')}.`)
  }

  if (nameIsRight && problems.length === 0) return 0
  console.log('The rules are in CONTRIBUTING.md, "Branches" and "Pull requests".')
  return 1
}

const command = { 'pre-push': prePush, check }[process.argv[2]]
if (!command) console.error('Usage: node scripts/pull-request-rules.mjs pre-push | check')
process.exitCode = command ? command() : 2
