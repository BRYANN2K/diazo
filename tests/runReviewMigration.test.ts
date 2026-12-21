import { copyFile, mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { PGlite } from '@electric-sql/pglite'
import { drizzle } from 'drizzle-orm/pglite'
import { migrate } from 'drizzle-orm/pglite/migrator'
import { getTableConfig } from 'drizzle-orm/pg-core'
import { describe, expect, it } from 'vitest'
import { runFrames, runs } from '../server/db/schema.ts'

/* 0089_run_review adds the review of a run's frames (docs/runs.md, Review)
   and nothing else: one table, two indexes and a nullable column on the runs.
   It applies on a fresh database and on one at 0087 or 0088, where the runs
   already there keep every value and read as never reviewed. */

const migrationsFolder = path.resolve('server/db/migrations')
const TAG = '0089_run_review'

interface Journal {
  entries: { tag: string; idx: number; when: number }[]
}

async function journal(): Promise<Journal> {
  return JSON.parse(await readFile(path.join(migrationsFolder, 'meta/_journal.json'), 'utf8')) as Journal
}

/** A migrations folder holding the journal's entries up to `last`. */
async function folderUpTo(last: string): Promise<string> {
  const full = await journal()
  const dir = await mkdtemp(path.join(tmpdir(), 'diazo-run-review-migration-'))
  await mkdir(path.join(dir, 'meta'))
  const entries = full.entries.filter((entry) => entry.tag <= last)
  await writeFile(path.join(dir, 'meta/_journal.json'), JSON.stringify({ ...full, entries }))
  for (const entry of entries)
    await copyFile(path.join(migrationsFolder, `${entry.tag}.sql`), path.join(dir, `${entry.tag}.sql`))
  return dir
}

async function columns(client: PGlite, table: string): Promise<string[]> {
  const result = await client.query<{ column_name: string }>(
    'SELECT column_name FROM information_schema.columns WHERE table_name = $1 ORDER BY column_name',
    [table],
  )
  return result.rows.map((row) => row.column_name)
}

describe(TAG, () => {
  it('is the latest migration and only adds a table, its indexes and a nullable column', async () => {
    const entries = (await journal()).entries
    expect(entries.at(-1)?.tag).toBe(TAG)
    expect(entries.map((entry) => entry.when)).toEqual(entries.map((entry) => entry.when).sort((a, b) => a - b))
    const sql = await readFile(path.join(migrationsFolder, `${TAG}.sql`), 'utf8')
    const statements = sql
      .split('--> statement-breakpoint')
      .map((statement) => statement.trim())
      .filter(Boolean)
    expect(statements).toHaveLength(4)
    for (const statement of statements)
      expect(statement).toMatch(
        /^(CREATE TABLE "run_frames" |ALTER TABLE "runs" ADD COLUMN "outcome" text;|CREATE INDEX "run_frames_)/,
      )
    expect(sql).not.toMatch(/\b(DROP|RENAME|DELETE|UPDATE|TRUNCATE)\b/i)
  })

  it.each(['0087_run_queue', '0088_ask_v2_models'])(
    'applies on top of %s and keeps its runs',
    async (last) => {
      const baseline = await folderUpTo(last)
      const client = new PGlite()
      try {
        const db = drizzle(client)
        await migrate(db, { migrationsFolder: baseline })
        await client.exec(
          `INSERT INTO runs (id, canvas_id, kind, agent, owner_name, state, title, frame_ids, attempt, created_at, ended_at)
         VALUES ('run_1', 'c1', 'task', 'Diazo', 'Ann', 'done', 'Fix the hero', '["f1"]', 2, 1, 2)`,
        )
        await client.exec(
          `INSERT INTO run_events (run_id, seq, at, type, payload) VALUES ('run_1', 1, 1, 'state', '{}')`,
        )
        await migrate(db, { migrationsFolder })
        /* a second boot finds nothing to do */
        await migrate(db, { migrationsFolder })
        const row = await client.query('SELECT id, state, attempt, frame_ids, ended_at, outcome FROM runs')
        expect(row.rows).toEqual([
          { id: 'run_1', state: 'done', attempt: 2, frame_ids: ['f1'], ended_at: 2, outcome: null },
        ])
        expect((await client.query('SELECT count(*)::int AS n FROM run_events')).rows).toEqual([{ n: 1 }])
        await client.exec(
          `INSERT INTO run_frames (run_id, frame_id, canvas_id, name, touched_at) VALUES ('run_1', 'f1', 'c1', 'Hero', 1)`,
        )
        const frame = await client.query('SELECT created, executions, decision, before_version_id FROM run_frames')
        expect(frame.rows).toEqual([{ created: false, executions: [], decision: 'pending', before_version_id: null }])
        /* a run holds one decision per frame */
        await expect(
          client.exec(
            `INSERT INTO run_frames (run_id, frame_id, canvas_id, name, touched_at) VALUES ('run_1', 'f1', 'c1', 'Hero', 2)`,
          ),
        ).rejects.toThrow()
      } finally {
        await client.close()
        await rm(baseline, { recursive: true, force: true })
      }
    },
    60_000,
  )

  it('gives a fresh database exactly the columns the drizzle schema declares', async () => {
    const client = new PGlite()
    try {
      await migrate(drizzle(client), { migrationsFolder })
      for (const table of [runs, runFrames]) {
        const config = getTableConfig(table)
        expect(await columns(client, config.name)).toEqual(config.columns.map((column) => column.name).sort())
      }
    } finally {
      await client.close()
    }
  }, 60_000)
})
