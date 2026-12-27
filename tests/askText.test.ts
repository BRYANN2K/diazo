import { describe, expect, it } from 'vitest'
import { lastWords, proseBlocks } from '../src/lib/askText'

/* The little Markdown the agent writes, read into blocks. */

const paragraph = (text: string, options?: { streaming?: boolean }) => {
  const [block, ...rest] = proseBlocks(text, options)
  expect(rest).toEqual([])
  if (block?.kind !== 'paragraph') throw new Error(`not a paragraph: ${JSON.stringify(block)}`)
  return block.spans
}

describe('the words of a line', () => {
  it('tells bold, code, links and quoted phrases from the rest', () => {
    expect(paragraph('Set **Pay yearly** in `Pricing`, see [the brief](https://x.dev/a) or “Buy now”.')).toEqual([
      { kind: 'text', text: 'Set ' },
      { kind: 'strong', text: 'Pay yearly' },
      { kind: 'text', text: ' in ' },
      { kind: 'code', text: 'Pricing' },
      { kind: 'text', text: ', see ' },
      { kind: 'link', text: 'the brief', href: 'https://x.dev/a' },
      { kind: 'text', text: ' or ' },
      { kind: 'quote', text: '“Buy now”' },
      { kind: 'text', text: '.' },
    ])
  })

  it('links a bare address without the full stop after it', () => {
    expect(paragraph('It is on https://x.dev/a?b=1.')).toEqual([
      { kind: 'text', text: 'It is on ' },
      { kind: 'link', text: 'https://x.dev/a?b=1', href: 'https://x.dev/a?b=1' },
      { kind: 'text', text: '.' },
    ])
  })

  it('links nothing but web addresses', () => {
    const text = '[run](javascript:alert(1)) and <b>tags</b> stay the words they are'
    expect(paragraph(text)).toEqual([{ kind: 'text', text }])
  })

  it('keeps a mark that marks nothing', () => {
    const text = '2 * 3 ** 4 is a sum, "this'
    expect(paragraph(text)).toEqual([{ kind: 'text', text }])
  })
})

describe('the blocks', () => {
  it('are paragraphs, headings and lists', () => {
    const text = [
      '## What changed',
      'One line',
      'and the next',
      '',
      '- first',
      '- second',
      '',
      '3. third',
      '4) fourth',
    ].join('\n')
    expect(
      proseBlocks(text).map((block) =>
        block.kind === 'list' ? [block.ordered, block.start, block.items.length] : block.kind,
      ),
    ).toEqual(['heading', 'paragraph', [false, 1, 2], [true, 3, 2]])
    expect(proseBlocks(text)[1]).toEqual({
      kind: 'paragraph',
      spans: [{ kind: 'text', text: 'One line\nand the next' }],
    })
  })

  it('keep a list whole across the blank lines a model puts in it', () => {
    expect(proseBlocks('1. one\n\n2. two\n\n3. three')).toMatchObject([{ kind: 'list', items: { length: 3 } }])
  })

  it('are none for an empty text', () => {
    expect(proseBlocks('  \n ')).toEqual([])
  })
})

describe('a text cut while it streams', () => {
  it('reads as bold or as code already', () => {
    expect(paragraph('Set **Pay ye', { streaming: true })).toEqual([
      { kind: 'text', text: 'Set ' },
      { kind: 'strong', text: 'Pay ye' },
    ])
    expect(paragraph('In `Pri', { streaming: true }).at(-1)).toEqual({ kind: 'code', text: 'Pri' })
  })

  it('hides the mark that has only been opened', () => {
    expect(paragraph('Set **', { streaming: true })).toEqual([{ kind: 'text', text: 'Set' }])
    expect(paragraph('In `', { streaming: true })).toEqual([{ kind: 'text', text: 'In' }])
  })
})

