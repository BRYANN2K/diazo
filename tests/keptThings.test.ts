import { describe, expect, it } from 'vitest'
import { giveIdsBack, keepIds, rememberThings } from '../server/keptThings.ts'
import { ELEMENT_ID_ATTR } from '../shared/elementId.ts'
import { readPage } from '../shared/pageThings.ts'
import { referenceTiming, timingWords } from './timeBudget.ts'

/** A page that is written again without the ids of its things: which ones get theirs back. */

const ID = 'button'.slice(0, 5) + '1' // six letters, as an id has
const at = (id: string) => ` ${ELEMENT_ID_ATTR}="${id}"`
const page = (body: string) => `<!doctype html><html><head><title>Home</title></head><body>${body}</body></html>`
const button = (words: string, id = '') => `<button class="cta"${id && at(id)}>${words}</button>`
/** What the page has of an id: the words of the thing that wears it, for each one. */
const wearers = (html: string, id: string) =>
  [...html.matchAll(new RegExp(`<[^>]*${ELEMENT_ID_ATTR}="${id}"[^>]*>([^<]*)`, 'g'))].map((m) => m[1])

const again = (before: string, after: string, ids = [ID]) => giveIdsBack(page(after), [page(before)], ids)

describe('giveIdsBack', () => {
  it('finds a thing at its place, and writes nothing else', () => {
    const out = again(`<h1>Tea</h1>${button('Buy', ID)}`, `<h1>Tea</h1>${button('Buy')}`)
    expect(out).toBe(page(`<h1>Tea</h1>${button('Buy', ID)}`))
  })

  it('finds a thing that moved, when the page has it once', () => {
    const out = again(`${button('Buy', ID)}<p>One</p>`, `<main><p>One</p><div>${button('Buy')}</div></main>`)
    expect(wearers(out, ID)).toEqual(['Buy'])
  })

  it('gives no id when two like things both moved', () => {
    const after = `<div>${button('Buy')}${button('Buy')}</div>`
    expect(again(`${button('Buy', ID)}${button('Buy')}`, after)).toBe(page(after))
  })

  it('tells two like things that did not move by their places', () => {
    const out = again(
      `<p>${button('Buy')}</p><i>${button('Buy', ID)}</i>`,
      `<p>${button('Buy')}</p><i>${button('Buy')}</i>`,
    )
    expect(out).toBe(page(`<p>${button('Buy')}</p><i>${button('Buy', ID)}</i>`))
  })

  it('does not put the comment on the twin of a thing that was deleted', () => {
    const after = button('Buy')
    expect(again(`${button('Buy', ID)}${button('Buy')}`, after)).toBe(page(after))
    expect(again(`${button('Buy')}${button('Buy', ID)}`, after)).toBe(page(after))
    /* a third one before them pushes the two */
    const pushed = `${button('Buy')}${button('Buy')}${button('Buy')}`
    expect(wearers(again(`<p></p>${button('Buy')}`, pushed), ID)).toEqual([])
  })

  it('follows the rows of a list written in another order', () => {
    const row = (words: string, id = '') => `<li${id && at(id)}>${words}</li>`
    const before = `<ul>${row('Tea', 'rowtea')}${row('Milk', 'rowmil')}${row('Rice', 'rowric')}</ul>`
    const out = again(before, `<ul>${row('Rice')}${row('Tea')}${row('Milk')}</ul>`, ['rowtea', 'rowmil', 'rowric'])
    expect(out).toBe(page(`<ul>${row('Rice', 'rowric')}${row('Tea', 'rowtea')}${row('Milk', 'rowmil')}</ul>`))
  })

  it('does not take one that says something else, or looks different, for the thing', () => {
    for (const after of [button('Sell'), '<button class="cta big">Buy</button>', '<a class="cta">Buy</a>'])
      expect(again(button('Buy', ID), after)).toBe(page(after))
  })

  it('leaves a page that kept its ids as it is, and never writes an id twice', () => {
    const kept = `<div>${button('Buy')}</div>${button('Buy', ID)}`
    expect(again(button('Buy', ID), kept)).toBe(page(kept))
  })

  it('knows a like thing that kept its own id, so the other one is the thing', () => {
    const before = `${button('Buy', ID)}${button('Buy', 'other1')}`
    const out = again(before, `<p>${button('Buy', 'other1')}</p>${button('Buy')}`)
    expect(out).toBe(page(`<p>${button('Buy', 'other1')}</p>${button('Buy', ID)}`))
  })

  it('takes the place of an id that is new, and of none that was there before', () => {
    expect(again(button('Buy', ID), button('Buy', 'fresh1'))).toBe(page(button('Buy', ID)))
    const other = `<p>${button('Buy', 'other1')}</p>`
    expect(again(`${button('Buy', ID)}${other}`, other)).toBe(page(other))
  })

  it('reads attributes in any order, in odd markup and in a drawing', () => {
    const before = `<img src=/a/b/ alt="Tea"${at(ID)}><svg><path d="M0 0"${at('shape1')} fill="red"/></svg>`
    const out = again(before, `<svg><path fill="red" d="M0 0"/></svg><img alt="Tea" src=/a/b/>`, [ID, 'shape1'])
    expect([...readPage(out).ids].sort()).toEqual([ID, 'shape1'].sort())
  })

  it('gives back an id that a hand wrote, whatever is in it, and tells its twins by theirs', () => {
    const hero = ` ${ELEMENT_ID_ATTR}=" hero-cta "`
    const cta = `<button class="cta"${hero}>Buy</button>`
    expect(again(cta, `<p>${button('Buy')}</p>`, ['hero-cta'])).toBe(page(`<p>${button('Buy', 'hero-cta')}</p>`))
    /* the twin kept its own, so the other one is the thing; the thing gone, the twin is not it */
    const both = `${button('Buy', 'hero-cta')}${button('Buy', 'foot-cta')}`
    const out = again(both, `<p>${button('Buy', 'foot-cta')}</p>${button('Buy')}`, ['hero-cta'])
    expect(out).toBe(page(`<p>${button('Buy', 'foot-cta')}</p>${button('Buy', 'hero-cta')}`))
    const alone = `<p>${button('Buy', 'foot-cta')}</p>`
    expect(again(both, alone, ['hero-cta'])).toBe(page(alone))
    /* it stays one value, and writes nothing else in the page */
    const odd = `a"b&c<d`
    const written = `<button ${ELEMENT_ID_ATTR}='a"b&amp;c<d' class="cta">Buy</button>`
    const back = again(written, button('Buy'), [odd])
    expect([...readPage(back).ids]).toEqual([odd])
    expect(back).toBe(page(button('Buy', 'a&quot;b&amp;c&lt;d')))
  })

  it('leaves the id that somebody wrote in place of one written by hand', () => {
    for (const other of ['buy-now', 'button']) {
      const after = button('Buy', other)
      expect(again(button('Buy', 'hero-cta'), after, ['hero-cta'])).toBe(page(after))
      const without = keepIds(page('<p>Soon</p>'), [page(button('Buy', 'hero-cta'))], ['hero-cta'])
      expect(keepIds(page(after), [without], ['hero-cta'])).toBe(page(after))
    }
  })

  it('gives no id back that several things had: nothing says which one is meant', () => {
    const after = `<i>${button('Buy')}</i>${button('Sell')}`
    expect(again(`${button('Buy', 'hero-cta')}${button('Sell', 'hero-cta')}`, after, ['hero-cta'])).toBe(page(after))
  })

  it('finds a thing deep in its page, and leaves alone a page deeper than any browser shows', () => {
    const deep = (levels: number, inner: string) => '<b>'.repeat(levels) + inner
    expect(readPage(again(deep(900, button('Buy', ID)), deep(900, button('Buy')))).ids.has(ID)).toBe(true)
    const tooDeep = deep(9_000, button('Buy'))
    expect(again(deep(9_000, button('Buy', ID)), tooDeep)).toBe(page(tooDeep))
  })
})

