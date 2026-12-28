import type { PlainSlider } from '../../../shared/sliders'
import { useT } from '../../lib/i18n'
import { Switch } from '../ui/switch'
import { SliderRow, type SliderRowProps } from './SliderRow'

/** On or off. Frames that do not agree show it off with a word beside it, and the first press turns all of them on. */
export function SwitchRow(props: SliderRowProps<PlainSlider>) {
  const { text, off, onKeep } = props
  const t = useT()
  return (
    <SliderRow {...props}>
      {(about) => (
        <>
          {text === null && (
            <span aria-hidden className="flex-none text-ink-2">
              {t('tune.mixed')}
            </span>
          )}
          <Switch
            checked={text === 'on'}
            onCheckedChange={(isOn) => off === null && onKeep(isOn ? 'on' : 'off')}
            {...about}
            {...(text === null && { 'aria-checked': 'mixed' })}
          />
        </>
      )}
    </SliderRow>
  )
}
