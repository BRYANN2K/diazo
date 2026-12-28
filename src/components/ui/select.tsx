import * as React from 'react'
import * as SelectPrimitive from '@radix-ui/react-select'
import { cva, type VariantProps } from 'class-variance-authority'

import { cn } from '@/lib/utils'
import { useStripPadding } from './app-inset'
import { TALL, useControlScale } from './control-scale'
import { useFieldError } from './field-context'
import { CheckIcon, ChevronDownIcon } from './icons'

/* Pick one value from a short list: a role, a destination workspace, a day of
   the week. The trigger is a field, whose edge turns to ink under the pointer,
   and the list opens in the same surface as the dropdown menus. Radix keeps the
   keyboard a native select has (arrows, typeahead, Escape) and returns focus to
   the trigger on close.

   Radix reserves the empty string for "nothing chosen": `value=""` shows the
   placeholder, and no SelectItem may use it. A caller whose "none" is a real
   choice maps it to a sentinel of its own. */

const Select = SelectPrimitive.Root
const SelectGroup = SelectPrimitive.Group

function SelectValue(props: React.ComponentProps<typeof SelectPrimitive.Value>) {
  return <SelectPrimitive.Value data-slot="select-value" {...props} />
}

const selectTriggerVariants = cva(
  'flex min-w-0 cursor-pointer items-center justify-between gap-2 whitespace-nowrap text-left transition-[background-color,box-shadow,color] duration-fast outline-none select-none hover:duration-instant focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink disabled:cursor-not-allowed disabled:opacity-60 data-[placeholder]:text-ink-3 *:data-[slot=select-value]:truncate',
  {
    variants: {
      /* ring: the field-like control; quiet: the value as a line of
         secondary text with its chevron ("Can comment ⌄" under a row's title,
         Share 09), no box until focus */
      variant: {
        ring: 'bg-paper text-ink shadow-field hover:shadow-field-hover data-[state=open]:shadow-field-hover aria-invalid:shadow-field-wrong aria-invalid:hover:shadow-field-wrong',
        quiet: 'justify-start gap-1 rounded-row bg-transparent px-0 text-ink-2 hover:text-ink',
      },
      size: {
        sm: 'h-[30px] rounded-row text-body md:h-7',
        md: 'h-8 text-body',
        auto: 'h-auto text-body',
      },
      scale: { page: '', editor: '' },
    },
    compoundVariants: [
      { variant: 'ring', size: 'sm', class: 'px-2' },
      { variant: 'ring', size: 'md', scale: 'page', class: `px-2.5 ${TALL.page}` },
      { variant: 'ring', size: 'md', scale: 'editor', class: `px-2.5 md:px-2 ${TALL.editor}` },
    ],
    defaultVariants: { variant: 'ring', size: 'md', scale: 'page' },
  },
)

function SelectTrigger({
  className,
  variant,
  size,
  children,
  ...props
}: React.ComponentProps<typeof SelectPrimitive.Trigger> & Omit<VariantProps<typeof selectTriggerVariants>, 'scale'>) {
  const scale = useControlScale()
  return (
    <SelectPrimitive.Trigger
      data-slot="select-trigger"
      data-size={size ?? 'md'}
      className={cn(selectTriggerVariants({ variant, size, scale }), className)}
      {...props}
      {...useFieldError(props)}
    >
      {children}
      <SelectPrimitive.Icon asChild>
        <ChevronDownIcon width={12} height={12} className="flex-none text-ink-3" />
      </SelectPrimitive.Icon>
    </SelectPrimitive.Trigger>
  )
}

/* Radix hides the list's scrollbar; these arrows are the affordance a long
   list (every half hour of the day) shows instead. */
const scrollButtonClass = 'flex h-6 flex-none cursor-default items-center justify-center text-ink-3'

function SelectContent({
  className,
  children,
  position = 'popper',
  sideOffset = 6,
  ...props
}: React.ComponentProps<typeof SelectPrimitive.Content>) {
  return (
    <SelectPrimitive.Portal>
      <SelectPrimitive.Content
        data-slot="select-content"
        position={position}
        sideOffset={position === 'popper' ? sideOffset : undefined}
        collisionPadding={useStripPadding(12)}
        className={cn(
          'relative z-[70] max-h-[min(320px,var(--radix-select-content-available-height))] min-w-[var(--radix-select-trigger-width)] overflow-hidden rounded-menu glass-strong',
          'animate-[menu-in_200ms_var(--ease-out)] data-[state=closed]:animate-none',
          className,
        )}
        {...props}
      >
        <SelectPrimitive.ScrollUpButton className={scrollButtonClass}>
          <ChevronDownIcon width={12} height={12} className="rotate-180" />
        </SelectPrimitive.ScrollUpButton>
        <SelectPrimitive.Viewport className="p-1">{children}</SelectPrimitive.Viewport>
        <SelectPrimitive.ScrollDownButton className={scrollButtonClass}>
          <ChevronDownIcon width={12} height={12} />
        </SelectPrimitive.ScrollDownButton>
      </SelectPrimitive.Content>
    </SelectPrimitive.Portal>
  )
}

function SelectItem({ className, children, ...props }: React.ComponentProps<typeof SelectPrimitive.Item>) {
  return (
    <SelectPrimitive.Item
      data-slot="select-item"
      className={cn(
        'relative flex min-h-[30px] w-full cursor-pointer items-center gap-2.5 rounded-row py-1 pl-2 pr-8 md:min-h-7 text-body text-ink outline-none select-none data-[disabled]:pointer-events-none data-[highlighted]:bg-fill-2 data-[state=checked]:bg-fill-2 data-[state=checked]:data-[highlighted]:bg-fill-3 data-[disabled]:text-ink-3',
        className,
      )}
      {...props}
    >
      <SelectPrimitive.ItemText>{children}</SelectPrimitive.ItemText>
      <SelectPrimitive.ItemIndicator className="absolute right-2 flex text-ink">
        <CheckIcon width={14} height={14} />
      </SelectPrimitive.ItemIndicator>
    </SelectPrimitive.Item>
  )
}

function SelectSeparator({ className, ...props }: React.ComponentProps<typeof SelectPrimitive.Separator>) {
  return (
    <SelectPrimitive.Separator
      data-slot="select-separator"
      className={cn('my-1 h-px bg-line-soft', className)}
      {...props}
    />
  )
}

export {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectSeparator,
  SelectTrigger,
  SelectValue,
  selectTriggerVariants,
}