describe('keepIds', () => {
  const twice = ['keepa1', 'keepb1']
  it('remembers a thing that left, for a page that has it again later', () => {
    const [id] = twice as [string]
    const without = keepIds(page('<p>Soon</p>'), [page(button('Buy', id))], [id])
    expect(without).toBe(page('<p>Soon</p>'))
    const back = keepIds(page(`<p>Soon</p>${button('Buy')}`), [without], [id])
    expect(wearers(back, id)).toEqual(['Buy'])
  })

  it('remembers one whose id was written by hand, and knows its twin by its own', () => {
    const [id, twin] = ['hero-cta', 'foot-cta']
    const both = page(`${button('Buy', twin)}${button('Buy', ` ${id} `)}`)
    const without = keepIds(page(button('Buy', twin)), [both], [id])
    expect(without).toBe(page(button('Buy', twin)))
    const back = keepIds(page(`${button('Buy', twin)}<p>${button('Buy')}</p>`), [without], [id])
    expect(back).toBe(page(`${button('Buy', twin)}<p>${button('Buy', id)}</p>`))
  })

  it('does not tell twins apart from memory', () => {
    const id = twice[1]!
    rememberThings(page(`${button('Buy', id)}${button('Buy')}`), [id])
    const after = page(`${button('Buy')}${button('Buy')}`)
    expect(keepIds(after, [page('')], [id])).toBe(after)
  })
})

