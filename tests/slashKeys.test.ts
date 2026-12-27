// @vitest-environment happy-dom
import { describe, expect, it } from 'vitest'
import { matchesChord } from '../src/lib/actions/chords'
import { ACTIONS } from '../src/lib/actions/registry'

/* `/` opens the line beside what is picked and ⌘/ the tab Agent, wherever a keyboard
   has its `/`: what a browser says of that key on each layout (`key`, `code`, ⇧). */

type Press = Pick<KeyboardEvent, 'key' | 'code' | 'shiftKey' | 'metaKey' | 'ctrlKey' | 'altKey'>
const press = (key: string, code: string, shiftKey: boolean, held: Partial<Press> = {}): Press => ({
  key,
  code,
  shiftKey,
  metaKey: false,
  ctrlKey: false,
  altKey: false,
  ...held,
})

const LAYOUTS = [
  { layout: 'US, UK, Dutch', code: 'Slash', shift: false },
  { layout: 'Portuguese of Brazil', code: 'IntlRo', shift: false },
  { layout: 'the number pad', code: 'NumpadDivide', shift: false },
  { layout: 'French', code: 'Period', shift: true },
  { layout: 'Czech', code: 'BracketLeft', shift: true },
  { layout: 'Russian of a PC', code: 'Backslash', shift: true },
  { layout: 'German, Spanish, Italian, Nordic, Portuguese', code: 'Digit7', shift: true },
  { layout: 'French of Canada', code: 'Digit3', shift: true },
]

/** The first action wins, as in the canvas page; for an editor on a computer all of these are on. */
const takenBy = (input: Press, mac: boolean) =>
  ACTIONS.find((action) => action.keys?.some((chord) => matchesChord(input, chord, mac)))?.id

describe.each(LAYOUTS)('/ on $layout ($code, shift $shift)', ({ code, shift }) => {
  it('is Ask beside what is picked', () => {
    for (const mac of [true, false]) expect(takenBy(press('/', code, shift), mac)).toBe('ask-beside')
  })

  it('is Ask the agent with ⌘, but where ⇧⌘ and a digit are a list', () => {
    for (const [mac, held] of [
      [true, { metaKey: true }],
      [false, { ctrlKey: true }],
    ] as const) {
      const taken = takenBy(press('/', code, shift, held), mac)
      if (code.startsWith('Digit')) expect(['ask-agent', 'ask-beside']).not.toContain(taken)
      else expect(taken).toBe('ask-agent')
    }
  })
})

it('keeps ⇧⌘7 for the numbered list, whatever the key writes', () => {
  for (const key of ['7', '&', '/'])
    expect(takenBy(press(key, 'Digit7', true, { metaKey: true }), true)).toBe('numbered-list')
})

it('leaves ? and ⌥/ alone', () => {
  expect(takenBy(press('?', 'Slash', true), true)).not.toBe('ask-beside')
  expect(takenBy(press('/', 'Slash', false, { altKey: true }), true)).not.toBe('ask-beside')
})
