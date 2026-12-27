import * as allowance from './allowance.ts'

/* The free task that a request of a comment spends. */

export interface TaskLimit {
  used: number
  limit: number
}

/** Give back the task a request spent, to the account that paid, if one did. */
export async function giveTaskBack(payer: string | undefined): Promise<void> {
  if (!payer) return
  await allowance.giveBackResidentTask(payer).catch((err) => {
    console.error(`[comments] could not give a resident task back to ${payer}:`, err)
  })
}
