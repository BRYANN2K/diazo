import { describe, expect, it } from 'vitest'
import { noticesBottom } from '../src/hooks/use-notice-lift'

/* px from the bottom and from the right edge of a window 900px high */
const NOTICE = { up: 0, width: 300, height: 36 }
const CARD = { up: 58, width: 320, height: 200 }
const line = { bottom: 72, top: 104, right: 200, left: 700 }
const chip = { bottom: 116, top: 148, right: 400, left: 540 }
const cards = { bottom: 116, top: 264, right: 280, left: 620 }
const place = (sizes: (typeof NOTICE)[], boxes: (typeof line)[], height = 900) =>
  noticesBottom(60, 24, sizes, boxes, height)

describe('where the notices stand', () => {
  it('is the corner with nothing beside them', () => {
    expect(place([NOTICE], [])).toBe(60)
    expect(place([NOTICE], [chip])).toBe(60)
    expect(place([{ ...NOTICE, width: 176 }], [line])).toBe(60)
  })

  it('is 12px over what one of them would lie on, and clear of all the rest', () => {
    expect(place([NOTICE], [line])).toBe(116)
    /* the chip is too far to the left to matter, the cards are not */
    expect(place([NOTICE], [line, chip, cards])).toBe(276)
  })

  it('is the lowest place that suits both: the card stands higher than the notices', () => {
    expect(place([CARD], [line])).toBe(60)
    expect(place([CARD], [cards])).toBe(218)
    expect(place([NOTICE, CARD], [line, cards])).toBe(276)
  })

  it('is the corner in a window too low for anything else', () => {
    expect(place([NOTICE, CARD], [line, cards], 500)).toBe(60)
  })
})
