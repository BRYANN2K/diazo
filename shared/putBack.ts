/**
 * What "Look at before" and "Put it back" know of a comment that an agent did (server/putBack.ts).
 * The server decides: the browser shows this, and sends `told` back with the answer.
 */
export interface PutBackFacts {
  /** what the server compares with what it finds when the answer comes */
  told: string
  /** the frames as they were before the comment asked for. No version: the frame was not there */
  before: { frameId: string; versionId?: string }[]
  /** done with no change of a frame between them and the one asked for: the same "before" */
  along: string[]
  /** done on these frames since: they go back too */
  since: { commentIds: string[]; agents: string[] }
  /** who changed one of these frames since */
  changedBy: { name: string; isYou: boolean }[]
  /** the comments on the frames that go away, which go with them */
  goingComments: number
  /** the agent at work on one of these frames: nothing can be put back now */
  busy?: string
}

/** Why nothing was put back. `gone`: there is no "before" any more. `facts`: what would be taken
 *  away is not what was told, so one is asked again. */
export interface PutBackRefusal {
  error: string
  gone?: true
  busy?: string
  facts?: PutBackFacts
}
