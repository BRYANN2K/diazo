import { useLayoutEffect, useRef, useState, type RefObject } from 'react'
import { useStore } from '../lib/store'
import { agentFollowFrame, followedAgent, followedLeader } from '../lib/follow'
import { WHO_COLOR, useWhoIs } from '../lib/presence'
import type { StageInsets } from '../lib/viewFit'
import { cn } from '@/lib/utils'
import { Button } from './ui/button'
import { useT } from '../lib/i18n'

/* the air left between the tab and an island of the top line */
const ISLAND_GAP = 8

/** Whether the tab, hung from the top of the canvas, would run into the head of
 *  a column or an island of a phone: a narrow window, a long name. Then it hangs below them. */
function useMeetsTopIsland(tab: RefObject<HTMLDivElement | null>, shown: boolean, heads: boolean): boolean {
  const [meets, setMeets] = useState(false)
  useLayoutEffect(() => {
    const el = tab.current
    const border = el?.parentElement
    if (!shown || !el || !border) return
    const islands = [...document.querySelectorAll('[data-top-island], [data-canvas-head], [data-people-head]')]
    const measure = () => {
      const { top } = border.getBoundingClientRect()
      const { left, right } = el.getBoundingClientRect()
      setMeets(
        islands.some((island) => {
          const box = island.getBoundingClientRect()
          return (
            box.width > 0 &&
            box.left < right + ISLAND_GAP &&
            box.right > left - ISLAND_GAP &&
            box.top < top + el.offsetHeight &&
            box.bottom > top
          )
        }),
      )
    }
    measure()
    const observer = new ResizeObserver(measure)
    for (const watched of [border, el, ...islands]) observer.observe(watched)
    return () => observer.disconnect()
  }, [tab, shown, heads])
  return meets
}

/** While you follow somebody: a border in their colour round the canvas, with a
 *  thin black line inside it, and a tab of the same colour that hangs from the
 *  middle of its top. The tab names them (a followed agent while it is idle
 *  too) and stops. Any pan or zoom of our own lets go as well, and so does Esc. */
export function FollowFrame({
  edges,
  insets,
  heads,
}: {
  /** where the canvas starts at each side */
  edges: { left: number; right: number }
  /** what the chrome covers of the window: the tab hangs in the middle of the rest */
  insets: Pick<StageInsets, 'left' | 'right'>
  /** whether the heads of the columns are there: a phone has islands in their place */
  heads: boolean
}) {
  const t = useT()
  const whoOf = useWhoIs()
  const leader = useStore(followedLeader)
  /* a followed agent that is idle (out of the roster) or has no frame to show yet */
  const waiting = useStore((s) => {
    const agent = followedAgent(s)
    return !!agent && (!s.presences[agent.clientId] || !agentFollowFrame(s))
  })
  const stop = useStore((s) => s.setFollowing)
  const tab = useRef<HTMLDivElement>(null)
  const low = useMeetsTopIsland(tab, !!leader, heads)
  if (!leader) return null
  const who = whoOf(leader)
  const color = WHO_COLOR[who]
  const over = { left: insets.left - edges.left, right: insets.right - edges.right }
  return (
    <div
      data-follow-frame={who}
      className="pointer-events-none absolute inset-0 z-[34] animate-[chip-in_0.2s_ease] border-4 forced-color-adjust-none"
      style={{ borderColor: color, left: edges.left, right: edges.right }}
    >
      <div aria-hidden data-follow-line="" className="absolute inset-0 border border-on-mark" />
      <div
        ref={tab}
        data-follow-tab=""
        className={cn(
          'pointer-events-auto absolute flex w-max -translate-x-1/2 items-center gap-3 border border-on-mark pr-1.25 pb-1 pl-3.5 text-body text-on-mark',
          low ? 'top-[calc(var(--chrome-top,0px)+3px)] rounded-row pt-1' : '-top-1 rounded-b-row border-t-0 pt-1.25',
        )}
        style={{
          background: color,
          left: `calc(50% + ${(over.left - over.right) / 2}px)`,
          maxWidth: `calc(100% - ${over.left + over.right + 16}px)`,
        }}
      >
        <span className="flex min-w-0">
          <span className="flex-none whitespace-pre">{t('canvas.following')} </span>
          <b className="truncate" title={leader.name}>
            {leader.name}
          </b>
          {waiting && <span className="flex-none">, {t('canvas.followIdle')}</span>}
        </span>
        <Button
          variant="bare"
          className="dark h-6 flex-none gap-2 bg-tag px-2 text-on-tag hover:bg-tag hover:text-on-tag"
          aria-label={t('canvas.stopFollowing', { name: leader.name })}
          onClick={() => stop(null)}
        >
          {t('canvas.followStop')} <span className="text-ink-2">Esc</span>
        </Button>
      </div>
    </div>
  )
}
