import { describe, expect, it } from 'vitest'
import { buildGraph, sameStructure } from './buildGraph'
import type { PageNode } from '@/features/pages'

const page = (uuid: string, children?: PageNode[]): PageNode => ({ uuid, type: 'note', title: `Page ${uuid}`, children })

describe('buildGraph', () => {
  it('makes a node of every page in the tree, however deep', () => {
    const { nodes } = buildGraph([page('a', [page('b', [page('c')])]), page('d')], {})
    expect(nodes.map((node) => node.uuid)).toEqual(['a', 'b', 'c', 'd'])
  })

  it('takes the type and title from the tree', () => {
    const { nodes } = buildGraph([{ uuid: 'a', type: 'whiteboard', title: 'Roadmap' }], {})
    expect(nodes).toEqual([{ uuid: 'a', type: 'whiteboard', title: 'Roadmap', linkCount: 0 }])
  })

  it('keeps a page without links as a node of its own', () => {
    const { nodes, edges } = buildGraph([page('a'), page('b'), page('alone')], { a: ['b'] })
    expect(nodes.find((node) => node.uuid === 'alone')?.linkCount).toBe(0)
    expect(edges).toHaveLength(1)
  })

  it("doesn't connect a page to its children by itself", () => {
    expect(buildGraph([page('a', [page('b')])], {}).edges).toEqual([])
  })

  it('points an edge from the page holding the reference to the page it references', () => {
    expect(buildGraph([page('a'), page('b')], { a: ['b'] }).edges).toEqual([{ source: 'a', target: 'b', twoWay: false }])
    expect(buildGraph([page('a'), page('b')], { b: ['a'] }).edges).toEqual([{ source: 'b', target: 'a', twoWay: false }])
  })

  it('merges A→B and B→A into one two-way edge, counted once on each page', () => {
    const { nodes, edges } = buildGraph([page('a'), page('b')], { a: ['b'], b: ['a'] })
    expect(edges).toEqual([{ source: 'a', target: 'b', twoWay: true }])
    expect(nodes.map((node) => node.linkCount)).toEqual([1, 1])
  })

  it('makes the same two-way edge whatever the order of the links', () => {
    expect(buildGraph([page('a'), page('b')], { b: ['a'], a: ['b'] }).edges).toEqual([{ source: 'a', target: 'b', twoWay: true }])
  })

  it("doesn't take a repeated link for one going the other way", () => {
    expect(buildGraph([page('a'), page('b')], { a: ['b', 'b'] }).edges).toEqual([{ source: 'a', target: 'b', twoWay: false }])
  })

  it('counts every connection of a page', () => {
    const { nodes } = buildGraph([page('hub'), page('a'), page('b')], { hub: ['a'], b: ['hub'] })
    expect(nodes.map((node) => node.linkCount)).toEqual([2, 1, 1])
  })

  it('skips links to or from a page that is gone', () => {
    const { nodes, edges } = buildGraph([page('a')], { a: ['gone'], gone: ['a'] })
    expect(edges).toEqual([])
    expect(nodes).toHaveLength(1)
    expect(nodes[0].linkCount).toBe(0)
  })

  it('is empty without pages', () => {
    expect(buildGraph([], {})).toEqual({ nodes: [], edges: [] })
  })
})

describe('sameStructure', () => {
  const pages = [page('a'), page('b'), page('c')]

  it('holds for the same graph', () => {
    expect(sameStructure(buildGraph(pages, { a: ['b'] }), buildGraph(pages, { a: ['b'] }))).toBe(true)
  })

  it("doesn't mind the order of pages", () => {
    const reordered = [page('c'), page('b'), page('a')]
    expect(sameStructure(buildGraph(pages, { a: ['b'] }), buildGraph(reordered, { a: ['b'] }))).toBe(true)
  })

  it("doesn't mind the order of a two-way link", () => {
    expect(sameStructure(buildGraph(pages, { a: ['b'], b: ['a'] }), buildGraph(pages, { b: ['a'], a: ['b'] }))).toBe(true)
  })

  it('tells a link that points another way', () => {
    expect(sameStructure(buildGraph(pages, { a: ['b'] }), buildGraph(pages, { b: ['a'] }))).toBe(false)
    expect(sameStructure(buildGraph(pages, { a: ['b'] }), buildGraph(pages, { a: ['b'], b: ['a'] }))).toBe(false)
  })

  it("doesn't mind a new title", () => {
    const renamed = [{ ...page('a'), title: 'New' }, page('b'), page('c')]
    expect(sameStructure(buildGraph(pages, {}), buildGraph(renamed, {}))).toBe(true)
  })

  it('tells a new page or a replaced one', () => {
    expect(sameStructure(buildGraph(pages, {}), buildGraph([...pages, page('d')], {}))).toBe(false)
    expect(sameStructure(buildGraph(pages, {}), buildGraph([page('a'), page('b'), page('z')], {}))).toBe(false)
  })

  it('tells a new connection or a moved one', () => {
    expect(sameStructure(buildGraph(pages, {}), buildGraph(pages, { a: ['b'] }))).toBe(false)
    expect(sameStructure(buildGraph(pages, { a: ['b'] }), buildGraph(pages, { a: ['c'] }))).toBe(false)
  })
})
