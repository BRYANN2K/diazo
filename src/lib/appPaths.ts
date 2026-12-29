import { CODEX_SETUP_PATH } from './codexConnection'
import { DESKTOP_HANDOFF_PATH, DESKTOP_SIGNIN_PATH } from './desktopAuth'
import { DESKTOP_CONNECT_PATH } from '../../shared/desktopConnect'

/* The addresses the app answers. Anything else is shown as a page that is
   not there, signed in or not, so a page added to src/App.tsx is added here
   too, with its line in tests/appAddresses.test.tsx. */

/* `/`, the file that holds the app, and the two `/auth` ones have no page of
   their own: Home when signed in, the sign-in form when not */
const PAGES = [
  '/',
  '/index.html',
  '/auth',
  '/auth/reset',
  '/oauth/consent',
  DESKTOP_SIGNIN_PATH,
  DESKTOP_HANDOFF_PATH,
  DESKTOP_CONNECT_PATH,
  CODEX_SETUP_PATH,
]

/* these answer for what is under them as well */
const SECTIONS = /^\/(admin|settings|community|integrations|libraries|automations)(\/|$)/

/* a canvas, a workspace, a library: nothing without an id */
const ITEMS = /^\/(c|w|l)\/[^/]/

/** Whether a page of the app answers at this path (no query). */
export function isAppPath(path: string): boolean {
  return PAGES.includes(path.replace(/\/$/, '') || '/') || SECTIONS.test(path) || ITEMS.test(path)
}
