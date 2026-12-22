/**
 * The Abyss jellyfish: a procedural ASCII renderer. Pulsing bells, trailing
 * tentacles and oral arms are rasterised into a glyph grid, then drawn as
 * characters from a density ramp (or as dots in the mini variant), with a slow
 * upward drift. A port of the Abyss mockups' engine (`jelly.js`, our own code)
 * with the DOM taken out: this module only does the maths and draws into a 2D
 * context it is handed, so the parts that decide what a frame looks like can
 * be tested without a browser. `AsciiJellyfish.tsx` owns the canvas and the
 * clock.
 */

/** The density ramp, from the faintest glyph to the brightest. */
export const GLYPH_RAMP = ['.', ':', '-', '~', '+', '=', 'c', 'o', 'x', '*', '%', '#', '8', '@'] as const

/** The jellyfish never draw faster than this. */
export const JELLY_FPS = 30

export type JellyPaletteName = 'dark' | 'light'
export type JellyVariant = 'hero' | 'mini' | 'sketch'

export interface JellyPalette {
  /** the dot grid behind the field */
  dot: string
  /** marine snow drifting up */
  snow: string
  /** the odd glyph flickering in the empty water */
  noise: string
  /** cyan body colours, faint to bright, eight levels */
  a: readonly string[]
  /** violet body colours, faint to bright, eight levels */
  b: readonly string[]
  /** the highlight behind a lit cell, cyan and violet */
  litA: string
  litB: string
  /** the glyph drawn on a lit cell */
  litGlyph: string
  /** the soft glow round each bell (r,g,b), cyan and violet */
  glowA: string
  glowB: string
  /** the glow's strength on this ground */
  glowGain: number
}

export const JELLY_PALETTES: Record<JellyPaletteName, JellyPalette> = {
  dark: {
    dot: 'rgba(160,190,230,0.075)',
    snow: 'rgba(120,150,190,0.38)',
    noise: 'rgba(90,120,170,0.32)',
    a: ['#163E73', '#1C5596', '#1A78B0', '#1FA0BF', '#2CC4C9', '#5ADDD8', '#9CEFE9', '#DDFDF9'],
    b: ['#262C6E', '#353C9C', '#4C50C9', '#6B63E6', '#8F82F2', '#B3A6F8', '#D6CDFC', '#F3EFFF'],
    litA: 'rgba(94,234,212,0.24)',
    litB: 'rgba(167,139,250,0.26)',
    litGlyph: '#F2FFFD',
    glowA: '45,212,191',
    glowB: '139,112,250',
    glowGain: 1,
  },
  light: {
    dot: 'rgba(20,45,80,0.10)',
    snow: 'rgba(70,100,140,0.35)',
    noise: 'rgba(70,100,140,0.30)',
    a: ['#AFC7DD', '#8DB2D0', '#5E98BE', '#3485A6', '#177390', '#0D6079', '#084B62', '#05384A'],
    b: ['#BDB9E6', '#A29DDD', '#8179D2', '#6559C4', '#4F43B0', '#3E3394', '#2F2675', '#211A57'],
    litA: 'rgba(13,148,136,0.16)',
    litB: 'rgba(99,82,214,0.16)',
    litGlyph: '#04303B',
    glowA: '13,148,136',
    glowB: '99,82,214',
    glowGain: 0.9,
  },
}

/** The palette to draw with: the one asked for, else the theme's. */
export function pickPalette(theme: { dark: boolean; palette?: JellyPaletteName }): JellyPaletteName {
  return theme.palette ?? (theme.dark ? 'dark' : 'light')
}

const RAMP_TOP = GLYPH_RAMP.length - 1

/** A cell's intensity, shaped the way the renderer reads it (0..1). */
function shape(intensity: number): number {
  return Math.pow(Math.min(1, Math.max(0, intensity)), 1.05)
}

/**
 * The ramp index a cell of this intensity draws, nudged by a jitter in
 * [-0.5, 0.5] so a still body still reads as texture rather than bands.
 */
