import { copyFile, mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { PGlite } from '@electric-sql/pglite'
import { drizzle } from 'drizzle-orm/pglite'
import { migrate } from 'drizzle-orm/pglite/migrator'
import { getTableConfig } from 'drizzle-orm/pg-core'
import { describe, expect, it } from 'vitest'
import { runs } from '../server/db/schema.ts'

/* 0087_run_queue adds the queue's lease to the runs (docs/runs.md, The
   queue) and nothing else: three columns with safe defaults and one index.
   It applies on a fresh database and on one at 0086, where the runs already
   there keep every value and read as free (no lease, no claim). */

const migrationsFolder = path.resolve('server/db/migrations')
const TAG = '0087_run_queue'

interface Journal {
  entries: { tag: string; idx: number; when: number }[]
}

async function journal(): Promise<Journal> {
  return JSON.parse(await readFile(path.join(migrationsFolder, 'meta/_journal.json'), 'utf8')) as Journal
}

/** A migrations folder holding the journal's entries up to `last`. */
async function folderUpTo(last: string): Promise<string> {
  const full = await journal()
  const dir = await mkdtemp(path.join(tmpdir(), 'diazo-run-queue-migration-'))
  await mkdir(path.join(dir, 'meta'))
  const entries = full.entries.filter((entry) => entry.tag <= last)
  await writeFile(path.join(dir, 'meta/_journal.json'), JSON.stringify({ ...full, entries }))
  for (const entry of entries)
    await copyFile(path.join(migrationsFolder, `${entry.tag}.sql`), path.join(dir, `${entry.tag}.sql`))
  return dir
}

async function columns(client: PGlite): Promise<string[]> {
  const result = await client.query<{ column_name: string }>(
    "SELECT column_name FROM information_schema.columns WHERE table_name = 'runs' ORDER BY column_name",
  )
  return result.rows.map((row) => row.column_name)
}

describe(TAG, () => {
  it('is the latest migration and only adds nullable or defaulted columns and an index', async () => {
    const tags = (await journal()).entries.map((entry) => entry.tag)
    expect(tags.at(-1)).toBe(TAG)
    const sql = await readFile(path.join(migrationsFolder, `${TAG}.sql`), 'utf8')
    const statements = sql
      .split('--> statement-breakpoint')
      .map((statement) => statement.trim())
      .filter(Boolean)
    expect(statements).toHaveLength(4)
    for (const statement of statements)
      expect(statement).toMatch(
        /^(ALTER TABLE "runs" ADD COLUMN "\w+" (bigint DEFAULT 0 NOT NULL|text);|CREATE INDEX ")/,
      )
    expect(sql).not.toMatch(/\b(DROP|RENAME|DELETE|UPDATE|TRUNCATE)\b/i)
  })

  it('applies on top of 0086 and keeps the runs already there, free to take', async () => {
    const baseline = await folderUpTo('0086_runs')
    const client = new PGlite()
    try {
      const db = drizzle(client)
      await migrate(db, { migrationsFolder: baseline })
      await client.exec(
        `INSERT INTO runs (id, canvas_id, kind, agent, owner_name, state, title, attempt, created_at, started_at)
         VALUES ('run_1', 'c1', 'task', 'Diazo', 'Ann', 'running', 'Fix the hero', 2, 1, 2)`,
      )
      await client.exec(`INSERT INTO run_events (run_id, seq, at, type, payload) VALUES ('run_1', 1, 1, 'state', '{}')`)
      await migrate(db, { migrationsFolder })
      /* a second boot finds nothing to do */
      await migrate(db, { migrationsFolder })
      const row = await client.query(
        'SELECT id, state, attempt, started_at, lease_until, lease_owner, claimed_by FROM runs',
      )
      expect(row.rows).toEqual([
        {
          id: 'run_1',
          state: 'running',
          attempt: 2,
          started_at: 2,
          lease_until: 0,
          lease_owner: null,
          claimed_by: null,
        },
      ])
      expect((await client.query('SELECT count(*)::int AS n FROM run_events')).rows).toEqual([{ n: 1 }])
    } finally {
      await client.close()
      await rm(baseline, { recursive: true, force: true })
    }
  }, 60_000)

  it('gives a fresh database exactly the columns the drizzle schema declares, and the queue index', async () => {
    const client = new PGlite()
    try {
      await migrate(drizzle(client), { migrationsFolder })
      const config = getTableConfig(runs)
      expect(await columns(client)).toEqual(config.columns.map((column) => column.name).sort())
      expect(await columns(client)).toEqual(expect.arrayContaining(['lease_until', 'lease_owner', 'claimed_by']))
      const index = await client.query<{ indexdef: string }>(
        "SELECT indexdef FROM pg_indexes WHERE indexname = 'runs_queue_idx'",
      )
      expect(index.rows[0]?.indexdef).toMatch(/\(state, lease_until, created_at\)/)
    } finally {
      await client.close()
    }
  }, 60_000)
})
