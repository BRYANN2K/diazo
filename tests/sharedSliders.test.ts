import { describe, expect, it } from 'vitest'
import { movedTo, placeOf, readSliders, shownValue, typedText, writeSlider, type NumberSlider } from '../shared/sliders'
import { rangeOf, sharedSliders, sharedValue, type TunedFrame } from '../src/lib/sharedSliders'

/* What several frames have in common, and what one row shows for all of them. */

const CLAUDE = 'data-by="Claude Code"'
const number = (name: string, value: number | string, ends = [0, 40, 1], more = `data-unit="px" ${CLAUDE}`) =>
  `<style data-doop-slider="${name}" data-min="${ends[0]}" data-max="${ends[1]}" data-step="${ends[2]}" ${more}>:root{--${name.toLowerCase()}:${value}}</style>`
const other = (name: string, kind: string, value: string, options = '', more = CLAUDE) =>
  `<style data-doop-slider="${name}" data-kind="${kind}" ${options && `data-options="${options}"`} ${more}>:root{--${name.toLowerCase()}:${value}}</style>`
const frame = (id: string, html: string, more: Partial<TunedFrame> = {}): TunedFrame => {
  const { sliders, skipped } = readSliders(html)
  expect(skipped).toEqual([])
  return { id, sliders, ...more }
}
const frames = (...htmls: string[]) => htmls.map((html, at) => frame('abcdef'[at]!, html))
/** The one row of these frames, and what it shows with the values they have. */
const only = (...htmls: string[]) => {
  const { rows } = sharedSliders(frames(...htmls))
  expect(rows).toHaveLength(1)
  const row = rows[0]!
  const show = (...texts: string[]) =>
    sharedValue(row, texts.length ? texts : row.members.map((one) => one.slider.text))
  return { row, line: row.slider as NumberSlider, show }
}
const whyNot = (...htmls: string[]) => sharedSliders(frames(...htmls)).unshared.map(({ name, why }) => [name, why])

describe('what frames share', () => {
  it('is a slider that two of them have, with the name and the place of the first', () => {
    const { rows, unshared } = sharedSliders(
      frames(
        number('Alone', 3) + number('Space', 8),
        number('Corners', 12) + number('Space', 9).replace('"Space"', '"Air"'),
        number('Space', 10) + number('Corners', 20),
      ),
    )
    expect(rows.map(({ slider, members }) => [slider.name, members.map((one) => one.frameId)])).toEqual([
      ['Space', ['a', 'b', 'c']],
      ['Corners', ['b', 'c']],
    ])
    expect(unshared).toEqual([{ key: '--alone number px', name: 'Alone', why: 'alone' }])
  })

  it('is of one variable, one kind and one unit, so one variable may make two rows', () => {
    const light = number('Light', 4)
    const choice = other('Light', 'choice', 'day', 'Day,Night')
    const { rows } = sharedSliders(frames(light, choice, light, choice, light))
    expect(rows.map(({ key, members }) => [key, members.length])).toEqual([
      ['--light number px', 3],
      ['--light choice', 2],
    ])
    expect(whyNot(light, number('Light', 4, [0, 40, 1], 'data-unit="%"'))).toEqual([
      ['Light', 'alone'],
      ['Light', 'alone'],
    ])
  })

  it('leaves out a locked frame and one that an agent draws', () => {
    const [a, b, c] = frames(number('Space', 1), number('Space', 2), number('Space', 3))
    const { rows } = sharedSliders([{ ...a!, locked: true }, b!, c!])
    expect(rows[0]!.members.map((one) => one.frameId)).toEqual(['b', 'c'])
    expect(sharedSliders([{ ...a!, locked: true }, { ...b!, drawn: true }, c!]).rows).toEqual([])
  })
})

describe('the line of a shared number', () => {
  it('has the ends that all can reach, and the largest step, counted from its low end', () => {
    const { line } = only(number('Space', 8, [0, 10, 1]), number('Space', 9, [5, 20, 2]))
    expect([line.min, line.max, line.step]).toEqual([5, 10, 2])
    const stops = [5, 6.1, 7, 8.2, 9, 9.6, 12].map((to) => movedTo(line, '5', to))
    expect(stops).toEqual(['5', '7', '7', '9', '9', '10', '10'])
  })

  it('gives each frame its own value, also between two steps of that frame, which then reads it well', () => {
    const coarse = number('Space', 9, [5, 20, 2])
    const { line } = only(number('Space', 6, [2, 20, 1]), coarse, number('Space', 6, [6, 20, 1]))
    const text = movedTo(line, '9', 12)
    expect(text).toBe('12')
    const [slider] = readSliders(writeSlider(coarse, '--space', text)!).sliders as [NumberSlider]
    expect([slider.text, shownValue(slider), placeOf(slider)]).toEqual(['12', '12px', 7 / 15])
    /* and the hand that takes it there alone starts from it */
    expect(movedTo(slider, slider.text, 12.4)).toBe('12')
  })

  it('has one place when the ends touch: a typed value brings them all there, a pull goes nowhere', () => {
    const { line, show } = only(number('Space', 8, [0, 10, 1]), number('Space', 12, [10, 20, 1]))
    expect([line.min, line.max]).toEqual([10, 10])
    expect([placeOf(line, '12'), show().from]).toEqual([0, '10'])
    expect([movedTo(line, '10', 30), typedText(line, '14')]).toEqual(['10', '10'])
  })

  it('may have a step longer than itself: only its two ends are left', () => {
    const { line } = only(number('Space', 8, [0, 10, 1]), number('Space', 9, [5, 90, 30]))
    expect([6, 7.4, 7.6, 9].map((to) => typedText(line, String(to)))).toEqual(['5', '5', '10', '10'])
  })

  it('is not there when no value fits them all, even if two of them agree', () => {
    const meets = [number('Space', 8, [0, 10, 1]), number('Space', 9, [5, 20, 1])]
    expect(whyNot(...meets)).toEqual([])
    expect(whyNot(...meets, number('Space', 30, [21, 40, 1]))).toEqual([['Space', 'ends']])
  })
})

