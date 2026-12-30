/* The clock of `steadyInterval`: a tick every `ms`, the number it is sent. */
self.onmessage = ({ data: ms }: MessageEvent<number>) => {
  setInterval(() => self.postMessage(null), ms)
}
