export type MetricKey =
  | 'edad' | 'altura' | 'peso' | 'imc' | 'grasa_pct' | 'grasa_kg' | 'grasa_visceral'
  | 'musculo_pct' | 'musculo_kg' | 'met_basal' | 'brazo' | 'pecho' | 'abdomen'
  | 'gluteo' | 'b_gluteo' | 'pierna';

export interface ValoracionRow extends Record<MetricKey, number | null> {
  id: number;
  periodo: string;
  periodo_label: string;
  dorsal: number;
  jugador: string;
  player_id: number | string | null;
}

export const METRICS: { key: MetricKey; label: string }[] = [
  { key: 'edad', label: 'Edad' },
  { key: 'altura', label: 'Altura' },
  { key: 'peso', label: 'Peso' },
  { key: 'imc', label: 'IMC' },
  { key: 'grasa_pct', label: '% Grasa' },
  { key: 'grasa_kg', label: 'Kg Grasa' },
  { key: 'grasa_visceral', label: 'G. Visceral' },
  { key: 'musculo_pct', label: '% Músculo' },
  { key: 'musculo_kg', label: 'Kg Músculo' },
  { key: 'met_basal', label: 'Met. Basal' },
  { key: 'brazo', label: 'Brazo' },
  { key: 'pecho', label: 'Pecho' },
  { key: 'abdomen', label: 'Abdomen' },
  { key: 'gluteo', label: 'Glúteo' },
  { key: 'b_gluteo', label: 'B. Glúteo' },
  { key: 'pierna', label: 'Pierna' },
];

type ImportKey = MetricKey | 'jugador' | 'dorsal';
const HEADER_ALIASES: Record<string, ImportKey> = {
  JUGADOR: 'jugador', NOMBRE: 'jugador', DORSAL: 'dorsal', EDAD: 'edad', ALTURA: 'altura',
  PESO: 'peso', IMC: 'imc', GRASA: 'grasa_pct', KGGRASA: 'grasa_kg',
  GRASAVISCERAL: 'grasa_visceral', MUSCULO: 'musculo_pct', KGMUSCULO: 'musculo_kg',
  METBASAL: 'met_basal', BRAZO: 'brazo', PECHO: 'pecho', ABDOMEN: 'abdomen',
  GLUTEO: 'gluteo', BGLUTEO: 'b_gluteo', PIERNA: 'pierna',
};

export interface ParsedImportRow {
  dorsal: number;
  jugador: string;
  values: Partial<Record<MetricKey, number>>;
}

export function importMeasurements(row: ParsedImportRow): Partial<Record<MetricKey, number | null>> {
  const measurements: Partial<Record<MetricKey, number | null>> = {};
  for (const metric of METRICS) measurements[metric.key] = row.values[metric.key] ?? null;
  return measurements;
}

export function parsePastedTable(text: string): { rows: ParsedImportRow[]; error: string } {
  const lines = text.split(/\r?\n/).filter((line) => line.trim().length > 0);
  if (lines.length < 2) return { rows: [], error: 'Pega al menos una fila de cabecera y una de datos.' };
  const delimiter = lines[0].includes('\t') ? '\t' : ',';
  const columns = lines[0].split(delimiter).map((cell) => {
    const header = cell.normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-zA-Z0-9]/g, '').toUpperCase();
    return HEADER_ALIASES[header];
  });
  if (!columns.includes('dorsal') || !columns.includes('jugador')) {
    return { rows: [], error: 'La tabla debe incluir las columnas JUGADOR y DORSAL.' };
  }

  const rows: ParsedImportRow[] = [];
  const seen = new Set<number>();
  for (let i = 1; i < lines.length; i++) {
    const cells = lines[i].split(delimiter);
    const values: Partial<Record<MetricKey, number>> = {};
    let dorsal: number | null = null;
    let jugador = '';
    for (let col = 0; col < columns.length; col++) {
      const key = columns[col];
      if (!key) continue;
      const raw = (cells[col] || '').trim();
      if (!raw) continue;
      if (key === 'jugador') {
        jugador = raw;
        continue;
      }
      const value = Number(raw.replace(',', '.'));
      if (!Number.isFinite(value)) return { rows: [], error: `Valor no numérico en la fila ${i + 1}.` };
      if (key === 'dorsal') dorsal = value;
      else values[key] = value;
    }
    if (!jugador || dorsal === null || !Number.isInteger(dorsal) || dorsal < 0) {
      return { rows: [], error: `Falta un nombre o dorsal válido en la fila ${i + 1}.` };
    }
    if (seen.has(dorsal)) return { rows: [], error: `El dorsal ${dorsal} aparece más de una vez.` };
    seen.add(dorsal);
    rows.push({ dorsal, jugador, values });
  }
  return { rows, error: '' };
}

export function playerKey(row: ValoracionRow): string {
  return row.player_id == null ? `sin-vincular:${row.id}` : `jugador:${row.player_id}`;
}

export function comparisonRows(rows: ValoracionRow[]) {
  const players = new Map<string, { key: string; dorsal: number; jugador: string; latestPeriodo: string; periods: Map<string, ValoracionRow> }>();
  for (const row of rows) {
    const key = playerKey(row);
    let player = players.get(key);
    if (!player) {
      player = { key, dorsal: row.dorsal, jugador: row.jugador, latestPeriodo: '', periods: new Map() };
      players.set(key, player);
    }
    player.periods.set(row.periodo, row);
    if (row.periodo >= player.latestPeriodo) {
      player.dorsal = row.dorsal;
      player.jugador = row.jugador;
      player.latestPeriodo = row.periodo;
    }
  }
  return [...players.values()].sort((a, b) => a.dorsal - b.dorsal);
}
