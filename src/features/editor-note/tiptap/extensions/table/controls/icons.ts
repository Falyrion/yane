// Line icons for the table controls, drawn on a 24×24 grid and stroked (see
// TableIcon.vue). Two of them, `dragGrip` and `grip`, are zero-length strokes
// that a heavier stroke turns into dots.

export const TABLE_ICONS = {
  arrowLeft: 'M19 12H5M12 19l-7-7 7-7',
  arrowRight: 'M5 12h14M12 5l7 7-7 7',
  arrowUp: 'M12 19V5M5 12l7-7 7 7',
  arrowDown: 'M12 5v14M19 12l-7 7-7-7',
  insertColumnLeft: 'M14 3h5a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2h-5zM6 9v6M3 12h6',
  insertColumnRight: 'M10 3H5a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h5zM18 9v6M15 12h6',
  insertRowAbove: 'M3 14v5a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-5zM12 3v6M9 6h6',
  insertRowBelow: 'M3 10V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2v5zM12 15v6M9 18h6',
  sortAsc: 'M3 6h4M3 12h7M3 18h10M18 5v14M15 16l3 3 3-3',
  sortDesc: 'M3 6h10M3 12h7M3 18h4M18 5v14M15 16l3 3 3-3',
  textColor: 'M4 21h16M6.5 16 12 4l5.5 12M8.6 11.5h6.8',
  cellColor: 'M4.5 11 11 4.5l7 7-6.5 6.5a1.4 1.4 0 0 1-2 0l-5-5a1.4 1.4 0 0 1 0-2zM4.5 11.5h13.5M7 2.5l3.5 3.5M20 15.5s1.8 2.1 1.8 3.4a1.8 1.8 0 0 1-3.6 0c0-1.3 1.8-3.4 1.8-3.4z',
  alignment: 'M3 6h18M3 12h12M3 18h15',
  alignLeft: 'M3 6h18M3 12h12M3 18h15',
  alignCenter: 'M3 6h18M6 12h12M4.5 18h15',
  alignRight: 'M3 6h18M9 12h12M6 18h15',
  alignTop: 'M4 4h16M10 8h4v12h-4z',
  alignMiddle: 'M4 12h6M14 12h6M10 6h4v12h-4z',
  alignBottom: 'M4 20h16M10 4h4v12h-4z',
  clear: 'M5 3h14a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2zM9 9l6 6M15 9l-6 6',
  duplicate:
    'M9 9h10a1 1 0 0 1 1 1v10a1 1 0 0 1-1 1H9a1 1 0 0 1-1-1V10a1 1 0 0 1 1-1zM5 15H4a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1h10a1 1 0 0 1 1 1v1',
  delete: 'M3 6h18M8 6V4h8v2M19 6l-1 14H6L5 6M10 11v6M14 11v6',
  headerRow: 'M5 3h14a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2zM3 9h18',
  headerColumn: 'M5 3h14a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2zM9 3v18',
  merge:
    'M5 3h14a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2zM7 12h3M8.5 10.5 10 12l-1.5 1.5M17 12h-3M15.5 10.5 14 12l1.5 1.5',
  split:
    'M5 3h14a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2zM12 3v18M9 12H6M7.5 10.5 6 12l1.5 1.5M15 12h3M16.5 10.5 18 12l-1.5 1.5',
  chevronRight: 'M9 6l6 6-6 6',
  check: 'M5 12l5 5 9-10',
  plus: 'M12 5v14M5 12h14',
  dragGrip: 'M9 6h.01M15 6h.01M9 12h.01M15 12h.01M9 18h.01M15 18h.01',
  grip: 'M9 9h.01M15 9h.01M9 15h.01M15 15h.01',
} as const

export type TableIconName = keyof typeof TABLE_ICONS