describe('tables and blocks of code, where there is a box for them', () => {
  const TABLE = '| Plan | Price |\n| :-- | --: |\n| Monthly | **12** |\n| A \\| B | 9 |'
  const CODE = '```tsx\nconst a = `**b`\n\n| x |\n```'
  const words = (cells: { text: string }[][]) => cells.map((spans) => spans.map(({ text }) => text).join(''))
  const kinds = (text: string, streaming = false) =>
    proseBlocks(text, { boxes: true, streaming }).map((block) => block.kind)

  it('reads a table with its head, its rows and the side its figures are on', () => {
    const [table, after] = proseBlocks(`${TABLE}\n\nThat is all.`, { boxes: true })
    if (table?.kind !== 'table') throw new Error('not a table')
    expect(words(table.head)).toEqual(['Plan', 'Price'])
    expect(table.rows.map(words)).toEqual([
      ['Monthly', '12'],
      ['A | B', '9'],
    ])
    expect(table.rows[0]![1]).toEqual([{ kind: 'strong', text: '12' }])
    expect(table.aligns).toEqual(['left', 'right'])
    expect(after?.kind).toBe('paragraph')
  })

  it('gives each row as many cells as the head, whatever it has', () => {
    const [table] = proseBlocks('A | B\n--|--\n1\n1 | 2 | 3', { boxes: true })
    if (table?.kind !== 'table') throw new Error('not a table')
    expect(table.rows.map(words)).toEqual([
      ['1', ''],
      ['1', '2'],
    ])
  })

  it('reads a block of code as it is, without its fences', () => {
    expect(proseBlocks(`Here:\n${CODE}\nDone.`, { boxes: true })).toEqual([
      { kind: 'paragraph', spans: [{ kind: 'text', text: 'Here:' }] },
      { kind: 'code', text: 'const a = `**b`\n\n| x |' },
      { kind: 'paragraph', spans: [{ kind: 'text', text: 'Done.' }] },
    ])
    /* in a list, and never closed */
    expect(proseBlocks('- One:\n  ~~~\n  a\n    b', { boxes: true })[1]).toEqual({ kind: 'code', text: 'a\n  b' })
  })

  it('takes a bar in a sentence, or a line under words, for neither', () => {
    expect(kinds('Choose A | B\nand go on')).toEqual(['paragraph'])
    expect(kinds('| not a table\nat all')).toEqual(['paragraph'])
    expect(kinds('Title\n---')).toEqual(['paragraph'])
  })

  it('keeps one shape from its first character to its last while it is written', () => {
    for (const [text, kind] of [
      [TABLE, 'table'],
      [CODE, 'code'],
    ] as const) {
      const seen = new Set<string>()
      for (let end = 1; end <= text.length; end++) seen.add(kinds(`So:\n\n${text.slice(0, end)}`, true).join())
      /* the first marks of a fence show nothing yet */
      seen.delete('paragraph')
      expect([...seen]).toEqual([`paragraph,${kind}`])
    }
    /* and closes no mark in the code that is being written */
    expect(proseBlocks('```\na = `b', { boxes: true, streaming: true })).toEqual([{ kind: 'code', text: 'a = `b' }])
    expect(kinds(CODE.slice(0, -1), true)).toEqual(['code'])
  })

  it('leaves both as the words they are anywhere else', () => {
    expect(
      paragraph(TABLE)
        .map(({ text }) => text)
        .join(''),
    ).toContain('| Plan | Price |')
    expect(proseBlocks('```\na\n```').map((block) => block.kind)).toEqual(['paragraph'])
  })

  it('starts the last words of a text before the table or the code they fall in', () => {
    expect(lastWords('short', 10)).toBe('short')
    expect(lastWords('one two three', 5)).toBe('…three')
    expect(lastWords(`Before.\n\n${TABLE}`, 5)).toBe(TABLE)
    expect(lastWords(`Before.\n\n${CODE}`, 6)).toBe(CODE)
    expect(lastWords(`${CODE}\nAnd after it`, 5)).toBe('…er it')
  })
})
