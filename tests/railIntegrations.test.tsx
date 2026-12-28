// @vitest-environment happy-dom
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { expect, it, vi } from 'vitest'
import { AppRail } from '../src/components/AppRail'
import { navigate } from '../src/lib/navigate'

/* Home no longer sends to the integrations from the plus of its prompt box: the
   account menu stays a way in. */

vi.mock('../src/lib/navigate', () => ({ navigate: vi.fn() }))
vi.mock('../src/lib/auth', () => ({ authClient: { useSession: () => ({ data: null }) } }))

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

it('opens the integrations from the account menu', async () => {
  const container = document.body.appendChild(document.createElement('div'))
  const root = createRoot(container)
  await act(async () => root.render(<AppRail active="all" canvases={[]} workspaces={[]} />))
  const account = container.querySelector('[aria-label="Account"]')!
  await act(async () => {
    account.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }))
  })
  const rows = [...document.querySelectorAll<HTMLElement>('[role="menu"] [role="menuitem"]')]
  await act(async () => rows.find((row) => row.textContent?.trim() === 'Integrations')!.click())
  expect(navigate).toHaveBeenCalledWith('/integrations')
  await act(async () => root.unmount())
  container.remove()
})
