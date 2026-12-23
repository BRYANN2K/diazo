import { useEffect, useMemo, useState } from 'react'
import type { RunFrame } from '../../shared/runs'
import { api } from '../lib/api'
import type { FrameSide } from '../lib/framePair'
import { useStore } from '../lib/store'
import { requestFrameHtml } from '../lib/ws'

/** Undefined while it is read, null when there is nothing to show. */
export type ReadSide = FrameSide | null | undefined

export interface FrameSides {
  before: ReadSide
  after: ReadSide
}

/** What the versions read last hold, by id: that never changes. */
const versions = new Map<string, FrameSide>()
const VERSIONS_MAX = 40

function hold(id: string, side: FrameSide) {
  versions.set(id, side)
  for (const oldest of versions.keys()) {
    if (versions.size <= VERSIONS_MAX) break
    versions.delete(oldest)
  }
}

async function readVersion(frameId: string, versionId: string): Promise<FrameSide | null> {
  const held = versions.get(versionId)
  if (held) return held
  try {
    const { html, width, height } = await api.frameVersion(frameId, versionId)
    const side = { html, width, height }
    hold(versionId, side)
    return side
  } catch {
    return null
  }
}

function useVersion(frameId: string, versionId: string | undefined): ReadSide {
  const [read, setRead] = useState<{ id: string; side: FrameSide | null }>()
  useEffect(() => {
    if (!versionId) return
    let live = true
    void readVersion(frameId, versionId).then((side) => live && setRead({ id: versionId, side }))
    return () => {
      live = false
    }
  }, [frameId, versionId])
  if (!versionId) return null
  return read?.id === versionId ? read.side : versions.get(versionId)
}

/** The frame as it is on the canvas; its page may still have to come. */
function useLiveFrame(frameId: string | undefined): ReadSide {
  const frame = useStore((s) => (frameId ? s.canvas?.frames.find((one) => one.id === frameId) : undefined))
  const deferred = frame?.htmlDeferred === true
  useEffect(() => {
    if (frameId && deferred) requestFrameHtml([frameId])
  }, [frameId, deferred])
  const { html, width, height } = frame ?? {}
  return useMemo(() => {
    if (html === undefined || width === undefined || height === undefined) return null
    return deferred ? undefined : { html, width, height }
  }, [html, width, height, deferred])
}

/** A frame as it was before a run and as the run left it. Nothing is read
 *  until it is `wanted`. */
export function useFrameSides(
  { frameId, beforeVersionId, afterVersionId }: Pick<RunFrame, 'frameId' | 'beforeVersionId' | 'afterVersionId'>,
  wanted = true,
): FrameSides {
  const before = useVersion(frameId, wanted ? beforeVersionId : undefined)
  const left = useVersion(frameId, wanted ? afterVersionId : undefined)
  const live = useLiveFrame(wanted && !afterVersionId ? frameId : undefined)
  if (!wanted) return UNREAD
  return { before, after: afterVersionId ? left : live }
}

const UNREAD: FrameSides = { before: undefined, after: undefined }
