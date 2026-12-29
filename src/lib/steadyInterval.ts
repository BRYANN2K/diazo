/**
 * `setInterval` for work that goes on while nobody looks. Chromium slows the
 * timers of a page that has been hidden for a while to one call a minute; those
 * of a worker keep their pace. Returns what stops it.
 */
export function steadyInterval(callback: () => void, ms: number): () => void {
  let worker: Worker | undefined
  let timer: ReturnType<typeof setInterval> | undefined
  let stopped = false
  /* no worker here, or its file is gone: a slow clock is better than none */
  const fallBack = () => {
    worker?.terminate()
    worker = undefined
    if (!stopped) timer ??= setInterval(callback, ms)
  }
  try {
    worker = new Worker(new URL('./tick.worker.ts', import.meta.url), { type: 'module' })
    worker.onmessage = () => {
      if (!stopped) callback()
    }
    worker.onerror = fallBack
    worker.postMessage(ms)
  } catch {
    fallBack()
  }
  return () => {
    stopped = true
    worker?.terminate()
    clearInterval(timer)
  }
}
