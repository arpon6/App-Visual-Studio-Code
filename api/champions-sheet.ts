import { parseCsv, trimGrid } from '../server/sheet-csv.js';

type Req = {
  method?: string;
};

type Res = {
  setHeader: (name: string, value: string) => void;
  status: (code: number) => {
    json: (payload: unknown) => unknown;
  };
};

const DEFAULT_SHEET_ID = '1-vQrP1nuHA-uYfXKnbUy_maahUARXIu3RRS0RrwTuTs';
const DEFAULT_SHEET_GID = '0';
function buildSheetCsvUrl(sheetId: string, gid: string): string {
  return `https://docs.google.com/spreadsheets/d/${sheetId}/export?format=csv&gid=${gid}`;
}

export default async function handler(req: Req, res: Res) {
  if (req.method !== 'GET') {
    res.setHeader('Allow', 'GET');
    return res.status(405).json({ error: 'Method not allowed' });
  }

  const sheetId = process.env.CHAMPIONS_SHEET_ID || DEFAULT_SHEET_ID;
  const sheetGid = process.env.CHAMPIONS_SHEET_GID || DEFAULT_SHEET_GID;
  const url = buildSheetCsvUrl(sheetId, sheetGid);

  try {
    const response = await fetch(url, {
      headers: {
        'Cache-Control': 'no-cache',
      },
    });

    if (!response.ok) {
      const body = await response.text();
      return res.status(response.status).json({
        error: 'Could not read Google Sheet export',
        details: body.slice(0, 400),
      });
    }

    const raw = await response.text();
    const rows = trimGrid(parseCsv(raw));

    return res.status(200).json({
      ok: true,
      source: 'google-sheet',
      rows,
      rowCount: rows.length,
      colCount: rows[0]?.length || 0,
      sheetId,
      gid: sheetGid,
      syncedAt: new Date().toISOString(),
    });
  } catch (error) {
    return res.status(500).json({
      error: 'Unexpected error reading Google Sheet',
      details: String(error),
    });
  }
}
