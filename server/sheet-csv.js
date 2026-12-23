const MAX_ROWS = 400;
const MAX_COLS = 300;

/** @param {string} raw @returns {string[][]} */
export function parseCsv(raw) {
  const rows = [];
  let currentRow = [];
  let currentCell = '';
  let inQuotes = false;

  for (let i = 0; i < raw.length; i++) {
    const char = raw[i];
    const nextChar = raw[i + 1];

    if (char === '"') {
      if (inQuotes && nextChar === '"') {
        currentCell += '"';
        i++;
      } else {
        inQuotes = !inQuotes;
      }
      continue;
    }

    if (char === ',' && !inQuotes) {
      currentRow.push(currentCell);
      currentCell = '';
      continue;
    }

    if ((char === '\n' || char === '\r') && !inQuotes) {
      if (char === '\r' && nextChar === '\n') i++;
      currentRow.push(currentCell);
      rows.push(currentRow);
      currentRow = [];
      currentCell = '';
      continue;
    }

    currentCell += char;
  }

  if (currentCell.length > 0 || currentRow.length > 0) {
    currentRow.push(currentCell);
    rows.push(currentRow);
  }

  return rows;
}

/** @param {string[][]} rows @returns {string[][]} */
export function trimGrid(rows) {
  let lastRow = -1;
  let lastCol = -1;

  for (let r = 0; r < rows.length && r < MAX_ROWS; r++) {
    for (let c = 0; c < rows[r].length && c < MAX_COLS; c++) {
      if (String(rows[r][c] || '').trim() !== '') {
        if (r > lastRow) lastRow = r;
        if (c > lastCol) lastCol = c;
      }
    }
  }

  if (lastRow < 0 || lastCol < 0) return [];

  return rows.slice(0, lastRow + 1).map((row) => {
    const trimmed = row.slice(0, lastCol + 1);
    while (trimmed.length < lastCol + 1) trimmed.push('');
    return trimmed.map((cell) => String(cell ?? ''));
  });
}
