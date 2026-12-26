import { HEAD_H, type EditorShell } from '../../lib/editorShell'
import { useT } from '../../lib/i18n'
import { useRightView } from '../../lib/rightView'
import { useStore } from '../../lib/store'
import { ElementPanel } from '../ElementPanel'
import { Inspector } from '../Inspector'
import { PagePanel } from '../PagePanel'
import { Panel, PanelHeader } from '../ui/panel'

/**
 * The one column at the right of the editor, on a computer, under the head that
 * stays (RightHead): the settings of what is picked, or the page. It has no
 * cross: the button of the head folds it.
 */
export function RightColumn({
  place,
  docked,
  hidden = false,
}: {
  place: EditorShell['rightColumn']
  docked: boolean
  /** ⌘. has hidden the chrome: display:none, so what the column holds is kept */
  hidden?: boolean
}) {
  const view = useRightView()
  const frame = useStore((s) =>
    'frameId' in view ? s.canvas?.frames.find((frame) => frame.id === view.frameId) : undefined,
  )
  return (
    <Panel
      surface={docked ? 'docked' : 'floating'}
      data-right-column={view.of}
      className={hidden ? 'hidden' : docked ? 'border-l' : undefined}
      style={{ ...place, paddingTop: HEAD_H }}
    >
      {view.of === 'page' && <PagePanel />}
      {view.of === 'frames' && <FramesPicked count={view.count} />}
      {view.of === 'frame' && frame && <Inspector frame={frame} />}
      {view.of === 'element' && frame && (
        /* keyed by frame, not element: picking the next element swaps the values
           in place instead of remounting the settings blank */
        <ElementPanel key={frame.id} frame={frame} selector={view.selector} />
      )}
    </Panel>
  )
}

/** Several frames: how many they are. */
function FramesPicked({ count }: { count: number }) {
  const t = useT()
  return <PanelHeader className="px-3 [&>:first-child]:pl-0!">{t('inspector.framesPicked', { count })}</PanelHeader>
}
