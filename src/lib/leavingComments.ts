/** The comments their author deleted here. Whatever the room says of one meanwhile,
 *  this page does not show it again (store.ts), until the deletion is undone. */
export const leavingComments = new Set<string>()

/** The new words of comments the server has, by their id, until it has the words too.
 *  This page shows them in place of what the room says, which is `saved` (store.ts). */
export const unsentWords = new Map<string, { text: string; saved: string }>()
