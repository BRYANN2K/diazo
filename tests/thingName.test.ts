// @vitest-environment happy-dom
import { describe, expect, it } from 'vitest'
import type { Canvas } from '../shared/types'
import { thingName } from '../src/lib/thingName'

const html = '<h1 data-doop-id="aaaaaa">Notes that write themselves</h1>'
const canvas = {
  id: 'c',
  name: 'Canvas',
  pages: [{ id: 'p1', name: 'Landing' }],
  frames: [{ id: 'f', canvasId: 'c', name: 'Hero', html }],
} as unknown as Canvas

describe('the name of a thing', () => {
  it.each([
    ['an element', { frameId: 'f', elementId: 'aaaaaa', drawn: true }, 'Notes that write themselves', 'Hero'],
    ['the frame', { frameId: 'f', selector: 'body', drawn: false }, 'Hero', undefined],
    ['an element that is gone', { frameId: 'f', elementId: 'bbbbbb', drawn: false }, 'Hero', undefined],
    ['ink on a frame, over nothing', { frameId: 'f', drawn: true }, undefined, 'Hero'],
    ['the page', { drawn: false }, 'Landing', undefined],
    ['ink on the page', { drawn: true }, undefined, undefined],
  ])('is the one of Layers: %s', (_what, thing, name, frame) => {
    const named = thingName(canvas, { pageId: 'p1', ...thing })
    expect([named.name, named.frame]).toEqual([name, frame])
  })
})
