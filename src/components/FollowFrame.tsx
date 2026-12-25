import { useLayoutEffect, useRef, useState, type RefObject } from 'react'
import { useStore } from '../lib/store'
import { agentFollowFrame, followedAgent, followedLeader } from '../lib/follow'
import { WHO_COLOR, useWhoIs } from '../lib/presence'
import { cn } from '@/lib/utils'
import { Button } from './ui/button'
import { useT } from '../lib/i18n'

/* the air left between the tab and an island of the top line */
const ISLAND_GAP = 8

/** Whether the tab, hung from the top of the stage, would run into an island
 *  of the top line: a narrow window, a long name. Then it hangs below them. */
function useMeetsTopIsland(tab: RefObject<HTMLDivElement | null>, shown: boolean): boolean {
  const [meets, setMeets] = useState(false)
  useLayoutEffect(() => {
    const el = tab.current
    const stage = el?.parentElement
    if (!shown || !el || !stage) return
    const islands = [...document.querySelectorAll('[data-top-island]')]
    const measure = () => {
      const { left, width, top } = stage.getBoundingClientRect()
      const middle = left + width / 2
      const reach = el.offsetWidth / 2 + ISLAND_GAP
      setMeets(
        islands.some((island) => {
          const box = island.getBoundingClientRect()
          return (
            box.width > 0 &&
            box.left < middle + reach &&
            box.right > middle - reach &&
            box.top < top + el.offsetHeight &&
            box.bottom > top
          )
        }),
      )
    }
    measure()
    const observer = new ResizeObserver(measure)
    for (const watched of [stage, el, ...islands]) observer.observe(watched)
    return () => observer.disconnect()
  }, [tab, shown])
  return meets
}

/** While you follow somebody: a border in their colour round the stage, with a
 *  thin black line inside it, and a tab of the same colour that hangs from the
 *  middle of its top. The tab names them (a followed agent while it is idle
 *  too) and stops. Any pan or zoom of our own lets go as well, and so does Esc. */
export function FollowFrame() {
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
  const low = useMeetsTopIsland(tab, !!leader)
  if (!leader) return null
  const who = whoOf(leader)
  const color = WHO_COLOR[who]
  return (
    <div
      data-follow-frame={who}
      className="pointer-events-none absolute inset-0 z-[34] animate-[chip-in_0.2s_ease] border-4 forced-color-adjust-none"
      style={{ borderColor: color }}
    >
      <div aria-hidden data-follow-line="" className="absolute inset-0 border border-on-mark" />
      <div
        ref={tab}
        data-follow-tab=""
        className={cn(
          'pointer-events-auto absolute left-1/2 flex w-max max-w-[calc(100%-16px)] -translate-x-1/2 items-center gap-3 border border-on-mark pr-1.25 pb-1 pl-3.5 text-body text-on-mark',
          low ? 'top-[calc(var(--chrome-top,0px)+3px)] rounded-row pt-1' : '-top-1 rounded-b-row border-t-0 pt-1.25',
        )}
        style={{ background: color }}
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
          className="dark h-6 flex-none gap-2 rounded-tag bg-tag px-2 text-body text-on-tag hover:bg-tag hover:text-on-tag"
          aria-label={t('canvas.stopFollowing', { name: leader.name })}
          onClick={() => stop(null)}
        >
          {t('canvas.followStop')} <span className="text-ink-2">Esc</span>
        </Button>
      </div>
    </div>
  )
}
