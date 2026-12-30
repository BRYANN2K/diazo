// @vitest-environment happy-dom
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, expect, it } from 'vitest'
import { Avatar, AvatarStack } from '../src/components/ui/avatar'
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

it('shows the photo in place of the initials, and the initials when it fails', async () => {
  await act(async () => root.render(<Avatar name="Alice Avatar" image="/a/one.png" who="others" />))
  const img = container.querySelector('img')!
  expect(img.getAttribute('src')).toBe('/a/one.png')
  expect(container.textContent).toBe('')
  /* the colour is for letters; a photo fills the disc */
  expect(container.querySelector('[data-slot="avatar"]')!.className).not.toContain('bg-others')

  await act(async () => img.dispatchEvent(new Event('error')))
  expect(container.querySelector('img')).toBeNull()
  expect(container.textContent).toBe('AA')

  /* a different photo gets its own try */
  await act(async () => root.render(<Avatar name="Alice Avatar" image="/a/two.png" who="others" />))
  expect(container.querySelector('img')?.getAttribute('src')).toBe('/a/two.png')
})

it('keeps letters for agents, overflow discs and people without a photo', async () => {
  await act(async () =>
    root.render(
      <>
        <Avatar name="Claude Code" who="agent" image="/a/x.png" />
        <AvatarStack
          max={1}
          people={[
            { id: '1', name: 'Bob Avatar', who: 'others' },
            { id: '2', name: 'Cy Avatar', who: 'others', image: '/a/cy.png' },
          ]}
        />
      </>,
    ),
  )
  expect(container.querySelectorAll('img')).toHaveLength(0)
  expect(container.textContent).toContain('BA')
  expect(container.textContent).toContain('+1')
})

it('is a yellow or pink disc for a person, and a cyan square with one letter for an agent', async () => {
  await act(async () =>
    root.render(
      <>
        <Avatar name="Maya Olsen" who="you" />
        <Avatar name="Rui Costa" who="others" />
        <Avatar name="Claude Code" who="agent" />
        <Avatar name="Diazo" who="agent" working />
        <Avatar name="Noé" who="others" />
      </>,
    ),
  )
  const faces = [...container.querySelectorAll('[data-slot="avatar"]')]
  expect(faces.map((face) => face.textContent)).toEqual(['MO', 'RC', 'C', 'D', 'N'])
  const [you, other, agent, working] = faces.map((face) => face.className.split(' '))
  expect(you).toEqual(expect.arrayContaining(['bg-you', 'text-on-mark', 'rounded-full']))
  expect(other).toEqual(expect.arrayContaining(['bg-others', 'text-on-mark', 'rounded-full']))
  expect(agent).toEqual(expect.arrayContaining(['bg-life', 'text-on-mark', 'rounded-[4px]']))
  /* at work: a ring of the agents' cyan, edged in black */
  expect(working!.join(' ')).toContain('0_0_0_3.5px_var(--life),0_0_0_4.5px_var(--on-mark)')
  expect(agent!.join(' ')).not.toContain('var(--life)')
  /* no logo and no animal: the letter and the colour say it */
  expect(container.querySelector('svg, canvas')).toBeNull()
})
