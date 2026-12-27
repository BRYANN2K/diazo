/** Resolves in a task of its own, so that the page can paint and hear a key between two pieces of long work.
 *  Not a timer: a browser slows those down in a tab that is not in front. */
export function nextTask(): Promise<void> {
  return new Promise((resolve) => {
    const { port1, port2 } = new MessageChannel()
    port1.onmessage = () => {
      port1.close()
      resolve()
    }
    port2.postMessage(null)
  })
}
