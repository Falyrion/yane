import { describe, expect, it } from 'vitest'
import { imageType, makeImage } from './image'
import { DrawContext } from './types'
import type { BoardItem, CanvasContext, DrawResources } from './types'

// The canvas calls an image makes, by name, on a canvas that does nothing else. Style
// changes made between save and restore are kept too, to catch any that a restore would
// undo behind the DrawContext's back.
function draw(item: BoardItem, resources: DrawResources = {}) {
  const calls: string[] = []
  const stylesInSave: string[] = []
  let depth = 0
  const target: Record<string, unknown> = {}
  const ctx = new Proxy(target, {
    get(_, key) {
      if (key in target) return target[key as string]
      return (...args: unknown[]) => {
        if (key === 'save') depth++
        if (key === 'restore') depth--
        calls.push(key === 'fill' && args[0] ? `fill:${args[0]}` : String(key))
      }
    },
    set(_, key, value) {
      if (depth > 0 && ['fillStyle', 'strokeStyle', 'lineWidth'].includes(String(key))) stylesInSave.push(String(key))
      target[key as string] = value
      return true
    },
  })
  imageType.draw(new DrawContext(ctx as unknown as CanvasContext, 1, resources), item)
  return { calls, stylesInSave }
}

const loaded: DrawResources = { images: { get: () => ({}) as CanvasImageSource } }
const missing: DrawResources = { images: { get: () => 'missing' } }
const image = (extra: Partial<BoardItem> = {}) => ({ ...makeImage('i', 'a.jpg', 0, 0, 200, 100), ...extra })

describe('image corners', () => {
  it('clips the picture to rounded corners by default', () => {
    const { calls } = draw(image(), loaded)
    expect(calls.indexOf('clip')).toBeGreaterThan(-1)
    expect(calls.slice(calls.indexOf('save'), calls.indexOf('restore') + 1)).toEqual(['save', 'beginPath', 'moveTo', 'arcTo', 'arcTo', 'arcTo', 'arcTo', 'closePath', 'clip', 'drawImage', 'restore'])
  })

  it('draws square corners without a clip', () => {
    const { calls } = draw(image({ corners: 'square' }), loaded)
    expect(calls).toEqual(['drawImage'])
  })

  it('rounds the placeholder and its border too', () => {
    const { calls } = draw(image({ stroke: '#ff0000' }), missing)
    expect(calls.filter((call) => call === 'arcTo')).toHaveLength(4 + 4 + 8) // placeholder, cross clip, border's two edges
    expect(calls.at(-1)).toBe('fill:evenodd')
  })

  it('sets no style while clipped, so restoring the canvas undoes nothing it needs', () => {
    expect(draw(image({ stroke: '#ff0000' }), missing).stylesInSave).toEqual([])
    expect(draw(image({ stroke: '#ff0000' }), loaded).stylesInSave).toEqual([])
  })

  it('frames a square image with a square border', () => {
    const { calls } = draw(image({ corners: 'square', stroke: '#ff0000' }), loaded)
    expect(calls).toEqual(['drawImage', 'beginPath', 'rect', 'rect', 'fill:evenodd'])
  })
})
