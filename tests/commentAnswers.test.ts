import express from 'express'
import type { Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import { answered, answerInTime } from '../server/commentAnswers.ts'

/** What a browser is told when the database is slow, gone, or refuses. */

const NOT_SAVED = { error: 'This could not be saved. Try again.' }

let server: Server
let finish = () => {}

beforeAll(async () => {
  const app = express()
  app.use(answerInTime(80))
  app.get(
    '/slow',
    answered(async (_req, res) => {
      await new Promise<void>((resolve) => (finish = resolve))
      res.json({ ok: true })
    }),
  )
  app.get(
    '/refused',
    answered(async () => {
      throw new Error('the database is away')
    }),
  )
  app.get(
    '/quick',
    answered(async (_req, res) => res.json({ ok: true })),
  )
  await new Promise<void>((resolve) => (server = app.listen(0, '127.0.0.1', resolve)))
})
afterAll(() => new Promise((resolve) => server.close(resolve)))

async function get(path: string) {
  const res = await fetch(`http://127.0.0.1:${(server.address() as AddressInfo).port}${path}`)
  return { status: res.status, body: await res.json() }
}

describe('a request about a comment', () => {
  it('has an error for an answer when the database is slow, and its work goes on', async () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => {})
    expect(await get('/slow')).toEqual({ status: 503, body: NOT_SAVED })
    /* the late answer goes nowhere, and breaks nothing */
    finish()
    expect(await get('/quick')).toEqual({ status: 200, body: { ok: true } })
    expect(error).not.toHaveBeenCalled()
    error.mockRestore()
  })

  it('has one when it refuses', async () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => {})
    expect(await get('/refused')).toEqual({ status: 503, body: NOT_SAVED })
    expect(error).toHaveBeenCalledTimes(1)
    error.mockRestore()
  })
})
