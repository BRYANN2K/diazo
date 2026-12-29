/** What one draws with the Mark tool, and the window for two words (src/components/MarkWindow.tsx). */
export const ink = {
  drawing: 'Drawing',
  /* what one draws where the page has nothing yet */
  sketch: 'Sketch',
  /* the window for two words, on what one drew or clicked */
  window: 'Write on it',
  inFrame: 'in {name}',
  noteLabel: 'Your words',
  placeholderAgents: 'Two words, or @ to ask an agent',
  placeholderPeople: 'Two words, or @ to name somebody',
  saved: 'Saved',
  /* it is in this browser, and the server does not have it yet */
  savedComputer: 'Saved on this computer',
  savedPhone: 'Saved on this phone',
  unreadTitle: 'Not saved. This version of Diazo cannot send it.',
  notSaved: 'Not saved',
  tryAgain: 'Try again',
  lettersLeft: { one: '{count} letter left', other: '{count} letters left' },
  tooLong: { one: '{count} letter too many.', other: '{count} letters too many.' },
  delete: 'Delete this drawing',
  deleteComment: 'Delete this comment',
  giveUp: 'Give up what is not saved',
  drawingDeleted: 'Drawing deleted.',
  commentDeleted: 'Comment deleted.',
  undo: 'Undo',
  /* a mark drawn in a review and never sent */
  onlyYou: 'Only you see this',
  share: 'Share',
  notShared: 'It was not shared. {why}',
  stays: 'It was not deleted. {why}',
  removeWaits: 'No answer yet. We keep trying.',
  lost: 'It could not be brought back.',
  noTaskLeft: 'Saved, but nobody was asked: you have no task left to give an agent.',
  whatToDo: 'What to do',
  /* Home, when the canvas is closed to who wrote */
  closedCanvas: 'You can no longer open {name}. What you wrote there was not saved.',
  closedCanvasUnnamed: 'You can no longer open a canvas. What you wrote there was not saved.',
  changeWords: 'Change your words',
  /* why the server says no */
  whyAuthor: 'Only the person who wrote this can change it.',
  whyAnswered: 'Somebody has answered, so this stays as it is.',
  whyAgent: 'An agent has this, so it stays as it is.',
  whySolved: 'This is solved, so it stays as it is.',
  whyAccess: 'You can no longer comment here.',
  whyFrame: 'Its frame is gone.',
  whyPage: 'Its page is gone.',
  whyDeleted: 'This comment was deleted.',
  whyLong: 'These words are too long.',
  fullOfThings: 'Twelve things at most.',
  whyOther: 'The server did not take it.',
  /* why it is nowhere but on this page */
  whyNoAnswer: 'The server does not answer, and this browser cannot keep it.',
  whyNotTaken: 'The server did not take it, and this browser cannot keep it.',
  /* before one leaves for another canvas or Home */
  leaveTitle: 'Leave without saving?',
  leaveText: 'What you wrote here is not saved. It is lost if you leave now.',
  leaveStay: 'Stay',
  leaveGo: 'Leave',
  /* the marks of a review, from before */
  intentKeep: 'Keep',
  intentIdea: 'Idea',
  imageRegion: 'image region',
} as const
