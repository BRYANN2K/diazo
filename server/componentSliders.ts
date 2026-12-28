import { parse, type DefaultTreeAdapterTypes as Tree } from 'parse5'
import { INSTANCE_ATTR, SOURCE_CSS_ATTR, type ComponentDef } from '../shared/components.ts'
import { canStandAt, readSliders } from '../shared/sliders.ts'
import {
  blockEnd,
  declarationsOf,
  documentVariables,
  extractComponentCss,
  KEPT_ON_ROOT,
  keptOnInstance,
  parseCss,
  walkElements,
  type CssNode,
  type ExtractedCss,
} from './componentCss.ts'

/**
 * A component made in a frame that has sliders. Its instances follow the slider of the frame they
 * are in, and where there is none, they hold the value it had when the component was made. That
 * value stays in the component's stylesheet, in a rule of its own (`keptOnInstance`), and is left out of the
 * copy in a frame that has the slider. No pull touches it, so a pull is no change of the component.
 */

const variablesOf = (html: string) => new Set(readSliders(html).sliders.map(({ variable }) => variable))

interface MainInFrame {
  html: string
  /** the frame as it was before this write */
  priorHtml: string
  /** the frame's own stylesheets */
  sheet: string
  root: Tree.Element
  def: ComponentDef
  variantAttrs: string[]
}

export interface MainCss extends ExtractedCss {
  /** nothing changed but what the sliders say */
  same: boolean
}

export function cssOfMain({ html, priorHtml, sheet, root, def, variantAttrs }: MainInFrame): MainCss {
  const extract = (values: ReadonlyMap<string, string>, copied = false) =>
    extractComponentCss(sheet, root, def.id, variantAttrs, { values, copied })
  const { sliders } = readSliders(html)
  const written = valuesInSource(html, def.id)
  if (!sliders.length && !written.size) {
    const css = extract(new Map())
    return { ...css, same: css.css === def.css }
  }

  const now = documentVariables(parseCss(sheet))
  const { kept, copied } = valuesIn(def)
  /* a copied variable that has just become a slider: the design changed, and its value is the one of now */
  const known = variablesOf(priorHtml)
  const isNew = (variable: string) => copied.has(variable) && priorHtml !== '' && !known.has(variable)
  const held = new Map(
    sliders.map(({ variable, text }) => [
      variable,
      kept.get(variable) ?? (isNew(variable) ? undefined : copied.get(variable)) ?? now.get(variable) ?? text,
    ]),
  )
  const values = new Map([...held, ...written])
  const next = extract(values)
  if (next.css === def.css) return { ...next, same: true }

  /* one made before a component followed a slider holds a copied value: a pull leaves it as it is */
  const same = !sliders.some(({ variable }) => isNew(variable)) && extract(values, true).css === def.css

  /* a slider that was given other ends or options may not have the kept value any more */
  const outgrown = sliders.filter(
    (slider) => !written.has(slider.variable) && !canStandAt(slider, values.get(slider.variable)!),
  )
  if (!outgrown.length) return { ...next, same }
  for (const { variable, text } of outgrown) values.set(variable, now.get(variable) ?? text)
  return { ...extract(values), same }
}

/** The variables the component's stylesheet sets on its instances: those kept for a slider, and the others. */
function valuesIn({ id, css }: Pick<ComponentDef, 'id' | 'css'>) {
  const nodes = parseCss(css)
  return {
    kept: declared(nodes, keptOnInstance(id)),
    copied: declared(nodes, `:where([${INSTANCE_ATTR}="${id}"])`),
  }
}

/** The values a component's own stylesheet keeps in this frame, where its main was written again. */
function valuesInSource(html: string, componentId: string): Map<string, string> {
  const values = new Map<string, string>()
  if (!html.includes(SOURCE_CSS_ATTR) || !html.includes(KEPT_ON_ROOT)) return values
  let own = new Map<string, string>()
  walkElements(parse(html), (el) => {
    const owner = el.attrs.find((attr) => attr.name === SOURCE_CSS_ATTR)?.value
    const text = el.childNodes[0]
    if (el.tagName !== 'style' || owner === undefined || !text || !('value' in text)) return
    const kept = declared(parseCss(text.value), KEPT_ON_ROOT)
    if (owner === componentId) own = kept
    else for (const [name, value] of kept) values.set(name, value)
  })
  return new Map([...values, ...own])
}

function declared(nodes: CssNode[], selector: string): Map<string, string> {
  return new Map(
    nodes.flatMap((node) =>
      node.kind === 'rule' && node.selector === selector
        ? declarationsOf(node.body)
            .filter(({ name }) => name.startsWith('--'))
            .map(({ name, value }) => [name, value] as const)
        : [],
    ),
  )
}

