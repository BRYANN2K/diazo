import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import {
  differBySlidersAlone,
  isSameValue,
  movedTo,
  placeOf,
  readSliders,
  shownValue,
  sliderStyles,
  textFor,
  typedText,
  withoutSliderMarks,
  withSlidersOf,
  writeSlider,
  type NumberSlider,
  type Slider,
} from '../shared/sliders'

const TIME =
  '<style data-doop-slider="Time" data-min="5" data-max="21" data-step="0.25" data-unit="time" data-left="16">:root{--time:18.75}</style>'
const number = (css: string, attrs = 'data-min="0" data-max="100" data-step="1"') =>
  `<style data-doop-slider="Water" ${attrs}>${css}</style>`
const water = (value = '20', attrs?: string) => number(`:root{--water:${value}}`, attrs)
const kind = (kind: string, value: string, options?: string) =>
  `<style data-doop-slider="It" data-kind="${kind}"${options === undefined ? '' : ` data-options="${options}"`}>:root{--it:${value}}</style>`
const word = (value: string) => kind('word', value)
const page = (head: string, body = '<p>Hello</p>') =>
  `<!doctype html><html><head>${head}</head><body>${body}</body></html>`

function only(html: string): Slider {
  const { sliders, skipped } = readSliders(html)
  expect(skipped).toEqual([])
  expect(sliders).toHaveLength(1)
  return sliders[0]!
}
function reason(html: string): string {
  const { sliders, skipped } = readSliders(html)
  expect(sliders).toEqual([])
  expect(skipped).toHaveLength(1)
  return skipped[0]!.reason
}
const variables = (html: string) => readSliders(html).sliders.map(({ variable }) => variable)
const written = (html: string, variable: string, text: string) => {
  const next = writeSlider(html, variable, text)
  expect(next).not.toBeNull()
  return next!
}

describe('what a slider says', () => {
  it('reads a number, its ends, its unit and the value the agent left', () => {
    expect(only(page(TIME))).toEqual({
      kind: 'number',
      name: 'Time',
      variable: '--time',
      text: '18.75',
      left: '16',
      by: null,
      setBy: null,
      min: 5,
      max: 21,
      step: 0.25,
      unit: 'time',
    })
    expect(only(water('20', 'data-kind="number" data-min="0" data-max="100" data-step="1"')).kind).toBe('number')
  })

  it('reads a colour, a choice, a switch and a word', () => {
    expect(only(kind('colour', '#1f5c43', '#1F5C43, #abc'))).toMatchObject({
      kind: 'colour',
      text: '#1f5c43',
      options: ['#1F5C43', '#abc'],
    })
    expect(only(kind('choice', 'late-summer', 'Late summer,Winter'))).toMatchObject({
      kind: 'choice',
      options: ['Late summer', 'Winter'],
    })
    expect(only(kind('switch', 'off'))).toMatchObject({ kind: 'switch', text: 'off' })
    expect(only(word('"Brightside"'))).toMatchObject({ kind: 'word', text: '"Brightside"' })
    expect(only(word('""')).text).toBe('""')
  })

  it('keeps a word that an agent wrote longer than a hand may', () => {
    const long = `"${'a'.repeat(200)}"`
    expect(only(word(long)).text).toBe(long)
  })

  it('shows a value as a person reads it', () => {
    const shown = (html: string) => shownValue(only(html))
    expect(shown(TIME)).toBe('18:45')
    expect(shown(water('20', 'data-min="0" data-max="100" data-step="1" data-unit="%"'))).toBe('20%')
    expect(shown(water('3', 'data-min="1" data-max="4" data-step="1" data-unit=" of 4"'))).toBe('3 of 4')
    expect(shown(kind('choice', 'late-summer', 'Late summer,Winter'))).toBe('Late summer')
    expect(shown(word('"Bright \\"side\\""'))).toBe('Bright "side"')
  })

  it('says whose value it is', () => {
    const stamped = (stamps: string) => only(TIME.replace(' data-left="16"', stamps))
    expect(stamped(' data-left="16" data-by="Diazo" data-set-by="u1"')).toMatchObject({
      left: '16',
      by: 'Diazo',
      setBy: 'u1',
    })
    expect(stamped('').left).toBe('18.75')
    expect(stamped(' data-set-by="u1"').left).toBeNull()
  })

  it('stands a number that is out of its ends at the end it has passed', () => {
    const at = (value: string) => {
      const slider = only(water(value)) as NumberSlider
      return [slider.text, placeOf(slider)]
    }
    expect(at('140')).toEqual(['140', 1])
    expect(at('-3')).toEqual(['-3', 0])
    expect(at('25')).toEqual(['25', 0.25])
  })
})

