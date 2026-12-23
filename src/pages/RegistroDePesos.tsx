import { useEffect, useMemo, useState } from 'react';
import { useAuth } from '../lib/AuthContext';
import { usePlantilla } from '../lib/usePlantilla';
import './ValoracionesNutricionales.css';
import './RegistroDePesos.css';

const SYNC_INTERVAL_MS = 60000;

interface SheetResponse {
  ok?: boolean;
  rows?: string[][];
  error?: string;
}

export async function fetchRegistroPesos(): Promise<string[][]> {
  const response = await fetch('/api/registro-pesos', { cache: 'no-store' });
  if (!response.headers.get('content-type')?.toLowerCase().includes('application/json')) {
    throw new Error(`No se pudo cargar el registro de pesos: respuesta inesperada del servidor (HTTP ${response.status}).`);
  }

  let payload: SheetResponse;
  try {
    payload = await response.json() as SheetResponse;
  } catch {
    throw new Error(`No se pudo leer la respuesta del registro de pesos (HTTP ${response.status}).`);
  }

  if (!response.ok || !payload?.ok || !Array.isArray(payload.rows) ||
      !payload.rows.every((row) => Array.isArray(row) && row.every((cell) => typeof cell === 'string'))) {
    throw new Error(payload?.error || `No se pudo leer el registro de pesos (HTTP ${response.status}).`);
  }
  return payload.rows;
}

export default function RegistroDePesos() {
  const { user } = useAuth();
  const jugadores = usePlantilla();
  const [rows, setRows] = useState<string[][]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  useEffect(() => {
    let active = true;

    const sync = async () => {
      try {
        const sheetRows = await fetchRegistroPesos();
        if (!active) return;
        setRows(sheetRows);
        setError('');
      } catch (err) {
        if (!active) return;
        console.error('Error al cargar el registro de pesos:', err);
        setRows([]);
        setError(err instanceof Error ? err.message : 'No se pudo leer el registro de pesos.');
      } finally {
        if (active) setLoading(false);
      }
    };

    void sync();
    const intervalId = window.setInterval(() => void sync(), SYNC_INTERVAL_MS);
    return () => {
      active = false;
      window.clearInterval(intervalId);
    };
  }, []);

  const playerDorsal = useMemo(() => {
    if (!user?.player_id) return null;
    return jugadores.find((jugador) => jugador.id === user.player_id)?.dorsal ?? null;
  }, [jugadores, user?.player_id]);

  const headerCount = rows.findIndex((row) => /^\d+$/.test((row[0] || '').trim()));
  const headerRows = headerCount < 0 ? [] : rows.slice(0, headerCount);
  const dataRows = headerCount < 0 ? [] : rows.slice(headerCount);
  const playerRows = user?.role === 'jugador' && playerDorsal !== null
    ? dataRows.filter((row) => /^\d+$/.test((row[0] || '').trim()) && Number(row[0]) === playerDorsal)
    : [];
  const ambiguousPlayer = playerRows.length > 1;
  const visibleRows = user?.role === 'jugador' ? (ambiguousPlayer ? [] : playerRows) : dataRows;
  const columnCount = rows.reduce((max, row) => Math.max(max, row.length), 0);

  return (
    <section className="page-section">
      <div className="page-title">
        <div>
          <small>Control físico</small>
          <h1>Registro de pesos</h1>
        </div>
      </div>
      <div className="card vn-table-card">
        {loading && <p className="vn-status">Cargando registro de pesos...</p>}
        {!loading && error && <p className="vn-status vn-status-error">{error}</p>}
        {!loading && !error && rows.length === 0 && <p className="vn-status">Todavía no hay datos registrados.</p>}
        {!loading && !error && rows.length > 0 && headerCount < 0 && (
          <p className="vn-status vn-status-error">No se ha podido identificar la tabla de jugadores en la hoja.</p>
        )}
        {!loading && !error && ambiguousPlayer && (
          <p className="vn-status vn-status-error">Hay varios jugadores con tu dorsal en la hoja. Contacta con el administrador.</p>
        )}
        {!loading && !error && headerCount >= 0 && !ambiguousPlayer && visibleRows.length === 0 && (
          <p className="vn-status">No se ha encontrado tu registro de pesos. Comprueba que tu cuenta y tu dorsal estén vinculados correctamente.</p>
        )}
        {!loading && !error && headerCount >= 0 && !ambiguousPlayer && visibleRows.length > 0 && (
          <div className="vn-table-wrapper">
            <table className="vn-table rp-table">
              <thead>
                {headerRows.map((row, rowIndex) => (
                  <tr key={rowIndex}>
                    {Array.from({ length: columnCount }, (_, columnIndex) => (
                      <th key={columnIndex} scope="col">{row[columnIndex] || ''}</th>
                    ))}
                  </tr>
                ))}
              </thead>
              <tbody>
                {visibleRows.map((row, rowIndex) => (
                  <tr key={rowIndex}>
                    {Array.from({ length: columnCount }, (_, columnIndex) => (
                      <td key={columnIndex}>{row[columnIndex] || ''}</td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </section>
  );
}