const DEEP = '<b>'.repeat(900)
const BOLDS = `<p>${Array.from({ length: 900 }, (_, i) => `<b a=${i}>`).join('')}</p>${'<p>x</p>'.repeat(100_000)}`

/* a page is read once for each state of it, so each run has pages that nobody read */
let runs = 0
const fresh = (html: string) => `${html}<!-- ${runs++} -->`

describe('the time a write takes', () => {
  it('stays small with 200 comments on a page of 5,000 elements', async () => {
    const rows = (withIds: boolean) =>
      Array.from({ length: 1_250 }, (_, i) => {
        const id = withIds && i < 200 ? at(`r${String(i).padStart(5, '0')}`) : ''
        return `<div class="row"><p${id}>Row ${i}</p><span><b>${i}</b></span></div>`
      }).join('')
    const ids = Array.from({ length: 200 }, (_, i) => `r${String(i).padStart(5, '0')}`)
    const [after, before] = [page(rows(false)), page(rows(true))]
    expect(giveIdsBack(after, [before], ids)).toBe(before)
    const timing = await referenceTiming(() => giveIdsBack(fresh(after), [fresh(before)], ids))
    console.log(`5,000 elements, 200 lost ids: ${timingWords(timing)}`)
    expect(timing.ms, timingWords(timing)).toBeLessThan(75)
  }, 30_000)

  /* 3 MB is the most a page may have. The budget is about two and a half times what it takes */
  it.each([
    ['side by side', 650, '<i></i>'.repeat(60_000), '<i></i>'.repeat(60_000)],
    [
      'side by side, as deep as a page may be',
      2_000,
      DEEP + '<i></i>'.repeat(190_000),
      DEEP + '<i></i>'.repeat(190_000),
    ],
    ['made again in each paragraph', 400, `<i></i>${BOLDS}`, BOLDS],
    ['one in the other', 400, '<div>'.repeat(500_000), '<div>'.repeat(500_000)],
    ['one in the other, with words', 400, '<div>x'.repeat(500_000), `<p></p>${'<div>x'.repeat(500_000)}`],
  ])(
    'is bounded for thousands of like things %s',
    async (like, budget, before, after) => {
      const tag = before.includes('<i>') ? 'i' : 'div'
      const marked = page(before.replace(`<${tag}>`, `<${tag}${at(ID)}>`))
      const written = page(after)
      const timing = await referenceTiming(() => keepIds(fresh(written), [fresh(marked)], [ID]), { maxRuns: 3 })
      console.log(`like things ${like}: ${timingWords(timing)}`)
      expect(timing.ms, timingWords(timing)).toBeLessThan(budget)
    },
    60_000,
  )
})
