/** The frame checks (responsive + accessibility): the badge on the frame's
 *  name and their block in the Inspector's Quality section. */
export const checks = {
  /* the title line of a frame under the pointer: design, then a phone, then
     what shows only on a wider screen or with the keyboard ("elsewhere") */
  designProblems: { one: '{count} design problem', other: '{count} design problems' },
  phoneProblems: { one: '{count} problem on a phone', other: '{count} problems on a phone' },
  elsewhereProblems: { one: '{count} problem elsewhere', other: '{count} problems elsewhere' },
  phoneMore: '{count} on a phone',
  elsewhereMore: '{count} elsewhere',
  allProblems: { one: '{count} problem', other: '{count} problems' },
  bothGood: 'Design and phone, all good',
  designGood: 'Design, all good',
  phoneGood: 'Phone, all good',
  allGood: 'all good',
  bothScores: 'Design {design} out of 100, phone {phone}',
  designScore: 'Design {score} out of 100',
  phoneScore: 'Phone {score} out of 100',
  heading: 'Responsive and accessibility',
  notChecked: 'Not checked yet: the checks run in the renderer after each design change.',
  noIssues: 'No issues at 375, 768 or 1440px, and the keyboard walk passes.',
  widthRow: '{width}px',
  widthIssues: { one: '{count} issue', other: '{count} issues' },
  widthOverflow: 'scrolls {px}px sideways',
  widthClean: 'clean',
  focusSummary: 'Keyboard: {reached}/{focusables} reached, {hidden} without visible focus',
  focusUnavailable: 'Keyboard walk did not run',
  run: 'Run checks',
  running: 'Checking…',
  runFailed: 'The checks could not run (no renderer on this server?)',
  stale: 'The design changed since this result',
  allWidths: 'all widths',
  keyboard: 'keyboard',
} as const
