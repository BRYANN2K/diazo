import { describe, expect, it } from 'vitest'
import { hasLeft, readPage } from '../shared/pageThings.ts'
import { referenceTiming, timingWords } from './timeBudget.ts'

/** What the server and the browser read in a page to say that a thing left it. */

const ids = (html: string) => [...readPage(html).ids]

describe('readPage', () => {
  it('reads the ids however they are written', () => {
    expect(
      ids(`<p data-doop-id="aaaaa1">a</p><P class=x DATA-DOOP-ID='aaaaa2'>b</P><img src=/a/ data-doop-id=aaaaa3>`),
    ).toEqual(['aaaaa1', 'aaaaa2', 'aaaaa3'])
    expect(ids(`<a title="1 > 0" data-doop-id="aaaaa1">x</a><br data-doop-id="aaaaa2"/>`)).toEqual(['aaaaa1', 'aaaaa2'])
    expect(ids(`<a b"c' data-doop-id = "aaaaa1">x</a>1 < 2 <b data-doop-id="aaaaa2">y</b>`)).toEqual([
      'aaaaa1',
      'aaaaa2',
    ])
    /* the first of two is the one, an empty one is none, and one written by hand is one */
    expect(
      ids(`<a data-doop-id="aaaaa1" data-doop-id="aaaaa2"></a><i data-doop-id=""></i><b data-doop-id="title"></b>`),
    ).toEqual(['aaaaa1', 'title'])
    /* as a browser reads its value, without the spaces around it */
    expect(
      ids(`<a data-doop-id=" hero-cta\n">x</a><b data-doop-id='q&amp;a &#34;1"'>y</b><i data-doop-id=" ">z</i>`),
    ).toEqual(['hero-cta', 'q&a "1"'])
  })

  it('reads none in what is not a tag of the page', () => {
    const tag = '<b data-doop-id="aaaaa1">x</b>'
    for (const html of [
      `<!-- ${tag} -->`,
      `<script>'${tag}'</script>`,
      `<style>/* ${tag} */</style>`,
      `<textarea>${tag}</textarea>`,
      `<title>${tag}</title>`,
      `<template>${tag}<template></template>${tag}</template>`,
      `<a title='${tag}'>x</a>`,
      `<!-- ${tag}`,
      `<script>${tag}`,
      '<b data-doop-id="aaaaa1"',
    ])
      expect(ids(`${html}`), html).toEqual([])
  })

  it('goes on after each of them', () => {
    const tag = '<b data-doop-id="aaaaa1">x</b>'
    for (const html of [
      '<!-- a -- b --><!-->',
      '<!doctype html><?xml ?></>',
      '<script>if (a</b/) "</scripty>"</SCRIPT >',
      '<style data-doop-id="style1">p > a {}</style>',
      '<template><i></i></template>',
      '<svg><title>Tea</title><style/><script/></svg>',
    ])
      expect(ids(html + tag), html).toContain('aaaaa1')
    expect(ids('<style data-doop-id="style1">p {}</style>')).toEqual(['style1'])
  })

  it('knows a pasted picture, and nothing else for one', () => {
    const body = (inside: string) => `<body data-doop-canvas-element style="margin:0">${inside}</body>`
    expect(readPage(body('\n<img data-doop-drawing="image" src="a.png">\n')).isImage).toBe(true)
    expect(readPage(body('<img src="a.png">')).isImage).toBe(false)
    expect(readPage(body('<img data-doop-drawing="image" src="a.png"><p>x</p>')).isImage).toBe(false)
    expect(readPage('<body><img data-doop-drawing="image" src="a.png"></body>').isImage).toBe(false)
  })

  it('finds a thing with no id by its tag and its words', () => {
    const page = readPage('<h1>Tea &amp; <b>milk</b></h1><img alt="A red cup"><button aria-label="Close"></button>')
    expect(page.mayHave('h1', 'Tea & milk')).toBe(true)
    expect(page.mayHave('img', 'A red cup')).toBe(true)
    expect(page.mayHave('button', 'close')).toBe(true)
    expect(page.mayHave('h2', 'Tea & milk')).toBe(false)
    expect(page.mayHave('h1', 'Coffee')).toBe(false)
    /* a script may make it */
    expect(readPage('<script src="a.js"></script>').mayHave('h1', 'Coffee')).toBe(true)
  })

  it('says of a comment what the page says', () => {
    const comment = { frameId: 'f', elementId: 'aaaaa1', snippet: '' }
    const on = (html: string) => hasLeft(comment, () => readPage(html))
    expect(on('<b data-doop-id="aaaaa1">x</b>')).toBe(false)
    expect(on('<b>x</b>')).toBe(true)
    expect(hasLeft(comment, () => undefined)).toBe(false)
  })
})

describe('the time a page takes', () => {
  /* an agent that is cut in the middle of a picture leaves one of these: the server has one
     process for everybody, and a page may have 3,000,000 characters */
  const MANY = 400_000
  const fill = (piece: string) => piece.repeat(Math.ceil(MANY / piece.length))

  it('grows with its length and no faster, whatever never closes', async () => {
    const pages = [
      `<a${fill('x')}`,
      `<a ${fill('x ')}`,
      fill('<a'),
      fill('<a '),
      `<a ${fill('"')}`,
      `<a ${fill(`"'`)}>`,
      `<a ${fill('b="c')}`,
      `<a ${fill('=')}`,
      `<a b${fill(' ')}`,
      `<a b=${fill(' ')}`,
      `<img src="data:image/png;base64,${fill('iVBORw0K')}`,
      `<script>${fill('x')}`,
      fill('<script '),
      fill('<script>'),
      `<script>${fill('</')}`,
      `<script>${fill('</script')}`,
      fill('<script></script>'),
      fill('<!--'),
      fill('<!'),
      fill('</'),
      fill('<'),
      `<textarea>${fill('</textarea ')}`,
      fill('<body '),
      fill('<body data-doop-canvas-element>'),
      fill('<template>'),
      fill('<svg>'),
      fill('&'),
      `&${fill('a')}`,
    ]
    /* each run has pages that nobody read: one is read once for each state of it */
    let round = 0
    const timing = await referenceTiming(() => {
      round++
      for (const html of pages) {
        const page = readPage(html + ' '.repeat(round))
        page.mayHave('p', 'Tea')
        page.mayHave(undefined, 'Tea')
      }
    })
    console.log(`pages where something never closes: ${timingWords(timing)}`)
    expect(timing.ms, timingWords(timing)).toBeLessThan(350)
  }, 30_000)
})
