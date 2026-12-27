const serving = new Map<string, Promise<unknown>>()

/** Serve a request once those before it, about the same thing, are over. */
export function inOrder<T>(id: string, serve: () => Promise<T>): Promise<T> {
  const mine = (serving.get(id) ?? Promise.resolve()).then(serve, serve)
  serving.set(id, mine)
  const over = () => {
    if (serving.get(id) === mine) serving.delete(id)
  }
  mine.then(over, over)
  return mine
}
