import { expect, it } from 'vitest'
import { shareFit } from '../src/lib/headFaces'

/* the width of the head and the word of the language, and nothing else, say how
   Share goes: "Share" is 35px, "Compartilhar" 78px */
it.each([
  [320, 35, 'loose'],
  [269, 35, 'tight'],
  [320, 78, 'tight'],
  [330, 78, 'loose'],
  [268, 78, 'glyph'],
] as const)('in a head of %ipx, a word of %ipx goes %s', (head, word, fit) => {
  expect(shareFit(head, word)).toBe(fit)
})
