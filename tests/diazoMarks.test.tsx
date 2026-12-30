// @vitest-environment happy-dom
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, expect, it } from 'vitest'
import { isDiazoAgent } from '../src/components/AgentIcon'
import { DiazoMark, Logo } from '../src/components/Logo'
import { RoleMark } from '../src/components/RoleMark'
import { Wordmark } from '../src/components/ui/wordmark'
import { roleById } from '../shared/agents'
import { MARK_ELLIPSES } from '../src/lib/diazoMark'
;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

let root: Root
let container: HTMLDivElement
beforeEach(() => {
  container = document.createElement('div')
  document.body.append(container)
  root = createRoot(container)
})
afterEach(() => {
  act(() => root.unmount())
  container.remove()
})

function render(node: React.ReactNode) {
  act(() => root.render(node))
}

/** What an ellipse of the page says of itself, as one line. */
const drawn = (svg: Element) =>
  [...svg.querySelectorAll('ellipse')].map((el) =>
    ['cx', 'cy', 'rx', 'ry', 'transform'].map((name) => el.getAttribute(name)).join(' '),
  )
const RING = MARK_ELLIPSES.map((e) => `${e.cx} ${e.cy} ${e.rx} ${e.ry} rotate(${e.turn} ${e.cx} ${e.cy})`)

it.each([
  ['DiazoMark', <DiazoMark />],
  ['Logo', <Logo />],
  ['Wordmark', <Wordmark />],
])('draws the six ellipses in one colour, that of the text, in %s', (_name, mark) => {
  render(mark)
  const svg = container.querySelector('svg')!
  expect(RING).toHaveLength(6)
  expect(drawn(svg)).toEqual(RING)
  /* the svg has the colour, and nothing in it says another */
  expect(svg.getAttribute('fill')).toBe('currentColor')
  expect(svg.querySelectorAll('[fill], [stroke], [style], [class], mask')).toHaveLength(0)
})

it('is 16px unless asked for a size, and leaves the size to a class in Logo', () => {
  render(
    <>
      <DiazoMark />
      <DiazoMark size={24} />
      <Logo className="size-6" />
    </>,
  )
  const sides = [...container.querySelectorAll('svg')].map((svg) => [svg.style.width, svg.style.height])
  expect(sides).toEqual([
    ['16px', '16px'],
    ['24px', '24px'],
    ['', ''],
  ])
})

it('says Diazo once with the word, and nothing without it', () => {
  render(
    <>
      <Wordmark />
      <DiazoMark />
    </>,
  )
  expect(container.querySelectorAll('[aria-label="Diazo"]')).toHaveLength(1)
  expect(container.querySelector('[data-mark="diazo"]')!.getAttribute('aria-hidden')).toBe('true')
  expect(container.textContent).toBe('')
})

it('knows the built-in agent under its new and its former name', () => {
  expect(isDiazoAgent('Diazo')).toBe(true)
  expect(isDiazoAgent('Doop')).toBe(true)
  expect(isDiazoAgent('UX Lead')).toBe(true)
  expect(isDiazoAgent('Claude Code')).toBe(false)
  expect(isDiazoAgent('Some MCP client')).toBe(false)
})

it('gives a role the face of an agent, with its letter and its name, and no colour of its own', () => {
  render(
    <>
      <RoleMark role={roleById('ux')} />
      <RoleMark role={roleById('doop')} />
    </>,
  )
  const faces = [...container.querySelectorAll<HTMLElement>('[data-slot="avatar"]')]
  expect(faces.map((face) => face.dataset.who)).toEqual(['agent', 'agent'])
  expect(faces.map((face) => face.title)).toEqual([roleById('ux')!.name, roleById('doop')!.name])
  expect(faces.map((face) => face.textContent)).toEqual(faces.map((face) => face.title.slice(0, 1).toUpperCase()))
  for (const face of faces) expect(face.style.background).toBe('')
})