export function glyphIndex(intensity: number, jitter = 0): number {
  return Math.max(0, Math.min(RAMP_TOP, Math.round(shape(intensity) * RAMP_TOP + jitter * 2.2)))
}

/** The glyph a cell of this intensity draws. */
export function glyphFor(intensity: number, jitter = 0): string {
  return GLYPH_RAMP[glyphIndex(intensity, jitter)] ?? '.'
}

/** The colour level (0..7) a cell of this intensity is painted in. */
export function colourLevel(intensity: number): number {
  return Math.max(0, Math.min(7, Math.floor(shape(intensity) * 8)))
}

/** Whether a field should be ticking right now; otherwise it holds its last frame. */
export function shouldAnimate(state: { reducedMotion: boolean; hidden: boolean; onScreen: boolean }): boolean {
  return !state.reducedMotion && !state.hidden && state.onScreen
}

/** A seeded generator (mulberry32), so a field is the same on every load. */
export function seededRandom(seed: number): () => number {
  let s = seed >>> 0
  return () => {
    s = (s + 0x6d2b79f5) | 0
    let t = Math.imul(s ^ (s >>> 15), 1 | s)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

function hash(a: number, b: number, c: number): number {
  let h = (Math.imul(a | 0, 374761393) + Math.imul(b | 0, 668265263) + Math.imul(c | 0, 1442695041)) | 0
  h = Math.imul(h ^ (h >>> 13), 1274126177)
  h ^= h >>> 16
  return (h >>> 0) / 4294967296
}

function smooth(e0: number, e1: number, x: number): number {
  const t = Math.max(0, Math.min(1, (x - e0) / (e1 - e0)))
  return t * t * (3 - 2 * t)
}

/** A jellyfish placed by hand: positions are fractions of the field. */
export interface JellySpec {
  x?: number
  y?: number
  R?: number
  depth?: number
  tint?: 0 | 1
}

export interface JellyOptions {
  palette: JellyPaletteName
  /** a glyph cell in CSS px, [width, height] */
  cell: [number, number]
  /** jellies in a hero field */
  count: number
  /** a hero jelly's base radius in CSS px */
  size: number
  speed: number
  seed: number
  /** share of violet jellies */
  violet: number
  /** marine snow particles */
  snow: number
  grid: boolean
  noise: boolean
  glow: boolean
  /** draw dots instead of glyphs (the mini variant) */
  dots: boolean
  /** jellies rise; off for the mini variant, which pulses in place */
  drift: boolean
  /** a cell above this hash lights up; above 1 means never */
  lit: number
  gain: number
  /** horizontal bands, as fractions of the width, kept clear of jellies */
  avoid: readonly (readonly [number, number])[]
  /** fixed jellies instead of a seeded shoal */
  jellies: readonly JellySpec[] | null
  /** seconds the field is advanced before its first frame */
  t0: number
  /** the most bitmap pixels a field pixel is drawn with, on each side */
  sharpest: number
}

export interface JellyOptionsInput {
  variant?: JellyVariant
  palette: JellyPaletteName
  /** the canvas width in CSS px (the mini variant scales to it) */
  width: number
  /** hero: how many jellies (5) */
  count?: number
  /** hero: glyph grid density, 1 = a 7x11px cell; 2 halves the cell */
  density?: number
  /** hero: a jelly's base radius in px (90) */
  size?: number
  /** hero: the share of violet jellies (0.2) */
  violet?: number
  seed?: number
  avoid?: readonly (readonly [number, number])[]
  /** hero: where the first jellies start, by hand (an approved composition) */
  jellies?: readonly JellySpec[]
  /** mini: cyan (0) or violet (1) */
  tint?: 0 | 1
}

const HERO: Omit<JellyOptions, 'palette'> = {
  cell: [7, 11],
  count: 5,
  size: 90,
  speed: 1,
  seed: 7,
  violet: 0.2,
  snow: 36,
  grid: true,
  noise: true,
  glow: true,
  dots: false,
  drift: true,
  lit: 0.935,
  gain: 1,
  avoid: [],
  jellies: null,
  t0: 9,
  sharpest: 2,
}

/** The two small jellies over the sketch of a frame an agent is about to fill,
 *  on a field of 360 pixels or so that is scaled with its frame. */
const SKETCH: Omit<JellyOptions, 'palette'> = {
  ...HERO,
  cell: [5, 8],
  count: 2,
  size: 34,
  speed: 1.6,
  seed: 21,
  snow: 0,
  grid: false,
  sharpest: 4,
}

/** The full options of a field from what a caller sets. */
export function jellyOptions(input: JellyOptionsInput): JellyOptions {
  if (input.variant === 'sketch') return { ...SKETCH, palette: input.palette, seed: input.seed ?? SKETCH.seed }
  const seed = input.seed ?? HERO.seed
  if (input.variant === 'mini') {
    const side = Math.max(1.4, input.width / 22)
    return {
      ...HERO,
      palette: input.palette,
      seed,
      cell: [side, side],
      count: 0,
      snow: 0,
      grid: false,
      noise: false,
      glow: false,
      dots: true,
      drift: false,
      lit: 2,
      gain: 0.85,
      jellies: [{ x: 0.5, y: 0.46, R: input.width * 0.3, depth: 1, tint: input.tint ?? 0 }],
    }
  }
  const density = Math.max(0.25, input.density ?? 1)
  return {
    ...HERO,
    palette: input.palette,
    seed,
    cell: [HERO.cell[0] / density, HERO.cell[1] / density],
    count: Math.max(0, Math.round(input.count ?? HERO.count)),
    size: input.size ?? HERO.size,
    violet: input.violet ?? HERO.violet,
    avoid: input.avoid ?? [],
    jellies: input.jellies?.length ? input.jellies : null,
  }
}

interface Tentacle {
  u: number
  len: number
  ph: number
  amp: number
  w: number
  fringe: boolean
}

interface Arm {
  u: number
  len: number
  ph: number
}

interface Jelly {
  depth: number
  R: number
  x0: number
  y: number
  vy: number
  f: number
  ph: number
  swA: number
  swF: number
  tint: 0 | 1
  tents: Tentacle[]
  arms: Arm[]
  /** its bell has left the field and the next jelly is on its way up */
  followed: boolean
}

interface Snow {
  x: number
  y: number
  v: number
  a: number
}

/** The slice of CanvasRenderingContext2D the renderer uses. */
export type JellyContext = Pick<
  CanvasRenderingContext2D,
  | 'setTransform'
  | 'clearRect'
  | 'fillRect'
  | 'fillText'
  | 'beginPath'
  | 'arc'
  | 'fill'
  | 'drawImage'
  | 'createRadialGradient'
  | 'fillStyle'
  | 'font'
  | 'textAlign'
  | 'textBaseline'
  | 'globalAlpha'
>

/** An offscreen layer the dot grid is cached in, made by the host. */
export interface JellyLayer {
  image: CanvasImageSource
  ctx: JellyContext
}

export type JellyLayerFactory = (width: number, height: number) => JellyLayer | null

/**
 * One field of jellyfish. Size it with `resize`, move it with `advance`, draw
 * it with `render`; nothing moves unless `advance` is called, so a field that
 * is only rendered is a still frame.
 */
export class JellyField {
  readonly options: JellyOptions
  private readonly pal: JellyPalette
  private readonly rand: () => number
  private readonly createLayer: JellyLayerFactory | null
  private t: number
  private W = 0
  private H = 0
  private dpr = 1
  private cw: number
  private ch: number
  private cols = 0
  private rows = 0
  private intensity = new Float32Array(0)
  private tints = new Uint8Array(0)
  private font = ''
  private jellies: Jelly[] | null = null
  private snow: Snow[] = []
  private grid: JellyLayer | null = null

  constructor(options: JellyOptions, createLayer: JellyLayerFactory | null = null) {
    this.options = options
    this.pal = JELLY_PALETTES[options.palette]
    this.rand = seededRandom(options.seed)
    this.createLayer = createLayer
    this.t = options.t0
    this.cw = options.cell[0]
    this.ch = options.cell[1]
  }

  /** Seconds of simulated time so far. */
  get time(): number {
    return this.t
  }

  /** The bitmap size this field draws at, in device pixels. */
  get bitmap(): { width: number; height: number } {
    return { width: Math.round(this.W * this.dpr), height: Math.round(this.H * this.dpr) }
  }

  /**
   * Fit the field to a box of `width` x `height` CSS px at `dpr`. The first
   * call seeds the jellies and advances them to `t0`, so the first frame is
   * already a living scene; later calls keep them. Returns whether anything
   * changed.
   */
  resize(width: number, height: number, dpr: number): boolean {
    const W = Math.max(1, Math.round(width))
    const H = Math.max(1, Math.round(height))
    const scale = Math.min(Math.max(dpr, 1), this.options.sharpest)
    if (this.jellies && W === this.W && H === this.H && scale === this.dpr) return false
    this.W = W
    this.H = H
    this.dpr = scale
    this.cols = Math.ceil(W / this.cw)
    this.rows = Math.ceil(H / this.ch)
    this.intensity = new Float32Array(this.cols * this.rows)
    this.tints = new Uint8Array(this.cols * this.rows)
    this.font = `500 ${(this.ch * 0.8).toFixed(1)}px "Geist Mono", ui-monospace, "SF Mono", Menlo, monospace`
    this.snow = []
    for (let i = 0; i < this.options.snow; i++)
      this.snow.push({ x: this.rand() * W, y: this.rand() * H, v: 3 + this.rand() * 7, a: 0.3 + this.rand() * 0.7 })
    if (!this.jellies) this.seed()
    this.grid = null
    return true
  }

  /** Move the field on by `dt` seconds. */
  advance(dt: number): void {
    this.t += dt
    this.step(dt)
  }

  private pickX(): number {
    let x = 0
    for (let k = 0; k < 12; k++) {
      x = this.rand()
      if (!this.avoided(x)) break
    }
    return x * this.W
  }

  private avoided(x: number): boolean {
    return this.options.avoid.some(([from, to]) => x > from && x < to)
  }

  private laneX(i: number, n: number): number {
    const lanes: number[] = []
    for (let k = 0; k < 40; k++) {
      const x = (k + 0.5) / 40
      if (!this.avoided(x)) lanes.push(x)
    }
    const pos = lanes[Math.floor(((i + 0.5) / n) * lanes.length)] ?? 0.5
    return (pos + (this.rand() - 0.5) * 0.04) * this.W
  }

  private make(initial: boolean, spec?: JellySpec): Jelly {
    const o = this.options
    const R = this.rand
    const depth = spec?.depth ?? 0.5 + 0.5 * R()
    const size = spec?.R ?? o.size * (0.62 + 0.55 * R()) * (0.55 + 0.45 * depth)
    const mini = o.dots
    const j: Jelly = {
      depth,
      R: size,
      x0: spec?.x != null ? spec.x * this.W : this.pickX(),
      y:
        spec?.y != null
          ? spec.y * this.H
          : initial
            ? -size + R() * (this.H + size * 3)
            : this.H + size * (1.2 + R() * 1.5),
      vy: (7 + 11 * R()) * (0.5 + 0.5 * depth) * o.speed,
      f: 0.22 + 0.16 * R(),
      ph: R(),
      swA: mini ? size * 0.06 : 6 + 16 * R(),
      swF: 0.11 + 0.12 * R(),
      tint: spec?.tint ?? (R() < o.violet ? 1 : 0),
      tents: [],
      arms: [],
      followed: false,
    }
    const n = mini ? 5 : 6 + Math.floor(R() * 4)
    for (let i = 0; i < n; i++)
      j.tents.push({
        u: -0.9 + (1.8 * (i + 0.25 + 0.5 * R())) / n,
        len: size * (mini ? 1.25 : 2.2 + 2.2 * R()),
        ph: R() * 6.28,
        amp: 0.15 + 0.2 * R(),
        w: 0.6 + 0.4 * R(),
        fringe: false,
      })
    if (!mini)
      for (let i = 0; i < 18; i++)
        j.tents.push({
          u: -0.98 + (1.96 * (i + 0.5)) / 18,
          len: size * (0.12 + 0.18 * R()),
          ph: R() * 6.28,
          amp: 0.04,
          w: 0.85,
          fringe: true,
        })
    const na = mini ? 2 : 2 + Math.floor(R() * 2)
    for (let i = 0; i < na; i++)
      j.arms.push({ u: -0.18 + (0.36 * (i + 0.5)) / na, len: size * (mini ? 0.8 : 1.4 + 1.0 * R()), ph: R() * 6.28 })
    return j
  }

  private seed(): void {
    const o = this.options
    const list: Jelly[] = []
    if (o.jellies) for (const spec of o.jellies) list.push(this.make(true, spec))
    else
      for (let i = 0; i < o.count; i++) {
        const j = this.make(true)
        j.x0 = this.laneX(i, o.count)
        j.y = -j.R * 0.5 + ((i * 0.618 + this.rand() * 0.3) % 1) * (this.H + j.R * 2.2)
        list.push(j)
      }
    this.jellies = list
    /* advance to t0 so the first frame is already a living scene */
    const steps = Math.round(this.t * 10)
    let t = 0
    const own = this.t
    for (let i = 0; i < steps; i++) {
      t += 0.1
      this.t = t
      this.step(0.1)
    }
    this.t = own
  }

  private pulse(j: Jelly, t: number): number {
    const c = (t * j.f + j.ph) % 1
    if (c < 0.28) {
      const a = c / 0.28
      return 1 - (1 - a) * (1 - a)
    }
    const b = (c - 0.28) / 0.72
    return 1 - b * b * (3 - 2 * b)
  }

  private step(dt: number): void {
    if (!this.options.drift || !this.jellies) return
    /* the next jelly sets off as soon as a bell has left, while the tentacles
       still trail behind it: waiting for those left the water empty for a
       good while, the first big ones leaving together */
    for (const j of [...this.jellies]) {
      const p = this.pulse(j, this.t)
      j.y -= j.vy * (0.45 + 1.35 * p) * dt
      if (!j.followed && j.y < -j.R * 0.3) {
        j.followed = true
        const next = this.make(false)
        next.ph = j.ph
        this.jellies.push(next)
      }
    }
    this.jellies = this.jellies.filter((j) => j.y >= -j.R * 4.2)
    for (const s of this.snow) {
      s.y -= s.v * dt
      if (s.y < -4) {
        s.y = this.H + 4
        s.x = this.rand() * this.W
      }
    }
  }

  private put(px: number, py: number, v: number, tint: number): void {
    const cx = Math.floor(px / this.cw)
    const cy = Math.floor(py / this.ch)
    if (cx < 0 || cy < 0 || cx >= this.cols || cy >= this.rows) return
    const k = cy * this.cols + cx
    if (v > (this.intensity[k] ?? 0)) {
      this.intensity[k] = v
      this.tints[k] = tint
    }
  }

  private raster(j: Jelly, t: number): void {
    const o = this.options
    const p = this.pulse(j, t)
    const R = j.R
    const { cw, ch } = this
    const x = j.x0 + j.swA * Math.sin(t * j.swF * 6.283 + j.ph * 6.283)
    const y = j.y
    const tilt = 0.14 * Math.sin(t * j.swF * 4.4 + j.ph * 9)
    const cs = Math.cos(tilt)
    const sn = Math.sin(tilt)
    const rx = R * (1.0 - 0.14 * p)
    const ry = R * (0.82 + 0.14 * p)
    const lum = (0.42 + 0.58 * j.depth) * o.gain
    const tint = j.tint
    const bot = (u: number) => {
      const q = u / rx
      return R * (0.15 - 0.24 * p) * (1 - q * q) * (0.82 + 0.18 * Math.cos(q * 15))
    }
    /* the bell */
    const x0 = Math.max(0, Math.floor((x - R * 1.3) / cw))
    const x1 = Math.min(this.cols - 1, Math.ceil((x + R * 1.3) / cw))
    const y0 = Math.max(0, Math.floor((y - R * 1.2) / ch))
    const y1 = Math.min(this.rows - 1, Math.ceil((y + R * 0.5) / ch))
    for (let cy = y0; cy <= y1; cy++) {
      for (let cx = x0; cx <= x1; cx++) {
        const dx = (cx + 0.5) * cw - x
        const dy = (cy + 0.5) * ch - y
        const u = dx * cs + dy * sn
        const v = -dx * sn + dy * cs
        if (Math.abs(u) >= rx) continue
        const b = bot(u)
        if (v > b) continue
        const d = v < 0 ? Math.sqrt((u / rx) * (u / rx) + (v / ry) * (v / ry)) : Math.abs(u / rx)
        if (d > 1) continue
        const ang = Math.atan2(u, -Math.min(v, -0.001))
        const edge = smooth(0.7, 0.97, d)
        let val = 0.33 + 0.52 * edge
        val += 0.22 * Math.pow(Math.max(0, -v / ry), 4)
        val += 0.14 * (0.5 + 0.5 * Math.cos(ang * 12 + p * 1.6))
        val += 0.42 * Math.exp(-Math.pow((d - 0.48) / 0.12, 2)) * Math.pow(0.5 + 0.5 * Math.cos(ang * 4 + 0.6), 2)
        if (b - v < ch * 1.0) val += 0.3
        val *= (0.86 + 0.18 * p) * lum
        const k = cy * this.cols + cx
        if (val > (this.intensity[k] ?? 0)) {
          this.intensity[k] = val
          this.tints[k] = tint
        }
      }
    }
    const ds = ch * 0.5
    /* the tentacles */
    for (let i = 0; i < j.tents.length; i++) {
      const a = j.tents[i]!
      const ua = a.u * rx
      const va = bot(ua) - ch * 0.2
      const L = a.len * (1 - 0.1 * p)
      for (let s = 0; s <= L; s += ds) {
        const q = s / L
        const lx =
          ua * (1 + 0.22 * q) + a.amp * R * Math.pow(q, 1.25) * Math.sin((6.283 * s) / (R * 1.35) - t * 2.0 + a.ph)
        const ly = va + s
        const px = x + lx * cs - ly * sn
        const py = y + lx * sn + ly * cs
        let tv = (0.07 + (a.fringe ? 0.5 : 0.4) * Math.pow(1 - q, 1.1)) * a.w * lum * (o.dots ? 1.7 : 1)
        if (!a.fringe && hash(i * 31 + 7, Math.floor(s / ch), j.tint * 3 + 1) > 0.94) tv += 0.25 * lum
        if (hash(i * 13 + 3, Math.floor(s / ch), 11) > 0.85 && q > 0.25) continue
        this.put(px, py, tv, tint)
      }
    }
    /* the oral arms: thicker, frilled */
    for (const a of j.arms) {
      const ub = a.u * rx
      const L2 = a.len
      for (let s = 0; s <= L2; s += ds) {
        const q = s / L2
        const lx =
          ub +
          R * 0.24 * Math.pow(q, 0.8) * Math.sin((6.283 * s) / (R * 1.1) - t * 1.4 + a.ph) +
          cw * 0.6 * Math.sin(s * 0.9 + a.ph)
        const ly = bot(ub) * 0.3 + s
        const av = (0.3 + 0.48 * Math.pow(1 - q, 0.5)) * (0.72 + 0.28 * Math.sin(s * 0.5 + t * 3 + a.ph)) * lum
        const wdt = (1 - q * 0.8) * cw * 1.2
        for (let off = -wdt; off <= wdt + 0.01; off += cw) {
          const px = x + (lx + off) * cs - ly * sn
          const py = y + (lx + off) * sn + ly * cs
          this.put(px, py, av * (1 - (0.25 * Math.abs(off)) / (wdt + 1)), tint)
        }
      }
    }
  }

  private drawGrid(ctx: JellyContext): void {
    ctx.fillStyle = this.pal.dot
    for (let cy = 1; cy < this.rows; cy++)
      for (let cx = 1; cx < this.cols; cx++) {
        if ((cx + cy) % 2) continue
        ctx.fillRect(cx * this.cw - 0.5, cy * this.ch - 0.5, 1, 1)
      }
  }

  private gridLayer(): JellyLayer | null {
    if (this.grid || !this.createLayer) return this.grid
    const { width, height } = this.bitmap
    const layer = this.createLayer(width, height)
    if (!layer) return null
    layer.ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0)
    this.drawGrid(layer.ctx)
    this.grid = layer
    return layer
  }

  /** Draw the current moment. Calling it again without `advance` draws the same frame. */
  render(ctx: JellyContext): void {
    if (!this.jellies) return
    const o = this.options
    const P = this.pal
    const { t, cw, ch, cols } = this
    const { width, height } = this.bitmap
    this.intensity.fill(0)
    for (const j of this.jellies) this.raster(j, t)
    ctx.setTransform(1, 0, 0, 1, 0, 0)
    ctx.clearRect(0, 0, width, height)
    ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0)
    if (o.grid) {
      const layer = this.gridLayer()
      if (layer) {
        ctx.setTransform(1, 0, 0, 1, 0, 0)
        ctx.drawImage(layer.image, 0, 0)
        ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0)
      } else this.drawGrid(ctx)
    }
    if (o.glow)
      for (const gj of this.jellies) {
        const gp = this.pulse(gj, t)
        const gx = gj.x0 + gj.swA * Math.sin(t * gj.swF * 6.283 + gj.ph * 6.283)
        const gy = gj.y - gj.R * 0.25
        const gr = gj.R * (2.1 + 0.25 * gp)
        const grd = ctx.createRadialGradient(gx, gy, 0, gx, gy, gr)
        const ga = (0.05 + 0.05 * gp) * gj.depth * P.glowGain
        const gc = gj.tint ? P.glowB : P.glowA
        grd.addColorStop(0, `rgba(${gc},${ga.toFixed(3)})`)
        grd.addColorStop(1, `rgba(${gc},0)`)
        ctx.fillStyle = grd
        ctx.fillRect(gx - gr, gy - gr, gr * 2, gr * 2)
      }
    ctx.font = this.font
    ctx.textAlign = 'center'
    ctx.textBaseline = 'middle'
    /* one bucket per colour (8 cyan levels, then 8 violet), so each colour is
       set once per frame; the noise glyphs keep a list of their own */
    const buckets: number[][] = Array.from({ length: 16 }, () => [])
    const noise: number[] = []
    const lit: number[] = []
    const tick = Math.floor(t * 2.4)
    for (let k = 0; k < this.intensity.length; k++) {
      const v = this.intensity[k] ?? 0
      const cx = k % cols
      const cy = (k / cols) | 0
      if (v < 0.06) {
        if (o.noise) {
          const hn = hash(cx, cy, 99)
          if (hn > 0.987 && hash(cx, cy, Math.floor(t * 0.35 + hn * 40)) > 0.55) noise.push(k)
        }
        continue
      }
      const hc = hash(cx, cy, 5)
      const jitter = hash(cx, cy, tick + Math.floor(hc * 9)) - 0.5
      const gi = glyphIndex(v, jitter)
      const tint = this.tints[k] ?? 0
      if (shape(v) > 0.56 && hash(cx, cy, Math.floor(t * 0.7 + hc * 13)) > o.lit) {
        lit.push(k, gi, tint)
        continue
      }
      buckets[tint * 8 + colourLevel(v)]!.push(k * 16 + gi)
    }
    /* lit cells: a highlighted background, a bright glyph */
    for (let k = 0; k < lit.length; k += 3) {
      const cell = lit[k]!
      ctx.fillStyle = lit[k + 2] ? P.litB : P.litA
      ctx.fillRect((cell % cols) * cw + 0.5, ((cell / cols) | 0) * ch + 1, cw - 1, ch - 2)
    }
    ctx.fillStyle = P.litGlyph
    if (!o.dots)
      for (let k = 0; k < lit.length; k += 3) {
        const cell = lit[k]!
        ctx.fillText(
          GLYPH_RAMP[lit[k + 1]!] ?? '.',
          (cell % cols) * cw + cw / 2,
          ((cell / cols) | 0) * ch + ch / 2 + 0.5,
        )
      }
    for (let b = 0; b < 16; b++) {
      const list = buckets[b]!
      if (!list.length) continue
      ctx.fillStyle = (b < 8 ? P.a : P.b)[b % 8] ?? P.litGlyph
      for (const code of list) {
        const cell = (code / 16) | 0
        const gch = code % 16
        const cx = cell % cols
        const cy = (cell / cols) | 0
        if (o.dots) {
          const rr = Math.min(cw, ch) * (0.14 + 0.3 * (gch / RAMP_TOP))
          ctx.beginPath()
          ctx.arc(cx * cw + cw / 2, cy * ch + ch / 2, rr, 0, 6.2832)
          ctx.fill()
        } else ctx.fillText(GLYPH_RAMP[gch] ?? '.', cx * cw + cw / 2, cy * ch + ch / 2 + 0.5)
      }
    }
    if (noise.length) {
      ctx.fillStyle = P.noise
      for (const cell of noise) {
        const cx = cell % cols
        const cy = (cell / cols) | 0
        ctx.fillText(hash(cx, cy, 3) > 0.5 ? '-' : '.', cx * cw + cw / 2, cy * ch + ch / 2)
      }
    }
    if (this.snow.length) {
      ctx.fillStyle = P.snow
      for (const s of this.snow) {
        ctx.globalAlpha = s.a
        ctx.fillText('.', Math.floor(s.x / cw) * cw + cw / 2, Math.floor(s.y / ch) * ch + ch / 2)
      }
      ctx.globalAlpha = 1
    }
  }
}

