import { ELEMENT_CLIP_KEY, ELEMENT_CLIP_STYLE_KEY, FRAME_CLIP_KEY } from './clipboardKeys'
import { authClient } from './auth'
import { forgetName } from './identity'
import { forgetAccount } from './keptComments'
import { purgeWords } from './parkedWords'
import { posthog } from './posthog'
import { isDesktopShell } from './shell'
import { forgetSeen } from './solvedPins'

/** What an account wrote, copied or is called does not stay in a browser it has left. How
 *  the app looks is the browser's, and stays. */
export function emptyBrowserOf(account: string) {
  posthog.reset()
  purgeWords()
  forgetAccount(account)
  forgetSeen(account)
  forgetName()
  for (const key of [FRAME_CLIP_KEY, ELEMENT_CLIP_KEY, ELEMENT_CLIP_STYLE_KEY]) {
    try {
      localStorage.removeItem(key)
    } catch {
      /* blocked storage: nothing kept */
    }
  }
}

/** Log out. False when the server did not answer: one is still logged in, and nothing is deleted. */
export async function logOut(account: string): Promise<boolean> {
  const { error } = await authClient.signOut().catch(() => ({ error: true }))
  if (error) return false
  emptyBrowserOf(account)
  /* the shell has no marketing site: a signed-out reload of / would show the landing page,
     so it goes to the sign-in form the shell opens on (main.rs) */
  if (isDesktopShell()) location.assign('/auth')
  else location.reload()
  return true
}
