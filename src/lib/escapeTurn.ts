import { useStore } from './store'

/* the presses of Escape that a tool answers, told apart before anybody acts on them:
   by the time what is picked hears the key, the tool may be put away already */
const taken = new WeakSet<Event>()

window.addEventListener(
  'keydown',
  (e) => {
    if (e.key === 'Escape' && useStore.getState().tool !== 'select') taken.add(e)
  },
  true,
)

/** Whether this Escape puts a tool away, and leaves what is picked for the next one. */
export const toolTakesEscape = (e: KeyboardEvent): boolean => taken.has(e)
