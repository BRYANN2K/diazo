import type { Request, RequestHandler, Response } from 'express'
import { loggable, refusal, WriteLost } from './db/failure.ts'

/** The longest that a request waits for the database. A browser gives up after fifteen seconds. */
const ANSWER_MS = 10_000

const NOT_SAVED = { error: 'This could not be saved. Try again.' }

/**
 * A request always has its answer: an error when the database is slow, or gone.
 * It stands before the session, which is read in the database too. The work goes
 * on, and the same request sent again finds what it did.
 */
export const answerInTime =
  (ms = ANSWER_MS): RequestHandler =>
  (_req, res, next) => {
    const late = setTimeout(() => {
      if (!res.headersSent) res.status(503).json(NOT_SAVED)
    }, ms)
    res.once('close', () => clearTimeout(late))
    next()
  }

/** A route whose answer says what the database did: when it refuses, an error. One
 *  that it would refuse every time is not worth another try. */
export function answered<P>(route: (req: Request<P>, res: Response) => Promise<unknown>): RequestHandler<P> {
  return (req, res) => {
    route(req, res).catch((err: unknown) => {
      /* its answer has left already: too late (`answerInTime`) */
      if (res.headersSent) return
      console.error(`[comments] ${req.method} ${req.originalUrl} was not saved:`, loggable(err))
      res.status(refusal(err) instanceof WriteLost ? 400 : 503).json(NOT_SAVED)
    })
  }
}
