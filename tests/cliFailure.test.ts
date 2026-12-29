import { expect, it } from 'vitest'
import { cliFailure } from '../server/cliFailure.ts'

/** The reason a card gives when Claude Code failed: its own words, in one short
 *  sentence, with nothing of the person's computer or account in it. */
it.each([
  ['Invalid API key · Please run /login', 'Invalid API key · Please run /login.'],
  ['Claude AI usage limit reached|1767020400', 'Claude AI usage limit reached.'],
  ["You've hit your limit · resets 3pm (Europe/Paris)", "You've hit your limit · resets 3pm (Europe/Paris)."],
  ['The run failed. Try again later.\nat run (/Users/ann/x.js:1)', 'The run failed.'],
  [
    'API Error: 401 {"type":"error","error":{"type":"authentication_error","message":"OAuth token has expired."}}',
    'API Error: 401 OAuth token has expired.',
  ],
  [
    "There's an issue with the selected model (claude-sonnet-5-6-20260901).",
    "There's an issue with the selected model (claude-sonnet-5-6-20260901).",
  ],
])('reads %j as %j', (text, reason) => {
  expect(cliFailure(text)).toBe(reason)
})

it.each([
  ['Could not open /Users/ann/.claude/settings.json: permission denied', 'Could not open …: permission denied.'],
  ['No such file "/Users/ann/Library/Application Support/dev.bryann2k.diazo/claude/mcp.json"', 'No such file …'],
  ['Cannot find ~/secret and stop', 'Cannot find … and stop.'],
  [String.raw`spawn C:\Users\ann\claude.exe ENOENT`, 'spawn … ENOENT.'],
  ['Bad key sk-ant-oat01-AbC_dEf-123 given', 'Bad key … given.'],
  ['Refused: Authorization Bearer abc.def', 'Refused: Authorization …'],
  ['Session 0f8fad5bd9cb469fa16570867728950e is gone', 'Session … is gone.'],
  ['ann@example.com has no plan', '… has no plan.'],
])('hides what is private in %j', (text, reason) => {
  expect(cliFailure(text)).toBe(reason)
})

it('is one short sentence, however long the words were', () => {
  const reason = cliFailure('word '.repeat(200))!
  expect(reason.length).toBeLessThanOrEqual(160)
  expect(reason).toMatch(/word…$/)
})

it.each([
  '',
  '{"type":"error"}',
  'Claude did not complete the task. Check your login and usage limits, then retry.',
  'Claude exited without a result. Check your CLI login and version, then retry.',
])('is nothing when %j gives no reason', (text) => {
  expect(cliFailure(text)).toBeUndefined()
})
