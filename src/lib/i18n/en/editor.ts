/** The shell of the editor: the columns, the bottom bar, what a phone has in it (Talk
 *  and "…"), and Review Ink's bar (src/components/editor/). */
export const editor = {
  /* the top line */
  layersToggle: 'Layers',
  columnToggle: 'Layers, assets',
  rightColumnFold: 'Fold the right column',
  rightColumnOpen: 'Open the right column',

  /* the "…" of the left column */
  columnMenu: 'About this canvas',
  everything: 'Everything that happened',
  connectAgent: 'Connect an agent',
  linkedFolder: 'Linked folder',
  copyCanvasLink: 'Copy the canvas link',
  copyCanvasId: 'Copy the canvas ID',

  /* the bottom bar; Talk, and what is in "…", are a phone's */
  barLabel: 'Canvas tools',
  talk: 'Talk',
  talkTitle: 'Talk: dictate to the agent',
  talkListening: 'Listening',
  talkStop: 'Stop dictation',
  talkStopped: 'Dictation is off',
  talkDenied: 'Diazo could not use the microphone ({error}).',
  ask: 'Ask',
  askTitle: 'Ask the agent',
  askClose: 'Close Ask',
  askHeading: 'Ask',
  more: 'More',
  moreTitle: 'More tools and actions',
  moreEdit: 'Edit',
  moreTools: 'More tools',
  moreCanvas: 'Canvas',
  moreAgents: 'Agents',
  zoomTool: 'Zoom (hold Z)',
  canvasInfo: 'Canvas info',
  canvasIdCaption: 'Canvas ID, for the MCP tools',
  agentActivity: 'Agent activity',
  memory: 'Memory',
  versionHistoryReason: 'Select one frame to see its versions',

  /* Review Ink's bar */
  reviewBar: 'Review tools',
  reviewHint: 'Review mode · draw on any frame',
  reviewColour: 'colour',
  reviewExit: 'exit',
  reviewErase: 'Erase the last mark',
  reviewClose: 'Leave review mode',
  reviewCount: { one: '{count} mark', other: '{count} marks' },
  reviewDelete: 'Delete mark',

  /* the place where an agent will draw its first frame */
  frameDrafting: 'drafting',
  frameDraftingStep: 'drafting, {index} of {total}',

  /* what an agent does with a frame, on its title line */
  frameDrawingStep: '{name}, {index} of {total}',
  frameWaitingAnswer: 'waits for your answer',
  frameWaitingAnyAnswer: 'waits for an answer',
  frameCreatedBy: 'new, by {name}',
  frameChangedBy: 'changed by {name}',
} as const
