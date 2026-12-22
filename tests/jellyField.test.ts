import { describe, expect, it } from 'vitest'
import {
  GLYPH_RAMP,
  JELLY_FPS,
  JELLY_PALETTES,
  JellyField,
  colourLevel,
  createJellyClock,
  createJellyTurns,
  glyphFor,
  glyphIndex,
  jellyOptions,
  pickPalette,
  shouldAnimate,
  type JellyContext,
} from '../src/components/abyss/jellyField'

/* A 2D context that writes down what it is asked to draw, so two frames can be
   compared without a browser. */
function recorder(): { ctx: JellyContext; log: string[] } {
  const log: string[] = []
  const note =
    (name: string) =>
    (...args: unknown[]) => {
      log.push(`${name}(${args.map((a) => (typeof a === 'number' ? a.toFixed(2) : String(a))).join(',')})`)
    }
  const ctx = {
    setTransform: note('setTransform'),
    clearRect: note('clearRect'),
    fillRect: note('fillRect'),
    fillText: note('fillText'),
    beginPath: note('beginPath'),
    arc: note('arc'),
    fill: note('fill'),
    drawImage: note('drawImage'),
    createRadialGradient: (...args: number[]) => {
      note('gradient')(...args)
      return { addColorStop: note('stop') }
    },
    set fillStyle(value: unknown) {
      log.push(`fillStyle=${String(value)}`)
    },
    set font(value: string) {
      log.push(`font=${value}`)
    },
    textAlign: 'center',
    textBaseline: 'middle',
    globalAlpha: 1,
  }
  return { ctx: ctx as unknown as JellyContext, log }
}

function frame(field: JellyField): string[] {
  const { ctx, log } = recorder()
  field.render(ctx)
  return log
}

function hero(seed = 7): JellyField {
  const field = new JellyField(jellyOptions({ variant: 'hero', palette: 'dark', width: 480, count: 3, seed }))
  field.resize(480, 320, 1)
  return field
}

describe('the glyph ramp', () => {
  it('runs from the faintest glyph to the brightest', () => {
    expect(GLYPH_RAMP[0]).toBe('.')
    expect(GLYPH_RAMP[GLYPH_RAMP.length - 1]).toBe('@')
    expect(glyphFor(0)).toBe('.')
    expect(glyphFor(1)).toBe('@')
  })

  it('never gets fainter as a cell gets brighter', () => {
    let previous = -1
    for (let v = 0; v <= 1.0001; v += 0.01) {
      const index = glyphIndex(v)
      expect(index).toBeGreaterThanOrEqual(previous)
      previous = index
    }
  })

  it('clamps out-of-range intensities and keeps the jitter within a step or two', () => {
    expect(glyphIndex(-3)).toBe(0)
    expect(glyphIndex(42)).toBe(GLYPH_RAMP.length - 1)
    for (const v of [0.2, 0.5, 0.8]) {
      expect(Math.abs(glyphIndex(v, 0.5) - glyphIndex(v))).toBeLessThanOrEqual(2)
      expect(Math.abs(glyphIndex(v, -0.5) - glyphIndex(v))).toBeLessThanOrEqual(2)
    }
  })

  it('paints eight colour levels', () => {
    expect(colourLevel(0)).toBe(0)
    expect(colourLevel(1)).toBe(7)
    const levels = new Set<number>()
    let previous = 0
    for (let v = 0; v <= 1.0001; v += 0.01) {
      expect(colourLevel(v)).toBeGreaterThanOrEqual(previous)
      previous = colourLevel(v)
      levels.add(previous)
    }
    expect(levels.size).toBe(8)
  })
})

describe('the palette', () => {
  it('follows the theme unless one is asked for', () => {
    expect(pickPalette({ dark: true })).toBe('dark')
    expect(pickPalette({ dark: false })).toBe('light')
    expect(pickPalette({ dark: true, palette: 'light' })).toBe('light')
    expect(pickPalette({ dark: false, palette: 'dark' })).toBe('dark')
  })

  it('has eight cyan and eight violet levels in each theme', () => {
    for (const palette of Object.values(JELLY_PALETTES)) {
      expect(palette.a).toHaveLength(8)
      expect(palette.b).toHaveLength(8)
    }
  })

  it('draws a light field in the light colours', () => {
    const field = new JellyField(jellyOptions({ variant: 'hero', palette: 'light', width: 480, count: 3 }))
    field.resize(480, 320, 1)
    const styles = frame(field).filter((line) => line.startsWith('fillStyle=#'))
    expect(styles.length).toBeGreaterThan(0)
    const light = new Set<string>([...JELLY_PALETTES.light.a, ...JELLY_PALETTES.light.b, JELLY_PALETTES.light.litGlyph])
    for (const line of styles) expect(light.has(line.slice('fillStyle='.length))).toBe(true)
  })
})