describe('the options that frames share', () => {
  it('are those in all of them, written as in the first', () => {
    const { row } = only(
      other('Paint', 'colour', '#1f5c43', '#1f5c43,#FFFFFF,#8a3324'),
      other('Paint', 'colour', '#8A3324', '#8A3324,#1F5C43,#fff'),
    )
    /* #fff and #FFFFFF are one colour on the screen, and two values for `isSameValue` */
    expect(row.slider).toMatchObject({ options: ['#1f5c43', '#8a3324'] })
    const season = only(
      other('Season', 'choice', 'late-summer', 'Late summer,Winter,Dawn'),
      other('Season', 'choice', 'winter', 'winter,LATE SUMMER'),
    )
    expect(season.row.slider).toMatchObject({ options: ['Late summer', 'Winter'] })
  })

  it('are two at least', () => {
    const season = (options: string) => other('Season', 'choice', 'winter', options)
    expect(whyNot(season('Winter,Dawn'), season('Winter,Noon'))).toEqual([['Season', 'options']])
  })
})

describe('what a shared row shows', () => {
  const left = (value: number, more: string) => number('Corners', value, [0, 40, 1], `data-unit="px" ${more}`)
  const BY_ME = 'data-left="16" data-by="Claude Code" data-set-by="maya"'

  it('stands on the highest, which the first frame that has it has set', () => {
    const { row, show } = only(number('Corners', 12), left(20, BY_ME), left(20, 'data-left="16" data-set-by="noe"'))
    expect(show()).toMatchObject({ isSame: false, text: '20', lowest: '12', from: '20', top: row.members[1] })
    expect(show('16', '16.0', '16')).toMatchObject({ isSame: true, text: '16', top: row.members[0] })
  })

  it('starts from the end of the row when the highest has passed it', () => {
    const { show } = only(number('Corners', 30), number('Corners', 12, [0, 16, 1]))
    expect(show()).toMatchObject({ text: '30', lowest: '12', from: '16' })
  })

  it.each([
    ['px', '12', '20', ['12', '20px']],
    ['%', '20', '31', ['20', '31%']],
    [' of 4', '1', '3', ['1', '3 of 4']],
    ['', '-4', '0.5', ['-4', '0.5']],
    ['time', '16', '18.75', ['16:00', '18:45']],
  ])('says two values with the unit "%s" once, and an hour whole', (unit, lowest, highest, [low, high]) => {
    const { line } = only(...[1, 2].map(() => number('Any', 1, [-9, 40, 0.25], `data-unit="${unit}"`)))
    expect(rangeOf(line, lowest, highest)).toEqual({ low, high })
  })

  it('has a tick where the agent left them all, once one has changed', () => {
    const { show } = only(left(16, 'data-left="16.0" data-by="Claude Code"'), left(20, BY_ME))
    expect(show().left).toEqual({ text: '16.0', by: 'Claude Code' })
    expect(show('16', '16').left).toBeNull()
  })

  it.each([
    ['another value was left in one', 'data-left="12"'],
    ['nobody knows what was left in one', 'data-set-by="noe"'],
  ])('has no tick when %s', (_, more) => {
    expect(only(left(20, BY_ME), left(18, more)).show().left).toBeNull()
  })

  it('names no agent when two of them left the same value', () => {
    expect(only(left(20, BY_ME), left(16, 'data-left="16" data-by="Codex"')).show().left).toEqual({
      text: '16',
      by: null,
    })
  })

  it('says of the other kinds only whether they agree', () => {
    const birds = only(...['on', 'off'].map((value) => other('Birds', 'switch', value)))
    expect(birds.show()).toMatchObject({ isSame: false, left: null })
    const sign = only(...['"Lake"', "'Lake'"].map((value) => other('Sign', 'word', value)))
    expect(sign.show()).toMatchObject({ isSame: true, text: '"Lake"' })
  })
})
