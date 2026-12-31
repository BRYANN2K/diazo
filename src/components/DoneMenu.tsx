import { useRef } from 'react'
import type { ElementComment } from '../../shared/types'
import { useNoConnection } from '../lib/connection'
import { doAnotherWay, sayOneMoreThing, takeLine } from '../lib/doneMenu'
import { useT } from '../lib/i18n'
import { keepEscape } from '../lib/keys'
import { PutBackLines } from './PutBackLines'
import { ContextMenuCaption, ContextMenuContent, ContextMenuItem } from './ui/context-menu'
import { MenuReason } from './MainMenu'

/**
 * The menu of a black pin, for who can edit, in the place of its thread: who did it, then what one
 * can ask of that agent, between the two lines of the page before it.
 */
export function DoneMenuContent({ root }: { root: ElementComment }) {
  const t = useT()
  const offline = useNoConnection()
  /* the thread opens once the menu has let go of the keyboard, which goes in its field */
  const isLeaving = useRef(false)
  return (
    <ContextMenuContent
      data-done-menu={root.id}
      /* it shows once one knows which lines it has */
      className="has-[[data-asking]]:invisible"
      onEscapeKeyDown={keepEscape}
      onCloseAutoFocus={(e) => {
        if (!isLeaving.current) return
        isLeaving.current = false
        e.preventDefault()
        sayOneMoreThing(root.id)
      }}
    >
      <ContextMenuCaption>{t('stage.doneBy', { name: root.resolvedBy ?? root.from })}</ContextMenuCaption>
      <PutBackLines comment={root} hasGlyphs={false} onPutBack={takeLine}>
        <ContextMenuItem
          data-another-way=""
          disabled={offline}
          onSelect={() => {
            takeLine()
            void doAnotherWay(root.id)
          }}
        >
          <span className="min-w-0 flex-1">
            {t('stage.anotherWay')}
            {offline && <MenuReason>{t('common.noConnection')}</MenuReason>}
          </span>
        </ContextMenuItem>
        <ContextMenuItem
          data-say-more=""
          onSelect={() => {
            takeLine()
            isLeaving.current = true
          }}
        >
          {t('stage.sayMore')}
        </ContextMenuItem>
      </PutBackLines>
    </ContextMenuContent>
  )
}
