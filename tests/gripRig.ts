import type { Page } from 'puppeteer-core'
import { frameWorldPoint } from '../shared/frameRotation.ts'
import type { Frame } from '../shared/types.ts'
import { nextFrames } from './browser.ts'

/* A frame with the four things of docs/sliders.md that a hand pulls, and the way to them on
   the screen, at any zoom and on a turned frame. */

const style = (name: string, value: number, more: string) =>
  `<style data-doop-slider="${name}" data-by="Claude Code" ${more}>:root{--${name.toLowerCase()}:${value}}</style>`

export const WIDTH = 800
export const HEIGHT = 600

/** The sun takes 300ms to arrive, along an arc. The level is a thing of no size on the water, the corner one
 *  in the round of the card, and the space one between two boxes, which never moves. */
export const fourThings = (more = '') => `<!doctype html><html><head><title>Things</title>
${style('Time', 13, 'data-min="5" data-max="21" data-step="0.25" data-unit="time"')}
${style('Water', 40, 'data-min="0" data-max="100" data-step="1" data-unit="%"')}
${style('Corner', 20, 'data-min="0" data-max="120" data-step="1" data-unit="px"')}
${style('Space', 20, 'data-min="0" data-max="60" data-step="1" data-unit="px"')}
<style>
body{margin:0;height:100vh;position:relative;overflow:hidden;background:#f3ead8}
.sun{--turn:calc((var(--time) - 5) / 16 * 180deg);position:absolute;left:calc(400px - cos(var(--turn)) * 300px);top:calc(340px - sin(var(--turn)) * 280px);width:60px;height:60px;margin:-30px;border-radius:50%;background:#e0a030;transition:left .3s,top .3s}
.lake{position:absolute;left:40px;bottom:20px;width:200px;height:200px}
.water{position:absolute;inset:auto 0 0;height:calc(var(--water) * 1%);background:#1f5c43}
.water i{position:absolute;top:0;left:50%}
.card{position:absolute;left:300px;bottom:20px;width:240px;height:200px;background:#1f1f24;border-radius:calc(var(--corner) * 1px)}
.card i{position:absolute;left:calc(var(--corner) * .293px);top:calc(var(--corner) * .293px)}
.two{position:absolute;left:600px;bottom:60px;width:160px;display:flex;justify-content:center;gap:calc(var(--space) * 1px)}
.two b{width:40px;height:80px;background:#c94f3d}
.two i{position:absolute;left:50%;top:50%}
</style></head><body>
<div class="sun" data-doop-grip="--time"></div>
<div class="lake"><div class="water"><i data-doop-grip="--water"></i></div></div>
<div class="card"><i data-doop-grip="--corner"></i></div>
<div class="two"><b></b><b></b><i data-doop-grip="--space"></i></div>
${more}</body></html>`

export interface Point {
  x: number
  y: number
}

/** Where each thing is for a value: the same sums as the CSS above. */
export const PLACE = {
  '--time': (value: number): Point => {
    const turn = ((value - 5) / 16) * Math.PI
    return { x: 400 - Math.cos(turn) * 300, y: 340 - Math.sin(turn) * 280 }
  },
  '--water': (value: number): Point => ({ x: 140, y: 580 - value * 2 }),
  '--corner': (value: number): Point => ({ x: 300 + value * 0.293, y: 380 + value * 0.293 }),
  '--space': (): Point => ({ x: 680, y: 500 }),
}
export type Thing = keyof typeof PLACE

/** A picked frame on the canvas, by its place on the screen. */
export class PickedFrame {
  constructor(
    readonly page: Page,
    readonly frame: Pick<Frame, 'x' | 'y' | 'width' | 'height' | 'rotation' | 'name'>,
  ) {}

  grip = (variable: string) => `[data-grip="${variable}"]`

  zoom = () => this.page.$eval('.world', (el) => Number((el as HTMLElement).style.getPropertyValue('--zoom')))

  /** A point of the frame, on the screen. The frame's own box says where the camera is: the middle of a
   *  turned box is the middle of the frame. */
  async onScreen(at: Point): Promise<Point> {
    const { x, y, zoom } = await this.page.$eval(`iframe[title="${this.frame.name}"]`, (el) => {
      const box = el.getBoundingClientRect()
      const world = el.closest<HTMLElement>('.world')!
      const zoom = Number(world.style.getPropertyValue('--zoom'))
      return { x: box.left + box.width / 2, y: box.top + box.height / 2, zoom }
    })
    const { width, height } = this.frame
    const world = frameWorldPoint(at, this.frame)
    const middle = frameWorldPoint({ x: width / 2, y: height / 2 }, this.frame)
    return { x: x + (world.x - middle.x) * zoom, y: y + (world.y - middle.y) * zoom }
  }

  /** Zoom with the wheel, then bring this point of the frame to the middle of the room. */
  async look(zoom: number, at: Point = { x: WIDTH / 2, y: HEIGHT / 2 }): Promise<void> {
    const middle = { x: 706, y: 450 }
    await this.page.mouse.move(middle.x, middle.y)
    for (let tries = 0; tries < 60; tries++) {
      const by = -Math.log(zoom / (await this.zoom())) / WHEEL
      if (Math.abs(by) < 0.01) break
      await this.wheel({ deltaY: Math.max(-40, Math.min(40, by)), ctrlKey: true })
    }
    const now = await this.onScreen(at)
    await this.wheel({ deltaX: now.x - middle.x, deltaY: now.y - middle.y })
  }

  private async wheel(event: WheelEventInit): Promise<void> {
    await this.page.$eval(
      '.stage',
      (el, event) =>
        el.dispatchEvent(
          new WheelEvent('wheel', { ...event, clientX: 706, clientY: 450, bubbles: true, cancelable: true }),
        ),
      event as Record<string, number | boolean>,
    )
    await nextFrames(this.page)
  }

  /** The middle of a square on the screen, or null without one. */
  middle = (variable: string): Promise<Point | null> =>
    this.page
      .$eval(this.grip(variable), (el) => {
        const { left, top, width, height } = el.getBoundingClientRect()
        return { x: left + width / 2, y: top + height / 2 }
      })
      .catch(() => null)

  /** The text of a slider, as the frame has it now. */
  async value(variable: string): Promise<string> {
    const inside = (await (await this.page.$(`iframe[title="${this.frame.name}"]`))!.contentFrame())!
    return inside.evaluate((name) => getComputedStyle(document.documentElement).getPropertyValue(name).trim(), variable)
  }
}

/** how much one px of the wheel changes the zoom (Stage) */
const WHEEL = 0.01
