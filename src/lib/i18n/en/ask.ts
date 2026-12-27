/** The Ask panel (src/components/ask/): the conversation with the agent, its
 *  one field, and the other views it holds. */
export const ask = {
  newThread: 'New thread',
  back: 'Back to Ask',

  /* a conversation nobody has started */
  startTitle: 'What should change?',
  startBody: 'Diazo draws a small change at once, for you to keep or revert. Larger work gets a plan first.',
  startRoomTitle: 'Talk it over',
  startRoomBody: 'Everyone on this canvas reads what you write here. Its editors can ask the agent.',
  startReadTitle: 'Nothing asked yet',
  startReadBody: 'What the editors of this canvas ask the agent shows up here.',
  suggestPricing: 'Design a pricing page',
  suggestPricingPrompt: 'Design a pricing page: three tiers, a feature comparison and a short FAQ.',
  suggestLanding: 'Plan a landing page',
  suggestLandingPrompt:
    'Plan a landing page for this product: a hero, three feature sections, social proof and a call to action.',
  suggestReview: 'Review “{name}” for accessibility',
  suggestReviewPrompt:
    'Review the frame “{name}” for accessibility: contrast, hierarchy, tap targets and labels. List the fixes before changing anything.',
  suggestSkill: 'Use the /{name} skill',
  recent: 'Recent',
  projectRead: 'Diazo reads it while it plans',
  projectClosed: 'closed, open the Diazo desktop app so the agent can read it',

  /* the conversation */
  log: 'Conversation',
  you: 'You',
  jumpLatest: 'Jump to latest',
  newLines: 'New messages',

  /* where an ask stands, beside the agent's name */
  stateQueued: 'queued',
  stateWorking: 'working',
  stateAnswer: 'needs your answer',
  stateAnyAnswer: 'needs an answer',
  stateApproval: 'needs your approval',
  stateAnyApproval: 'needs an approval',
  stateReview: 'ready for review',
  stateDone: 'done',
  stateFailed: 'failed',
  stateStopped: 'stopped',
  stateStoppedBy: 'stopped by {name}',
  failed: 'The agent could not take that ask.',

  /* its steps */
  steps: 'Steps',
  tableBox: 'Table',
  codeBox: 'Block of code',
  noSteps: 'It answered without touching the canvas.',
  step_waiting: 'waiting',
  step_failed: 'failed',
  step_stopped: 'stopped',

  /* a design plan */
  planTitle: 'Design plan',
  planStatus_proposed: 'proposed',
  planStatus_approved: 'approved',
  planStatus_launched: 'launched',
  planStatus_revised: 'superseded',
  planStatus_canceled: 'canceled',
  planReuse: 'reuses {items}',
  planQuestions: 'Open questions',
  planLaunch: 'Go design',
  planLaunchTitle: 'Queue one card per screen: the canvas only changes from those',
  planEdit: 'Edit',
  planRevise: 'Revise',
  planReviseTitle: 'Ask the agent for a new version of this plan',
  planCancel: 'Cancel',
  planCancelTitle: 'Drop this plan: nothing is queued',
  planLaunchedBy: 'launched by {name}',
  planEditSummary: 'Plan summary',
  planEditScreenName: 'Screen name',
  planEditScreenOutline: 'What the screen shows',
  planSave: 'Save plan',
  planCancelEdit: 'Back',
  planRemoveReference: 'Remove this reference from the plan',

  /* the field */
  label: 'Ask the agent',
  labelRoom: 'Message the room',
  placeholderNew: 'Ask for a change, or type / for {list}',
  placeholderReply: 'Reply, or type / for {list}',
  placeholderAnswer: 'Answer, or type / for {list}',
  placeholderPlan: 'Change the plan, or type / for {list}',
  /* {list} of the four above: on a computer, then on a phone */
  listOfSkills: 'skills',
  listOfActions: 'actions',
  placeholderRoom: 'Write to the room',
  send: 'Send',
  sending: 'Sending…',
  sendHint: 'Send (Enter)',
  sendFailed: 'Could not send. Try again.',
  attach: 'Attach images',
  /* its "+" */
  add: 'Add something',
  useSkill: 'Use a skill',
  compare: 'Compare models',
  dictate: 'Dictate',
  drop: 'Drop images to attach them',
  imageTooBig: '“{name}” is over 5 MB',
  imagesTooMany: { one: 'Up to {count} image at a time', other: 'Up to {count} images at a time' },
  notAnImage: '“{name}” is not an image',
  added: '{name} added',
  element: 'element',
  frames: { one: '{count} frame', other: '{count} frames' },
  framesOf: '{count} of {total} frames',
  remove: 'Remove {name}',
  targetGone: 'What you pointed at is no longer on the canvas. It is off the field: send again when ready.',

  /* the line beside what is picked */
  besideLabel: 'Ask about {name}',
  besidePlaceholder: 'What should change?',
  besidePlaceholderPage: 'What should change on this page?',
  besideAgain: 'Try again',
  besideGone: 'This was deleted. Nothing is sent, and your words stay here.',
  besideOffline: 'You are offline. Your words stay here.',
  besideMissing: 'Something here was just deleted. Try again.',
  besideDrawing: 'An agent is drawing this frame. Try again in a moment.',
  besideLeftFailed: 'Could not send what you asked about “{name}”. Your words are still there.',
  besideLeftLost: 'Could not send what you asked about “{name}”.',
  keptFrom: 'Kept from {time}',
  keptWithout: {
    one: 'Kept from {time}, without its picture',
    other: 'Kept from {time}, without its {count} pictures',
  },
  /* after the name of what is picked and the key */
  hint: 'to ask for a change, right beside it.',
  hintSaid: 'Press / to ask for a change, right beside what is picked.',

  /* its two lists */
  listSaid: { one: '{name}, {count} choice', other: '{name}, {count} choices' },
  pointAt: 'Point at a frame or a page',
  act: 'Skills and actions',
  listFrames: 'Frames on this page',
  listPages: 'Pages',
  listSkills: 'Skills',
  listActions: 'Actions',
  /* under the list of `/` */
  listFoot: '@ points at a frame or a page.',
  /* on a phone */
  actDuel: 'Compare models on this brief',
} as const
