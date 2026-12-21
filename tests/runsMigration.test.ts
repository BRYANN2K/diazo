import { copyFile, mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { PGlite } from '@electric-sql/pglite'
import { drizzle } from 'drizzle-orm/pglite'
import { migrate } from 'drizzle-orm/pglite/migrator'
import { getTableConfig } from 'drizzle-orm/pg-core'
import { describe, expect, it } from 'vitest'
import { runEvents, runs } from '../server/db/schema.ts'

/* 0086_runs adds the run model (docs/runs.md) and nothing else: it applies on
   a fresh database and on one already at 0085, keeps every earlier row, and
   creates exactly the columns the drizzle schema declares. */

const migrationsFolder = path.resolve('server/db/migrations')

interface Journal {
  entries: { tag: string; idx: number; when: number }[]
}

async function journal(): Promise<Journal> {
  return JSON.parse(await readFile(path.join(migrationsFolder, 'meta/_journal.json'), 'utf8')) as Journal
}

/** A migrations folder holding the journal's entries up to `last`. */
async function folderUpTo(last: string): Promise<string> {
  const full = await journal()
  const dir = await mkdtemp(path.join(tmpdir(), 'diazo-runs-migration-'))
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

describe('0086_runs', () => {
  it('only creates tables and indexes', async () => {
    const tags = (await journal()).entries.map((entry) => entry.tag)
    expect(tags).toContain('0086_runs')
    const sql = await readFile(path.join(migrationsFolder, '0086_runs.sql'), 'utf8')
    const statements = sql
      .split('--> statement-breakpoint')
      .map((statement) => statement.trim())
      .filter(Boolean)
    for (const statement of statements) expect(statement).toMatch(/^CREATE (TABLE|INDEX) "/)
    expect(sql).not.toMatch(/\b(DROP|ALTER|RENAME|DELETE|UPDATE)\b/i)
  })

  it('applies on top of 0085 without touching the rows already there', async () => {
    const baseline = await folderUpTo('0085_agent_quality')
    const client = new PGlite()
    try {
      const db = drizzle(client)
      await migrate(db, { migrationsFolder: baseline })
      await client.exec(
        `INSERT INTO agent_runs (id, canvas_id, kind, agent, label, provider, models, input_tokens, output_tokens,
           cache_read_tokens, cache_write_tokens, cost_estimated, outcome, started_at, ended_at)
         VALUES ('ar1', 'c1', 'design', 'Diazo', 'Diazo (m)', 'anthropic', '[]', 1, 2, 0, 0, false, 'done', 1, 2)`,
      )
      expect(await columns(client, 'runs')).toEqual([])
      await migrate(db, { migrationsFolder })
      /* a second boot finds nothing to do */
      await migrate(db, { migrationsFolder })
      const kept = await client.query('SELECT id, outcome FROM agent_runs')
      expect(kept.rows).toEqual([{ id: 'ar1', outcome: 'done' }])
      await client.exec(
        `INSERT INTO runs (id, canvas_id, kind, agent, owner_name, state, title, created_at)
         VALUES ('run_1', 'c1', 'task', 'Diazo', 'Ann', 'queued', 'Fix the hero', 1)`,
      )
      await client.exec(`INSERT INTO run_events (run_id, seq, at, type, payload) VALUES ('run_1', 1, 1, 'state', '{}')`)
      const row = await client.query('SELECT attempt, tokens_in, frame_ids FROM runs')
      expect(row.rows).toEqual([{ attempt: 1, tokens_in: 0, frame_ids: [] }])
      /* (run_id, seq) is the key: a seq is never stored twice */
      await expect(
        client.exec(`INSERT INTO run_events (run_id, seq, at, type, payload) VALUES ('run_1', 1, 2, 'text', '{}')`),
      ).rejects.toThrow()
    } finally {
      await client.close()
      await rm(baseline, { recursive: true, force: true })
    }
  }, 60_000)

  it('creates on a fresh database exactly the columns the drizzle schema declares', async () => {
    const client = new PGlite()
    try {
      await migrate(drizzle(client), { migrationsFolder })
      for (const table of [runs, runEvents]) {
        const config = getTableConfig(table)
        expect(await columns(client, config.name)).toEqual(config.columns.map((column) => column.name).sort())
      }
      const indexes = await client.query<{ indexname: string }>(
        "SELECT indexname FROM pg_indexes WHERE tablename IN ('runs', 'run_events') ORDER BY indexname",
      )
      expect(indexes.rows.map((row) => row.indexname)).toEqual([
        'run_events_run_id_seq_pk',
        'runs_canvas_idx',
        'runs_chat_message_idx',
        'runs_pkey',
        /* 0087_run_queue (tests/runQueueMigration.test.ts) */
        'runs_queue_idx',
        'runs_state_idx',
        'runs_task_idx',
      ])
    } finally {
      await client.close()
    }
  }, 60_000)
})
