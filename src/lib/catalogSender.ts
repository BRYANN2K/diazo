/**
 * The models a desktop's CLI lists, on their way to the server: they ride on a
 * poll when they changed, and again when the server says it holds none of this
 * desktop's (it restarted, another computer was running the work). Every other
 * poll, one every three seconds, carries nothing.
 */
export function catalogSender<T>() {
  /* what the server holds, as it was sent */
  let held: string | undefined
  return {
    async poll<R extends { wantsCatalog?: boolean }>(
      models: readonly T[] | undefined,
      send: (models: readonly T[] | undefined) => Promise<R>,
    ): Promise<R> {
      const now = models && JSON.stringify(models)
      const answer = await send(now === held ? undefined : models)
      held = answer.wantsCatalog ? undefined : now
      return answer
    },
  }
}
