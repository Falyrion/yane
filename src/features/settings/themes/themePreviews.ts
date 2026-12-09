import { computed, onBeforeUnmount, watch, type Ref } from 'vue'
import type { ThemeEntry } from './builtInThemes'

// The small previews of each theme in Settings. A theme sets its tokens on :root, so a
// theme that isn't active has no effect anywhere. For a preview, its :root rules are
// copied onto the preview's element instead: [data-theme-preview="<key>"]. base.css
// declares every token on [data-theme-preview] too, so inside a preview every token is
// worked out again from that theme's values, also the ones written as var(...).
//
// Only a theme's :root rules are copied (also inside @media and @supports), plus its
// @font-face and @import rules, so its fonts load. Its other rules (styling classes) are
// left out: a theme that isn't chosen must not change the app.

const SHEET_ID = 'theme-previews'

function scopeRules(rules: CSSRuleList, selector: string): string {
  let out = ''
  for (const rule of Array.from(rules)) {
    if (rule instanceof CSSStyleRule) {
      if (rule.selectorText.split(',').some((part) => part.trim() === ':root')) {
        out += `${selector} { ${rule.style.cssText} }\n`
      }
    } else if (rule instanceof CSSMediaRule) {
      const inner = scopeRules(rule.cssRules, selector)
      if (inner) out += `@media ${rule.conditionText} {\n${inner}}\n`
    } else if (rule instanceof CSSSupportsRule) {
      const inner = scopeRules(rule.cssRules, selector)
      if (inner) out += `@supports ${rule.conditionText} {\n${inner}}\n`
    } else if (rule instanceof CSSFontFaceRule) {
      out += `${rule.cssText}\n`
    }
  }
  return out
}

// The CSS for the previews of these themes, each under its own key. @import rules are
// gathered at the top, the only place they work.
export function previewCss(themes: { key: string; css: string }[]): string {
  const imports: string[] = []
  const blocks: string[] = []
  for (const { key, css } of themes) {
    const withoutComments = css.replace(/\/\*[\s\S]*?\*\//g, '')
    // A constructed stylesheet can't hold @import, so they're taken out first.
    for (const match of withoutComments.matchAll(/@import\s[^;]+;/g)) imports.push(match[0])
    const sheet = new CSSStyleSheet()
    try {
      sheet.replaceSync(withoutComments.replace(/@import\s[^;]+;/g, ''))
    } catch (err) {
      console.warn('[themes] a theme could not be read for its preview:', err)
      continue
    }
    blocks.push(scopeRules(sheet.cssRules, `[data-theme-preview="${key}"]`))
  }
  return [...new Set(imports), ...blocks].join('\n')
}

// Keeps the previews' <style> current while a view shows them, and removes it when the
// view closes (so no theme's web fonts are fetched outside Settings). Returns the key to
// put on a theme's preview element.
export function useThemePreviews(themes: Ref<ThemeEntry[]>): (id: string) => string | undefined {
  const keys = computed(() => new Map(themes.value.map((theme, i) => [theme.id, `t${i}`])))
  let sheet: HTMLStyleElement | null = null

  watch(
    themes,
    (list) => {
      if (!sheet) {
        sheet = document.createElement('style')
        sheet.id = SHEET_ID
        document.head.append(sheet)
      }
      sheet.textContent = previewCss(list.map((theme) => ({ key: keys.value.get(theme.id)!, css: theme.css })))
    },
    { immediate: true },
  )

  onBeforeUnmount(() => {
    sheet?.remove()
    sheet = null
  })

  return (id) => keys.value.get(id)
}
