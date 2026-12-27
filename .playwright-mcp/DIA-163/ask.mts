/* Throwaway. A hand and an agent on the demo: maya sets a slider over HTTP, an agent of hers writes over MCP. */
import type { Page } from 'puppeteer-core'
import { writeSlider } from '../../shared/sliders.ts'
import { call, WEB, type Any } from './kit.mts'

const mine = new WeakMap<Page, { id: string; key: string }>()
export async function me(page: Page) {
  if (!mine.has(page)) {
    const { user } = await call(page, 'GET', '/api/auth/get-session')
    const { secret } = await call(page, 'POST', '/api/agent-keys', { name: 'check' })
    mine.set(page, { id: user.id, key: secret })
  }
  return mine.get(page)!
}
export const read = (page: Page, frame: Any): Promise<Any> => call(page, 'GET', `/api/frames/${frame.id}`)

/** Maya's hand, as the row saves it. */
export async function setByHand(page: Page, frame: Any, variable: string, text: string) {
  const { html, updatedAt } = await read(page, frame)
  const { id } = await me(page)
  const next = writeSlider(html, variable, text, { setBy: id })
  await call(page, 'PATCH', `/api/frames/${frame.id}`, { html: next, expectedUpdatedAt: updatedAt })
}
/** One tool of the MCP server, from Node, with the key of an agent. Gives the words of the answer. */
export async function tool(page: Page, name: string, args: Any, agent = 'Claude Code'): Promise<string> {
  const { key } = await me(page)
  const res = await fetch(`${WEB}/mcp`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', accept: 'application/json, text/event-stream', authorization: `Bearer ${key}` },
    body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name, arguments: { agent_name: agent, ...args } } }),
  })
  const text = await res.text()
  const { result } = JSON.parse(text.startsWith('{') ? text : text.split('data: ')[1]!)
  return result.content.map((one: Any) => one.text ?? '').join('\n')
}
/** The agent writes the whole frame with another value, and its reason when it has one. */
export async function wish(page: Page, frame: Any, variable: string, value: string, why?: string, agent?: string) {
  const { html } = await read(page, frame)
  const name = `:root{${variable}:`
  const at = html.indexOf(name)
  const start = html.lastIndexOf('<style ', at) + 7
  const end = html.indexOf('}', at)
  const next = `${html.slice(0, start)}${why ? `data-why="${why}" ` : ''}${html.slice(start, at)}${name}${value}${html.slice(end)}`
  return tool(page, 'set_frame_html', { frame_id: frame.id, html: next }, agent)
}
/** For phone.mts: Time was set to 18:45 by hand, and a question waits. */
export async function ask(page: Page, frame: Any) {
  await setByHand(page, frame, '--time', '18.75')
  await wish(page, frame, '--time', '16', 'Winter light looks better at 16:00.')
}