/** What a clock needs from its host: a frame callback (requestAnimationFrame). */
export interface JellyClockHost {
  request(callback: (now: number) => void): number
  cancel(handle: number): void
}

export interface JellyClock {
  /** Tick `onFrame(dt)` at most JELLY_FPS times a second until unsubscribed. */
  subscribe(onFrame: (dt: number) => void): () => void
  /** how many fields are ticking */
  readonly size: number
}

/**
 * One clock for every field on the page: a single animation frame loop,
 * capped at JELLY_FPS, that runs only while at least one field is subscribed.
 * `dt` is in seconds and clamped to 0.1, so a field that comes back from a
 * pause does not jump.
 */
export function createJellyClock(host: JellyClockHost, fps = JELLY_FPS): JellyClock {
  const subscribers = new Set<(dt: number) => void>()
  let handle = 0
  let last = 0
  const frame = (now: number) => {
    handle = 0
    if (!subscribers.size) return
    handle = host.request(frame)
    if (last && now - last < 1000 / fps - 1) return
    const dt = last ? Math.min(0.1, (now - last) / 1000) : 1 / fps
    last = now
    for (const onFrame of [...subscribers]) onFrame(dt)
  }
  return {
    subscribe(onFrame) {
      subscribers.add(onFrame)
      if (!handle) {
        last = 0
        handle = host.request(frame)
      }
      return () => {
        subscribers.delete(onFrame)
        if (!subscribers.size && handle) {
          host.cancel(handle)
          handle = 0
        }
      }
    },
    get size() {
      return subscribers.size
    },
  }
}

/** Lets one of several fields move at a time: the first to ask, until it
 *  leaves; then the next one is told it may. */
export interface JellyTurns {
  /** Ask for the turn; true while it is `field`'s. */
  ask(field: () => void): boolean
  leave(field: () => void): void
}

export function createJellyTurns(): JellyTurns {
  const waiting = new Set<() => void>()
  const first = () => waiting.values().next().value
  return {
    ask(field) {
      waiting.add(field)
      return first() === field
    },
    leave(field) {
      const had = first() === field
      waiting.delete(field)
      if (had) first()?.()
    },
  }
}
