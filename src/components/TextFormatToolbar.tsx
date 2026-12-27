import { Fragment } from 'react'
import { useT } from '../lib/i18n'
import type { TextFormatCommand, TextFormatState } from '../lib/richText'
import { SmallBar, SmallBarButton, SmallBarLine } from './SmallBar'
import { BoldIcon, ItalicIcon, UnderlineIcon, StrikethroughIcon, BulletListIcon, OrderedListIcon } from './ui/icons'

const groups = [
  [
    { command: 'bold', label: 'textBold', Icon: BoldIcon },
    { command: 'italic', label: 'textItalic', Icon: ItalicIcon },
    { command: 'underline', label: 'textUnderline', Icon: UnderlineIcon },
    { command: 'strikeThrough', label: 'textStrikethrough', Icon: StrikethroughIcon },
  ],
  [
    { command: 'insertUnorderedList', label: 'textBulletList', Icon: BulletListIcon },
    { command: 'insertOrderedList', label: 'textNumberedList', Icon: OrderedListIcon },
  ],
] as const

/** The bar of the text, in the place of the small bar while one writes. */
export function TextFormatToolbar({
  state,
  onFormat,
}: {
  state: TextFormatState
  onFormat: (command: TextFormatCommand) => void
}) {
  const t = useT()
  return (
    <SmallBar label={t('stage.textFormatting')} data-text-bar="">
      {groups.map((formats, i) => (
        <Fragment key={i}>
          {i > 0 && <SmallBarLine />}
          {formats.map(({ command, label, Icon }) => (
            <SmallBarButton
              key={command}
              name={t(`stage.${label}`)}
              aria-pressed={!!state[command]}
              /* the caret stays in the text */
              onMouseDown={(event) => event.preventDefault()}
              onClick={() => onFormat(command)}
            >
              <Icon />
            </SmallBarButton>
          ))}
        </Fragment>
      ))}
    </SmallBar>
  )
}
