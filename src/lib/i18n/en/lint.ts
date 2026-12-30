/** The anti-slop lint: the Quality section of the Inspector. */
export const lint = {
  groupQuality: 'Quality',
  /* the one line of the Inspector; the issues themselves are one click below */
  summary: { one: '{count} issue · shown in review', other: '{count} issues · shown in review' },
  summaryClean: 'no issues',
  summaryNone: 'not checked yet',
  noIssues: 'No lint issues — the design passes every check.',
  notLinted: 'Not linted yet — the check runs after each design change.',
  issueSeverityError: 'Error',
  issueSeverityWarning: 'Warning',
  pickIssueTitle: 'Select the element this issue is about',
  engineStatic: 'checked from HTML only (no rendered page)',
} as const
