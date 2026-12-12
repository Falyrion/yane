import { beforeEach, describe, expect, it, vi } from 'vitest'

// The pages feature exports Vue components, which the test runner doesn't load.
const addToTree = vi.hoisted(() => vi.fn())
vi.mock('@/features/pages', () => ({ useFilesStore: () => ({ addPageFromTemplate: addToTree }) }))

import { BUILT_IN_TEMPLATES, addWelcomePage } from './builtInTemplates'
import { addPageFromTemplate, type PageTemplate } from './pageTemplate'
import welcomeContent from './built-in/welcome/content.json?raw'
import welcomeMeta from './built-in/welcome/meta.json'

const node = { uuid: 'new-page', type: 'note', title: 'A page' }

beforeEach(() => {
  addToTree.mockReset().mockResolvedValue(node)
})

describe('BUILT_IN_TEMPLATES', () => {
  it('lists each template under its folder name', () => {
    expect(BUILT_IN_TEMPLATES.find(({ id }) => id === 'welcome')?.meta).toEqual(welcomeMeta)
  })
})

describe('addPageFromTemplate', () => {
  it('returns null and adds no page when the content fails to load', async () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => {})
    const broken: PageTemplate = {
      id: 'broken',
      meta: { version: 1, type: 'note', title: 'Broken' },
      loadContent: () => Promise.reject(new Error('gone')),
    }
    expect(await addPageFromTemplate(broken)).toBeNull()
    expect(addToTree).not.toHaveBeenCalled()
    error.mockRestore()
  })
})

describe('addWelcomePage', () => {
  it('adds the welcome template and returns the new page', async () => {
    expect(await addWelcomePage()).toBe('new-page')
    expect(addToTree).toHaveBeenCalledExactlyOnceWith(welcomeMeta, welcomeContent, undefined)
  })
})
