import * as React from 'react'
import { useState } from 'react'

import type { Who } from '@/lib/presence'
import { cn } from '@/lib/utils'

/** The one or two letters a person is shown as: first and last initial, one
 *  letter for a single name, a middle dot for no name at all. The
 *  account menu, the people rows and the share list all read the same way. */
export function initials(name?: string): string {
  const [first, ...rest] = (name ?? '').trim().split(/\s+/).filter(Boolean)
  if (!first) return '·'
  const last = rest[rest.length - 1]
  return (first.slice(0, 1) + (last ?? '').slice(0, 1)).toUpperCase()
}

/** What a face says without a photo: the initials of a person, one letter for
 *  an agent. The pins of the comments say the same. */
export const faceLetters = (name: string, who: Who): string =>
  who === 'agent' ? initials(name).slice(0, 1) : initials(name)

const FILL: Record<Who, string> = {
  you: 'bg-you text-on-mark',
  agent: 'bg-life text-on-mark',
  others: 'bg-others text-on-mark',
}

/* the letters' size follows the face: on the 24px one at the top of a canvas,
   9px for two of them and 12px for one alone */
function labelClass(size: number, letters: number) {
  /* eslint-disable no-restricted-syntax -- the letters of a face have their own sizes (interface.md, Type) */
  if (size <= 20) return letters > 1 ? 'text-[8px]' : 'text-[10px]'
  if (size <= 26 && letters > 1) return 'text-[9px]'
  /* eslint-enable no-restricted-syntax */
  if (size <= 30) return 'text-micro'
  if (size < 34) return 'text-caption'
  return 'text-body'
}

export interface AvatarProps extends Omit<React.ComponentProps<'span'>, 'color' | 'children'> {
  name: string
  /** the person's profile photo, filling the disc in place of the initials;
   *  one that fails to load falls back to them */
  image?: string
  /** you, an agent or another person (`useWhoIs`): the colour of the face, and
   *  its shape. Left out only by what stands for nobody, the "+2" disc */
  who?: Who
  /** the face's width in px: 24 in the presence pill, 18 on a canvas card, 28–32 in menus and rows */
  size?: number
  /** an agent at work: a ring in the agent's cyan, edged in black */
  working?: boolean
  /** one of an overlapping row */
  stacked?: boolean
  /** replaces the initials (the "+2" overflow disc) */
  children?: React.ReactNode
}

/** Who is here, as one face on a 2px surface collar, the same everywhere: the
 *  canvas's presence pill, the account menu, a card's people row, the share
 *  list. A person is a disc with their initials in black, yellow for you and
 *  pink for another, or the photo they uploaded. An agent is a cyan square with
 *  corners of 4 and one letter. */
function Avatar({
  name,
  image,
  who,
  size = 24,
  working = false,
  stacked = false,
  className,
  style,
  children,
  ...props
}: AvatarProps) {
  /* a photo that cannot load (removed asset, offline) is shown as initials;
     a new photo gets its own try */
  const [failed, setFailed] = useState<string | null>(null)
  const agent = who === 'agent'
  const letters = faceLetters(name, who ?? 'others')
  const photo = image && failed !== image && !agent && !children ? image : undefined
  return (
    <span
      data-slot="avatar"
      data-who={who}
      className={cn(
        'relative z-[1] grid flex-none place-items-center overflow-hidden bg-surface font-medium tracking-normal text-ink forced-color-adjust-none',
        agent ? 'rounded-[4px]' : 'rounded-full',
        labelClass(size, children ? 2 : letters.length),
        'shadow-[0_0_0_2px_var(--surface)]',
        working && 'z-[2] shadow-[0_0_0_2px_var(--surface),0_0_0_3.5px_var(--life),0_0_0_4.5px_var(--on-mark)]',
        !photo && (who ? FILL[who] : 'bg-fill-2'),
        /* a gentle overlap: the collar still reads as a row, both initials stay legible */
        stacked && (size <= 20 ? '-ml-[3px] first:ml-0' : '-ml-1 first:ml-0'),
        className,
      )}
      style={{
        width: size,
        height: size,
        /* inline, so a text-size class (labelClass, a caller's) cannot merge it away;
           a line box no taller than the type keeps the letter centred in the face */
        lineHeight: 1,
        ...style,
      }}
      {...props}
    >
      {photo ? (
        <img src={photo} alt="" draggable={false} className="size-full object-cover" onError={() => setFailed(photo)} />
      ) : (
        (children ?? letters)
      )}
    </span>
  )
}

export interface AvatarPerson {
  id: string
  name: string
  who: Who
  image?: string
}

/** A row of overlapping faces, the first `max` of them and a "+N" disc for
 *  the rest; the whole row's tooltip lists everyone. */
function AvatarStack({
  people,
  max = 3,
  size = 24,
  className,
  ...props
}: Omit<React.ComponentProps<'span'>, 'children'> & { people: AvatarPerson[]; max?: number; size?: number }) {
  if (!people.length) return null
  const shown = people.slice(0, max)
  const extra = people.length - shown.length
  return (
    <span
      data-slot="avatar-stack"
      className={cn('flex flex-none items-center', className)}
      title={people.map((p) => p.name).join(', ')}
      {...props}
    >
      {shown.map((p) => (
        <Avatar key={p.id} size={size} stacked name={p.name} image={p.image} who={p.who} title={p.name} />
      ))}
      {extra > 0 && (
        <Avatar size={size} stacked name={`${extra} more`} title={`${extra} more`}>
          +{extra}
        </Avatar>
      )}
    </span>
  )
}

export { Avatar, AvatarStack }
