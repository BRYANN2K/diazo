import { describe, expect, it } from 'vitest'
import { nearest, stopWithTool, toolRow, toolStops, toolsWidth } from '../src/lib/barTools'

/* Where the tools of the bar are cut in a small room (docs/DESIGN.md, "The bar"). The
   places are written out here, as one would measure them on the approved screen: a tool
   is 36px, 2px from the next, and 17px from the next group with the line between. */

const TOOL = 36
const ROLES = {
  editor: { groups: [3, 5, 2], starts: [4, 42, 80, 133, 171, 209, 247, 285, 338, 376], width: 416 },
  commenter: { groups: [4], starts: [4, 42, 80, 118], width: 158 },
  viewer: { groups: [2], starts: [4, 42], width: 82 },
  guest: { groups: [2], starts: [4, 42], width: 82 },
}
/* Ask with its air: in English, and wider than its longest word */
const ASKS = [82, 125]

describe('the tools of the bar', () => {
  it.each(Object.entries(ROLES))('stand where the screen has them, for %s', (_, { groups, starts, width }) => {
    expect(toolRow(groups)).toEqual({ starts, width })
  })

  it('have no line for a group with nothing in it', () => {
    expect(toolRow([3, 0, 1])).toEqual(toolRow([3, 1]))
    expect(toolRow([0, 2])).toEqual(toolRow([2]))
  })

  /* 280 to 700 is every room there is for the whole bar, Ask included */
  for (const [role, { groups, starts, width }] of Object.entries(ROLES))
    for (const ask of role === 'editor' ? ASKS : [0])
      it(`are whole or cut in the middle of one, from 280 to 700px, for ${role}, with ${ask}px for Ask`, () => {
        const row = toolRow(groups)
        const halves = starts.map((start) => start + TOOL / 2)
        for (let room = 280; room <= 700; room++) {
          const told = `${room}px`
          const shows = toolsWidth(row, room - ask)
          expect(shows, told).toBeLessThanOrEqual(room - ask)
          const stops = toolStops(row, shows)
          if (width <= room - ask) {
            expect([shows, stops], told).toEqual([width, [0]])
            continue
          }
          expect([stops[0], stops.at(-1)], told).toEqual([0, width - shows])
          expect(stops, told).toEqual([...stops].sort((a, b) => a - b))
          /* the right edge at each stop but the last, the left edge at the last */
          for (const stop of stops.slice(0, -1)) expect(halves, `${told}, right edge`).toContain(stop + shows)
          expect(halves, `${told}, left edge`).toContain(stops.at(-1))
          /* each tool, with the ring of the keyboard, from anywhere */
          for (const [tool, start] of starts.entries())
            for (const from of [0, 57, width - shows]) {
              const at = stopWithTool(row, shows, tool, from)
              expect(at, `${told}, tool ${tool}`).toBeLessThanOrEqual(start - 4)
              expect(at + shows, `${told}, tool ${tool}`).toBeGreaterThanOrEqual(start + TOOL + 4)
              expect(at === from || stops.includes(at), `${told}, tool ${tool}`).toBe(true)
            }
        }
      })

  it('stay where they are for a tool that is whole already, or that the bar does not have', () => {
    const row = toolRow([3, 5, 2])
    expect(stopWithTool(row, 189, 1, 10)).toBe(10)
    expect(stopWithTool(row, 189, -1, 57)).toBe(57)
    expect(nearest([0, 57, 100], 70)).toBe(57)
  })
})