describe('where a slider is read', () => {
  it('reads it with no head, in the body and in an SVG, in the order written', () => {
    const second = water()
    expect(variables(`${TIME}<p>Hi</p>${second}`)).toEqual(['--time', '--water'])
    expect(variables(page('', `<svg>${second}</svg><table>${TIME}</table>`))).toEqual(['--water', '--time'])
    expect(variables(page(TIME + second))).toEqual(['--time', '--water'])
  })

  it('does not read one that is only text', () => {
    for (const html of [
      `<!-- ${TIME} -->`,
      `<script>const a = \`${TIME}\`</script>`,
      `<template>${TIME}</template>`,
      `<textarea>${TIME}</textarea>`,
      `<title>${TIME}</title>`,
      `<p title='${TIME}'>Hi</p>`,
    ])
      expect(readSliders(page('', html)), html).toEqual({ sliders: [], skipped: [] })
  })

  it('reads the HTML that a browser reads', () => {
    expect(
      only(
        `<STYLE DATA-UNIT=&quot;&#58;&amp; data-step='1' data-max=9 data-min=1 data-doop-slider=Water>\r\n:root\t{\r\n  --water : 3 ;\r\n}\r\n</STYLE >`,
      ),
    ).toMatchObject({ name: 'Water', text: '3', min: 1, max: 9, unit: '":&' })
  })

  it('leaves twelve sliders and says why there is no thirteenth', () => {
    const many = Array.from({ length: 13 }, (_, i) => water().replaceAll('--water', `--w${i}`)).join('\n')
    const { sliders, skipped } = readSliders(page(many))
    expect(sliders.map(({ variable }) => variable)).toEqual(Array.from({ length: 12 }, (_, i) => `--w${i}`))
    expect(skipped).toEqual([{ name: 'Water', reason: 'a frame has 12 sliders at most' }])
  })
})

