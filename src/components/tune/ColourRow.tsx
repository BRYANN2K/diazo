import type { OptionSlider } from '../../../shared/sliders'
import { Pressable } from '../ui/pressable'
import { SliderRow, type SliderRowProps } from './SliderRow'
import { useOptions } from './use-options'
import { cn } from '@/lib/utils'

/** A colour, out of the two to six that the agent left: swatches of 16px, every 24px, read by their hex digits. */
export function ColourRow(props: SliderRowProps<OptionSlider>) {
  const { group, chosen, choose, onKey, place } = useOptions(props)
  return (
    <SliderRow {...props} wraps onKey={onKey}>
      {(about) => (
        /* a swatch is caught from 4px around it, and stands at the edge of the group all the same */
        <div ref={group} role="radiogroup" className="-mx-1 flex grow" {...about}>
          {props.slider.options.map((option, at) => (
            <Pressable
              key={option}
              role="radio"
              aria-checked={at === chosen}
              aria-label={option}
              aria-disabled={about['aria-disabled']}
              {...place(at)}
              title={option}
              tabIndex={at === Math.max(0, chosen) ? 0 : -1}
              focus="ring"
              className="grid h-7 w-6 flex-none place-items-center rounded-row focus-visible:outline-offset-1"
              onClick={() => choose(at)}
            >
              <span
                className={cn(
                  /* an edge of its own: a white one shows on paper, and a black one in the dark */
                  'size-4 rounded-tick shadow-[inset_0_0_0_1px_color-mix(in_srgb,var(--ink)_25%,transparent)] forced-color-adjust-none',
                  at === chosen && 'outline-[1.5px] outline-offset-2 outline-ink',
                )}
                style={{ backgroundColor: option }}
              />
            </Pressable>
          ))}
        </div>
      )}
    </SliderRow>
  )
}
