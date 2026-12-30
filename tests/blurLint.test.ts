import { readFileSync } from 'node:fs'
import { ESLint } from 'eslint'
import { describe, expect, it } from 'vitest'

/**
 * No blur behind anything (docs/design/interface.md, rule 1): eslint.config.js
 * refuses a `backdrop-` class in every file of src that can hold one, as it
 * refuses an arrow, and the stylesheet, which no lint reads, has none either.
 */

const eslint = new ESLint()

async function blurErrors(code: string, filePath: string): Promise<number> {
  const [result] = await eslint.lintText(code, { filePath })
  return result?.messages.filter((m) => m.message.includes('No backdrop- class')).length ?? 0
}

const tsx = (attribute: string) => `export const Probe = ({ on }: { on: boolean }) => <div ${attribute}>{on}</div>\n`

// The first case also starts ESLint, which takes seconds on a busy machine.
describe('no-blur lint rule', { timeout: 30_000 }, () => {
  it.each([
    ['a class', 'className="bg-surface backdrop-blur-sm"'],
    ['a class behind a variant', 'className="md:backdrop-saturate-150"'],
    ['an important class', 'className="!backdrop-blur"'],
    ['an arbitrary value', 'className="backdrop-blur-[3px]"'],
    ['an arbitrary property', 'className="[backdrop-filter:blur(4px)]"'],
    ['a prefixed arbitrary property', 'className="hover:[-webkit-backdrop-filter:blur(4px)]"'],
    ['a class in a template', "className={`p-2 ${on ? 'x' : 'y'} backdrop-blur-md`}"],
    ['an inline style', "style={{ backdropFilter: 'blur(4px)' }}"],
  ])('reports %s', async (_name, attribute) => {
    expect(await blurErrors(tsx(attribute), 'src/components/BlurProbe.tsx')).toBe(1)
  })

  it('reports in a primitive, in editor chrome, in a story and in plain TypeScript alike', async () => {
    const probe = tsx('className="backdrop-blur-sm"')
    for (const file of ['src/components/ui/BlurProbe.tsx', 'src/pages/CanvasPage.tsx', 'src/stories/Blur.stories.tsx'])
      expect(await blurErrors(probe, file), file).toBe(1)
    expect(await blurErrors("export const surface = 'bg-paper backdrop-blur-sm'\n", 'src/lib/blurProbe.ts')).toBe(1)
  })

  it('passes an opaque surface, a word that holds "backdrop", and the property a design may carry', async () => {
    expect(await blurErrors(tsx('className="glass shadow-pop" title="the backdrop"'), 'src/pages/Home.tsx')).toBe(0)
    expect(await blurErrors("export const props = ['backdrop-filter']\n", 'src/lib/blurProbe.ts')).toBe(0)
  })
})

it('the stylesheet blurs nothing behind an element', () => {
  expect(readFileSync('src/styles.css', 'utf8')).not.toMatch(/backdrop-filter|blur\(/)
})
