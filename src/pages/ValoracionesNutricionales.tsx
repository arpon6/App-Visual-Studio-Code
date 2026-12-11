import { useEffect, useMemo, useRef, useState } from 'react';
import { supabase } from '../lib/supabaseClient';
import { useAuth } from '../lib/AuthContext';
import { usePlantilla } from '../lib/usePlantilla';
import { comparisonRows, importMeasurements, METRICS, parsePastedTable, type ValoracionRow } from '../lib/valoracionesNutricionales';
import './ValoracionesNutricionales.css';

const STAFF_ROLES = ['entrenador', 'preparador_fisico', 'directivo', 'SUPER_ADMIN'];
const MONTH_NAMES = ['Enero', 'Febrero', 'Marzo', 'Abril', 'Mayo', 'Junio', 'Julio', 'Agosto', 'Septiembre', 'Octubre', 'Noviembre', 'Diciembre'];

function periodoLabelFromValue(periodo: string): string {
  const [year, month] = periodo.split('-').map(Number);
  return year && MONTH_NAMES[month - 1] ? `${MONTH_NAMES[month - 1]} ${year}` : periodo;
}

function formatValue(value: number | null): string {
  if (value === null || value === undefined || !Number.isFinite(Number(value))) return '—';
  return (Math.round(Number(value) * 100) / 100).toString().replace('.', ',');
}

