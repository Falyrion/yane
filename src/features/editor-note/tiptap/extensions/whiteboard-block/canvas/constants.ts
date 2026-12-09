// Shared whiteboard canvas layout constants.
//
// STAGE_HEIGHT is the fixed on-screen height of the drawing stage in CSS pixels
// (its width follows the container). It's shared so the node view's loading
// placeholder (EditorWhiteboardBlock.vue) can reserve exactly the canvas's height,
// and the page content below a board never shifts when the real canvas replaces
// the placeholder after the scene finishes loading.
export const STAGE_HEIGHT = 420
