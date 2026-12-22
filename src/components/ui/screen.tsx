import * as React from 'react'

import { cn } from '@/lib/utils'
import { AsciiJellyfish } from '../abyss/AsciiJellyfish'
import { JellyGlyph } from '../abyss/JellyGlyph'
import { Wordmark } from './wordmark'

/* Full-viewport shell for the signed-out screens (Abyss 02): the hero
   jellyfish field over the deep ground, the Diazo mark top left, the screen's
   own switch (`aside`, "Create an account" on sign-in) top right, and one card
   in the middle. The field is pinned behind the page and a soft vignette keeps
   the card's edge calm. dvh (not vh) so mobile browser chrome cannot push the
   card under the fold.
   The card centres with `margin: auto` rather than `place-items-center`: auto
   margins give back the leftover space, so a card taller than the screen — a
   phone in landscape, or the sign-up form with its extra field — starts at the
   top and scrolls instead of having its head cut off above the viewport. */
function AuthScreen({
  className,
  children,
  aside,
  ...props
}: React.ComponentProps<'div'> & {
  /** the top-right control: the sign-in / sign-up switch */
  aside?: React.ReactNode
}) {
  return (
    <div
      data-slot="auth-screen"
      className={cn('relative isolate flex h-dvh min-h-dvh flex-col overflow-y-auto bg-ground', className)}
      {...props}
    >
      <div aria-hidden className="pointer-events-none fixed inset-0 -z-10">
        <AsciiJellyfish count={6} seed={5} size={118} violet={0.18} className="absolute inset-0" />
        <div className="absolute inset-0 [background:radial-gradient(560px_460px_at_50%_50%,color-mix(in_srgb,var(--ground)_62%,transparent),transparent_72%)]" />
      </div>
      <div className="flex flex-none items-start justify-between gap-3 px-5 pt-5 sm:px-7 sm:pt-6">
        <Wordmark size="sm" className="text-ink" />
        {aside ? <div className="flex items-center gap-2 sm:-mt-1 sm:-mr-1">{aside}</div> : null}
      </div>
      <div className="flex flex-1 px-4 pb-8 pt-6 sm:p-8 [&>*]:m-auto">{children}</div>
    </div>
  )
}

/* The one card every signed-out screen shows inside AuthScreen: sign-in, the
   OAuth consent, the desktop hand-offs, a canvas that does not exist. Strong
   glass over the field, the agent's mini jellyfish in its tile, the page title
   on the display step and an optional lede under it, so a screen supplies only
   its title and what goes under it. The sign-in form is the card itself
   (`as="form"`), so its fields keep the card's rhythm. */
function AuthCard({
  title,
  lede,
  as: Element = 'div',
  align = 'start',
  className,
  children,
  ...props
}: Omit<React.HTMLAttributes<HTMLElement>, 'title'> & {
  title: React.ReactNode
  /** the line under the title: what the screen is for */
  lede?: React.ReactNode
  /** `form` when the card is the form, as on the sign-in screen */
  as?: 'div' | 'form'
  /** centred: the glyph and every line of copy sit on the card's axis */
  align?: 'start' | 'center'
}) {
  return (
    <Element
      data-slot="auth-card"
      className={cn(
        'glass flex w-[min(400px,100%)] flex-col gap-3.5 rounded-[24px] px-6 pb-6 pt-7 animate-enter sm:px-8 sm:pb-7 sm:pt-[34px]',
        align === 'center' && 'text-center',
        className,
      )}
      {...props}
    >
      <JellyGlyph
        size={44}
        className={cn(
          'mb-2 shadow-[inset_0_0_0_1px_color-mix(in_srgb,var(--life)_30%,transparent),0_0_30px_-6px_color-mix(in_srgb,var(--life)_35%,transparent)]',
          align === 'center' && 'self-center',
        )}
      />
      <div className="flex flex-col gap-2">
        <h1 data-slot="auth-card-title" className="break-words font-display text-display font-medium text-ink">
          {title}
        </h1>
        {lede ? <AuthCardText>{lede}</AuthCardText> : null}
      </div>
      {children}
    </Element>
  )
}

/** The card's prose: what happened, or what the screen is asking. */
function AuthCardText({ className, ...props }: React.ComponentProps<'p'>) {
  return <p data-slot="auth-card-text" className={cn('text-copy text-ink-2', className)} {...props} />
}

export { AuthScreen, AuthCard, AuthCardText }
