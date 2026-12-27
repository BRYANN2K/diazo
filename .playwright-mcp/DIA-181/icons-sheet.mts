/* Throwaway. Every icon of the table at its own size, on a light and on a dark ground, with its name. */
import { readFileSync } from 'node:fs'
import sharp from 'sharp'
import { BRAND_FILES } from '../../scripts/brand-images.ts'
const items: { name: string; data: Buffer; w: number; h: number }[] = []
for (const file of Object.keys(BRAND_FILES)) {
  const data = readFileSync(file)
  if (file.endsWith('.ico')) {
    for (let i = 0; i < data.readUInt16LE(4); i++) {
      const at = 6 + 16 * i, from = data.readUInt32LE(at + 12), size = data[at] || 256
      items.push({ name: `${file} (${size})`, data: data.subarray(from, from + data.readUInt32LE(at + 8)), w: size, h: size })
    }
  } else if (!file.endsWith('.icns')) {
    const png = await sharp(data).png().toBuffer({ resolveWithObject: true })
    items.push({ name: file, data: png.data, w: png.info.width, h: png.info.height })
  }
}
items.sort((a, b) => a.h - b.h)
const W = 2200, half = W, out: sharp.OverlayOptions[] = []
let x = 20, y = 20, row = 0
const words: string[] = []
const place: { x: number; y: number; it: (typeof items)[number] }[] = []
for (const it of items) {
  const cell = Math.max(it.w, 190) + 20
  if (x + cell > W) { x = 20; y += row + 44; row = 0 }
  place.push({ x, y, it }); row = Math.max(row, it.h); x += cell
}
const H = y + row + 60
for (const [n, ink] of [[0, '#0b0b0c'], [1, '#f4f4f5']] as const)
  for (const { x, y, it } of place) {
    out.push({ input: it.data, left: x, top: y + n * H })
    const parts = it.name.replace('desktop/src-tauri/', '').replace('ios/Doop/Assets.xcassets/', 'ios/').split(/(?<=\/)(?=[^/]+$)/)
    parts.forEach((part, i) => words.push(`<text x="${x}" y="${y + n * H + it.h + 13 + i * 13}" font-size="11" font-family="Helvetica, Arial, sans-serif" fill="${ink}">${part}</text>`))
  }
const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${half}" height="${H * 2}"><rect width="${W}" height="${H}" fill="#fff"/><rect y="${H}" width="${W}" height="${H}" fill="#1a1a1c"/>${words.join('')}</svg>`
await sharp(Buffer.from(svg)).composite(out).png({ palette: true, compressionLevel: 9 }).toFile('.playwright-mcp/DIA-181/icons-sheet.png')
