/** The sliders of a frame, at the top of its settings (src/components/tune/). */
export const tune = {
  title: 'Tune',
  setByYou: 'Set by you',
  setBy: 'Set by {name}',
  somebodyElse: 'somebody else',
  asLeft: 'As {name} left it',
  asAgentLeft: 'As the agent left it',
  justMoved: '{name} has just moved it',
  back: 'Back to {value}, as {name} left it',
  backUnnamed: 'Back to {value}, as the agent left it',
  on: 'on',
  off: 'off',
  noWord: 'no word',
  ends: 'From {min} to {max}',
  drawing: '{name} is drawing this frame',
  locked: 'This frame is locked',
  /* the line above the bar (src/components/editor/TuneLine.tsx) */
  letGo: 'Let go, it is kept. {mod}Z goes back.',
  count: { one: '1 slider', other: '{count} sliders' },
  pullThing: {
    one: 'Pull it, or pull the thing itself on the page.',
    other: 'Pull one, or pull the thing itself on the page.',
  },
  pullRow: { one: 'Pull it at the right.', other: 'Pull one at the right.' },
} as const
