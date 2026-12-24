// Theme tokens for code that draws on a canvas. A canvas can't use a CSS variable, so it
// has to read the value. Reading the custom property itself isn't enough: a token can be
// written as `var(--other)` or `color-mix(...)`, and only the browser resolves those. So
// the token is applied to a hidden element and its computed colour is read back.
//
// Themes set their tokens on <html>, so that's where they're read.

let probe: HTMLElement | null = null

function probeElement(): HTMLElement {
  if (!probe || !probe.isConnected) {
    probe = document.createElement('span')
    probe.style.cssText = 'position:absolute;width:0;height:0;overflow:hidden;visibility:hidden;pointer-events:none'
    probe.setAttribute('aria-hidden', 'true')
    document.body.append(probe)
  }
  return probe
}

// `color(srgb r g b / a)`, which mixed colours compute to, as rgba(), which every canvas
// takes. Anything else is returned as it is.
function asRgba(color: string): string {
  const m = color.match(/^color\(srgb\s+([\d.e-]+)\s+([\d.e-]+)\s+([\d.e-]+)(?:\s*\/\s*([\d.e-]+%?))?\s*\)$/)
  if (!m) return color
  const channel = (v: string) => Math.round(Math.min(1, Math.max(0, Number(v))) * 255)
  const alpha = m[4] === undefined ? 1 : m[4].endsWith('%') ? Number(m[4].slice(0, -1)) / 100 : Number(m[4])
  return `rgba(${channel(m[1])}, ${channel(m[2])}, ${channel(m[3])}, ${alpha})`
}

// The colour a token resolves to, in a form a canvas accepts, or `fallback` if the token
// isn't set (or outside a browser, as in tests).
export function readColorToken(name: string, fallback: string): string {
  if (typeof document === 'undefined' || !document.body) return fallback
  if (!readToken(name, '')) return fallback
  const el = probeElement()
  el.style.color = ''
  el.style.color = `var(${name})`
  return asRgba(getComputedStyle(el).color) || fallback
}

// A token that isn't a colour, such as a font, as the theme writes it.
export function readToken(name: string, fallback: string): string {
  if (typeof document === 'undefined') return fallback
  return getComputedStyle(document.documentElement).getPropertyValue(name).trim() || fallback
}

// A CSS time ("300ms", "0.3s", ".3s") in milliseconds, or null if it isn't one.
export function parseDurationMs(value: string): number | null {
  const m = value.trim().match(/^(\d*\.?\d+)(ms|s)$/i)
  if (!m) return null
  return Number(m[1]) * (m[2].toLowerCase() === 's' ? 1000 : 1)
}

// A duration token, for an animation run from code (the Web Animations API takes
// milliseconds, not a CSS variable). `fallback` if it isn't set or isn't a time.
export function readDurationToken(name: string, fallbackMs: number): number {
  return parseDurationMs(readToken(name, '')) ?? fallbackMs
}

// Calls back whenever the theme changes: another theme is chosen (`data-theme`), or the
// active theme's file changed (`data-theme-revision`, see the settings feature's
// activeThemeSheet). Returns what stops it.
export function onThemeChange(callback: () => void): () => void {
  const observer = new MutationObserver(() => callback())
  observer.observe(document.documentElement, {
    attributes: true,
    attributeFilter: ['data-theme', 'data-theme-revision'],
  })
  return () => observer.disconnect()
}
