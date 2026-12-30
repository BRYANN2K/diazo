import { useState, type ReactNode } from 'react'
import type { Presence } from '../../../shared/types'
import { useQuietReturn } from '../../hooks/use-quiet-return'
import { FACE, facePlaces, foldFaces, upTo99 } from '../../lib/headFaces'
import { useT, type Translate } from '../../lib/i18n'
import { useWhoIs, type Who } from '../../lib/presence'
import { useStore } from '../../lib/store'
import { cn } from '@/lib/utils'
import { FOLLOW_RING, isActiveAgent, presenceLabel } from '../PeerAvatars'
import { Avatar } from '../ui/avatar'
import { Button } from '../ui/button'
import {
  DropdownMenu,
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '../ui/dropdown-menu'
import { RowMark } from '../ui/row-mark'
import { Tooltip } from '../ui/tooltip'

export interface Me {
  name: string
  image?: string
}

/** Somebody here: you, or a person or an agent one can follow. */
type Here = { self: Me } | { self?: undefined; peer: Presence }

const keyOf = (one: Here) => (one.self ? 'me' : one.peer.clientId)

/** Who is here, at the head of the right column: you, then the others, as many
 *  as `room` has places for, then a number that opens the list of everybody. */
export function HeadFaces({
  me,
  others,
  room,
  onRenameSelf,
}: {
  /** a guest has no face of their own */
  me: Me | null
  others: Presence[]
  /** the px the rest of the head leaves */
  room: number
  onRenameSelf: () => void
}) {
  const [listOpen, setListOpen] = useState(false)
  const people: Here[] = [...(me ? [{ self: me }] : []), ...others.map((peer) => ({ peer }))]
  const { shown, folded } = foldFaces(people, facePlaces(room), listOpen)
  return (
    <span data-presence="" className="flex flex-none items-center gap-1.5">
      {shown.map((one) =>
        one.self ? (
          <MyFace key={keyOf(one)} me={one.self} onRename={onRenameSelf} />
        ) : (
          <PeerFace key={keyOf(one)} peer={one.peer} />
        ),
      )}
      {folded.length > 0 && (
        <EverybodyMenu
          people={people}
          folded={folded}
          open={listOpen}
          onOpenChange={setListOpen}
          onRenameSelf={onRenameSelf}
        />
      )}
    </span>
  )
}

/* a face stands on its own shape, so its focus line goes round it */
const faceButton = 'pointer-events-auto relative rounded-full'

function MyFace({ me, onRename }: { me: Me; onRename: () => void }) {
  const t = useT()
  return (
    <Tooltip label={t('canvas.youAre', { name: me.name })} side="bottom">
      <Button
        variant="bare"
        size="inline"
        className={faceButton}
        aria-label={t('canvas.changeDisplayName')}
        onClick={onRename}
      >
        <Avatar name={me.name} image={me.image} who="you" size={FACE} />
      </Button>
    </Tooltip>
  )
}

/** Whether we follow somebody, and a click on them: follow, or let go. */
function useFollow(peer: Presence) {
  const followed = useStore((s) => s.following === peer.clientId)
  const setFollowing = useStore((s) => s.setFollowing)
  return { followed, toggle: () => setFollowing(followed ? null : peer.clientId) }
}

function followTip(peer: Presence, followed: boolean, t: Translate): string {
  if (followed) return t('canvas.stopFollowing', { name: peer.name })
  if (peer.kind === 'agent') return t('canvas.followAgent', { label: presenceLabel(peer, t) })
  return t('canvas.follow', { name: peer.name })
}

function PeerFace({ peer }: { peer: Presence }) {
  const t = useT()
  const who = useWhoIs()(peer)
  const { followed, toggle } = useFollow(peer)
  const tip = followTip(peer, followed, t)
  return (
    <Tooltip label={tip} side="bottom">
      <Button
        variant="bare"
        size="inline"
        className={cn(faceButton, who === 'agent' && 'rounded-tag')}
        aria-label={tip}
        aria-pressed={followed}
        onClick={toggle}
      >
        <Avatar
          name={peer.name}
          image={peer.image}
          who={who}
          size={FACE}
          working={isActiveAgent(peer)}
          style={followed ? FOLLOW_RING : undefined}
        />
      </Button>
    </Tooltip>
  )
}

/** The number, and the list it opens: everybody, you first. */
function EverybodyMenu({
  people,
  folded,
  open,
  onOpenChange,
  onRenameSelf,
}: {
  people: Here[]
  folded: Here[]
  open: boolean
  onOpenChange: (open: boolean) => void
  onRenameSelf: () => void
}) {
  const t = useT()
  const quietReturn = useQuietReturn()
  /* the ring of the face we follow goes to the number that stands for it */
  const following = useStore((s) => s.following)
  const followed = folded.find((one) => !one.self && one.peer.clientId === following)
  const count = people.length
  const label =
    followed && !followed.self
      ? t('canvas.everybodyHereFollowing', { count, name: followed.peer.name })
      : t('canvas.everybodyHere', { count })
  const figure = folded.length === count ? upTo99(count) : `+${upTo99(folded.length)}`
  return (
    <DropdownMenu open={open} onOpenChange={onOpenChange}>
      {/* the fill of the number is see-through, so the ground lies under it */}
      <span className="flex rounded-full bg-(--head-ground)">
        <Tooltip label={label} side="bottom">
          <DropdownMenuTrigger asChild>
            <Button variant="bare" size="inline" data-everybody="" className={faceButton} aria-label={label}>
              <Avatar name="" size={FACE} className="tabular-nums" style={followed ? FOLLOW_RING : undefined}>
                {figure}
              </Avatar>
            </Button>
          </DropdownMenuTrigger>
        </Tooltip>
      </span>
      <DropdownMenuContent
        side="bottom"
        align="start"
        width="lg"
        data-people-list=""
        aria-label={label}
        {...quietReturn.menu}
        /* its keys go no further: on the canvas Esc stops a follow, End flies to
           another frame, and the letters that find a name are tools */
        onKeyDown={(e) => {
          e.stopPropagation()
          quietReturn.menu.onKeyDown()
        }}
        onEscapeKeyDown={(e) => e.stopPropagation()}
      >
        {people.map((one) =>
          one.self ? (
            <DropdownMenuItem
              key={keyOf(one)}
              onSelect={() => {
                /* the dialog takes the focus */
                quietReturn.skip()
                onRenameSelf()
              }}
            >
              <PersonLine
                face={<Avatar name={one.self.name} image={one.self.image} who="you" size={FACE} />}
                name={one.self.name}
                tag={t('panels.shareYouTag')}
                detail={t('canvas.changeDisplayName')}
              />
              <RowMark who="you" />
            </DropdownMenuItem>
          ) : (
            <PeerRow key={keyOf(one)} peer={one.peer} />
          ),
        )}
      </DropdownMenuContent>
    </DropdownMenu>
  )
}

function PeerRow({ peer }: { peer: Presence }) {
  const t = useT()
  const who: Who = useWhoIs()(peer)
  const { followed, toggle } = useFollow(peer)
  const isAgent = peer.kind === 'agent'
  const detail = [
    followed && t('canvas.following'),
    isAgent && (peer.owner ? t('canvas.agentOf', { owner: peer.owner }) : t('canvas.agent')),
    peer.status,
  ].filter(Boolean)
  return (
    <DropdownMenuCheckboxItem
      indicator="end"
      checked={followed}
      onCheckedChange={toggle}
      keys={<RowMark who={who} />}
      textValue={peer.name}
    >
      <PersonLine
        face={<Avatar name={peer.name} image={peer.image} who={who} size={FACE} working={isActiveAgent(peer)} />}
        name={peer.name}
        detail={detail.join(' · ')}
      />
    </DropdownMenuCheckboxItem>
  )
}

/** A face, a name that may be cut, a word of ours that may not, and what there
 *  is to say of them, on two lines at most. */
function PersonLine({ face, name, tag, detail }: { face: ReactNode; name: string; tag?: string; detail: string }) {
  return (
    <>
      {face}
      <span className="flex min-w-0 flex-1 flex-col">
        <span className="flex min-w-0 gap-1">
          <span className="truncate font-medium" title={name}>
            {name}
          </span>
          {tag && <span className="flex-none text-ink-2">{tag}</span>}
        </span>
        {detail && (
          <span className="line-clamp-2 text-caption text-ink-2" title={detail}>
            {detail}
          </span>
        )}
      </span>
    </>
  )
}
