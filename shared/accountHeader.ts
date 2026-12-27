/**
 * Names the account that a request is from, for what may leave long after it was written
 * (src/lib/keptComments.ts). The server answers 401 when somebody else is signed in by then,
 * so nothing is ever written under another name. A request without it is taken as before.
 */
export const ACCOUNT_HEADER = 'x-doop-account'
