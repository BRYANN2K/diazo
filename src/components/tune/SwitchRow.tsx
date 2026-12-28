import type { PlainSlider } from '../../../shared/sliders'
import { Switch } from '../ui/switch'
import { SliderRow, type SliderRowProps } from './SliderRow'

/** On or off. */
export function SwitchRow(props: SliderRowProps<PlainSlider>) {
  const { text, off, onKeep } = props
  return (
    <SliderRow {...props}>
      {(about) => (
        <Switch
          checked={text === 'on'}
          onCheckedChange={(isOn) => off === null && onKeep(isOn ? 'on' : 'off')}
          {...about}
        />
      )}
    </SliderRow>
  )
}
