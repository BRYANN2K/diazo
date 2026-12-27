import type { Page } from 'puppeteer-core'
import sharp from 'sharp'

export type Clip = { x: number; y: number; width: number; height: number }

/** What is on the screen, pixel by pixel, as `#rrggbb`: rows from the top, each from the left. */
export async function screenPixels(page: Page, clip: Clip): Promise<string[][]> {
  /* past the window, each picture gives the page another size: on a slow machine a frame
     is still blank in it, every time one asks */
  const png = await page.screenshot({ clip, type: 'png', captureBeyondViewport: false })
  const { data, info } = await sharp(png).removeAlpha().raw().toBuffer({ resolveWithObject: true })
  return Array.from({ length: info.height }, (_, y) =>
    Array.from({ length: info.width }, (_, x) => {
      const at = (y * info.width + x) * 3
      return `#${data.subarray(at, at + 3).toString('hex')}`
    }),
  )
}

export const countOf = (pixels: string[][], colour: string) => pixels.flat().filter((one) => one === colour).length

/** The tag with the size of what is picked, as it is drawn: the box one sees, the air around its
 *  words, and how far its corners are cut. `scale` is the device pixels of a CSS pixel. */
export async function sizeTagOnScreen(page: Page, selector: string, scale: number) {
  await page.waitForSelector(selector)
  const read = await page.$eval(selector, (el) => {
    const words = document.createRange()
    words.selectNodeContents(el)
    const [box, text] = [el.getBoundingClientRect(), words.getBoundingClientRect()]
    return {
      box: { x: box.x, y: box.y, width: box.width, height: box.height },
      air: [text.left - box.left, box.right - text.right].map((side) => Math.round(side * 10) / 10),
      type: parseFloat(getComputedStyle(el).fontSize) * (box.width / (el as HTMLElement).offsetWidth),
    }
  })
  const pixels = await screenPixels(page, read.box)
  const black = '#0b0b0c'
  /* the middle of the left air has no words, so its black goes from the top to the bottom */
  const column = pixels.map((row) => row[3 * scale]!)
  return {
    height: Math.round(column.filter((one) => one === black).length / scale),
    air: read.air,
    type: Math.round(read.type),
    corner: pixels[0]!.indexOf(black) / scale,
  }
}
