import { copyFile, mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { PGlite } from '@electric-sql/pglite'
import { drizzle } from 'drizzle-orm/pglite'
import { migrate } from 'drizzle-orm/pglite/migrator'
import { getTableConfig } from 'drizzle-orm/pg-core'
import { describe, expect, it } from 'vitest'
import { agentPreferences, runs, tasks } from '../server/db/schema.ts'

/* 0088_ask_v2_models adds a person's model preferences and who a waiting card
   is left for, and nothing else: one table and five nullable columns. It
   applies on a fresh database and on one at 0087, where the cards and runs
   already there keep every value and read as for anyone (docs/runs.md). */

const migrationsFolder = path.resolve('server/db/migrations')
const TAG = '0088_ask_v2_models'
const BEFORE = '0087_run_queue'

interface Journal {
  entries: { tag: string; idx: number; when: number }[]
}

async function journal(): Promise<Journal> {
  return JSON.parse(await readFile(path.join(migrationsFolder, 'meta/_journal.json'), 'utf8')) as Journal
}

/** A migrations folder holding the journal's entries up to `last`. */
async function folderUpTo(last: string): Promise<string> {
  const full = await journal()
  const dir = await mkdtemp(path.join(tmpdir(), 'diazo-ask-v2-migration-'))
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
  it('only adds a table and nullable columns, and runs after every migration before it', async () => {
    const { entries } = await journal()
    const at = entries.findIndex((entry) => entry.tag === TAG)
    expect(at).toBeGreaterThan(entries.findIndex((entry) => entry.tag === BEFORE))
    /* the migrator skips an entry older than the last one it applied */
    for (const earlier of entries.slice(0, at)) expect(earlier.when).toBeLessThan(entries[at]!.when)
    const sql = await readFile(path.join(migrationsFolder, `${TAG}.sql`), 'utf8')
    const statements = sql
      .split('--> statement-breakpoint')
      .map((statement) => statement.trim())
      .filter(Boolean)
    expect(statements).toHaveLength(6)
    for (const statement of statements)
      expect(statement).toMatch(
        /^(CREATE TABLE "agent_preferences" \(|ALTER TABLE "(tasks|runs)" ADD COLUMN "\w+" text;)/,
      )
    expect(sql).not.toMatch(/\b(DROP|RENAME|DELETE|UPDATE|TRUNCATE)\b/i)
  })

  it('applies on top of 0087 and keeps the cards and runs already there, for anyone', async () => {
    const baseline = await folderUpTo(BEFORE)
    const client = new PGlite()
    try {
      const db = drizzle(client)
      await migrate(db, { migrationsFolder: baseline })
      await client.exec(
        `INSERT INTO tasks (id, canvas_id, agent_name, color, status, started_at, queued_by, stage)
         VALUES ('t1', 'c1', '', '#000', 'Fix the hero', 1, 'Ann', 0);
         INSERT INTO runs (id, canvas_id, kind, agent, owner_name, state, title, attempt, created_at, task_id)
         VALUES ('run_1', 'c1', 'task', 'Diazo', 'Ann', 'queued', 'Fix the hero', 2, 1, 't1')`,
      )
      await migrate(db, { migrationsFolder })
      /* a second boot finds nothing to do */
      await migrate(db, { migrationsFolder })
      const card = await client.query('SELECT id, status, stage, route, route_agent, held_task FROM tasks')
      expect(card.rows).toEqual([
        { id: 't1', status: 'Fix the hero', stage: 0, route: null, route_agent: null, held_task: null },
      ])
      const run = await client.query('SELECT id, state, attempt, route, route_agent FROM runs')
      expect(run.rows).toEqual([{ id: 'run_1', state: 'queued', attempt: 2, route: null, route_agent: null }])
      expect((await client.query('SELECT * FROM agent_preferences')).rows).toEqual([])
    } finally {
      await client.close()
      await rm(baseline, { recursive: true, force: true })
    }
  }, 60_000)

  it('applies on a fresh database and matches the schema', async () => {
    const client = new PGlite()
    try {
      await migrate(drizzle(client), { migrationsFolder })
      for (const table of [agentPreferences, tasks, runs]) {
        const { name, columns: declared } = getTableConfig(table)
        expect(await columns(client, name)).toEqual(declared.map((column) => column.name).sort())
      }
      await client.exec(`INSERT INTO agent_preferences (user_id, updated_at) VALUES ('ann', 1)`)
      expect((await client.query('SELECT favorites, last_pick FROM agent_preferences')).rows).toEqual([
        { favorites: [], last_pick: null },
      ])
    } finally {
      await client.close()
    }
  }, 60_000)
})
