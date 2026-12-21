import { copyFile, mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { PGlite } from '@electric-sql/pglite'
import { drizzle } from 'drizzle-orm/pglite'
import { migrate } from 'drizzle-orm/pglite/migrator'
import { getTableConfig } from 'drizzle-orm/pg-core'
import { describe, expect, it } from 'vitest'
import { chatMessages, runs } from '../server/db/schema.ts'

/* 0090_ask_context adds what an ask points at and hands to its design, and
   the thread and the step of a run (docs/runs.md): four nullable columns and
   nothing else. It applies on a fresh database and on one at 0089, where the
   chat and the runs already there keep every value. */

const migrationsFolder = path.resolve('server/db/migrations')
const TAG = '0090_ask_context'
const PREVIOUS = '0089_run_review'

interface Journal {
  entries: { tag: string; when: number }[]
}

async function journal(): Promise<Journal> {
  return JSON.parse(await readFile(path.join(migrationsFolder, 'meta/_journal.json'), 'utf8')) as Journal
}

/** A migrations folder holding the journal's entries up to `last`. */
async function folderUpTo(last: string): Promise<string> {
  const full = await journal()
  const dir = await mkdtemp(path.join(tmpdir(), 'diazo-ask-context-migration-'))
  await mkdir(path.join(dir, 'meta'))
  const entries = full.entries.filter((entry) => entry.tag <= last)
  await writeFile(path.join(dir, 'meta/_journal.json'), JSON.stringify({ ...full, entries }))
  for (const { tag } of entries) await copyFile(path.join(migrationsFolder, `${tag}.sql`), path.join(dir, `${tag}.sql`))
  return dir
}

describe(TAG, () => {
  it('only adds nullable columns, after every other migration', async () => {
    const { entries } = await journal()
    expect(entries.map((entry) => entry.tag)).toContain(TAG)
    expect(entries.map((entry) => entry.when)).toEqual(entries.map((entry) => entry.when).sort((a, b) => a - b))
    const sql = await readFile(path.join(migrationsFolder, `${TAG}.sql`), 'utf8')
    const statements = sql.split('--> statement-breakpoint').map((statement) => statement.trim())
    expect(statements).toHaveLength(4)
    for (const statement of statements)
      expect(statement).toMatch(/^ALTER TABLE "(chat_messages|runs)" ADD COLUMN "\w+" (jsonb|text);$/)
  })

  it(`applies on top of ${PREVIOUS} and keeps its chat and runs`, async () => {
    const baseline = await folderUpTo(PREVIOUS)
    const client = new PGlite()
    try {
      const db = drizzle(client)
      await migrate(db, { migrationsFolder: baseline })
      await client.exec(
        `INSERT INTO chat_messages (id, canvas_id, from_name, text, at, for_agent) VALUES ('m1', 'c1', 'Ann', 'Darker?', 1, true);
         INSERT INTO runs (id, canvas_id, kind, agent, owner_name, state, title, frame_ids, attempt, created_at, ended_at, outcome)
         VALUES ('run_1', 'c1', 'chat', 'Diazo', 'Ann', 'done', 'Darker?', '["f1"]', 2, 1, 2, 'kept')`,
      )
      await migrate(db, { migrationsFolder })
      /* a second boot finds nothing to do */
      await migrate(db, { migrationsFolder })
      expect((await client.query('SELECT id, text, for_agent, context, design FROM chat_messages')).rows).toEqual([
        { id: 'm1', text: 'Darker?', for_agent: true, context: null, design: null },
      ])
      expect(
        (await client.query('SELECT id, state, attempt, frame_ids, outcome, thread_id, progress FROM runs')).rows,
      ).toEqual([
        { id: 'run_1', state: 'done', attempt: 2, frame_ids: ['f1'], outcome: 'kept', thread_id: null, progress: null },
      ])
    } finally {
      await client.close()
      await rm(baseline, { recursive: true, force: true })
    }
  }, 60_000)

  it('gives a fresh database exactly the columns the drizzle schema declares', async () => {
    const client = new PGlite()
    try {
      await migrate(drizzle(client), { migrationsFolder })
      for (const table of [chatMessages, runs]) {
        const config = getTableConfig(table)
        const { rows } = await client.query<{ column_name: string }>(
          'SELECT column_name FROM information_schema.columns WHERE table_name = $1 ORDER BY column_name',
          [config.name],
        )
        expect(rows.map((row) => row.column_name)).toEqual(config.columns.map((column) => column.name).sort())
      }
    } finally {
      await client.close()
    }
  }, 60_000)
})
