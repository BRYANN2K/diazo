import { create } from 'zustand'
import { reportLimit } from './agentUi'
import { api } from './api'
import { t } from './i18n'
import { closeWindow } from './markWindow'
import { closeThread, openThread } from './openThread'
import { posthog } from './posthog'
import { useStore } from './store'
import { sayMore } from './threadDrafts'
import { isResidentLimit } from '../components/TeamAllowance'

/**
 * What a click on a black pin opens for who can edit: a menu, and no thread. It is the menu of the
 * right click, at the same place, with other lines (src/components/DoneMenu.tsx).
 */

interface DoneMenu {
  /** the comment whose menu it is */
  id: string | null
  /** one of its lines was taken: the pin stays until that is over */
  isTaken: boolean
}

export const useDoneMenu = create<DoneMenu>(() => ({ id: null, isTaken: false }))

/** Open it beside this pin. Nothing opens while the words of a window have nowhere to be kept. */
export function openDoneMenu(id: string, pin: HTMLElement) {
  if (!closeWindow()) return
  closeThread()
  useDoneMenu.setState({ id, isTaken: false })
  const { right, top } = pin.getBoundingClientRect()
  pin.dispatchEvent(
    new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: right + 4, clientY: top }),
  )
}

export const takeLine = () => useDoneMenu.setState({ isTaken: true })

export const closeDoneMenu = () => useDoneMenu.setState({ id: null })

/** "Do it another way": the comment opens again and its agent is asked, in one request. When it
 *  does not go through, the comment stays solved, with its black pin. */
export async function doAnotherWay(commentId: string): Promise<void> {
  try {
    await api.askOnceMore(commentId)
    posthog.capture('element_comment_asked_once_more', { said: false })
  } catch (err) {
    reportLimit(err)
    if (!isResidentLimit(err)) useStore.getState().pushNotice(t('stage.onceMoreFailed'))
  }
}

/** "Say one more thing": the thread, with the keyboard in its field. */
export function sayOneMoreThing(commentId: string) {
  sayMore(commentId)
  openThread(commentId, { byKeyboard: true })
}
