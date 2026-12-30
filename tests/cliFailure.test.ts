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
  ['Cannot read /a/b.txt or /c/d.txt', 'Cannot read … or …'],
  ['See https://claude.ai/settings/usage to upgrade', 'See … to upgrade.'],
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

/* a path in a sentence: its end is a guess once a folder or a file holds spaces */
const PATHS = [
  '/Users/ann/Contract.pdf',
  '/Users/ann/My secret Contract.pdf',
  '/Users/ann/Terms and Contract.pdf',
  '/Users/ann/Dr. Contract/file.txt',
  '/Users/ann/Client Contract',
  '~/Contract',
  '$HOME/Contract',
  'C:/ann',
  String.raw`C:\Users\ann\Contract.exe`,
  String.raw`C:\Users\Ann Lee\new Contract.exe`,
  String.raw`\\server\ann\My Contract.txt`,
]
const inJson = (message: string) => `API Error: 400 ${JSON.stringify({ type: 'error', error: { message } })}`

it.each(PATHS)('leaves nothing of the path %s, and keeps the words around it', (path) => {
  for (const [said, read] of [
    [`Cannot open ${path}`, 'Cannot open …'],
    [`Cannot open ${path}: denied`, 'Cannot open …: denied.'],
    [`Cannot open ${path} because it is locked`, 'Cannot open … because it is locked.'],
    [`Cannot open "${path}" now`, 'Cannot open … now.'],
    [`Cannot open '${path}`, 'Cannot open …'],
  ] as const) {
    expect(cliFailure(said)).toBe(read)
    expect(cliFailure(inJson(said))).toBe(`API Error: 400 ${read}`)
    expect(cliFailure(inJson(inJson(said)))).toBe(`API Error: 400 API Error: 400 ${read}`)
  }
})

it.each([
  ['Refused token=AIzaSyAbcdefGhijkLmnop', 'Refused token=…'],
  ['Bad key AIzaSyAbcdefGhijkLmnop given', 'Bad key … given.'],
  ['ANTHROPIC_API_KEY=hunter is wrong', 'ANTHROPIC_API_KEY=… is wrong.'],
  ['Header "x-api-key": "abcdefgh" refused', 'Header "x-api-key": "…" refused.'],
  ['password: hunter2 refused', 'password: … refused.'],
  ['Got hGfTrEdSwQaZxCvBnMkLoP back', 'Got … back.'],
  ['Got qwertyuioplkjhgfdsazxcvb back', 'Got … back.'],
  ['Authorization: Basic YW5uOnB3 refused', 'Authorization: … refused.'],
])('hides a key that has no digit or says its name in %j', (text, reason) => {
  expect(cliFailure(text)).toBe(reason)
})

it.each([
  'Invalid token: authentication required.',
  'The bearer token is expired.',
  'Max turns (24) reached.',
  'UnhandledPromiseRejection: AuthenticationError.',
  'ERR_MODULE_NOT_FOUND.',
  'Credit balance is too low.',
])('keeps %j whole: it holds nothing private', (text) => {
  expect(cliFailure(text)).toBe(text)
})

it('is quick on a text made to be slow', () => {
  const since = performance.now()
  for (const part of ['x@', 'a/', '"', "'a ", 'key', 'Bearer ', '{"', String.raw`{"message":"\\`])
    cliFailure(part.repeat(30_000))
  expect(performance.now() - since).toBeLessThan(2000)
})
