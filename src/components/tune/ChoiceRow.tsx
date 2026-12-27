import type { OptionSlider } from '../../../shared/sliders'
import { Segmented, SegmentedItem } from '../ui/segmented'
import { SliderRow, type SliderRowProps } from './SliderRow'
import { useOptions } from './use-options'

/** Two to four options, as segments. The width alone decides where they are, and CSS alone, so no image shows
 *  them in the wrong place: beside the name, else under it as wide as the group. They come by pairs, and a
 *  pair never parts: four that do not fit on one line are two by two, three are two and one. */
export function ChoiceRow(props: SliderRowProps<OptionSlider>) {
  const { group, chosen, choose, onKey, place } = useOptions(props)
  const { options } = props.slider
  const pairs = [options.slice(0, 2), options.slice(2)].filter((pair) => pair.length)
  return (
    <SliderRow {...props} wraps onKey={onKey}>
      {(about) => (
        <Segmented
          ref={group}
          className="min-w-0 grow flex-wrap"
          value={options[chosen] ?? ''}
          onValueChange={(option) => choose(options.indexOf(option))}
          {...about}
        >
          {pairs.map((pair, line) => (
            <div key={line} className="flex min-w-0 grow">
              {pair.map((option, at) => (
                <SegmentedItem
                  key={option}
                  value={option}
                  title={option}
                  aria-disabled={about['aria-disabled']}
                  {...place(line * 2 + at)}
                  /* half of a pair that is as wide as the row, else as wide as its word */
                  className="min-w-[clamp(0px,(100%_-_100cqw_+_6px)*999,50%)] grow truncate sm:flex-auto"
                >
                  {option}
                </SegmentedItem>
              ))}
            </div>
          ))}
        </Segmented>
      )}
    </SliderRow>
  )
}
