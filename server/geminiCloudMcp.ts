import type { Request, Response } from 'express'
import { geminiCloudRuns, geminiCloudWorkerFor } from './geminiCloudRuns.ts'
import { store } from './store.ts'
import { canEditCanvas } from './access.ts'
import { isBanned } from './auth.ts'
import { serveRunTools } from './runMcp.ts'

/** Run-scoped capability; Google credentials never reach Doop's web server. */
export async function handleGeminiCloudMcp(req: Request, res: Response) {
  const id = req.params.id ?? ''
  const token = req.headers.authorization?.replace(/^Bearer /, '') ?? ''
  const run = geminiCloudRuns.authorized(id, token)
  const canExecute = async () => {
    if (!run || !geminiCloudWorkerFor(run.userId)) return false
    const canvas = await store.load(run.request.canvasId)
    return !!canvas && canEditCanvas(run.userId, canvas) && !(await isBanned(run.userId))
  }
  if (!run || !(await canExecute())) {
    res.status(403).json({ error: 'Gemini cloud run unavailable' })
    return
  }
  await serveRunTools(req, res, run.request.tools, async ({ name, input }) => ({
    result: await geminiCloudRuns.execute(id, token, name, input, canExecute),
  }))
}
