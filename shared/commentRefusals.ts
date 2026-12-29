/**
 * The word beside the sentence of a refusal (`why`), for a browser that sends a
 * comment late and must know what to do with it. The words do not change: a page
 * may be older or newer than the server. A refusal without one of them says
 * nothing about the comment or its place (docs/TECHSTACK.md, Comments).
 */
export type CommentRefusal =
  /** the frame it is about was deleted */
  | 'frame'
  /** the page it is on was deleted, and it is on no frame */
  | 'page'
  /** this person may not comment on this canvas, or there is no such canvas */
  | 'access'
  /** somebody has answered it, so its words stay and it cannot be deleted */
  | 'answered'
  /** an agent has it, and the same follows */
  | 'agent'
  /** it is solved, and the same follows */
  | 'solved'