describe('the options', () => {
  it('makes the mini jelly a still-standing jelly of dots scaled to its box', () => {
    const mini = jellyOptions({ variant: 'mini', palette: 'dark', width: 44 })
    expect(mini.dots).toBe(true)
    expect(mini.drift).toBe(false)
    expect(mini.cell).toEqual([2, 2])
    expect(mini.jellies).toHaveLength(1)
    expect(jellyOptions({ variant: 'mini', palette: 'dark', width: 18 }).cell).toEqual([1.4, 1.4])
  })

  it('reads density as a finer glyph grid and count as the number of jellies', () => {
    const fine = jellyOptions({ variant: 'hero', palette: 'dark', width: 800, density: 2, count: 8 })
    expect(fine.cell).toEqual([3.5, 5.5])
    expect(fine.count).toBe(8)
  })
})

describe('the sketch of a frame to come', () => {
  const sketch = () => new JellyField(jellyOptions({ variant: 'sketch', palette: 'dark', width: 360 }))

  it('has two small jellies and no grid or snow', () => {
    const options = jellyOptions({ variant: 'sketch', palette: 'light', width: 360 })
    expect(options).toMatchObject({ palette: 'light', cell: [5, 8], count: 2, size: 34, speed: 1.6, snow: 0 })
    expect(options.grid).toBe(false)
  })

  it('is drawn sharper on a closer zoom, the same scene, up to four pixels each way', () => {
    const field = sketch()
    field.resize(360, 225, 1)
    const words = (log: string[]) => log.filter((line) => line.startsWith('fillText('))
    const far = words(frame(field))
    field.resize(360, 225, 2)
    expect(field.bitmap).toEqual({ width: 720, height: 450 })
    expect(words(frame(field))).toEqual(far)
    field.resize(360, 225, 16)
    expect(field.bitmap).toEqual({ width: 1440, height: 900 })
  })

  it('leaves the large field at two pixels each way', () => {
    const field = hero()
    field.resize(480, 320, 16)
    expect(field.bitmap).toEqual({ width: 960, height: 640 })
  })
})

describe('the turns of several sketches', () => {
  it('go to one at a time, in the order they asked', () => {
    const turns = createJellyTurns()
    const moving = new Set<string>()
    const field = (name: string) => {
      const sync = () => {
        if (turns.ask(sync)) moving.add(name)
      }
      const leave = () => {
        moving.delete(name)
        turns.leave(sync)
      }
      return { sync, leave }
    }
    const a = field('a')
    const b = field('b')
    const c = field('c')
    for (const one of [a, b, c]) one.sync()
    expect([...moving]).toEqual(['a'])
    b.leave()
    expect([...moving]).toEqual(['a'])
    a.leave()
    expect([...moving]).toEqual(['c'])
    b.sync()
    expect([...moving]).toEqual(['c'])
    c.leave()
    expect([...moving]).toEqual(['b'])
  })
})

describe('a still frame', () => {
  it('is the same frame every time it is drawn until the field advances', () => {
    const field = hero()
    const first = frame(field)
    expect(first.some((line) => line.startsWith('fillText('))).toBe(true)
    expect(frame(field)).toEqual(first)
    field.advance(1 / JELLY_FPS)
    expect(frame(field)).not.toEqual(first)
  })

  it('is the same scene for the same seed, and another for another seed', () => {
    expect(frame(hero(7))).toEqual(frame(hero(7)))
    expect(frame(hero(8))).not.toEqual(frame(hero(7)))
  })

  it('is what reduced motion, a hidden tab or an off-screen canvas get', () => {
    expect(shouldAnimate({ reducedMotion: false, hidden: false, onScreen: true })).toBe(true)
    expect(shouldAnimate({ reducedMotion: true, hidden: false, onScreen: true })).toBe(false)
    expect(shouldAnimate({ reducedMotion: false, hidden: true, onScreen: true })).toBe(false)
    expect(shouldAnimate({ reducedMotion: false, hidden: false, onScreen: false })).toBe(false)
  })
})

describe('the clock', () => {
  function fakeHost() {
    const queue = new Map<number, (now: number) => void>()
    let next = 1
    return {
      queue,
      request(callback: (now: number) => void) {
        queue.set(next, callback)
        return next++
      },
      cancel(handle: number) {
        queue.delete(handle)
      },
      run(now: number) {
        const callbacks = [...queue.values()]
        queue.clear()
        for (const callback of callbacks) callback(now)
      },
    }
  }

  it('ticks at most 30 times a second on a 60Hz display', () => {
    const host = fakeHost()
    const ticks: number[] = []
    createJellyClock(host).subscribe((dt) => ticks.push(dt))
    for (let i = 0; i <= 60; i++) host.run(i * (1000 / 60))
    expect(ticks.length).toBeGreaterThanOrEqual(29)
    expect(ticks.length).toBeLessThanOrEqual(31)
    for (const dt of ticks) expect(dt).toBeLessThanOrEqual(0.1)
  })

  it('stops asking for frames once nothing listens', () => {
    const host = fakeHost()
    const clock = createJellyClock(host)
    const stop = clock.subscribe(() => {})
    expect(host.queue.size).toBe(1)
    stop()
    expect(host.queue.size).toBe(0)
    expect(clock.size).toBe(0)
  })
})
