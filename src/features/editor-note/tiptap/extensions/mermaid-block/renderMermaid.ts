// Draws Mermaid diagram source into an SVG string for the diagram block
// (EditorMermaidBlock.vue).
//
// Mermaid is large (about 170 KB gzipped before any diagram type), so it's imported
// the first time a diagram is drawn, not with the editor. Each diagram type is a
// chunk of its own that Mermaid loads when a diagram of that type first appears.
//
// The diagrams take their colours from the theme: Mermaid's `base` theme with its
// main colours read from the --note-mermaid-* tokens. Mermaid works out the rest
// (note backgrounds, the second and third colour, etc.) from those, the dark or light
// way depending on how dark the background is, so custom themes get matching diagrams
// too. Theme changes call for a redraw (see onThemeChange in the node view).

import type { Mermaid, MermaidConfig } from 'mermaid'
import { readColorToken, readToken } from '@/shared/theme/themeTokens'

export interface MermaidRender {
  // The drawn diagram, or null if the source is empty or has an error.
  svg: string | null
  // Mermaid's message for source it couldn't read, or null.
  error: string | null
}

let mermaidPromise: Promise<Mermaid> | null = null
// The config Mermaid was last set up with, as JSON, so it's only set up again when
// the theme changed.
let appliedConfig = ''
// Every drawing gets an id of its own: Mermaid scopes each SVG's styles to it, so two
// diagrams with the same id would style each other.
let renderCount = 0

function loadMermaid(): Promise<Mermaid> {
  mermaidPromise ??= import('mermaid').then((module) => module.default)
  return mermaidPromise
}

// Relative luminance (0 black … 1 white) of an `rgb()` / `rgba()` colour, or null.
function luminance(color: string): number | null {
  const m = color.match(/rgba?\(\s*([\d.]+)[\s,]+([\d.]+)[\s,]+([\d.]+)/)
  if (!m) return null
  const [r, g, b] = [m[1], m[2], m[3]].map((v) => {
    const c = Number(v) / 255
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4
  })
  return 0.2126 * r + 0.7152 * g + 0.0722 * b
}

function themeConfig(): MermaidConfig {
  const background = readColorToken('--note-mermaid-background', '#191919')
  return {
    startOnLoad: false,
    // Sanitizes labels and turns off click handlers and links that run script. A
    // diagram's source can come from a template or someone else's notes, and the
    // desktop app's window can call into Tauri.
    securityLevel: 'strict',
    // Errors come back as a message (shown under the last working diagram) instead
    // of Mermaid drawing its own error picture into the page.
    suppressErrorRendering: true,
    theme: 'base',
    // Plain flat shapes. Mermaid 12 otherwise draws in its "neo" look, which outlines
    // shapes with a gradient and ignores the border colour below. A diagram can still
    // ask for another look in its own config.
    look: 'classic',
    fontFamily: readToken('--font-family-note', 'sans-serif'),
    themeVariables: {
      darkMode: (luminance(background) ?? 0) < 0.4,
      background,
      fontFamily: readToken('--font-family-note', 'sans-serif'),
      primaryColor: readColorToken('--note-mermaid-node-background', '#232323'),
      primaryBorderColor: readColorToken('--note-mermaid-node-border-color', '#444444'),
      primaryTextColor: readColorToken('--note-mermaid-text-color', '#f0efed'),
      textColor: readColorToken('--note-mermaid-text-color', '#f0efed'),
      lineColor: readColorToken('--note-mermaid-line-color', '#8a8a8e'),
      // Labels on arrows sit on the page's own colour, not a box of their own.
      edgeLabelBackground: background,
      // The base theme puts a light grey drop shadow under shapes, which glows on a
      // dark page. Diagrams are drawn flat, like the rest of the note.
      dropShadow: 'none',
      // No gradient outlines either, where a diagram type draws in the neo look anyway.
      useGradient: false,
    },
  }
}

// The first line of Mermaid's message, which says what went wrong and where ("Parse
// error on line 7"). The lines after it list the parser's token names, which mean
// little to someone writing a diagram.
function errorMessage(err: unknown): string {
  const text = err instanceof Error ? err.message : String(err)
  const first = text.trim().split('\n')[0].replace(/:\s*$/, '')
  return first.length > 300 ? `${first.slice(0, 300)}…` : first
}

export async function renderMermaid(code: string): Promise<MermaidRender> {
  if (!code.trim()) return { svg: null, error: null }

  const mermaid = await loadMermaid()

  const config = themeConfig()
  const json = JSON.stringify(config)
  if (json !== appliedConfig) {
    mermaid.initialize(config)
    appliedConfig = json
  }

  const id = `mermaid-diagram-${++renderCount}`
  try {
    const { svg } = await mermaid.render(id, code)
    return { svg, error: null }
  } catch (err) {
    // Mermaid draws into a temporary element in <body> and doesn't always take it
    // away when the source has an error.
    document.getElementById(`d${id}`)?.remove()
    document.getElementById(id)?.remove()
    return { svg: null, error: errorMessage(err) }
  }
}
