import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import type { TestProject } from 'vitest/node'
import { buildTemplate } from '../../tests/harness.ts'
let dir: string
export async function setup(project: TestProject) {
  dir = mkdtempSync(path.join(tmpdir(), 'doop-test-template-'))
  await buildTemplate(dir)
  project.provide('templateDir', dir)
  project.provide('browserRig', null)
}
export const teardown = () => rmSync(dir, { recursive: true, force: true })
