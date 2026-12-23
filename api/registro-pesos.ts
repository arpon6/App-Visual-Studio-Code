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

const SHEET_URL = 'https://docs.google.com/spreadsheets/d/1M1UC24MzkwkZmfEVFV8cU4w2qtM7_9L_1Lzop5Qt_A8/export?format=csv';

export default async function handler(req: Req, res: Res) {
  res.setHeader('Cache-Control', 'no-store');
  if (req.method !== 'GET') {
    res.setHeader('Allow', 'GET');
    return res.status(405).json({ error: 'Método no permitido.' });
  }

  try {
    const response = await fetch(SHEET_URL, { cache: 'no-store' });
    if (!response.ok) {
      return res.status(502).json({ error: 'No se pudo leer la hoja de registro de pesos.' });
    }

    const rows = trimGrid(parseCsv(await response.text()));
    return res.status(200).json({ ok: true, rows });
  } catch (error) {
    console.error('Error al leer la hoja de registro de pesos:', error);
    return res.status(500).json({ error: 'No se pudo leer la hoja de registro de pesos.' });
  }
}
