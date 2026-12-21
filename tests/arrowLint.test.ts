import { ESLint } from 'eslint'
import { describe, expect, it } from 'vitest'

/**
 * The no-arrow rule in eslint.config.js (Abyss rule 4): an arrow icon import,
 * an arrow character in JSX and one in an i18n catalogue are each reported;
 * chevrons, key symbols, plain prose and the arrow-free siblings of a banned
 * glyph (Share2, Maximize) pass. Nothing in src is exempt, so a probe anywhere
 * under src stands for every file.
 */

const eslint = new ESLint()

async function arrowErrors(code: string, filePath: string): Promise<number> {
  const [result] = await eslint.lintText(code, { filePath })
  return (
    result?.messages.filter(
      (m) =>
        (m.ruleId === 'no-restricted-imports' || m.ruleId === 'no-restricted-syntax') &&
        m.message.includes('No arrows'),
    ).length ?? 0
  )
}

const tsx = (body: string) => `export const Probe = ({ on }: { on: boolean }) => (\n  <div>\n    ${body}\n  </div>\n)\n`

describe('no-arrow lint rule', () => {
  it.each([
    ['an arrow icon from lucide', "import { ArrowRight } from 'lucide-react'\nexport const I = ArrowRight\n"],
    ['an aliased arrow icon', "import { MoveUpRight as Go } from 'lucide-react'\nexport const I = Go\n"],
    ['an external-link icon', "import { ExternalLinkIcon } from 'lucide-react'\nexport const I = ExternalLinkIcon\n"],
    ['an arrow icon by deep path', "import Up from 'lucide-react/dist/esm/icons/arrow-up'\nexport const I = Up\n"],
    ['a download tray', "import { Download } from 'lucide-react'\nexport const I = Download\n"],
    ['a refresh circle', "import { RefreshCwIcon as Sync } from 'lucide-react'\nexport const I = Sync\n"],
    ['a share box by deep path', "import Share from 'lucide-react/dist/esm/icons/share.mjs'\nexport const I = Share\n"],
  ])('reports %s', async (_name, code) => {
    expect(await arrowErrors(code, 'src/components/ArrowProbe.tsx')).toBe(1)
  })

  it.each([
    ['in JSX text', 'Next →'],
    ['in a JSX attribute', '<span title="Back ←" />'],
    ['in a JSX expression', "{'Open ↗'}"],
    ['in a JSX template literal', '{`Step ${on ? 1 : 2} ⇒ done`}'],
    ['as an ASCII arrow', "{'Settings -> General'}"],
  ])('reports an arrow character %s', async (_name, body) => {
    expect(await arrowErrors(tsx(body), 'src/components/ArrowProbe.tsx')).toBe(1)
  })

  it('reports an arrow character in a catalogue string, English or not', async () => {
    const catalogue = "export default { next: 'Next →', back: `Voltar ←`, plain: 'Settings, then General' }\n"
    expect(await arrowErrors(catalogue, 'src/lib/i18n/en/probe.ts')).toBe(2)
    expect(await arrowErrors(catalogue, 'src/lib/i18n/pt-BR/probe.ts')).toBe(2)
  })

  it('reports in a primitive and in editor chrome alike', async () => {
    expect(await arrowErrors(tsx('Next →'), 'src/components/ui/ArrowProbe.tsx')).toBe(1)
    expect(await arrowErrors(tsx('Next →'), 'src/pages/CanvasPage.tsx')).toBe(1)
  })

  it('passes chevrons, key symbols and plain words', async () => {
    const icons =
      "import { ChevronDown, ChevronRight } from 'lucide-react'\nexport const I = [ChevronDown, ChevronRight]\n"
    expect(await arrowErrors(icons, 'src/components/ArrowProbe.tsx')).toBe(0)
    /* siblings of a banned glyph that draw no arrowhead */
    const kin =
      "import { Share2, Maximize, Folder, Save, MessageCircle } from 'lucide-react'\nimport Nodes from 'lucide-react/dist/esm/icons/share-2.mjs'\nexport const I = [Share2, Maximize, Folder, Save, MessageCircle, Nodes]\n"
    expect(await arrowErrors(kin, 'src/components/ArrowProbe.tsx')).toBe(0)
    expect(
      await arrowErrors(tsx('⌘K · ⇧⌘E · ↵ · ↑ ↓ to move, then Settings / General'), 'src/components/ArrowProbe.tsx'),
    ).toBe(0)
  })
})
