import { describe, expect, it } from 'vitest'
import { SUPPORTED_LOCALES } from './index'

// The language files must match English, the reference: the same keys (also checked
// by `npm run lint`), and in each message the same placeholders and as many plural
// forms. A translation that drops "{name}" or a plural form would show wrong text
// only in that language, so it's checked here, where it can't be missed.

type Messages = { [key: string]: string | Messages }

const files = import.meta.glob<Messages>('./locales/*.json', { eager: true, import: 'default' })
const messagesOf = (code: string): Messages | undefined => files[`./locales/${code}.json`]

function flatten(messages: Messages, prefix = '', out: Record<string, string> = {}): Record<string, string> {
  for (const [key, value] of Object.entries(messages)) {
    if (typeof value === 'string') out[prefix + key] = value
    else flatten(value, `${prefix}${key}.`, out)
  }
  return out
}

const placeholders = (message: string) => [...new Set(message.match(/\{\w+\}/g) ?? [])].sort()
const pluralForms = (message: string) => message.split('|').length

const english = flatten(messagesOf('en')!)

describe('language files', () => {
  it('has a file for every supported language, and no other', () => {
    expect(Object.keys(files).sort()).toEqual(SUPPORTED_LOCALES.map((l) => `./locales/${l.code}.json`).sort())
  })

  for (const { code } of SUPPORTED_LOCALES.filter((l) => l.code !== 'en')) {
    describe(code, () => {
      const messages = flatten(messagesOf(code) ?? {})

      it('has the same keys as English', () => {
        expect(Object.keys(messages).sort()).toEqual(Object.keys(english).sort())
      })

      it('uses the same placeholders as English in each message', () => {
        const differing = Object.keys(english).filter((key) => (
          key in messages && placeholders(messages[key]).join() !== placeholders(english[key]).join()
        ))
        expect(differing).toEqual([])
      })

      it('has as many plural forms as English in each message', () => {
        const differing = Object.keys(english).filter((key) => (
          key in messages && pluralForms(messages[key]) !== pluralForms(english[key])
        ))
        expect(differing).toEqual([])
      })
    })
  }
})
