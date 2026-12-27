/**
 * What goes with a request besides its words: the frames and pages named with `@`, and
 * the pictures. The field of Agent (askField.ts) and the line beside what is picked
 * (askBeside.ts) each have their own, and change them with the same functions.
 */
import { MAX_ATTACHMENTS, MAX_CONTEXT_FRAMES, MAX_CONTEXT_PAGES } from '../../shared/askContext'
import type { AskPick } from './askContext'
import { uploadImageFrames } from './frameClipboard'
import { t } from './i18n'

/** mirrors the server's asset cap */
const MAX_ATTACHMENT_BYTES = 5 * 1024 * 1024

/** the kinds of picture a request takes, as the chooser of files wants them */
export const IMAGE_TYPES = 'image/png,image/jpeg,image/webp,image/gif,image/svg+xml'

export interface AskAttachment {
  file: File
  /** object URL of its thumbnail; also what tells two of the same file apart */
  preview: string
  /** its reference frame, once uploaded: a second try does not add another */
  frameId?: string
}

export interface AskExtras {
  picks: AskPick[]
  attachments: AskAttachment[]
  /** what the last file handed over could not be, in words */
  attachError: string | null
}

export const NO_EXTRAS: AskExtras = { picks: [], attachments: [], attachError: null }

/** How many names of each kind one request may carry. */
export type PickRoom = Record<AskPick['kind'], number>
export const PICK_ROOM: PickRoom = { frame: MAX_CONTEXT_FRAMES, page: MAX_CONTEXT_PAGES }

/** With this frame or page named too, once, while there is room. */
export function withPick(picks: AskPick[], pick: AskPick, room: PickRoom = PICK_ROOM): AskPick[] {
  const alike = picks.filter(({ kind }) => kind === pick.kind)
  return alike.length >= room[pick.kind] || alike.some(({ id }) => id === pick.id) ? picks : [...picks, pick]
}

export const withoutPick = (picks: AskPick[], { kind, id }: AskPick): AskPick[] =>
  picks.filter((pick) => pick.kind !== kind || pick.id !== id)

/** With the pictures among these files, as many as one request carries, and what could
 *  not be taken in words. */
export function withImages(
  attachments: AskAttachment[],
  files: Iterable<File>,
): Pick<AskExtras, 'attachments' | 'attachError'> {
  const all = [...files]
  const images = all.filter((file) => file.type.startsWith('image/'))
  const room = MAX_ATTACHMENTS - attachments.length
  const fitting = images.filter((file) => file.size <= MAX_ATTACHMENT_BYTES)
  const oversize = images.find((file) => file.size > MAX_ATTACHMENT_BYTES)
  const other = all.find((file) => !images.includes(file))
  const added = fitting.slice(0, room).map((file) => ({ file, preview: URL.createObjectURL(file) }))
  return {
    attachments: [...attachments, ...added],
    attachError: oversize
      ? t('ask.imageTooBig', { name: oversize.name })
      : fitting.length > room
        ? t('ask.imagesTooMany', { count: MAX_ATTACHMENTS })
        : other
          ? t('ask.notAnImage', { name: other.name })
          : null,
  }
}

export function withoutImage(attachments: AskAttachment[], gone: AskAttachment): AskAttachment[] {
  releaseImages([gone])
  return attachments.filter(({ preview }) => preview !== gone.preview)
}

export function releaseImages(attachments: readonly AskAttachment[]): void {
  for (const { preview } of attachments) URL.revokeObjectURL(preview)
}

/** Without what the server says is no longer on the canvas. */
export function withoutMissing(
  { picks, attachments }: Pick<AskExtras, 'picks' | 'attachments'>,
  missing: readonly string[],
): Pick<AskExtras, 'picks' | 'attachments'> {
  return {
    picks: picks.filter(({ id }) => !missing.includes(id)),
    attachments: attachments.filter(({ frameId }) => !frameId || !missing.includes(frameId)),
  }
}

/** The picture whose thumbnail this is has its frame. */
export const withFrame = (attachments: AskAttachment[], preview: string, frameId: string): AskAttachment[] =>
  attachments.map((one) => (one.preview === preview ? { ...one, frameId } : one))

/**
 * Puts on the canvas the pictures that have no frame yet, and gives the ids of them all.
 * `landed` hears of each one as it lands: when another one fails, or the send does after
 * this, a second try does not put it there twice.
 */
export async function uploadImages(
  canvasId: string,
  attachments: readonly AskAttachment[],
  landed: (preview: string, frameId: string) => void,
): Promise<string[]> {
  const waiting = attachments.filter(({ frameId }) => !frameId)
  const ids = new Map(attachments.map(({ preview, frameId }) => [preview, frameId]))
  await uploadImageFrames(
    canvasId,
    waiting.map(({ file }) => file),
    {
      fallbackName: 'Attached image',
      onFrame: (frame, index) => {
        const { preview } = waiting[index]!
        ids.set(preview, frame.id)
        landed(preview, frame.id)
      },
    },
  )
  return [...ids.values()].flatMap((id) => (id ? [id] : []))
}
