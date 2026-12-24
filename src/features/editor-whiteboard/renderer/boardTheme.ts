import { readColorToken } from '@/shared/theme/themeTokens'

// The colours a board draws with that come from the theme. The board is painted on
// canvases, which can't use CSS variables, so these are read from the theme's tokens
// once, and again when the theme changes. Colours the user picks for items (pens,
// shapes, sticky notes) are content and never come from here.

export interface BoardTheme {
  background: string
  gridDot: string
  selection: string // selection outlines, the marquee's edge, the handles, anchor dots
  selectionBox: string // the marquee's fill
  handleFill: string // inside the handles and anchor dots
  stickyNoteShadow: string
  shapeText: string // text in a shape with no fill, where it sits on the board itself
  imagePlaceholder: string // an image that is still loading
  imageMissingMark: string // the cross on an image whose file is gone
  clickSpark: string // the sparks where the Select tool clicks on empty space
  pageReference: {
    background: string
    backgroundHover: string
    border: string
    borderHover: string
    shadow: string
    fold: string
    preview: string // the tile behind the page's icon
    previewLine: string // the bar a page without an icon shows
    title: string
    icon: string
    arrow: string
    arrowHover: string
    deleted: string // everything on a link to a page that's gone
  }
}

// What the board looked like before themes could change it. Used outside a browser and
// for any token a theme leaves out.
export const DEFAULT_BOARD_THEME: BoardTheme = {
  background: '#191919',
  gridDot: 'rgba(255, 255, 255, 0.2)',
  selection: '#6ea8fe',
  selectionBox: 'rgba(110, 168, 254, 0.12)',
  handleFill: '#ffffff',
  stickyNoteShadow: 'rgba(0, 0, 0, 0.6)',
  shapeText: '#f0efed',
  imagePlaceholder: '#4a4f55',
  imageMissingMark: '#8a8f95',
  clickSpark: '#ffffff',
  pageReference: {
    background: '#242425',
    backgroundHover: '#2c2c2e',
    border: '#3a3a3d',
    borderHover: '#55555a',
    shadow: 'rgba(0, 0, 0, 0.35)',
    fold: '#48484c',
    preview: '#323234',
    previewLine: 'rgba(240, 239, 237, 0.7)',
    title: '#f0efed',
    icon: '#aaaaae',
    arrow: '#8e8e93',
    arrowHover: '#ffffff',
    deleted: '#8e8e93',
  },
}

export function readBoardTheme(): BoardTheme {
  const d = DEFAULT_BOARD_THEME
  const p = d.pageReference
  const card = (name: string, fallback: string) => readColorToken(`--whiteboard-page-reference-card-${name}`, fallback)
  return {
    background: readColorToken('--whiteboard-canvas-background', d.background),
    gridDot: readColorToken('--whiteboard-canvas-grid-dot-color', d.gridDot),
    selection: readColorToken('--whiteboard-selection-color', d.selection),
    selectionBox: readColorToken('--whiteboard-selection-box-background', d.selectionBox),
    handleFill: readColorToken('--whiteboard-selection-handle-fill-color', d.handleFill),
    stickyNoteShadow: readColorToken('--whiteboard-sticky-note-shadow-color', d.stickyNoteShadow),
    shapeText: readColorToken('--whiteboard-shape-text-color', d.shapeText),
    imagePlaceholder: readColorToken('--whiteboard-image-placeholder-fill-color', d.imagePlaceholder),
    imageMissingMark: readColorToken('--whiteboard-image-missing-icon-color', d.imageMissingMark),
    clickSpark: readColorToken('--whiteboard-click-spark-color', d.clickSpark),
    pageReference: {
      background: card('background', p.background),
      backgroundHover: card('background-hover', p.backgroundHover),
      border: card('border-color', p.border),
      borderHover: card('border-color-hover', p.borderHover),
      shadow: card('shadow-color', p.shadow),
      fold: card('fold-color', p.fold),
      preview: card('preview-background', p.preview),
      previewLine: card('preview-line-color', p.previewLine),
      title: card('title-text-color', p.title),
      icon: card('icon-color', p.icon),
      arrow: card('arrow-color', p.arrow),
      arrowHover: card('arrow-color-hover', p.arrowHover),
      deleted: card('deleted-text-color', p.deleted),
    },
  }
}
