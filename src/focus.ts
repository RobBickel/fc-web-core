export interface Focus { row: number; col: number }

/** D-pad navigation over rails. Edges stop (no wrap); vertical moves clamp to the target rail's length. */
export function moveFocus(f: Focus, key: string, rowLengths: readonly number[]): Focus {
  const clampCol = (row: number, col: number) => Math.min(col, Math.max(0, rowLengths[row] - 1));
  switch (key) {
    case "ArrowLeft": return { row: f.row, col: Math.max(0, f.col - 1) };
    case "ArrowRight": return { row: f.row, col: clampCol(f.row, f.col + 1) };
    case "ArrowUp": { const row = Math.max(0, f.row - 1); return { row, col: clampCol(row, f.col) }; }
    case "ArrowDown": { const row = Math.min(rowLengths.length - 1, f.row + 1); return { row, col: clampCol(row, f.col) }; }
    default: return f;
  }
}
