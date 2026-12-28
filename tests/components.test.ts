import { beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('../server/db/persist.ts', () => ({
  saveCanvas: () => {},
  saveFrame: () => {},
  saveActivity: () => {},
  saveFrameVersion: () => {},
  saveTask: () => {},
  saveComponent: () => {},
  deleteComponent: () => {},
}))

import { store } from '../server/store.ts'
import * as actions from '../server/actions.ts'
import { blankComponent, contextFor } from '../server/components.ts'
import { compactDocument } from '../server/componentEngine.ts'
import {
  changeInstances,
  createComponentFromElement,
  createComponentFromHtml,
  deleteComponent,
  findComponentCandidates,
  importComponent,
  lookalikesIn,
  restoreComponentVersion,
  updateComponent,
} from '../server/componentActions.ts'
import { findBrowserPath } from '../server/screenshot.ts'
import { trySliders } from '../server/sliderTrial.ts'
import { COMPONENT_ATTR, INSTANCE_ATTR, type ComponentDef } from '../shared/components.ts'
import { readSliders, writeSlider, type NumberSlider, type SliderStamps } from '../shared/sliders.ts'
import type { Actor, ServerMessage } from '../shared/types.ts'
import { pagePerTest } from './browser'

const actor = { name: 'Tester', kind: 'user', color: '#000', clientId: 'x' } as unknown as Actor

const doc = (body: string, css = '') =>
  `<!doctype html><html><head><style>${css}</style></head><body>${body}</body></html>`

const BUTTON_CSS = `body { font-family: Inter; color: #111 }
:root { --accent: #0a7; --unused: 1 }
.btn { background: var(--accent); padding: 8px }
.btn[data-tone="ghost"] { background: none }
.page .btn:hover { opacity: .8 }
.other { color: red }`

/** A main button on one frame; returns everything a test needs. */
function setup() {
  const canvas = store.createCanvas('components test')
  const def = blankComponent({
    name: 'Button',
    by: 'Tester',
    props: [{ name: 'tone', type: 'enum', options: ['primary', 'ghost'], default: 'primary' }],
  })
  store.saveComponent(canvas.id, def)
  const mainFrame = actions.createFrame(canvas.id, { name: 'Main', html: '' }, actor)!
  actions.updateFrame(
    mainFrame.id,
    {
      html: doc(
        `<main class="page"><button class="btn" ${COMPONENT_ATTR}="${def.id}"><span class="icon" data-doop-if="icon">★</span><span class="label" data-doop-prop="label">Buy now</span></button></main>`,
        BUTTON_CSS,
      ),
    },
    actor,
  )
  const page = actions.createFrame(canvas.id, { name: 'Page', html: '' }, actor)!
  return { canvas, def, mainFrame, page }
}

const current = (canvasId: string, id: string) => store.getComponents(canvasId).find((d) => d.id === id)!
const framed = (id: string) => store.getFrame(id)!.html

describe('a main element', () => {
  it('becomes a template with keys, props and only the CSS it uses', () => {
    const { canvas, def } = setup()
    const saved = current(canvas.id, def.id)
    expect(saved.rev).toBe(1)
    expect(saved.template).not.toContain(COMPONENT_ATTR)
    expect(saved.template).toContain('data-doop-part')
    expect(saved.props.map((p) => p.name).sort()).toEqual(['icon', 'label', 'tone'])
    expect(saved.css).toContain('.btn')
    expect(saved.css).not.toContain('.other')
    expect(saved.css).toContain('--accent: #0a7')
    expect(saved.css).not.toContain('--unused')
    /* an ancestor outside the main is cut; the hover rule survives */
    expect(saved.css).not.toContain('.page')
    expect(saved.css).toContain(':hover')
    /* the frame's inherited type goes along */
    expect(saved.css).toContain('font-family: Inter')
    expect(saved.css).toContain(`[${INSTANCE_ATTR}="${def.id}"]`)
  })

  it('copied elsewhere is an instance, not a second main', () => {
    const { canvas, def, mainFrame, page } = setup()
    const mainHtml = /<button[\s\S]*<\/button>/.exec(framed(mainFrame.id))![0]
    actions.updateFrame(page.id, { html: doc(mainHtml) }, actor)
    expect(framed(page.id)).toContain(`${INSTANCE_ATTR}="${def.id}"`)
    expect(framed(page.id)).not.toContain(`${COMPONENT_ATTR}="`)
    expect(current(canvas.id, def.id).mainFrameId).toBe(mainFrame.id)
  })
})

describe('<doop-use>', () => {
  it('expands to full markup with props, enum on the root and CSS in the head', () => {
    const { def, page } = setup()
    actions.updateFrame(
      page.id,
      { html: doc(`<doop-use component="button" label="Sign up" tone="ghost"/><p>after</p>`) },
      actor,
    )
    const html = framed(page.id)
    expect(html).toContain('Sign up')
    expect(html).toContain('data-tone="ghost"')
    expect(html).toContain(`data-doop-component-css="${def.id}"`)
    expect(html).toContain('<p>after</p>')
    expect(html).not.toContain('doop-use')
    /* `icon` has no value here and defaults true: conditions see the default */
    expect(html).toContain('★')
    expect(actions.takeComponentIssues(page.id)).toEqual([])
  })

  it('reports what it could not do instead of guessing', () => {
    const { page } = setup()
    actions.updateFrame(
      page.id,
      {
        html: doc(
          `<doop-use component="Buton"></doop-use><doop-use component="Button" tone="neon" lable="x"></doop-use>`,
        ),
      },
      actor,
    )
    const messages = actions.takeComponentIssues(page.id).map((issue) => issue.message)
    expect(messages.some((m) => m.includes('no component “Buton”'))).toBe(true)
    expect(messages.some((m) => m.includes('primary | ghost'))).toBe(true)
    expect(messages.some((m) => m.includes('no prop “lable”') && m.includes('label'))).toBe(true)
  })

  it('survives a table, where a parser would throw it out', () => {
    const { canvas, page } = setup()
    const row = blankComponent({ name: 'Row', by: 'Tester' })
    store.saveComponent(canvas.id, row)
    const mainFrame = actions.createFrame(canvas.id, { name: 'RowMain', html: '' }, actor)!
    actions.updateFrame(
      mainFrame.id,
      {
        html: doc(
          `<table><tbody><tr ${COMPONENT_ATTR}="${row.id}"><td data-doop-prop="cell">x</td></tr></tbody></table>`,
        ),
      },
      actor,
    )
    actions.updateFrame(
      page.id,
      { html: doc(`<table><tbody><doop-use component="Row" cell="A"></doop-use></tbody></table>`) },
      actor,
    )
    expect(framed(page.id)).toMatch(/<tbody><tr[^>]*><td[^>]*>A<\/td><\/tr><\/tbody>/)
  })

  it('round-trips: compact, write back, same document', () => {
    const { canvas, page } = setup()
    actions.updateFrame(
      page.id,
      { html: doc(`<doop-use component="Button" label="One" tone="ghost" id="abc123"></doop-use>`) },
      actor,
    )
    const full = framed(page.id)
    const compact = compactDocument(full, contextFor(canvas.id))
    expect(compact).toContain('<doop-use component="Button" id="abc123" label="One" tone="ghost"></doop-use>')
    expect(compact).not.toContain('data-doop-part')
    expect(compact).not.toContain('.btn')
    expect(compact.length).toBeLessThan(full.length / 2)
    actions.updateFrame(page.id, { html: compact }, actor)
    expect(framed(page.id)).toBe(full)
  })
})

describe('propagation', () => {
  it('reaches every instance and keeps props and overrides', () => {
    const { canvas, def, mainFrame, page } = setup()
    actions.updateFrame(
      page.id,
      { html: doc(`<doop-use component="Button" label="Keep me" id="abc123"></doop-use>`) },
      actor,
    )
    const edited = framed(page.id).replace('<button class="btn"', '<button class="btn" title="mine"')
    actions.updateFrame(page.id, { html: edited }, actor)
    expect(framed(page.id)).toContain('title="mine"')

    const newMain = framed(mainFrame.id)
      .replace('<span class="label"', '<em class="new">new</em><span class="label"')
      .replace('background: var(--accent)', 'background: rebeccapurple')
    actions.updateFrame(mainFrame.id, { html: newMain }, actor)

    expect(current(canvas.id, def.id).rev).toBe(2)
    const html = framed(page.id)
    expect(html).toContain('class="new"')
    expect(html).toContain('Keep me')
    expect(html).toContain('title="mine"')
    expect(html).toContain('rebeccapurple')
    expect(html).toContain('data-doop-rev="2"')
  })

  it('withdraws sign-off on a frame that changed', () => {
    const { mainFrame, page } = setup()
    actions.updateFrame(page.id, { html: doc(`<doop-use component="Button"></doop-use>`) }, actor)
    actions.setFrameApproval(page.id, true, { id: 'u', name: 'Reviewer' })
    actions.updateFrame(mainFrame.id, { html: framed(mainFrame.id).replace('Buy now', 'Buy today') }, actor)
    expect(store.getFrame(page.id)!.approval?.status).toBe('needs_review')
  })

  it('does not treat a stale save as overrides: it merges', () => {
    const { mainFrame, page } = setup()
    actions.updateFrame(page.id, { html: doc(`<doop-use component="Button" label="Mine"></doop-use>`) }, actor)
    /* a client still holding revision 1 ... */
    const stale = framed(page.id)
    /* ... while the main moves on */
    actions.updateFrame(
      mainFrame.id,
      { html: framed(mainFrame.id).replace('<button class="btn"', '<button class="btn fresh"') },
      actor,
    )
    /* ... saves with one real edit */
    actions.updateFrame(page.id, { html: stale.replace('</span></button>', '</span></button><p>added</p>') }, actor)
    const html = framed(page.id)
    expect(html).toContain('btn fresh')
    expect(html).toContain('<p>added</p>')
    expect(html).toContain('data-doop-rev="2"')
    expect(html).not.toContain('data-doop-overrides')
  })

  it('catches instances up when a nested component changes', () => {
    const { canvas, mainFrame, page } = setup()
    const card = blankComponent({ name: 'Card', by: 'Tester' })
    store.saveComponent(canvas.id, card)
    const cardFrame = actions.createFrame(canvas.id, { name: 'CardMain', html: '' }, actor)!
    actions.updateFrame(
      cardFrame.id,
      {
        html: doc(
          `<div class="card" ${COMPONENT_ATTR}="${card.id}"><h2>Title</h2><doop-use component="Button" label="Inside"></doop-use></div>`,
        ),
      },
      actor,
    )
    actions.updateFrame(page.id, { html: doc(`<doop-use component="Card"></doop-use>`) }, actor)
    expect(framed(page.id)).toContain('Inside')
    actions.updateFrame(
      mainFrame.id,
      { html: framed(mainFrame.id).replace('<button class="btn"', '<button class="btn nested-fresh"') },
      actor,
    )
    expect(framed(page.id)).toContain('nested-fresh')
    expect(framed(page.id)).toContain('Inside')
  })
})

describe('edits inside an instance', () => {
  function placed() {
    const made = setup()
    actions.updateFrame(made.page.id, { html: doc(`<doop-use component="Button" id="abc123"></doop-use>`) }, actor)
    return made
  }

  it('route to the prop when the element is bound', () => {
    const { page } = placed()
    actions.updateFrame(page.id, { html: framed(page.id).replace('Buy now', 'Changed') }, actor)
    expect(framed(page.id)).toMatch(/data-doop-props="[^"]*label[^"]*Changed/)
    expect(framed(page.id)).not.toContain('data-doop-overrides')
  })

  it('route to the enum when its root attribute changes', () => {
    const { page } = placed()
    actions.updateFrame(page.id, { html: framed(page.id).replace('data-tone="primary"', 'data-tone="ghost"') }, actor)
    expect(framed(page.id)).toMatch(/data-doop-props="[^"]*tone[^"]*ghost/)
  })

  it('keep style changes per property and drop one set back to the template', () => {
    const { page } = placed()
    const styled = framed(page.id).replace('<button class="btn"', '<button style="color: red; margin: 2px" class="btn"')
    actions.updateFrame(page.id, { html: styled }, actor)
    expect(framed(page.id)).toContain('data-doop-overrides')
    const back = framed(page.id).replace(/ style="[^"]*"/, '')
    actions.updateFrame(page.id, { html: back }, actor)
    expect(framed(page.id)).not.toContain('data-doop-overrides')
  })

  it('hide a deleted element instead of cutting the link', () => {
    const { def, mainFrame, page } = placed()
    actions.updateFrame(page.id, { html: framed(page.id).replace(/<span class="icon"[^>]*>★<\/span>/, '') }, actor)
    const html = framed(page.id)
    expect(html).toContain(`${INSTANCE_ATTR}="${def.id}"`)
    expect(html).not.toContain('★')
    expect(html).toContain('hidden')
    /* and it stays hidden through an update */
    actions.updateFrame(mainFrame.id, { html: framed(mainFrame.id).replace('★', '☆') }, actor)
    expect(framed(page.id)).not.toContain('☆')
  })

  it('keep a structural change on that element alone, still linked', () => {
    const { def, mainFrame, page } = placed()
    actions.updateFrame(
      page.id,
      { html: framed(page.id).replace('</span></button>', '</span><b>extra</b></button>') },
      actor,
    )
    expect(framed(page.id)).toContain('<b>extra</b>')
    expect(framed(page.id)).toContain(`${INSTANCE_ATTR}="${def.id}"`)
    actions.updateFrame(
      mainFrame.id,
      { html: framed(mainFrame.id).replace('<button class="btn"', '<button class="btn outer-fresh"') },
      actor,
    )
    expect(framed(page.id)).toContain('outer-fresh')
    expect(framed(page.id)).toContain('<b>extra</b>')
  })

  it('leave an unchanged document byte-identical', () => {
    const { page } = placed()
    const before = framed(page.id)
    actions.updateFrame(page.id, { html: before }, actor)
    expect(framed(page.id)).toBe(before)
  })
})

describe('slots', () => {
  it('hold instance content through updates, nested instances included', () => {
    const { canvas, page } = setup()
    const card = blankComponent({ name: 'Card', by: 'Tester' })
    store.saveComponent(canvas.id, card)
    const cardFrame = actions.createFrame(canvas.id, { name: 'CardMain', html: '' }, actor)!
    actions.updateFrame(
      cardFrame.id,
      {
        html: doc(
          `<section ${COMPONENT_ATTR}="${card.id}"><h2 data-doop-prop="title">T</h2><div data-doop-slot="actions" data-doop-slot-suggest="Button"></div></section>`,
        ),
      },
      actor,
    )
    expect(current(canvas.id, card.id).slots).toEqual([{ name: 'actions', suggested: ['Button'] }])
    actions.updateFrame(
      page.id,
      {
        html: doc(
          `<doop-use component="Card" title="Hi"><doop-use slot="actions" component="Button" label="In slot"></doop-use></doop-use>`,
        ),
      },
      actor,
    )
    const html = framed(page.id)
    expect(html).toContain('In slot')
    expect(html).not.toContain('doop-use')
    const compact = compactDocument(html, contextFor(canvas.id))
    expect(compact).toContain('<template slot="actions">')
    expect(compact).toContain('label="In slot"')

    actions.updateFrame(cardFrame.id, { html: framed(cardFrame.id).replace('<h2 ', '<h2 class="fresh" ') }, actor)
    const after = framed(page.id)
    expect(after).toContain('class="fresh"')
    expect(after).toContain('In slot')
  })
})

describe('losing things', () => {
  it('a main removed leaves its instances working, and undo gives it back', () => {
    const { canvas, def, mainFrame, page } = setup()
    actions.updateFrame(page.id, { html: doc(`<doop-use component="Button"></doop-use>`) }, actor)
    const withMain = framed(mainFrame.id)
    actions.updateFrame(mainFrame.id, { html: doc('<p>gone</p>') }, actor)
    expect(current(canvas.id, def.id).mainFrameId).toBeNull()
    expect(framed(page.id)).toContain('Buy now')
    actions.updateFrame(mainFrame.id, { html: withMain }, actor)
    expect(current(canvas.id, def.id).mainFrameId).toBe(mainFrame.id)
  })

  it('refuses a component inside itself', () => {
    const { canvas } = setup()
    const box = blankComponent({ name: 'Box', by: 'Tester' })
    store.saveComponent(canvas.id, box)
    const frame = actions.createFrame(canvas.id, { name: 'BoxMain', html: '' }, actor)!
    actions.updateFrame(frame.id, { html: doc(`<div ${COMPONENT_ATTR}="${box.id}"><p>x</p></div>`) }, actor)
    const before = current(canvas.id, box.id).rev
    actions.updateFrame(
      frame.id,
      { html: framed(frame.id).replace('</p>', `</p><doop-use component="Box"></doop-use>`) },
      actor,
    )
    expect(current(canvas.id, box.id).rev).toBe(before)
    expect(actions.takeComponentIssues(frame.id).some((i) => i.code === 'nesting_cycle')).toBe(true)
  })

  it('tells an agent when a rewrite dropped instances', () => {
    const { page } = setup()
    actions.updateFrame(page.id, { html: doc(`<doop-use component="Button"></doop-use>`) }, actor)
    actions.updateFrame(page.id, { html: doc('<button>flat</button>') }, actor)
    expect(actions.takeComponentIssues(page.id).some((i) => i.code === 'instance_removed')).toBe(true)
  })
})

describe('hostile markup', () => {
  const deep = (depth: number, inner: string) => `${'<div>'.repeat(depth)}${inner}${'</div>'.repeat(depth)}`

  it('saves markup nested past the call stack, around a component or inside a main', () => {
    const { canvas, def, page } = setup()
    const around = doc(deep(20_000, `<doop-use component="Button"></doop-use>`))
    expect(actions.updateFrame(page.id, { html: around }, actor)).toBeDefined()
    expect(lookalikesIn(store.getFrame(page.id)!)).toEqual([])
    expect(findComponentCandidates(store.getCanvas(canvas.id)!).length).toBeGreaterThanOrEqual(0)

    const main = actions.createFrame(canvas.id, { name: 'Deep', html: '' }, actor)!
    const before = current(canvas.id, def.id).rev
    const inside = doc(`<div ${COMPONENT_ATTR}="${def.id}">${deep(20_000, 'x')}</div>`)
    expect(actions.updateFrame(main.id, { html: inside }, actor)).toBeDefined()
    expect(current(canvas.id, def.id).rev).toBe(before)
    // about six seconds alone, and past thirty when the whole suite is running
  }, 120_000)
})

describe('streaming', () => {
  it('renders instances chunk by chunk and settles the head at the end', () => {
    const { def, page } = setup()
    actions.appendFrameHtml(page.id, '<!doctype html><html><head><title>x</title></head><body>', actor, { start: true })
    actions.appendFrameHtml(page.id, '<doop-use component="Button" label="Streamed"></doop-use>', actor)
    expect(framed(page.id)).toContain('Streamed')
    actions.appendFrameHtml(page.id, '</body></html>', actor, { done: true })
    const html = framed(page.id)
    expect(html.indexOf(`data-doop-component-css="${def.id}"`)).toBeLessThan(html.indexOf('</head>'))
    expect(html.match(/data-doop-component-css=/g)).toHaveLength(1)
  })
})

beforeEach(() => {
  for (const c of store.allCanvases()) store.canvases.delete(c.id)
})

describe('a component made in a frame with sliders', () => {
  const water = '<style data-doop-slider="Water" data-min="0" data-max="100" data-step="1">:root{--water:20}</style>'
  /* a word may hold what looks like the end of a string, or the start of a comment */
  const word = String.raw`<style data-doop-slider="Sign" data-kind="word">:root{--sign:"/* a; } b\\"}</style>`

  it('leaves the sliders as they were written, when it is made and when it is refreshed', () => {
    const canvas = store.createCanvas('sliders')
    const def = blankComponent({ name: 'Lake', by: 'Tester' })
    store.saveComponent(canvas.id, def)
    const main = actions.createFrame(canvas.id, { name: 'Main', html: '' }, actor)!
    const css = '<style>.lake{height:calc(var(--water) * 1px)} .lake::after{content:var(--sign)}</style>'
    const body = `<div class="lake" ${COMPONENT_ATTR}="${def.id}"></div><doop-use component="lake"/>`
    actions.updateFrame(
      main.id,
      { html: `<!doctype html><html><head>${water}${word}${css}</head><body>${body}</body></html>` },
      actor,
    )
    expect(framed(main.id)).toContain(`<head>${water}${word}<style>`)
    expect(current(canvas.id, def.id).css).toContain(String.raw`--sign: "/* a; } b\\"`)
    expect(current(canvas.id, def.id).css).toContain('height:calc(var(--water) * 1px)')

    actions.updateFrame(main.id, { html: framed(main.id).replace('* 1px', '* 2px') }, actor)
    expect(framed(main.id)).toContain(`<head>${water}${word}<style>`)
  })
})

const corners = (value: number, more = '') =>
  `<style data-doop-slider="Corners" data-min="0" data-max="40" data-step="1"${more}>:root{--corners:${value}}</style>`
const CARD_CSS = `:root{--gap:calc(var(--corners) * 2px)}
.card{border-radius:calc(var(--corners) * 1px);padding:var(--gap)}`
const card = (id: string) => `<div class="card" data-doop-id="${id}"><b>Plan</b></div>`
const page = (head: string, body: string) => `<!doctype html><html><head>${head}</head><body>${body}</body></html>`
const USE = '<doop-use component="Card"></doop-use>'

/** Three cards of one frame made one component, and a frame without the slider that uses it. */
function cards({ slider = corners(16), css = CARD_CSS, one = card } = {}) {
  const canvas = store.createCanvas('cards')
  const html = page(`${slider}<style>${css}</style>`, one('aaaaaa') + one('bbbbbb') + one('cccccc'))
  const prices = actions.createFrame(canvas.id, { name: 'Prices', html }, actor)!.id
  const id = makeCard(canvas.id, prices)
  const other = addFrame(canvas.id, page('', USE))
  return { canvasId: canvas.id, id, prices, other }
}
type Cards = ReturnType<typeof cards>

const makeCard = (canvasId: string, frameId: string, name = 'Card') =>
  createComponentFromElement(canvasId, { name, frameId, element: 'aaaaaa', replaceMatching: true }, actor).component.id
const addFrame = (canvasId: string, html: string) => actions.createFrame(canvasId, { name: 'Another', html }, actor)!.id
const cardOf = ({ canvasId, id }: Pick<Cards, 'canvasId' | 'id'>) => current(canvasId, id)
const edit = (frameId: string, from: string, to: string) => {
  expect(framed(frameId)).toContain(from)
  actions.updateFrame(frameId, { html: framed(frameId).replace(from, to) }, actor)
}
const pull = (frameId: string, value: string, stamps = { setBy: 'account' } as SliderStamps) =>
  actions.updateFrame(frameId, { html: writeSlider(framed(frameId), '--corners', value, stamps)! }, actor)

/** What the stylesheets of components keep for sliders in this HTML. */
const keptIn = (html: string) =>
  [...html.matchAll(/:where\(:root \[data-doop-(?:instance|detached)[^{]*\{([^}]*)\}/g)].map((match) => match[1])

/** Everything the room hears while `work` runs. */
function heard(work: () => void): ServerMessage[] {
  const messages: ServerMessage[] = []
  actions.wire(
    (_canvas, message) => messages.push(message),
    () => {},
  )
  work()
  actions.wire(
    () => {},
    () => {},
  )
  return messages
}

/** The component as the server wrote it before one followed a slider: the value among the copied ones. */
function madeBefore(made: Cards) {
  const def = cardOf(made)
  const rule = `:where([${INSTANCE_ATTR}="${def.id}"]) {--gap: calc(var(--corners) * 2px); --corners: 16}`
  const css = def.css.replace(/:where\(\[[^{]*\{--gap[^}]*\}/, rule).replace(/:where\(:root \[[^{]*\{[^}]*\}\n/, '')
  expect(css).toContain(rule)
  const old: ComponentDef = { ...def, css, rawCss: def.rawCss.replace(/:where\(:root\) (\{[^}]*\})/, ':root $1') }
  store.saveComponent(made.canvasId, old)
  for (const frame of [made.prices, made.other]) actions.updateFrame(frame, { html: framed(frame) }, actor)
  expect(framed(made.prices)).toContain(rule)
  return old
}

describe('a component made beside a slider', () => {
  it('sets nothing over the slider of its frame, and keeps the value where there is none', () => {
    const made = cards()
    const html = framed(made.prices)
    expect(html.match(/ data-doop-instance="/g)).toHaveLength(2)
    expect(html.match(/--corners:/g)).toHaveLength(1)
    /* what reads the slider is set on each instance, where it reads it again */
    expect(html).toContain('{--gap: calc(var(--corners) * 2px)}')
    expect(keptIn(framed(made.other))).toEqual(['--corners: 16'])
  })

  it('keeps twenty values one after the other in one frame, and nothing else', () => {
    const made = cards()
    for (const id of [made.prices, made.other]) actions.setFrameApproval(id, true, { id: 'u', name: 'Reviewer' })
    const [def, other] = [cardOf(made), store.getFrame(made.other)!]
    const messages = heard(() => {
      for (let value = 20; value < 40; value++) pull(made.prices, String(value))
    })
    expect(readSliders(framed(made.prices)).sliders[0]!.text).toBe('39')
    expect(cardOf(made)).toBe(def)
    expect(store.getFrame(made.other)).toBe(other)
    expect(store.getFrame(made.other)!.approval?.status).toBe('ready_for_dev')
    expect(store.getFrame(made.prices)!.approval?.status).toBe('needs_review')
    expect(messages.filter(({ type }) => type === 'component')).toEqual([])
    expect(messages.flatMap((m) => (m.type === 'frame:updated' ? [m.frame.id] : []))).toEqual(
      Array(20).fill(made.prices),
    )
    expect(messages.flatMap((m) => (m.type === 'activity' ? [m.item.message] : []))).not.toContainEqual(
      expect.stringContaining('Card'),
    )
  })

  it('has no new revision for who left or set a value, for one given back, nor for its ends and its name', () => {
    const made = cards()
    const def = cardOf(made)
    pull(made.prices, '24')
    pull(made.prices, '24', { left: '24', by: 'Ada', setBy: null })
    pull(made.prices, '16', { left: '16', by: null })
    edit(made.prices, 'data-doop-slider="Corners"', 'data-doop-slider="Round"')
    edit(made.prices, 'data-max="40"', 'data-max="12"')
    expect(cardOf(made)).toBe(def)
  })

  it('reaches the other frames with a change for good, once, and the kept value stays', () => {
    const made = cards()
    pull(made.prices, '30')
    const pulled = writeSlider(framed(made.prices), '--corners', '33')!
    actions.updateFrame(made.prices, { html: pulled.replace('<b data', '<i>New</i><b data') }, actor)
    expect(cardOf(made).rev).toBe(2)
    expect(framed(made.other)).toContain('New</i>')
    expect(keptIn(framed(made.other))).toEqual(['--corners: 16'])

    edit(made.prices, '.card{', '.card{color:teal;')
    expect(cardOf(made).rev).toBe(3)
    expect(framed(made.other)).toContain('color:teal')
  })

  it('takes the value of now with a change for good, once the slider cannot have the kept one', () => {
    const made = cards()
    const scaled = framed(made.prices)
      .replace('data-max="40" data-step="1"', 'data-max="1" data-step="0.1"')
      .replace(':root{--corners:16}', ':root{--corners:0.5}')
      .replace('var(--corners) * 1px', 'var(--corners) * 50px')
    actions.updateFrame(made.prices, { html: scaled }, actor)
    expect(cardOf(made).rev).toBe(2)
    expect(keptIn(framed(made.other))).toEqual(['--corners: 0.5'])
  })

  it('follows a slider of the same variable in any frame, and a broken one is none', () => {
    const made = cards()
    const [follows, broken] = [corners(30), corners(30).replace(':30', ':30px')].map((slider) =>
      addFrame(made.canvasId, page(slider, USE)),
    )
    expect(keptIn(framed(follows!))).toEqual([])
    expect(keptIn(framed(broken!))).toEqual(['--corners: 16'])
    edit(follows!, corners(30), '')
    expect(keptIn(framed(follows!))).toEqual(['--corners: 16'])
    /* a drawing in pieces follows it before its last one */
    actions.appendFrameHtml(broken!, `<!doctype html><html><head>${corners(30)}</head><body>`, actor, { start: true })
    actions.appendFrameHtml(broken!, USE, actor)
    expect(framed(broken!)).toContain(`${INSTANCE_ATTR}="${made.id}"`)
    expect(keptIn(framed(broken!))).toEqual([])
    actions.appendFrameHtml(broken!, '</body></html>', actor, { done: true })
  })

  it('follows where its CSS reads the variable with a value to fall back on', () => {
    const css = '.card{border-radius:calc(var(--corners, 16) * 1px)}'
    const made = cards({ slider: corners(20), css })
    expect(framed(made.prices).match(/--corners:/g)).toHaveLength(1)
    expect(keptIn(framed(made.other))).toEqual(['--corners: 20'])

    /* written with no slider beside it: its own value is the one to fall back on, and nothing is kept */
    const { canvasId } = made
    const soft = createComponentFromHtml(canvasId, { name: 'Soft', html: '<div class="card">x</div>', css }, actor)
    const beside = addFrame(canvasId, page(corners(30), '<doop-use component="Soft"></doop-use>'))
    pull(beside, '31')
    expect(framed(beside).match(/--corners:/g)).toHaveLength(1)
    expect(current(canvasId, soft.id)).toBe(soft)
  })

  it('copies the variable of a broken slider, as any other', () => {
    const made = cards({ slider: corners(16).replace(':16', ':16px') })
    expect(framed(made.other)).toContain('--corners: 16px}')
  })

  it('lets go of a copied value with the first change for good, and not with a pull', () => {
    const made = cards()
    const old = madeBefore(made)
    pull(made.prices, '24')
    expect(cardOf(made)).toBe(old)
    edit(made.prices, '<b data', '<i>New</i><b data')
    expect(cardOf(made).rev).toBe(old.rev + 1)
    expect(framed(made.prices).match(/--corners:/g)).toHaveLength(1)
    expect(keptIn(framed(made.other))).toEqual(['--corners: 16'])
  })

  it('follows a variable that becomes a slider, from the value it has then', () => {
    const plain = '<style>:root{--corners:8}</style>'
    const made = cards({ slider: plain })
    edit(made.prices, plain, corners(12))
    expect(cardOf(made).rev).toBe(2)
    expect(keptIn(framed(made.prices))).toEqual([])
    expect(keptIn(framed(made.other))).toEqual(['--corners: 12'])
  })

  it('keeps following when its CSS is written again beside the slider', () => {
    const made = cards()
    pull(made.prices, '24')
    const css = `${CARD_CSS.replace('{', '{--corners:9;')} .card{color:teal}`
    updateComponent(made.canvasId, made.id, { css }, actor)
    /* the value given on :root is the one to keep, and hides no slider */
    expect(framed(made.prices)).toContain(':where(:root) {--corners: 9}')
    expect(framed(made.prices).match(/:root\s*\{--corners/g)).toHaveLength(1)
    expect(keptIn(framed(made.prices))).toEqual([])
    expect(keptIn(framed(made.other))).toEqual(['--corners: 9'])

    restoreComponentVersion(made.canvasId, made.id, 1, actor)
    expect(keptIn(framed(made.other))).toEqual(['--corners: 16'])
    pull(made.prices, '25')
    expect(cardOf(made).rev).toBe(3)
  })

  it('has no new revision when its drawing goes after a pull, and is brought back', () => {
    const made = cards()
    pull(made.prices, '24')
    const html = framed(made.prices)
    const { rev, css } = cardOf(made)
    actions.updateFrame(made.prices, { html: doc('<p>gone</p>') }, actor)
    expect(cardOf(made).mainFrameId).toBeNull()
    actions.updateFrame(made.prices, { html }, actor)
    expect(cardOf(made)).toMatchObject({ rev, css, mainFrameId: made.prices })
  })

  it('still follows once it has a new main, or lives on another canvas', () => {
    const made = cards()
    actions.updateFrame(made.prices, { html: page(corners(20), USE) }, actor)
    expect(cardOf(made).mainFrameId).toBeNull()
    updateComponent(made.canvasId, made.id, { find: 'Plan', replace: 'Team' }, actor)
    expect(cardOf(made).mainFrameId).not.toBeNull()
    expect(keptIn(framed(made.other))).toEqual(['--corners: 16'])
    expect(keptIn(framed(made.prices))).toEqual([])

    const elsewhere = store.createCanvas('elsewhere').id
    importComponent(elsewhere, made.canvasId, made.id, actor)
    expect(keptIn(framed(addFrame(elsewhere, page('', USE))))).toEqual(['--corners: 16'])
    expect(keptIn(framed(addFrame(elsewhere, page(corners(20), USE))))).toEqual([])
    /* its CSS does not grow each time a main is written from it */
    expect(current(elsewhere, made.id).rawCss).toBe(cardOf(made).rawCss)
  })

  it('keeps its look when it is detached or deleted, beside the slider and without it', () => {
    const made = cards()
    const instance = / data-doop-instance="[^>]*data-doop-id="([a-z0-9]{6})"/.exec(framed(made.other))![1]!
    changeInstances(made.canvasId, made.other, [{ instanceId: instance, detach: true }], actor)
    expect(keptIn(framed(made.other))).toEqual(['--corners: 16'])
    deleteComponent(made.canvasId, made.id, actor)
    expect(framed(made.prices)).toContain('data-doop-detached')
    expect(keptIn(framed(made.prices))).toEqual([])
  })
})

describe('a component that holds the same one twice', () => {
  const panel = (inside: string) => `<section data-doop-id="pppppp">${inside}</section>`

  /** A frame with a slider where a Panel holds two cards, and another frame that uses the Panel. */
  function panels(inside: (made: Cards) => string) {
    const made = cards()
    const frame = addFrame(made.canvasId, page(corners(16), panel(inside(made))))
    return { ...made, frame }
  }

  it.each([
    ['two copies', () => panels(() => USE + USE)],
    [
      'the main and a copy',
      () => {
        const canvasId = store.createCanvas('panels').id
        const html = page(`${corners(16)}<style>${CARD_CSS}</style>`, panel(card('aaaaaa') + card('bbbbbb')))
        const frame = addFrame(canvasId, html)
        return { canvasId, id: makeCard(canvasId, frame), frame }
      },
    ],
  ])('has no new revision when its slider is pulled, and writes no other frame: %s', (_, make) => {
    const { canvasId, frame } = make()
    const id = createComponentFromElement(canvasId, { name: 'Panel', frameId: frame, element: 'pppppp' }, actor)
      .component.id
    const other = addFrame(canvasId, page('', '<doop-use component="Panel"></doop-use>'))
    actions.setFrameApproval(other, true, { id: 'u', name: 'Reviewer' })
    const [def, before] = [current(canvasId, id), store.getFrame(other)!]

    for (const value of ['20', '25', '30']) pull(frame, value)
    expect(current(canvasId, id)).toBe(def)
    expect(store.getFrame(other)).toBe(before)
    expect(store.getFrame(other)!.approval?.status).toBe('ready_for_dev')
  })
})

describe('a value held for a style query', () => {
  const QUERIED = '@container style(--season: winter){.card,.card b{opacity:.5}}'

  it('is set on nothing above its instances, and answers the query where there is no slider', () => {
    const made = cards({ slider: corners(16) + season('winter'), css: QUERIED })
    expect(framed(made.other)).not.toMatch(/:where\(:root\) \{/)
    expect(framed(made.other)).not.toContain('style(--season: winter)')
    /* the frame of the main has the slider, and asks the browser */
    expect(framed(made.prices)).toContain('style(--season: winter)')
    expect(framed(addFrame(made.canvasId, page(season('summer'), USE)))).toContain('style(--season: winter)')
  })
})

/* each place where a value can stand, once in a card */
const EVERYWHERE = `:root{--gap:calc(var(--corners) * 2px);--turn:calc(var(--corners) * 1deg)}
.card{border-radius:calc(var(--corners) * 1px);padding:var(--gap);animation:turn 1s paused both}
.card b{letter-spacing:1px} @media (min-width:1px){.card b{letter-spacing:calc(var(--corners) * 1px)}}
.card,.card b{opacity:1} @container style(--season: winter){.card,.card b{opacity:.5}}
@keyframes turn{from,to{rotate:var(--turn)}}`
const season = (value: string) =>
  `<style data-doop-slider="Season" data-kind="choice" data-options="Summer,Winter">:root{--season:${value}}</style>`
const everywhere = (id: string) =>
  `<div class="card" data-doop-id="${id}"><b style="margin:calc(var(--corners) * 1px)">Plan</b><svg fill="none" stroke-width="var(--corners)"><path d="M0 0h9"/></svg></div>`

describe.skipIf(!findBrowserPath())('a component beside a slider, on the screen', () => {
  const pages = pagePerTest()

  it('has the look of the slider in each place, and where there is none the one it was made with', async () => {
    const made = cards({ slider: corners(16) + season('winter'), css: EVERYWHERE, one: everywhere })
    const { canvasId, prices, other } = made
    const second = addFrame(canvasId, page(`${corners(6)}<style>${CARD_CSS}</style>`, card('aaaaaa')))
    makeCard(canvasId, second, 'Small')
    const own = addFrame(
      canvasId,
      page('<style>:root{--corners:3;--season:none}</style>', `${USE}<doop-use component="Small"></doop-use>`),
    )
    pull(prices, '24')

    const browser = await pages.open()
    const looks = async (html: string) => {
      await browser.setContent(html)
      return browser.$$eval('.card', (all) =>
        all.map((el) => {
          const [box, word] = [getComputedStyle(el), getComputedStyle(el.querySelector('b')!)]
          const svg = el.querySelector('svg')
          return [
            ...[box.borderTopLeftRadius, box.paddingTop, box.rotate, word.letterSpacing, word.marginTop, word.opacity],
            svg && getComputedStyle(svg).strokeWidth,
            box.opacity,
          ].join(' ')
        }),
      )
    }
    const look = (value: number, opacity: string) =>
      `${value}px ${value * 2}px ${value}deg ${value}px ${value}px ${opacity} ${value}px ${opacity}`
    expect(await looks(framed(prices))).toEqual(Array(3).fill(look(24, '0.5')))
    expect(await looks(framed(other))).toEqual([look(16, '0.5')])
    /* the slider counts wherever its <style> stands, and one that is not there keeps its value */
    const after = addFrame(canvasId, page('', `${USE}${corners(30)}${season('summer')}`))
    expect(await looks(framed(after))).toEqual([look(30, '1')])
    /* the variables of a frame's own are no slider, and two components keep each their value */
    const [first, small] = await looks(framed(own))
    expect(first).toMatch(/^16px 32px 16deg 16px 16px 0.5 16px/)
    expect(small).toMatch(/^6px 12px/)
  })

  it('keeps a value held for a style query inside its component, the root of it too', async () => {
    /* one card made in winter, one in summer, each asking about its own root */
    const css = (name: string) => `@container style(--season: winter){.${name},.${name} b{opacity:.5}}`
    const winter = cards({ slider: corners(16) + season('winter'), css: css('card') })
    const { canvasId } = winter
    const second = addFrame(
      canvasId,
      page(
        `${season('summer')}<style>${css('small')}</style>`,
        '<div class="small" data-doop-id="aaaaaa"><b>x</b></div>',
      ),
    )
    makeCard(canvasId, second, 'Small')
    const rules = 'p{color:rgb(1, 1, 1)}@container style(--season: winter){p{color:rgb(9, 9, 9)}}'
    const uses = `${USE}<doop-use component="Small"></doop-use><p>Mine</p>`

    const browser = await pages.open()
    const looks = async (head: string) => {
      await browser.setContent(framed(addFrame(canvasId, page(head, uses))))
      return browser.$$eval('.card, .card b, .small, .small b, p', (all) =>
        all.map((el) => (el.tagName === 'P' ? getComputedStyle(el).color : getComputedStyle(el).opacity)),
      )
    }
    /* neither component takes the season of the other, and the rules of the frame are its own */
    expect(await looks(`<style>${rules}</style>`)).toEqual(['0.5', '0.5', '1', '1', 'rgb(1, 1, 1)'])
    /* a variable of the frame with the same name changes neither */
    const own = `<style>body{--season:winter}${rules}</style>`
    expect(await looks(own)).toEqual(['0.5', '0.5', '1', '1', 'rgb(9, 9, 9)'])
  })

  it('is tried as one sees it: a slider breaks the layout where the instances that follow it do', async () => {
    const css = '.card{width:calc(200px + var(--corners) * 6px)}'
    const { prices } = cards({ css: `body{margin:0}${css}` })
    const html = framed(prices)
    const browser = await pages.open()
    await browser.setViewport({ width: 375, height: 812 })
    const widthAt = async (value: string) => {
      await browser.setContent(writeSlider(html, '--corners', value, { setBy: 'account' })!)
      return browser.$eval(`[${INSTANCE_ATTR}]`, (el) => el.getBoundingClientRect().width)
    }
    expect([await widthAt('29'), await widthAt('30')]).toEqual([374, 380])

    await browser.setContent(html)
    const { limits } = await trySliders(
      browser,
      { html, width: 640, height: 400 },
      readSliders(html).sliders as readonly NumberSlider[],
      { until: Date.now() + 5_000, isWanted: () => true },
    )
    expect(limits['--corners']?.past).toMatchObject({ holds: 29, ruleId: 'FC-OVERFLOW', onPhone: true })
  })
})
