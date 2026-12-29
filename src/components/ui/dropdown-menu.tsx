import * as React from 'react'
import * as DropdownMenuPrimitive from '@radix-ui/react-dropdown-menu'
import { cva, type VariantProps } from 'class-variance-authority'

import { keepMenuKeys } from '@/lib/keys'
import { cn } from '@/lib/utils'
import { useStripPadding } from './app-inset'
import { CheckIcon, ChevronRightIcon } from './icons'
import { menuItemVariants } from './menu'

/* A menu hanging off a button. Radix handles what the hand-rolled version
   could not: focus moves into the menu on open and back to the trigger on
   close, arrow keys and typeahead work, and the content flips and shifts to
   stay on screen instead of being pinned with fixed offsets that only looked
   right on a wide window. Styling matches the canvas context menus. */

const DropdownMenu = DropdownMenuPrimitive.Root
const DropdownMenuTrigger = DropdownMenuPrimitive.Trigger

/* A menu grows like a right-click one (`menu-grow`, src/styles.css) once a row
   carries a key, and only then. */
const growsForKeys = 'has-[[data-slot=kbd],[data-slot=menu-hint]]:menu-grow'

/* Three menu widths: sm for a short list of verbs (sort, row actions), md for
   rows with a hint or a sub-line, lg for rows carrying a name and an email or
   a model blurb. Left unset, the menu sizes to the 340px reading width. Each
   still gives way to a phone's width. */
const dropdownMenuContentVariants = cva(
  /* never taller than the room Radix measured beside the trigger: a long menu
     (the model list, with its wrapping blurbs) scrolls instead of running off a
     short window */
  'z-[70] w-[min(var(--menu-width),calc(100vw-24px))] max-h-(--radix-dropdown-menu-content-available-height) overflow-y-auto rounded-menu glass-strong p-1 text-body text-ink animate-[menu-in_200ms_var(--ease-out)] data-[state=closed]:animate-none',
  {
    variants: {
      width: {
        auto: '[--menu-width:340px]',
        sm: ['[--menu-width:160px]', growsForKeys],
        md: ['[--menu-width:220px]', growsForKeys],
        lg: ['[--menu-width:260px]', growsForKeys],
      },
    },
    defaultVariants: { width: 'auto' },
  },
)

function DropdownMenuContent({
  className,
  sideOffset = 8,
  align = 'end',
  width,
  onKeyDown,
  ...props
}: React.ComponentProps<typeof DropdownMenuPrimitive.Content> & VariantProps<typeof dropdownMenuContentVariants>) {
  return (
    <DropdownMenuPrimitive.Portal>
      <DropdownMenuPrimitive.Content
        data-slot="dropdown-menu-content"
        sideOffset={sideOffset}
        align={align}
        collisionPadding={useStripPadding(12)}
        className={cn(dropdownMenuContentVariants({ width }), className)}
        /* its submenus too: their keys come up through here */
        onKeyDown={(e) => {
          onKeyDown?.(e)
          keepMenuKeys(e)
        }}
        {...props}
      />
    </DropdownMenuPrimitive.Portal>
  )
}

/* what every row in the menu shares, whichever primitive renders it. A label
   with no room left goes on a second line, its key level with the middle */
const itemClass =
  'cursor-pointer whitespace-normal gap-2.5 rounded-row px-2 py-1 text-body outline-none data-[highlighted]:bg-fill-2 data-[state=checked]:bg-fill-2 data-[state=checked]:data-[highlighted]:bg-fill-3 data-[disabled]:pointer-events-none data-[disabled]:text-ink-2'

/** The line under a row's label ("2 takes, side by side"). Children become the label. */
type ItemDescription = {
  /** a sub-line under the label, in caption type; it wraps rather than hiding words */
  description?: React.ReactNode
}

function ItemText({ children, description }: { children: React.ReactNode; description: React.ReactNode }) {
  return (
    <span data-slot="dropdown-menu-item-text" className="flex min-w-0 flex-1 flex-col">
      <span className="truncate">{children}</span>
      {/* w-0 min-w-full: it wraps at the menu's width and never widens it */}
      <span
        data-slot="dropdown-menu-item-description"
        className="w-0 min-w-full whitespace-normal text-caption text-ink-faint"
      >
        {description}
      </span>
    </span>
  )
}

function DropdownMenuItem({
  className,
  tone,
  description,
  children,
  ...props
}: React.ComponentProps<typeof DropdownMenuPrimitive.Item> & VariantProps<typeof menuItemVariants> & ItemDescription) {
  return (
    <DropdownMenuPrimitive.Item
      data-slot="dropdown-menu-item"
      className={cn(menuItemVariants({ tone }), itemClass, className)}
      {...props}
    >
      {description === undefined ? children : <ItemText description={description}>{children}</ItemText>}
    </DropdownMenuPrimitive.Item>
  )
}

const DropdownMenuRadioGroup = DropdownMenuPrimitive.RadioGroup

