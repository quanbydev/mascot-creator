// The upload format: one image, a 5x3 grid of equal square cells on pure white.
// Every "registered" cell is the same frame: stacked on top of each other they
// reassemble the character. The held item is drawn centred in its cell.
export const GRID = { cols: 5, rows: 3 };
export const SLOTS = [
  { id: 'earL', cell: [0, 0], label: 'Left ear / tuft / horn' },
  { id: 'head', cell: [1, 0], label: 'Head (full face, eyes open)', required: true },
  { id: 'earR', cell: [2, 0], label: 'Right ear / tuft / horn' },
  { id: 'hat', cell: [3, 0], label: 'Hat' },
  { id: 'glasses', cell: [4, 0], label: 'Glasses', clearWhite: true },
  { id: 'armL', cell: [0, 1], label: 'Left arm (hanging down)', required: true },
  { id: 'body', cell: [1, 1], label: 'Body (bare)', required: true },
  { id: 'armR', cell: [2, 1], label: 'Right arm (hanging down)', required: true },
  { id: 'outfit', cell: [3, 1], label: 'Outfit (worn over the body)' },
  { id: 'item', cell: [4, 1], label: 'Held item', centred: true },
  { id: 'footL', cell: [0, 2], label: 'Left foot', required: true },
  { id: 'tail', cell: [1, 2], label: 'Tail' },
  { id: 'footR', cell: [2, 2], label: 'Right foot', required: true },
];
