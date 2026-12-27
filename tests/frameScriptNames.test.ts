import { runInNewContext } from 'node:vm'
import { describe, expect, it } from 'vitest'
import { FRAME_SCRIPT_NAMES } from '../src/lib/frameScriptNames'

type Read = Record<'names', Record<string, string>> & Record<string, Record<string, boolean>>
const readScript = runInNewContext(`${FRAME_SCRIPT_NAMES};readScript`) as (text: string) => Read
const words = (list: object | undefined) => Object.keys(list ?? {}).sort()
const says = (text: string) => {
  const read = readScript(text)
  const declared = words(read.names).map((name) => `${read.names[name]} ${name}`)
  return [declared, words(read.reads), words(read.writes)].map((list) => list.join(', '))
}

describe('the names that a script shares with its page', () => {
  /* the script, then what it declares, what it reads and what it changes */
  it.each([
    ['const a = 1, b = c', 'let a, let b', 'c', ''],
    ['class Card extends Box {}', 'let Card', 'Box', ''],
    ['var a; { var b; let c = a }', 'var a, var b', '', ''],
    ['function draw(c) { var g = c; h(g) }', 'function draw', 'h', ''],
    ['c = 1; window.d = 2', 'set c, set d', 'window', 'window'],
    ['window.x = window.x || {}', '', 'window, x', 'window, x'],
    // a word that is not the page's
    ['(function (a) { return a })(b)', '', 'b', ''],
    ['try { a() } catch (e) { b(e) }', '', 'a, b', ''],
    ['for (let i = 0; i < n; i++) f(i)', '', 'f, n', ''],
    ['for (const [k, v] of all) { k + v }', '', 'all', ''],
    ['class A { #n = 1; draw() {} static size = w }', 'let A', 'w', ''],
    ['f({ red: 1, blue: two, draw() {} }).green', '', 'f, two', ''],
    ['loop: for (;;) break loop', '', 'loop', ''],
    ['{ const a = 1; a } a', '', 'a', ''],
    // a word that is
    ['f({ red })', '', 'f, red', ''],
    ['const { a, b: c = d, ...e } = f', 'let a, let c, let e', 'd, f', ''],
    ['(({ a = b }) => a)()', '', 'b', ''],
    ['run(async (a) => { await a; b() })', '', 'b, run', ''],
    ['`red ${a + `${b}`} blue`', '', 'a, b', ''],
    ['`${{ a: 1 }.a}`; b', '', 'b', ''],
    // a pattern, a division, a comment, a text
    ['if (a) /b"/.test(c)', '', 'a, c', ''],
    ['function f() {} /b"/.test(c)', 'function f', 'c', ''],
    ['x = a / b / c', 'set x', 'a, b, c', ''],
    ['a // b\n/* c */ d; "e \\" f"', '', 'a, d', ''],
    // what it changes
    ['a.push(1); b.x = 1; c++; d.e.f += 1; g.h(1)', '', 'a, b, c, d, g', 'a, b, c, d'],
    // what it cannot follow
    ['const a = {', '', '', ''],
    ['f(`red', '', '', ''],
    ['a ) b', '', '', ''],
  ])('%s', (text, declares, reads, writes) => {
    expect(says(text)).toEqual([declares, reads, writes])
  })

  /* the script, then what its own level gives a value, and what it reads before */
  it.each([
    ['var a = 1; a', 'a', ''],
    ['var a; a.b', '', 'a'],
    ['var a = a || {}', 'a', 'a'],
    ['var { a, b } = c; for (var d of a) d', 'a, b, d', 'c'],
    ['draw(); function draw() {}', 'draw', ''],
    ['var c; function setup() { c = 1 } setup(); c.d', 'setup', ''],
  ])('%s: a value of its own', (text, fills, early) => {
    const read = readScript(text)
    expect([words(read.fills).join(', '), words(read.early).join(', ')]).toEqual([fills, early])
  })

  it('tells which functions of others it calls', () => {
    const read = readScript('draw(a); new Chart(b.c); App.add(d); function own() { late() } own(); e.f')
    expect(words(read.calls)).toEqual(['App.add', 'Chart', 'draw', 'late'])
  })

  it('tells where a const that holds a function of its own level is written', () => {
    const consts = (text: string) => Object.values(readScript(text).consts ?? {})
    expect(consts('const a = 1; const b = () => 1; const c = async (d) => 2, e = 3')).toEqual([13, 32])
    expect(consts('const a = b => 1;const C = class {}')).toEqual([0, 17])
    expect(consts('{ const a = () => 1 } function f() { const g = function () {} } let h = () => 1')).toEqual([])
    expect(consts('const a = (1 + 2) * 3, { b } = c')).toEqual([])
    expect(consts('const a = () => 1; function f() { a = 2 }; const b = () => a === b')).toEqual([43])
  })

  it('tells what goes on in a function, a box and a typeof', () => {
    const read = readScript("'use strict'; var c; App.a = App.b; typeof d; function f() { c }")
    expect(words(read.later)).toEqual(['c'])
    expect(words(read.puts)).toEqual(['App.a'])
    expect(words(read.gets)).toEqual(['App.b'])
    expect(words(read.guards)).toEqual(['d'])
    expect(read.strict).toBe(true)
  })
})
