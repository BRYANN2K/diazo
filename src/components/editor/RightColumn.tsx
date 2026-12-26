import type { Frame } from '../../../shared/types'
import { HEAD_H, type EditorShell } from '../../lib/editorShell'
import { ElementPanel } from '../ElementPanel'
import { Inspector } from '../Inspector'
import { PagePanel } from '../PagePanel'
import { Panel } from '../ui/panel'

/** What the column shows: one thing at a time. */
export type RightView =
  { of: 'frame'; frame: Frame } | { of: 'element'; frame: Frame; selector: string } | { of: 'page' }

/**
 * The one column at the right of the editor, on a computer, under the head that
 * stays (RightHead): the settings of what is picked, or those of the page. It has
 * no cross: letting go of what is picked closes it.
 */
export function RightColumn({
  view,
  place,
  docked,
  hidden = false,
}: {
  view: RightView
  place: EditorShell['rightColumn']
  docked: boolean
  /** ⌘. has hidden the chrome: display:none, so what the column holds is kept */
  hidden?: boolean
}) {
  return (
    <Panel
      surface={docked ? 'docked' : 'floating'}
      data-right-column={view.of}
      className={hidden ? 'hidden' : docked ? 'border-l' : undefined}
      style={{ ...place, paddingTop: HEAD_H }}
    >
      {view.of === 'frame' && <Inspector frame={view.frame} />}
      {view.of === 'element' && (
        /* keyed by frame, not element: picking the next element swaps the values
           in place instead of remounting the settings blank */
        <ElementPanel key={view.frame.id} frame={view.frame} selector={view.selector} />
      )}
      {view.of === 'page' && <PagePanel />}
    </Panel>
  )
}