/** The component's stylesheet for this frame: without the values it keeps for the sliders the frame has,
 *  and with its style queries answered for those the frame does not have. */
export function cssInFrame({ id, css }: Pick<ComponentDef, 'id' | 'css'>, html: string): string {
  const onInstance = keptOnInstance(id)
  if (!css.includes(onInstance)) return css
  const sliders = variablesOf(html)
  let out = withQueriesAnswered(css, id, sliders)
  for (const variable of sliders) out = withoutRule(out, onInstance, variable)
  return out
}

/* `style(--season: winter)` and `style(--season)`, in the prelude of a container query */
const STYLE_QUERY = /\bstyle\(\s*(--[\w-]+)\s*(?::((?:[^()]|\([^()]*\))*))?\)/g
const ONE_VARIABLE = /^var\(\s*(--[\w-]+)\s*\)$/
/* no design sets this variable, so the first is true of every element and the second of none */
const HOLDS = '(not style(--doop-never))'
const HOLDS_NOT = 'style(--doop-never)'

/**
 * A style query asks the parent of what it styles, and a held value goes no higher than its instance: set
 * above it, it would reach the frame and the other components. So the server answers such a query itself.
 * One about a slider of the frame is left to the browser, as is one about a variable that the component sets
 * in a rule of its own, where only the browser knows which value counts.
 */
function withQueriesAnswered(css: string, id: string, sliders: ReadonlySet<string>): string {
  if (!css.includes('@container')) return css
  const nodes = parseCss(css)
  const [onInstance, onScope] = [keptOnInstance(id), `:where([${INSTANCE_ATTR}="${id}"])`]
  const held = declared(nodes, onInstance)
  const read = declared(nodes, onScope)
  const own = new Set(
    rulesOf(nodes)
      .filter(({ selector }) => selector !== onInstance && selector !== onScope)
      .flatMap(({ body }) => declarationsOf(body).map(({ name }) => name)),
  )

  const answer = (query: string, variable: string, wanted: string | undefined) => {
    /* a variable that only stands for another one is asked about as that one */
    const seen = new Set<string>()
    let name = variable
    for (let next; !seen.has(name) && (next = ONE_VARIABLE.exec(read.get(name)?.trim() ?? '')?.[1]); name = next)
      seen.add(name)
    if (sliders.has(name)) return query.replace(variable, name)
    const value = held.get(name)
    if (value === undefined || own.has(name)) return query
    return wanted === undefined || spaced(wanted) === spaced(value) ? HOLDS : HOLDS_NOT
  }
  return css.replace(/@container[^{};]*\{/g, (prelude) => prelude.replace(STYLE_QUERY, answer))
}

const spaced = (value: string) => value.trim().replace(/\s+/g, ' ')

const rulesOf = (nodes: CssNode[]): Extract<CssNode, { kind: 'rule' }>[] =>
  nodes.flatMap((node) => (node.kind === 'group' ? rulesOf(node.nodes) : node.kind === 'rule' ? [node] : []))

function withoutRule(css: string, selector: string, variable: string): string {
  const start = css.indexOf(`${selector} {${variable}:`)
  if (start < 0) return css
  const end = blockEnd(css, start + selector.length + 1) + 1
  return css.slice(0, start) + css.slice(css[end] === '\n' ? end + 1 : end)
}

/** A stylesheet written for a component whose main stands in this frame. A value that it sets on
 *  `:root` for a slider of the frame would hide that slider, so it becomes the value to keep. */
export function besideSliders(css: string, html: string): string {
  const sliders = variablesOf(html)
  const nodes = parseCss(css)
  const isHidden = (node: CssNode) =>
    node.kind === 'rule' && node.selector === ':root' && declarationsOf(node.body).some(({ name }) => sliders.has(name))
  if (!nodes.some(isHidden)) return css
  return nodes
    .flatMap((node) => {
      if (node.kind !== 'rule' || !isHidden(node)) return [textOf(node)]
      const all = declarationsOf(node.body)
      const rest = all.filter(({ name }) => !sliders.has(name)).map(({ name, value }) => `${name}: ${value}`)
      const kept = all.filter(({ name }) => sliders.has(name))
      return [
        ...(rest.length ? [`:root {${rest.join('; ')}}`] : []),
        ...kept.map(({ name, value }) => `${KEPT_ON_ROOT} {${name}: ${value}}`),
      ]
    })
    .join('\n')
}

function textOf(node: CssNode): string {
  if (node.kind === 'atomic') return node.text
  if (node.kind === 'rule') return `${node.selector} {${node.body}}`
  return `${node.prelude} {\n${node.nodes.map(textOf).join('\n')}\n}`
}