describe('why a slider is skipped', () => {
  it.each([
    ['no name', water().replace('"Water"', '" "'), /no name/],
    ['an unknown kind', kind('angle', '3'), /no kind "angle"/],
    ['two variables', number(':root{--water:20;--b:1}'), /something else/],
    ['a second rule', number(':root{--water:20}p{color:red}'), /something else/],
    ['a comment', number('/* a */:root{--water:20}'), /something else/],
    ['another selector', number('html{--water:20}'), /something else/],
    ['nothing', number(''), /something else/],
    ['a strange variable', number(':root{--wa\\:ter:20}'), /something else|is not --/],
    ['a variable that is none', number(':root{water:20}'), /"water" is not --/],
    ['a number with its unit', water('20%'), /"20%" is not a plain number/],
    ['an end that is no number', water('20', 'data-min="0" data-max="full" data-step="1"'), /plain numbers/],
    ['no step', water('20', 'data-min="0" data-max="100"'), /plain numbers/],
    ['equal ends', water('20', 'data-min="5" data-max="5" data-step="1"'), /not under/],
    ['ends the wrong way round', water('20', 'data-min="9" data-max="5" data-step="1"'), /not under/],
    ['a step of zero', water('20', 'data-min="0" data-max="9" data-step="0"'), /not over 0/],
    ['a step longer than the line', water('20', 'data-min="0" data-max="9" data-step="10"'), /longer than/],
    ['no options', kind('colour', '#fff'), /has 0, and it takes 2 to 6/],
    ['one option', kind('choice', 'a', 'A'), /has 1, and it takes 2 to 4/],
    ['seven colours', kind('colour', '#111', '#111,#222,#333,#444,#555,#666,#777'), /has 7/],
    ['five choices', kind('choice', 'a', 'A,B,C,D,E'), /has 5/],
    ['another way to write a colour', kind('colour', 'red', 'red,#fff'), /"red" is not #/],
    ['a colour of four digits', kind('colour', '#ffff', '#ffff,#000'), /"#ffff" is not #/],
    ['an option with another character', kind('choice', 'a', 'A,B;C'), /"B;C" has more than/],
    ['an option of 25 characters', kind('choice', 'a', `A,${'b'.repeat(25)}`), /more than 24/],
    ['an option of CSS', kind('choice', 'a', 'A,Inherit'), /CSS keeps the word "Inherit"/],
    ['two options that read the same', kind('choice', 'a-b', 'A b,a-B'), /read the same/],
    ['two colours that read the same', kind('colour', '#fff', '#fff,#FFF'), /read the same/],
    ['a value that is no option', kind('choice', 'c', 'A,B'), /not one of its options/],
    ['a switch that is neither', kind('switch', 'yes'), /not on or off/],
    ['a word with no quotes', word('Brightside'), /not between quotes/],
  ])('%s', (_, html, why) => {
    expect(reason(page(html))).toMatch(why)
  })

  it('skips a second slider of the same variable, and keeps the others', () => {
    const { sliders, skipped } = readSliders(water('1') + water('2') + TIME)
    expect(sliders.map(({ text }) => text)).toEqual(['1', '18.75'])
    expect(skipped).toEqual([{ name: 'Water', reason: 'another slider already has --water' }])
  })
})

describe('writing a value', () => {
  const around = (slider: string) =>
    `\ufeff<!DOCTYPE html>\r\n<!-- ${TIME} -->\r\n\t<body class=a>😀 é <script>let s = ':root{--time:1}'</script>${slider}\t<b>x</b >\r\n<p>no end`

  it('changes that value and not one other character', () => {
    const html = around(water() + TIME)
    expect(written(html, '--time', '9')).toBe(around(water() + TIME.replace('18.75', '9')))
    expect(written(written(html, '--time', '9'), '--time', '18.75')).toBe(html)
  })

  it('gives an old value back with the text it had', () => {
    const html = around(water('16.0'))
    const slider = only(html)
    expect(isSameValue(slider, '16.0', '16')).toBe(true)
    for (const now of ['17', '140', '16'])
      expect(writeSlider(written(html, '--water', now), '--water', slider.text)).toBe(html)
  })

  it('puts what one chooses on its nearest step, and both ends can be reached', () => {
    const slider = only(water('1', 'data-min="1" data-max="10" data-step="2"'))
    expect([1.9, 2, 5.4, 9.4, 9.6, 10, 99, -5].map((n) => textFor(slider, n))).toEqual([
      '1',
      '3',
      '5',
      '9',
      '10',
      '10',
      '10',
      '1',
    ])
    const fine = only(water('0', 'data-min="0" data-max="1" data-step="0.1"'))
    expect([0.3, 0.70001].map((n) => textFor(fine, n))).toEqual(['0.3', '0.7'])
    expect(textFor(fine, 'much')).toBeNull()
  })

  it('keeps the value a hand starts from until it has gone half a step, and counts long steps from there', () => {
    const slider = only(water('20', 'data-min="0" data-max="100" data-step="5"')) as NumberSlider
    const from = (text: string, to: number, stride?: number) => movedTo(slider, text, to, stride)
    expect([from('22', 24), from('22', 25), from('22', 19)]).toEqual(['22', '25', '20'])
    expect([from('20', 44, 10), from('20', 46, 10), from('20', 96, 10)]).toEqual(['20', '70', '100'])
    /* both ends can be reached, and nothing goes past them */
    expect([from('20', 140), from('20', -3), from('20', 100, 10)]).toEqual(['100', '0', '100'])
    /* a value out of its ends is taken from the end where it stands */
    expect([from('140', 100), from('140', 90)]).toEqual(['140', '90'])
  })

  it('reads what one types, with its unit or an hour, a comma or a point', () => {
    const time = only(TIME) as NumberSlider
    expect(['18:45', '18.75', '18,75', ' 18:45 ', '18:40'].map((typed) => typedText(time, typed))).toEqual([
      '18.75',
      '18.75',
      '18.75',
      '18.75',
      '18.75',
    ])
    expect(['18:75', '', 'noon', '18:'].map((typed) => typedText(time, typed))).toEqual([null, null, null, null])
    const mist = only(water('20', 'data-min="-50" data-max="100" data-step="1" data-unit="%"')) as NumberSlider
    expect(['31%', '31 %', ' 31', '-5%', '900', '%', '18:45'].map((typed) => typedText(mist, typed))).toEqual([
      '31',
      '31',
      '31',
      '-5',
      '100',
      null,
      null,
    ])
  })

  it.each([
    'a "quote"',
    "it's",
    'back\\slash',
    'a } b',
    '</style><script>alert(1)</script>',
    '</STYLE >',
    '<!-- -->',
    ';--x:1',
    '/* */',
    '\\',
    '😀 é',
    '',
    '&amp;',
  ])('keeps %j in its element and reads it back', (said) => {
    for (const html of [around(word('"old"')), page('', `<svg>${word('"old"')}</svg>`)]) {
      const next = written(html, '--it', textFor(only(html), said)!)
      expect(shownValue(only(next))).toBe(said)
      expect(next.match(/<\/style/gi)).toHaveLength(html.match(/<\/style/gi)!.length)
      expect(writeSlider(next, '--it', '"old"')).toBe(html)
    }
  })

  it('writes a line end as a space, and 80 characters at most', () => {
    const slider = only(word('""'))
    expect(textFor(slider, 'a\r\nb\tc')).toBe('"a b c"')
    expect(textFor(slider, '😀'.repeat(90))).toBe(`"${'😀'.repeat(80)}"`)
  })

  it('refuses what the slider does not take, and writes nothing', () => {
    const colour = kind('colour', '#fff', '#fff,#000')
    expect(writeSlider(colour, '--it', '#123')).toBeNull()
    expect(textFor(only(colour), '#123')).toBeNull()
    expect(writeSlider(kind('choice', 'a', 'A,B'), '--it', 'c')).toBeNull()
    expect(writeSlider(kind('switch', 'on'), '--it', 'yes')).toBeNull()
    expect(writeSlider(word('"a"'), '--it', '"a"}b{"')).toBeNull()
    expect(writeSlider(water(), '--water', '1;color:red')).toBeNull()
    expect(writeSlider(water(), '--gone', '1')).toBeNull()
  })

  it('keeps the value of the agent the first time a person sets one, and gives the old HTML back', () => {
    const html = around(water())
    const first = writeSlider(html, '--water', '30', { setBy: 'u1' })!
    expect(only(first)).toMatchObject({ text: '30', left: '20', setBy: 'u1' })
    const second = writeSlider(first, '--water', '40', { setBy: 'u2' })!
    expect(only(second)).toMatchObject({ text: '40', left: '20', setBy: 'u2' })
    expect(writeSlider(second, '--water', '20', { left: null, setBy: null })).toBe(html)
  })
})

describe('two versions of a frame', () => {
  const agents = page(TIME + water('20'))
  const mine = writeSlider(agents, '--time', '9', { setBy: 'account-maya' })!

  it('differ by their sliders alone when a value or who set it has changed', () => {
    expect(differBySlidersAlone(agents, mine)).toBe(true)
    expect(differBySlidersAlone(mine, writeSlider(mine, '--time', '9', { setBy: 'account-noe' })!)).toBe(true)
    expect(differBySlidersAlone(page(word('"a"')), page(word('"b <\\/i>"')))).toBe(true)
  })

  it('differ by more when a word, a slider or the ends of one has changed', () => {
    expect(differBySlidersAlone(agents, mine.replace('Hello', 'Hello you'))).toBe(false)
    expect(differBySlidersAlone(agents, page(TIME))).toBe(false)
    expect(differBySlidersAlone(agents, agents.replace('data-max="100"', 'data-max="90"'))).toBe(false)
    expect(differBySlidersAlone(page(''), page('', '<p>Bye</p>'))).toBe(false)
  })

  it('take the values of each other, with who set them, and nothing else', () => {
    const text = agents.replace('Hello', 'Hello you')
    expect(withSlidersOf(text, mine)).toBe(mine.replace('Hello', 'Hello you'))
    expect(withSlidersOf(mine, agents)).toBe(agents)
    expect(withSlidersOf(text, writeSlider(mine, '--water', '70')!, '--water')).toBe(writeSlider(text, '--water', '70'))
  })

  it('leave a slider that is not in both, or that does not take the value', () => {
    expect(withSlidersOf(page(water()), mine)).toBe(page(water()))
    const seasons = page(kind('choice', 'winter', 'Winter,Spring'))
    expect(withSlidersOf(seasons, page(kind('choice', 'summer', 'Summer,Spring')))).toBe(seasons)
    expect(withSlidersOf(agents, page(''))).toBe(agents)
  })

  it('are told to a live document by the whole text of each style', () => {
    expect(sliderStyles(mine)[0]).toEqual({
      name: 'Time',
      variable: '--time',
      css: ':root{--time:9}',
      kind: { 'data-kind': null, 'data-options': null },
      stamps: {
        'data-left': readSliders(mine).sliders[0]!.left,
        'data-by': null,
        'data-set-by': 'account-maya',
        /* what an agent asks about it */
        'data-ask': null,
        'data-ask-why': null,
        'data-ask-by': null,
        'data-ask-at': null,
        'data-refused': null,
      },
    })
  })
})

describe('a frame that leaves Diazo', () => {
  it('keeps each value and loses what is for Diazo', () => {
    const stamped = TIME.replace(' data-left', ' data-by="Diazo" data-set-by="u1" data-left')
    const html = page(stamped, '<i class="sun" data-doop-grip="--time"></i><i data-left="3"></i>')
    expect(withoutSliderMarks(html)).toBe(
      page('<style>:root{--time:18.75}</style>', '<i class="sun"></i><i data-left="3"></i>'),
    )
  })

  it('leaves a frame with no slider as it is', () => {
    const html = page('<style>:root{--time:1}</style>')
    expect(withoutSliderMarks(html)).toBe(html)
  })
})

describe('what it costs', () => {
  it('reads a frame of 1 MB', () => {
    const html = page(TIME, '<p class="a">Some words</p>'.repeat(40_000))
    expect(html.length).toBeGreaterThan(1_000_000)
    expect(variables(html)).toEqual(['--time'])
    expect(written(html, '--time', '9')).toBe(html.replace('18.75', '9'))
  })
})

describe('docs/sliders.md', () => {
  const doc = readFileSync('docs/sliders.md', 'utf8')
  const frames = [...doc.matchAll(/```html\n(<!doctype html>[^]*?)```/g)].map(([, html]) => html!)

  it('has two frames, and nothing in them is broken', () => {
    expect(frames).toHaveLength(2)
    expect(frames.map((html) => readSliders(html).skipped)).toEqual([[], []])
    expect(readSliders(frames[0]!).sliders.map(({ kind }) => kind)).toEqual([
      'number',
      'colour',
      'choice',
      'switch',
      'word',
    ])
    expect(variables(frames[1]!)).toEqual(['--time'])
  })
})
