import { readFileSync, readdirSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { WEBHOOK_EVENTS } from '../shared/webhooks'
import { en } from '../src/lib/i18n/en'

/* A comment is solved. On the screen, "resolve" is no word for it; the API, the webhooks and the
   tools of the agents keep the names they had, since programs of other people call them. */

const wordsIn = (value: unknown): string[] =>
  typeof value === 'string' ? [value] : Object.values(value as object).flatMap(wordsIn)

const filesIn = (folder: string): string[] =>
  readdirSync(folder, { recursive: true, encoding: 'utf8' })
    .filter((name) => /\.tsx?$/.test(name) && !name.includes('node_modules'))
    .map((name) => readFileSync(`${folder}/${name}`, 'utf8'))

describe('a comment is solved', () => {
  it('in every English word of the screen', () => {
    const said = wordsIn(en).map((words) => words.replaceAll('resolve_comment', '').replaceAll('{resolved}', ''))
    expect(said.filter((words) => /resolv/i.test(words))).toEqual([])
    expect([en.stage.solve, en.stage.filterSolved, en.webhooks.eventCommentResolved]).toEqual([
      'Solve',
      'Solved',
      'A comment is solved',
    ])
  })

  it('and no public name moved', () => {
    const code = ['server', 'shared', 'cli'].flatMap(filesIn).join('\n')
    const count = (name: RegExp) => code.match(name)?.length ?? 0
    expect(WEBHOOK_EVENTS).toContain('comment.resolved')
    expect(count(/'\/api\/comments\/:id\/resolve'/g)).toBe(1)
    expect(count(/['"]resolve_comment['"]/g)).toBeGreaterThan(0)
    expect(count(/include_resolved/g)).toBeGreaterThan(0)
  })
})
