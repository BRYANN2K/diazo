import type { Frame } from '../../shared/types'
import { DEFAULT_FRAME_STATUSES, isSignOff, type FrameStatus } from '../../shared/frameStatuses'
import { api, errorMessage } from './api'
import { useStore } from './store'
import { useFrameSaves } from './frameSaves'

/** The open canvas's frame statuses: its workspace's, or the defaults. */
export function useFrameStatuses(): readonly FrameStatus[] {
  return useStore((s) => s.canvas?.frameStatuses) ?? DEFAULT_FRAME_STATUSES
}

/** Write a status to each frame, one request each. Waits for server
 *  confirmation: a sign-off must never appear to succeed offline, and a frame
 *  with changes still saving or streaming is never signed off. */
async function saveEach(frames: Frame[], signOff: boolean, save: (frame: Frame) => Promise<Frame>): Promise<void> {
  let saved = 0
  let failure: string | undefined
  for (const frame of frames) {
    if (signOff && (useFrameSaves.getState().pending[frame.id] || useStore.getState().streams[frame.id])) {
      failure = 'Wait for changes to finish saving before approving.'
      continue
    }
    try {
      const updated = await save(frame)
      const current = useStore.getState().canvas?.frames.find((f) => f.id === frame.id)
      // A newer websocket update may arrive before this response. Keep it.
      if (current && current.updatedAt <= updated.updatedAt) {
        useStore.getState().patchFrameLocal(frame.id, {
          approval: updated.approval,
          updatedAt: updated.updatedAt,
          updatedBy: updated.updatedBy,
        })
      }
      saved++
    } catch (err) {
      failure = errorMessage(err, 'Couldn’t update the status. Please try again.')
    }
  }
  if (failure) {
    const prefix = saved ? `${saved} of ${frames.length} screens updated. ` : ''
    useStore.getState().pushNotice(prefix + failure)
  }
}

/** The sign-off toggle: the first approved status, or back to the first draft status. */
export function setFramesApproval(frames: Frame[], status: 'ready_for_dev' | 'draft'): Promise<void> {
  return saveEach(frames, status === 'ready_for_dev', (frame) =>
    api.setFrameApproval(frame.id, status, frame.updatedAt),
  )
}

/** Move frames to one of the canvas's statuses. */
export function setFramesStatus(frames: Frame[], status: FrameStatus): Promise<void> {
  return saveEach(frames, isSignOff(status.category), (frame) =>
    api.setFrameStatus(frame.id, status.id, frame.updatedAt),
  )
}