export default function ValoracionesNutricionales() {
  const { user } = useAuth();
  const jugadores = usePlantilla();
  const isStaff = Boolean(user?.role && STAFF_ROLES.includes(user.role));
  const [rows, setRows] = useState<ValoracionRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [showImport, setShowImport] = useState(false);
  const [importPeriodo, setImportPeriodo] = useState('');
  const [importText, setImportText] = useState('');
  const [importLinks, setImportLinks] = useState<Record<number, string>>({});
  const [existingLinks, setExistingLinks] = useState<Record<number, string>>({});
  const [importStatus, setImportStatus] = useState('');
  const [importing, setImporting] = useState(false);
  const [linkingId, setLinkingId] = useState<number | null>(null);
  const requestId = useRef(0);

  const fetchRows = async () => {
    const request = ++requestId.current;
    setLoading(true);
    setRows([]);
    try {
      let query = supabase
        .from('valoraciones_nutricionales')
        .select('*')
        .order('periodo', { ascending: true })
        .order('dorsal', { ascending: true });
      if (!isStaff) query = query.eq('player_id', user?.player_id || '');
      const { data, error: fetchError } = await query;
      if (request !== requestId.current) return;
      if (fetchError) throw fetchError;
      setError('');
      setRows((data as ValoracionRow[]) || []);
    } catch (fetchError) {
      if (request !== requestId.current) return;
      console.error('Error al cargar las valoraciones:', fetchError);
      setError('No se pudieron cargar las valoraciones nutricionales. Comprueba que se haya aplicado la migración de seguridad.');
    } finally {
      if (request === requestId.current) setLoading(false);
    }
  };

  useEffect(() => {
    void fetchRows();
    return () => { requestId.current++; };
  }, [user?.id, user?.role, user?.player_id]);

  const parsed = useMemo(() => parsePastedTable(importText), [importText]);
  const unlinked = useMemo(() => rows.filter((row) => row.player_id == null), [rows]);
  const players = useMemo(() => comparisonRows(rows), [rows]);
  const periodos = useMemo(() => {
    const periods = new Map([['2026-08', 'Agosto 2026'], ['2026-12', 'Diciembre 2026']]);
    rows.forEach((row) => periods.set(row.periodo, row.periodo_label));
    return [...periods.entries()].sort((a, b) => a[0].localeCompare(b[0]));
  }, [rows]);

  const handleImport = async () => {
    if (!importPeriodo) {
      setImportStatus('Selecciona antes el mes al que corresponden los datos.');
      return;
    }
    if (parsed.error) {
      setImportStatus(parsed.error);
      return;
    }
    const selected = parsed.rows.map((row) => importLinks[row.dorsal] || '');
    if (selected.some((id) => !id || (id !== 'sin-vincular' && !jugadores.some((player) => player.id === id)))) {
      setImportStatus('Confirma el jugador de plantilla para cada fila o marca que queda sin vincular.');
      return;
    }
    const linked = selected.filter((id) => id !== 'sin-vincular');
    if (new Set(linked).size !== linked.length) {
      setImportStatus('Una misma persona no puede asignarse a dos filas del mismo mes.');
      return;
    }
    setImporting(true);
    setImportStatus('Importando...');
    try {
      const payload = parsed.rows.map((row) => ({
        periodo: importPeriodo,
        periodo_label: periodoLabelFromValue(importPeriodo),
        dorsal: row.dorsal,
        jugador: row.jugador,
        player_id: importLinks[row.dorsal] === 'sin-vincular' ? null : importLinks[row.dorsal],
        ...importMeasurements(row),
      }));
      const { error: upsertError } = await supabase
        .from('valoraciones_nutricionales')
        .upsert(payload, { onConflict: 'periodo,dorsal' });
      if (upsertError) {
        setImportStatus(`Error al guardar: ${upsertError.message}`);
      } else {
        setImportStatus(`Importados ${payload.length} jugadores para ${periodoLabelFromValue(importPeriodo)}.`);
        setImportText('');
        setImportLinks({});
        await fetchRows();
      }
    } catch (importError) {
      console.error('Error al importar las valoraciones:', importError);
      setImportStatus('No se pudieron guardar las valoraciones. Inténtalo de nuevo.');
    } finally {
      setImporting(false);
    }
  };

  const linkExisting = async (row: ValoracionRow) => {
    const playerId = existingLinks[row.id];
    if (!playerId || !jugadores.some((player) => player.id === playerId)) {
      setError('Selecciona un jugador de la plantilla antes de vincular la valoración.');
      return;
    }
    setLinkingId(row.id);
    try {
      const { data, error: updateError } = await supabase.from('valoraciones_nutricionales')
        .update({ player_id: playerId }).eq('id', row.id).is('player_id', null).select('id');
      if (updateError || !data?.length) {
        setError(updateError ? `No se pudo vincular: ${updateError.message}` : 'La valoración ya no está disponible para vincular.');
      } else {
        await fetchRows();
      }
    } catch (linkError) {
      console.error('Error al vincular la valoración:', linkError);
      setError('No se pudo vincular la valoración. Inténtalo de nuevo.');
    } finally {
      setLinkingId(null);
    }
  };

  return (
    <section className="page-section">
      <div className="page-title">
        <div><small>Control físico</small><h1>Valoraciones nutricionales</h1></div>
        {isStaff && <div style={{ marginLeft: 'auto' }}>
          <button type="button" className="vn-toggle-import-btn" onClick={() => setShowImport((value) => !value)}>
            {showImport ? 'Cerrar importación' : '+ Importar mes'}
          </button>
        </div>}
      </div>

      {isStaff && showImport && <div className="card vn-import-card">
        <h3>Importar un nuevo mes</h3>
        <p className="vn-import-help">Copia la tabla de Excel completa, incluida la cabecera, y confirma la identidad de cada jugador. Las filas sin vincular solo serán visibles para el personal. Una importación sustituye los datos del mismo mes y dorsal.</p>
        <div className="vn-import-controls"><label>Mes de los datos
          <input type="month" value={importPeriodo} onChange={(event) => setImportPeriodo(event.target.value)} />
        </label></div>
        <textarea className="vn-import-textarea" placeholder="Pega aquí la tabla copiada de Excel..."
          value={importText} onChange={(event) => { setImportText(event.target.value); setImportLinks({}); }} rows={8} />
        {importText && parsed.error && <p className="vn-status vn-status-error">{parsed.error}</p>}
        {parsed.rows.length > 0 && <div className="vn-link-list">
          {parsed.rows.map((row) => <label key={row.dorsal}>
            {row.jugador} (dorsal {row.dorsal})
            <select value={importLinks[row.dorsal] || ''} onChange={(event) => setImportLinks((previous) => ({ ...previous, [row.dorsal]: event.target.value }))}>
              <option value="">Selecciona jugador</option>
              <option value="sin-vincular">Dejar sin vincular</option>
              {jugadores.map((player) => <option key={player.id} value={player.id}>{player.nombre} (dorsal {player.dorsal ?? '—'})</option>)}
            </select>
          </label>)}
        </div>}
        <div className="vn-import-actions">
          <button type="button" onClick={() => void handleImport()} disabled={importing}>{importing ? 'Importando...' : 'Importar'}</button>
          {importStatus && <span className="vn-import-status" role="status">{importStatus}</span>}
        </div>
      </div>}

      {isStaff && unlinked.length > 0 && <details className="card vn-import-card">
        <summary>Vincular valoraciones pendientes ({unlinked.length})</summary>
        <p className="vn-import-help">Comprueba cada identidad antes de vincularla. Hasta entonces solo el personal puede ver la valoración.</p>
        <div className="vn-link-list">
          {unlinked.map((row) => <div key={row.id} className="vn-link-row">
            <label>{row.jugador} · dorsal {row.dorsal} · {row.periodo_label}
              <select value={existingLinks[row.id] || ''} onChange={(event) => setExistingLinks((previous) => ({ ...previous, [row.id]: event.target.value }))}>
                <option value="">Selecciona jugador</option>
                {jugadores.map((player) => <option key={player.id} value={player.id}>{player.nombre} (dorsal {player.dorsal ?? '—'})</option>)}
              </select>
            </label>
            <button type="button" disabled={linkingId !== null} onClick={() => void linkExisting(row)}>{linkingId === row.id ? 'Guardando...' : 'Vincular'}</button>
          </div>)}
        </div>
      </details>}

      <div className="card vn-table-card">
        {loading && <p className="vn-status">Cargando valoraciones...</p>}
        {!loading && error && <p className="vn-status vn-status-error" role="alert">{error}</p>}
        {!loading && !error && rows.length === 0 && <p className="vn-status">Todavía no hay valoraciones nutricionales disponibles para esta cuenta.</p>}
        {!loading && !error && rows.length > 0 && <div className="vn-table-wrapper">
          {isStaff ? <table className="vn-table">
            <thead>
              <tr><th className="vn-col-fixed" rowSpan={2}>Jugador</th><th rowSpan={2}>Dorsal</th>
                {periodos.map(([periodo, label]) => <th key={periodo} colSpan={METRICS.length} className="vn-periodo-header">{label}</th>)}
              </tr>
              <tr>{periodos.map(([periodo]) => METRICS.map((metric) => <th key={`${periodo}-${metric.key}`}>{metric.label}</th>))}</tr>
            </thead>
            <tbody>{players.map((player) => <tr key={player.key}>
              <td className="vn-col-fixed">{player.jugador}{player.key.startsWith('sin-vincular:') ? ' (sin vincular)' : ''}</td>
              <td>{player.dorsal}</td>
              {periodos.map(([periodo]) => METRICS.map((metric) => <td key={`${periodo}-${metric.key}`}>
                {player.periods.has(periodo) ? formatValue(player.periods.get(periodo)![metric.key]) : '—'}
              </td>))}
            </tr>)}</tbody>
          </table> : <table className="vn-table">
            <thead><tr><th>Valoración</th>{periodos.map(([periodo, label]) => <th key={periodo}>{label}</th>)}</tr></thead>
            <tbody>{METRICS.map((metric) => <tr key={metric.key}>
              <th>{metric.label}</th>
              {periodos.map(([periodo]) => {
                const row = rows.find((entry) => entry.periodo === periodo);
                return <td key={periodo}>{row ? formatValue(row[metric.key]) : '—'}</td>;
              })}
            </tr>)}</tbody>
          </table>}
        </div>}
      </div>
    </section>
  );
}
