import { Fragment, type ComponentProps } from 'react'
import type { Frame } from '../../shared/types'
import { isReopened } from '../../shared/frameStatuses'
import { isLiveFrame, liveFrameUrl } from '../../shared/liveFrame'
import { titlePart, useTitleFit } from '../hooks/use-title-fit'
import type { Holder } from '../lib/frameHolders'
import { frameNote } from '../lib/frameRuns'
import { isGithubFrame, isGithubPlaceholder } from '../lib/github'
import { getLocale, useT } from '../lib/i18n'
import { useNoteCounts } from '../lib/noteCounts'
import { asksWords, useAsksMe } from '../lib/sliderQuestions'
import { canEditOpenCanvas, useStore } from '../lib/store'
import { isSyncedFrame } from '../lib/sync'
import { hasTitleLine, ROW_MARK, TITLE_LEVEL } from '../lib/titleFit'
import { cn } from '@/lib/utils'
import { FrameStatusMark } from './FrameApproval'
import { checksWords, FrameChecksBadge } from './FrameChecksBadge'
import { NoteCountList } from './FrameNoteCounts'
import { noteWords, RunLabel } from './FrameRunLabel'
import { LiveFrameBadge } from './LiveFrameBadge'
import { BrandMark } from './ui/brand-mark'
import { LockIcon, WebIcon } from './ui/icons'
import { RowMark } from './ui/row-mark'
import { Tag } from './ui/tag'
import { Tooltip } from './ui/tooltip'

const STATUS_SHAPE = 12

/**
 * The line over a frame: its name, then what there is to say of it, then the
 * shape of its status at the right end. It is as wide as the frame on the
 * screen and folds with it (src/lib/titleFit.ts). `named` are those who hold
 * the frame and are not named elsewhere on the line; `strong` puts the name in
 * ink, for a frame that is picked or that somebody holds.
 */
export function FrameTitle({
  frame,
  selected,
  strong,
  named,
  className,
  ...props
}: ComponentProps<'div'> & { frame: Frame; selected: boolean; strong: boolean; named: readonly Holder[] }) {
  const t = useT()
  const canAnswer = useStore(canEditOpenCanvas)
  const reviewing = useStore((s) => s.tool === 'mark')
  const note = useStore((s) => frameNote(s, frame.id))
  const counts = useNoteCounts(frame.id)
  const { html, locked } = frame
  const synced = isSyncedFrame(html)
  const github = isGithubFrame(html)
  const live = isLiveFrame(html)
  const reopened = isReopened(frame.approval)
  const drawing = note?.kind === 'drafting'
  const asksMe = asksWords(t, useAsksMe(frame))
  /* a picked frame has its checks in the settings, one under review its counts */
  const checks = selected || reviewing ? undefined : checksWords(t, frame)

  const content = JSON.stringify([
    getLocale(),
    frame.name,
    locked,
    synced,
    github,
    live && liveFrameUrl(html),
    note && noteWords(t, note, canAnswer),
    counts,
    named.map((holder) => holder.name),
    reopened,
    checks,
    !!asksMe,
  ])
  const { measure, measuring, level, checks: checksFit } = useTitleFit(content, frame.width)
  const folded = level >= TITLE_LEVEL.marks
  const drawn = useStore((s) => hasTitleLine(frame, s.viewport.zoom))
  if (!drawn) return null

  return (
    <div
      ref={measure}
      data-frame-title=""
      data-title-level={level}
      className={cn(
        'pointer-events-auto absolute flex cursor-default select-none items-center justify-end overflow-hidden whitespace-nowrap text-body text-ink-3',
        // a frame of 29px, 1440px at 2%, has room for a square and the shape
        level >= TITLE_LEVEL.noName ? 'gap-1' : 'gap-2',
        className,
      )}
      {...props}
    >
      <span
        data-frame-name=""
        className={cn(
          'truncate',
          measuring ? 'flex-none' : asksMe ? 'min-w-0' : 'min-w-0 flex-1',
          strong && 'text-ink',
          level >= TITLE_LEVEL.noName && 'hidden',
        )}
      >
        {frame.name}
      </span>
      {asksMe && (
        <RowMark
          who="you"
          role="img"
          aria-label={asksMe}
          title={asksMe}
          data-title-asks=""
          className="mr-auto"
          {...titlePart()}
        />
      )}
      {/* on the smallest frames what has no room goes to a second line, whole and out of sight */}
      <span className="flex h-4.5 min-w-0 flex-wrap items-center justify-end gap-x-2 overflow-hidden empty:hidden">
        {locked && level < TITLE_LEVEL.noLock && (
          <Tooltip label={t('stage.lockedTip')} side="bottom" align="end">
            <span
              className="flex h-4.5 flex-none items-center text-ink-3"
              data-title-lock=""
              {...titlePart({ leaves: TITLE_LEVEL.noLock })}
            >
              <LockIcon width={11} height={11} />
            </span>
          </Tooltip>
        )}
        {synced && level < TITLE_LEVEL.noSource && (
          <Tooltip label={folded ? t('stage.synced') : undefined} side="bottom" align="end">
            <span
              role={folded ? 'img' : undefined}
              aria-label={folded ? t('stage.synced') : undefined}
              data-title-synced=""
              className="flex h-4.5 flex-none items-center gap-1.5 text-caption text-ink-3"
              {...titlePart({ mark: STATUS_SHAPE, leaves: TITLE_LEVEL.noSource })}
            >
              <WebIcon width={12} height={12} />
              {!folded && t('stage.synced')}
            </span>
          </Tooltip>
        )}
        {github && level < TITLE_LEVEL.noSource && (
          <Tooltip
            label={isGithubPlaceholder(html) ? t('stage.githubPlaceholderTip') : t('stage.githubImportedTip')}
            side="bottom"
            align="end"
          >
            <span
              data-title-github=""
              className={cn('flex h-4.5 flex-none items-center', isGithubPlaceholder(html) ? 'text-ink-3' : 'text-ink')}
              {...titlePart({ leaves: TITLE_LEVEL.noSource })}
            >
              <BrandMark brand="github" size={13} />
            </span>
          </Tooltip>
        )}
        {live && <LiveFrameBadge frame={frame} folded={folded} />}
        {note && !drawing && <RunLabel note={note} folded={folded} />}
        {counts && <NoteCountList counts={counts} level={level} />}
        {named.length > 0 && (
          <span data-frame-holders="" className="flex h-4.5 flex-none items-center gap-1">
            {named.map(({ key, who, name }) => (
              <Fragment key={key}>
                <Tag tone={who} className={cn(folded && 'hidden')} {...titlePart({ mark: ROW_MARK })}>
                  {name}
                </Tag>
                {folded && <RowMark who={who} role="img" aria-label={name} title={name} />}
              </Fragment>
            ))}
          </span>
        )}
      </span>
      {checks && <FrameChecksBadge frame={frame} fit={measuring ? 'measuring' : checksFit} />}
      {drawing ? (
        <RunLabel note={note} folded={folded} />
      ) : (
        <FrameStatusMark frame={frame} words={!folded} {...titlePart({ mark: STATUS_SHAPE })} />
      )}
    </div>
  )
}