/** One of a set where exactly one is on; the chosen row wears a check. */
function DropdownMenuRadioItem({
  className,
  children,
  description,
  ...props
}: React.ComponentProps<typeof DropdownMenuPrimitive.RadioItem> & ItemDescription) {
  return (
    <DropdownMenuPrimitive.RadioItem
      data-slot="dropdown-menu-radio-item"
      className={cn(menuItemVariants(), itemClass, className)}
      {...props}
    >
      {description === undefined ? children : <ItemText description={description}>{children}</ItemText>}
      <DropdownMenuPrimitive.ItemIndicator className="ml-auto flex flex-none text-ink">
        <CheckIcon width={14} height={14} aria-hidden />
      </DropdownMenuPrimitive.ItemIndicator>
    </DropdownMenuPrimitive.RadioItem>
  )
}

function DropdownMenuSeparator({ className, ...props }: React.ComponentProps<typeof DropdownMenuPrimitive.Separator>) {
  return (
    <DropdownMenuPrimitive.Separator
      data-slot="dropdown-menu-separator"
      className={cn('mx-1 my-1 h-px bg-line-soft', className)}
      {...props}
    />
  )
}

/** Non-interactive block at the top of a menu (the signed-in identity). */
function DropdownMenuLabel({ className, ...props }: React.ComponentProps<typeof DropdownMenuPrimitive.Label>) {
  return <DropdownMenuPrimitive.Label data-slot="dropdown-menu-label" className={cn(className)} {...props} />
}

/** Caption over a group of rows further down the menu. */
function DropdownMenuCaption({ className, ...props }: React.ComponentProps<typeof DropdownMenuPrimitive.Label>) {
  return (
    <DropdownMenuPrimitive.Label
      data-slot="dropdown-menu-caption"
      className={cn('truncate px-2 pt-2 pb-0.75 text-caption font-medium text-ink-2', className)}
      {...props}
    />
  )
}

/** A row that is on or off (a View toggle): the check sits before its label,
 *  or with `indicator="end"` at the row's end, so a menu that leads every row
 *  with an icon keeps one column (the editor's "…"). `keys`, its shortcut,
 *  comes after that check and keeps the menu's right edge. */
function DropdownMenuCheckboxItem({
  className,
  children,
  indicator = 'start',
  keys,
  ...props
}: React.ComponentProps<typeof DropdownMenuPrimitive.CheckboxItem> & {
  indicator?: 'start' | 'end'
  keys?: React.ReactNode
}) {
  const check = <CheckIcon width={14} height={14} aria-hidden />
  return (
    <DropdownMenuPrimitive.CheckboxItem
      data-slot="dropdown-menu-checkbox-item"
      className={cn(menuItemVariants(), itemClass, indicator === 'start' && 'relative pl-7', className)}
      {...props}
    >
      {indicator === 'start' && (
        <DropdownMenuPrimitive.ItemIndicator className="absolute left-2 flex text-ink">
          {check}
        </DropdownMenuPrimitive.ItemIndicator>
      )}
      {children}
      {indicator === 'end' && (
        <DropdownMenuPrimitive.ItemIndicator className="flex flex-none text-ink">
          {check}
        </DropdownMenuPrimitive.ItemIndicator>
      )}
      {keys}
    </DropdownMenuPrimitive.CheckboxItem>
  )
}

const DropdownMenuSub = DropdownMenuPrimitive.Sub

/** A row opening a menu of its own beside it (File, Edit…), with a chevron. */
function DropdownMenuSubTrigger({
  className,
  children,
  ...props
}: React.ComponentProps<typeof DropdownMenuPrimitive.SubTrigger>) {
  return (
    <DropdownMenuPrimitive.SubTrigger
      data-slot="dropdown-menu-sub-trigger"
      className={cn(menuItemVariants(), itemClass, 'data-[state=open]:bg-fill-2', className)}
      {...props}
    >
      {children}
      <ChevronRightIcon width={14} height={14} aria-hidden className="ml-auto text-ink-faint" />
    </DropdownMenuPrimitive.SubTrigger>
  )
}

/* beside its parent a phone has room for half a submenu: it goes over the parent
   by what it lacks, so that each row can be read whole */
const overParentOnPhone =
  'max-md:relative max-md:w-(--sub-width) max-md:max-w-(--sub-width) max-md:[--sub-width:min(17.5rem,calc(100vw-24px))] max-md:data-[side=right]:left-[min(0px,calc(var(--radix-dropdown-menu-content-available-width)-var(--sub-width)))] max-md:data-[side=left]:right-[min(0px,calc(var(--radix-dropdown-menu-content-available-width)-var(--sub-width)))]'

function DropdownMenuSubContent({
  className,
  width,
  ...props
}: React.ComponentProps<typeof DropdownMenuPrimitive.SubContent> & VariantProps<typeof dropdownMenuContentVariants>) {
  return (
    <DropdownMenuPrimitive.Portal>
      <DropdownMenuPrimitive.SubContent
        data-slot="dropdown-menu-sub-content"
        sideOffset={6}
        collisionPadding={useStripPadding(12)}
        className={cn(dropdownMenuContentVariants({ width }), overParentOnPhone, className)}
        {...props}
      />
    </DropdownMenuPrimitive.Portal>
  )
}

export {
  DropdownMenu,
  DropdownMenuTrigger,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuLabel,
  DropdownMenuCaption,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuCheckboxItem,
  DropdownMenuSub,
  DropdownMenuSubTrigger,
  DropdownMenuSubContent,
}
