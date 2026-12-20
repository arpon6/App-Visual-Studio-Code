import { useEffect, useMemo, useState } from 'react';
import { supabase } from '../lib/supabaseClient';
import { useAuth } from '../lib/AuthContext';
import { usePlantilla } from '../lib/usePlantilla';
import jsPDF from 'jspdf';
import html2canvas from 'html2canvas';
import './Wellness.css';

interface WellnessResponse {
  id: string;
  player_id: string;
  event_date: string;
  event_type: WellnessTestType;
  rpe: number | null;
  animo: number | null;
  fisico: number | null;
  molestias: string | null;
  created_at: string;
}

type WellnessTestType = 'pre_entrenamiento' | 'post_entrenamiento' | 'partido';

const WELLNESS_TEST_OPTIONS: { type: WellnessTestType; label: string; shortLabel: string }[] = [
  { type: 'pre_entrenamiento', label: 'PRE ENTRENAMIENTO', shortLabel: 'PRE' },
  { type: 'post_entrenamiento', label: 'POST ENTRENAMIENTO', shortLabel: 'POST' },
];

const WELLNESS_DASHBOARD_TEST_OPTIONS: { type: WellnessTestType; label: string; shortLabel: string }[] = [
  ...WELLNESS_TEST_OPTIONS,
  { type: 'partido', label: 'PARTIDO', shortLabel: 'PARTIDO' },
];

function isValidWellnessPlayer(jugador: { nombre: string; dorsal: number | null }) {
  const excludedPlayers = ['Pablo Baños'];
  return jugador.dorsal !== 0 && Boolean(jugador.nombre.trim()) && !excludedPlayers.includes(jugador.nombre.trim());
}

async function exportWellnessSection(selector: string, fileName: string) {
  const source = document.querySelector(selector) as HTMLElement | null;
  if (!source) return;

  const clone = source.cloneNode(true) as HTMLElement;
  clone.querySelectorAll('[data-export-ignore]').forEach(node => node.remove());
  const container = document.createElement('div');
  container.className = 'wellness-export-container';
  container.appendChild(clone);
  document.body.appendChild(container);

  try {
    const canvas = await html2canvas(container, { backgroundColor: '#0c1622', scale: 2, useCORS: true, logging: false });
    const pdf = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
    const margin = 8;
    const pageWidth = pdf.internal.pageSize.getWidth();
    const pageHeight = pdf.internal.pageSize.getHeight();
    const contentWidth = pageWidth - margin * 2;
    const contentHeight = pageHeight - margin * 2;
    const imageHeight = (canvas.height * contentWidth) / canvas.width;
    const image = canvas.toDataURL('image/png');
    let heightLeft = imageHeight;
    pdf.addImage(image, 'PNG', margin, margin, contentWidth, imageHeight, undefined, 'FAST');
    heightLeft -= contentHeight;
    while (heightLeft > 0) {
      pdf.addPage();
      pdf.addImage(image, 'PNG', margin, margin - (imageHeight - heightLeft), contentWidth, imageHeight, undefined, 'FAST');
      heightLeft -= contentHeight;
    }
    pdf.save(`${fileName}-${new Date().toISOString().slice(0, 10)}.pdf`);
  } finally {
    container.remove();
  }
}

function WellnessExportButton({ selector, fileName }: { selector: string; fileName: string }) {
  const [exporting, setExporting] = useState(false);

  const handleExport = async () => {
    if (exporting) return;
    setExporting(true);
    try {
      await exportWellnessSection(selector, fileName);
    } catch (error) {
      console.error('Error al exportar apartado de Wellness:', error);
      alert('No se pudo exportar el PDF. Inténtalo de nuevo.');
    } finally {
      setExporting(false);
    }
  };

  return (
    <button type="button" className="wellness-export-button" onClick={() => void handleExport()} disabled={exporting} data-export-ignore>
      {exporting ? 'GENERANDO...' : 'PDF'}
    </button>
  );
}

type WellnessStoredEntry = {
  animo?: number | null;
  fisico?: number | null;
  rpe?: number | null;
  comentario?: string | null;
  estadoInicial?: number | null;
  estadoFinal?: number | null;
  saved_at?: string;
};

type WellnessStoredPayload = {
  pre?: WellnessStoredEntry;
  post?: WellnessStoredEntry;
  partido?: WellnessStoredEntry;
  partidoPre?: WellnessStoredEntry;
  partidoPost?: WellnessStoredEntry;
};

function getSupabaseProjectRef() {
  const supabaseUrl = import.meta.env.VITE_SUPABASE_URL as string | undefined;
  if (!supabaseUrl) return 'No disponible';
  try {
    const host = new URL(supabaseUrl).hostname;
    return host.split('.')[0] || host;
  } catch {
    return 'URL no valida';
  }
}

function testTypeLabel(type: WellnessTestType) {
  return WELLNESS_TEST_OPTIONS.find(option => option.type === type)?.label || 'TEST';
}

function parseWellnessPayloadText(raw: string | null | undefined): WellnessStoredPayload {
  if (!raw || !raw.trim()) return {};

  try {
    const parsed = JSON.parse(raw) as WellnessStoredPayload;
    if (parsed && typeof parsed === 'object') {
      return parsed;
    }
  } catch {
    // fallback to legacy plain-text comments
  }

  return {};
}

function parseWellnessStoredPayload(response: WellnessResponse | null): WellnessStoredPayload {
  if (!response) return {};
  
  // Intentar primero deserializar desde molestias (backward compatibility)
  const payload = parseWellnessPayloadText(response.molestias?.trim());
  
  // Pero si las columnas directas animo/fisico/rpe tienen valores, usarlos como source of truth
  if (response.animo != null || response.fisico != null || response.rpe != null) {
    // Determinar el tipo de test por el contenido del payload
    if (payload.pre) {
      payload.pre.animo = response.animo ?? payload.pre.animo;
      payload.pre.fisico = response.fisico ?? payload.pre.fisico;
    } else if (payload.post) {
      payload.post.rpe = response.rpe ?? payload.post.rpe;
    } else if (payload.partido || payload.partidoPre || payload.partidoPost) {
      // Para partido, mantener los valores del payload (molestias)
    } else if (response.rpe != null) {
      // Si solo tenemos rpe, es post_entrenamiento
      payload.post = { rpe: response.rpe };
    } else {
      // Si tenemos animo/fisico, es pre_entrenamiento
      if (response.animo != null || response.fisico != null) {
        payload.pre = { animo: response.animo ?? 3, fisico: response.fisico ?? 3 };
      }
    }
  }
  
  return payload;
}

function normalizeMatchPayload(payload: WellnessStoredPayload): WellnessStoredPayload {
  const legacy = payload.partido;
  return {
    ...payload,
    partido: undefined,
    partidoPre: payload.partidoPre || (legacy ? { fisico: legacy.estadoInicial, comentario: legacy.comentario } : undefined),
    partidoPost: payload.partidoPost || (legacy ? { fisico: legacy.estadoFinal, comentario: legacy.comentario } : undefined),
  };
}
/*
        <div className="wellness-match-forms">
          <div className="card wellness-form-card">
            <div className="wellness-form-title"><h2>PREVIO AL PARTIDO</h2><div className="wellness-icon">PARTIDO</div></div>
            <p className="wellness-form-subtitle">{dayName.toUpperCase()}</p>
            {matchPreLoadingExisting ? <p className="wellness-response-hint">Cargando tu respuesta de hoy...</p> : matchPreAlreadySent ? <p className="wellness-response-hint success">Ya has enviado tu respuesta previa. Puedes editarla o eliminarla.</p> : null}
            {!matchPreOpen && <p className="wellness-response-hint">Este formulario se cierra a la hora de inicio del partido.</p>}
            <div className="wellness-slider-group"><div className="wellness-slider-label">ESTADO FÍSICO PREVIO AL PARTIDO <span className={`wellness-slider-value val-fisico${matchPreFisico <= 3 ? ' wellness-low-value' : ''}`}>{matchPreFisico}</span></div><WellnessSlider value={matchPreFisico} onChange={setMatchPreFisico} min={1} max={5} colorClass="fisico" labelMin="BAJO" labelMax="ÓPTIMO" disabled={!matchPreOpen || matchPreLoadingExisting} /></div>
            <div className="wellness-slider-group"><div className="wellness-slider-label">OBSERVACIONES / ACLARACIONES</div><textarea className="wellness-textarea" placeholder="Escribe cualquier observación previa al partido..." value={matchPreComentario} onChange={e => setMatchPreComentario(e.target.value)} disabled={!matchPreOpen || matchPreLoadingExisting} /></div>
            {matchPreStatusMsg && <p style={{ color: matchPreStatusType === 'error' ? '#ff7b7b' : '#9af5c3', fontSize: 13, marginBottom: 8 }}>{matchPreStatusMsg}</p>}
            <div className="wellness-actions"><button className="wellness-submit" onClick={() => void handleMatchPreSubmit()} disabled={matchPreSaving || matchPreLoadingExisting || !matchPreOpen}>{matchPreSaving ? 'GUARDANDO...' : matchPreAlreadySent ? 'GUARDAR CAMBIOS' : 'ENVIAR PREVIO'}</button>{matchPreAlreadySent && <button className="wellness-delete" onClick={() => void handleMatchDelete('pre')} disabled={matchPreSaving || matchPreLoadingExisting || !matchPreOpen}>ELIMINAR PREVIO</button>}</div>
          </div>
          <div className="card wellness-form-card">
            <div className="wellness-form-title"><h2>POSTERIOR AL PARTIDO</h2><div className="wellness-icon">PARTIDO</div></div>
            <p className="wellness-form-subtitle">{dayName.toUpperCase()}</p>
            {matchPostLoadingExisting ? <p className="wellness-response-hint">Cargando tu respuesta de hoy...</p> : matchPostAlreadySent ? <p className="wellness-response-hint success">Ya has enviado tu respuesta posterior. Puedes editarla o eliminarla.</p> : null}
            {!matchPostOpen && <p className="wellness-response-hint">Se abrirá a la hora de inicio y se cerrará a las 23:59.</p>}
            <div className="wellness-slider-group"><div className="wellness-slider-label">ESTADO FÍSICO POSTERIOR AL PARTIDO <span className={`wellness-slider-value val-fisico${matchPostFisico <= 3 ? ' wellness-low-value' : ''}`}>{matchPostFisico}</span></div><WellnessSlider value={matchPostFisico} onChange={setMatchPostFisico} min={1} max={5} colorClass="fisico" labelMin="BAJO" labelMax="ÓPTIMO" disabled={!matchPostOpen || matchPostLoadingExisting} /></div>
            <div className="wellness-slider-group"><div className="wellness-slider-label">OBSERVACIONES / ACLARACIONES</div><textarea className="wellness-textarea" placeholder="Escribe cualquier observación posterior al partido..." value={matchPostComentario} onChange={e => setMatchPostComentario(e.target.value)} disabled={!matchPostOpen || matchPostLoadingExisting} /></div>
            {matchPostStatusMsg && <p style={{ color: matchPostStatusType === 'error' ? '#ff7b7b' : '#9af5c3', fontSize: 13, marginBottom: 8 }}>{matchPostStatusMsg}</p>}
            <div className="wellness-actions"><button className="wellness-submit" onClick={() => void handleMatchPostSubmit()} disabled={matchPostSaving || matchPostLoadingExisting || !matchPostOpen}>{matchPostSaving ? 'GUARDANDO...' : matchPostAlreadySent ? 'GUARDAR CAMBIOS' : 'ENVIAR POSTERIOR'}</button>{matchPostAlreadySent && <button className="wellness-delete" onClick={() => void handleMatchDelete('post')} disabled={matchPostSaving || matchPostLoadingExisting || !matchPostOpen}>ELIMINAR POSTERIOR</button>}</div>
          </div>
        </div>
      */

      function buildWellnessStoredPayload(current: WellnessStoredPayload, type: WellnessTestType, values: { animo?: number | null; fisico?: number | null; rpe?: number | null; comentario?: string | null; estadoInicial?: number | null; estadoFinal?: number | null }) {
        const next = { ...current };
        const entry: WellnessStoredEntry = { ...values, saved_at: new Date().toISOString() };
        if (type === 'pre_entrenamiento') next.pre = entry;
        else if (type === 'post_entrenamiento') next.post = entry;
        else next.partido = entry;
        return next;
      }

      function getWellnessDisplayState(payload: WellnessStoredPayload, type: WellnessTestType) {
        const entry = type === 'pre_entrenamiento' ? payload.pre : type === 'post_entrenamiento' ? payload.post : payload.partido;
        const pre = payload.partidoPre || (payload.partido ? { fisico: payload.partido.estadoInicial, comentario: payload.partido.comentario } : undefined);
        const post = payload.partidoPost || (payload.partido ? { fisico: payload.partido.estadoFinal, comentario: payload.partido.comentario } : undefined);
        return { exists: Boolean(entry), animo: payload.pre?.animo ?? 3, fisico: payload.pre?.fisico ?? 3, rpe: payload.post?.rpe ?? 3, estadoInicial: pre?.fisico ?? 3, estadoFinal: post?.fisico ?? 3, comentario: entry?.comentario || '', comentarioPartidoPre: pre?.comentario || '', comentarioPartidoPost: post?.comentario || '' };
      }

      function serializeWellnessPayload(payload: WellnessStoredPayload) { return JSON.stringify(payload); }
      function hasStoredEntryForType(response: WellnessResponse, type: WellnessTestType) {
        const payload = parseWellnessStoredPayload(response);
        if (type === 'pre_entrenamiento') return Boolean(payload.pre);
        if (type === 'post_entrenamiento') return Boolean(payload.post);
        return Boolean(payload.partidoPre || payload.partidoPost || payload.partido);
      }

interface WellnessPoint { label: string; rpe: number; animo: number; fisico: number; }
interface CalendarEvent { id: string; date: string; type: string; time?: string | null; }
function parseLocalDate(iso: string) { const [y, m, d] = iso.split('-').map(Number); return new Date(y, (m || 1) - 1, d || 1); }
function todayISO() { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; }
function isoToDisplay(iso: string) { const [y, m, d] = iso.split('-').map(Number); return `${String(d).padStart(2, '0')}/${String(m).padStart(2, '0')}/${y}`; }
function weekStart(iso: string) { const d = parseLocalDate(iso); const day = d.getDay() === 0 ? 6 : d.getDay() - 1; d.setDate(d.getDate() - day); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; }
function monthStart(iso: string) { const [y, m] = iso.split('-'); return `${y}-${String(Number(m)).padStart(2, '0')}-01`; }
function addWeeks(iso: string, n: number) { return addDays(iso, n * 7); }
function addMonths(iso: string, n: number) { const d = parseLocalDate(iso); d.setMonth(d.getMonth() + n); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; }
function monthWeekStarts(monthFrom: string, monthTo: string) { const weeks: string[] = []; let current = weekStart(monthFrom); while (current <= monthTo) { weeks.push(current); current = addWeeks(current, 1); } return weeks; }
function matchTimeIsKnown(event: CalendarEvent) {
  const match = /^(\d{1,2}):(\d{2})$/.exec(String(event.time || '').trim());
  if (!match) return false;
  const hour = Number(match[1]);
  const minute = Number(match[2]);
  return hour >= 0 && hour <= 23 && minute >= 0 && minute <= 59;
}
function calendarEventDate(event: CalendarEvent) {
  const parts = event.date.split('/').map(Number);
  if (parts.length !== 3 || parts.some(Number.isNaN)) return null;
  const [day, month, year] = parts;
  if (!matchTimeIsKnown(event)) return null;
  const timeParts = String(event.time).trim().split(':').map(Number);
  const hour = timeParts[0];
  const minute = timeParts[1];
  const date = new Date(year, month - 1, day, hour, minute);
  return Number.isNaN(date.getTime()) ? null : date;
}
function calendarEventDayStart(event: CalendarEvent) {
  const parts = event.date.split('/').map(Number);
  if (parts.length !== 3 || parts.some(Number.isNaN)) return null;
  const [day, month, year] = parts;
  const date = new Date(year, month - 1, day);
  return Number.isNaN(date.getTime()) ? null : date;
}

function addDays(iso: string, n: number) {
  const d = parseLocalDate(iso);
  d.setDate(d.getDate() + n);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

const LOCAL_WELLNESS_STORAGE_KEY = 'wellness_local_responses';

type LocalWellnessRecord = {
  player_id: string;
  event_date: string;
  event_type: WellnessTestType;
  rpe: number | null;
  animo: number | null;
  fisico: number | null;
  molestias: string | null;
  updated_at: string;
};

type SyncResult = {
  ok: boolean;
  errorMessage?: string;
};

function readLocalWellnessResponses() {
  try {
    const raw = localStorage.getItem(LOCAL_WELLNESS_STORAGE_KEY);
    if (!raw) return [] as LocalWellnessRecord[];
    const parsed = JSON.parse(raw) as LocalWellnessRecord[];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [] as LocalWellnessRecord[];
  }
}

async function syncWellnessRecordToSupabase(record: LocalWellnessRecord): Promise<SyncResult> {
  try {
    // Validate values are within expected ranges
    if (record.animo != null && (record.animo < 1 || record.animo > 10)) {
      console.warn(`Invalid animo value: ${record.animo}, clamping to [1,10]`);
      record.animo = Math.max(1, Math.min(10, record.animo));
    }
    if (record.fisico != null && (record.fisico < 1 || record.fisico > 10)) {
      console.warn(`Invalid fisico value: ${record.fisico}, clamping to [1,10]`);
      record.fisico = Math.max(1, Math.min(10, record.fisico));
    }
    if (record.rpe != null && (record.rpe < 1 || record.rpe > 10)) {
      console.warn(`Invalid rpe value: ${record.rpe}, clamping to [1,10]`);
      record.rpe = Math.max(1, Math.min(10, record.rpe));
    }
    
    // upsert atomico: evita el hueco delete+insert donde un fallo de red/validacion
    // entre ambas llamadas borraba la respuesta anterior sin guardar la nueva.
    const { error: upsertError } = await supabase
      .from('wellness_responses')
      .upsert(
        {
          player_id: record.player_id,
          event_date: record.event_date,
          event_type: record.event_type,
          rpe: record.rpe,
          animo: record.animo,
          fisico: record.fisico,
          molestias: record.molestias,
        },
        { onConflict: 'player_id,event_date,event_type' }
      );

    if (upsertError) {
      console.error('No se pudo guardar wellness en Supabase:', upsertError);
      return { ok: false, errorMessage: upsertError.message || 'Error de Supabase al guardar' };
    }

    return { ok: true };
  } catch (err) {
    console.error('No se pudo sincronizar wellness con Supabase:', err);
    return { ok: false, errorMessage: err instanceof Error ? err.message : 'Fallo de red o permisos' };
  }
}

async function deleteWellnessRecordFromSupabase(playerId: string, eventDate: string, eventType: WellnessTestType): Promise<SyncResult> {
  try {
    const { error } = await supabase
      .from('wellness_responses')
      .delete()
      .match({
        player_id: playerId,
        event_date: eventDate,
        event_type: eventType,
      });

    if (error) {
      console.error('No se pudo eliminar wellness en Supabase:', error);
      return { ok: false, errorMessage: error.message || 'Error de Supabase al eliminar' };
    }

    return { ok: true };
  } catch (err) {
    console.error('No se pudo borrar wellness en Supabase:', err);
    return { ok: false, errorMessage: err instanceof Error ? err.message : 'Fallo de red o permisos' };
  }
}

async function syncAllLocalWellnessToSupabase() {
  const pending = readLocalWellnessResponses();
  if (!pending.length) return;

  for (const record of pending) {
    await syncWellnessRecordToSupabase(record);
  }
}

function writeLocalWellnessResponse(record: LocalWellnessRecord) {
  try {
    const existing = readLocalWellnessResponses();
    const filtered = existing.filter(item => !(item.player_id === record.player_id && item.event_date === record.event_date && item.event_type === record.event_type));
    filtered.push(record);
    localStorage.setItem(LOCAL_WELLNESS_STORAGE_KEY, JSON.stringify(filtered));
  } catch {
    // ignore localStorage write errors
  }
}

function deleteLocalWellnessResponse(playerId: string, eventDate: string, eventType: WellnessTestType) {
  try {
    const existing = readLocalWellnessResponses();
    const filtered = existing.filter(item => !(item.player_id === playerId && item.event_date === eventDate && item.event_type === eventType));
    localStorage.setItem(LOCAL_WELLNESS_STORAGE_KEY, JSON.stringify(filtered));
  } catch {
    // ignore localStorage delete errors
  }
}

function readLocalWellnessRecord(playerId: string, eventDate: string, eventType: WellnessTestType) {
  return readLocalWellnessResponses().find(item => item.player_id === playerId && item.event_date === eventDate && item.event_type === eventType) || null;
}

function buildLocalWellnessResponse(record: LocalWellnessRecord): WellnessResponse {
  return {
    id: `local-${record.player_id}-${record.event_date}-${record.event_type}`,
    player_id: record.player_id,
    event_date: record.event_date,
    event_type: record.event_type,
    rpe: record.rpe,
    animo: record.animo,
    fisico: record.fisico,
    molestias: record.molestias,
    created_at: record.updated_at,
  };
}

type WellnessSaveError = {
  name: string;
  code?: string;
  message?: string;
  details?: string;
  hint?: string;
  toJSON?: () => object;
} | null;

function isUniqueConstraintError(error: WellnessSaveError) {
  if (!error) return false;
  const message = `${error.message || ''} ${error.details || ''}`.toLowerCase();
  return error.code === '23505' || /duplicate key|unique constraint|violates unique/i.test(message);
}

// ── Slider con color dinámico ──────────────────────────────────────────────
function WellnessSlider({ value, onChange, min = 1, max = 10, colorClass, labelMin, labelMax, disabled = false }: {
  value: number; onChange: (v: number) => void;
  min?: number; max?: number; colorClass: string; labelMin: string; labelMax: string; disabled?: boolean;
}) {
  const pct = ((value - min) / (max - min)) * 100;
  return (
    <>
      <input
        type="range" min={min} max={max} value={value}
        disabled={disabled}
        className={`wellness-slider ${colorClass}`}
        style={{ '--pct': `${pct}%` } as React.CSSProperties}
        onChange={e => {
          const val = Number(e.target.value);
          if (!Number.isNaN(val)) onChange(Math.max(min, Math.min(max, val)));
        }}
      />
      <div className="wellness-slider-range"><span>{labelMin} ({min})</span><span>MÁXIMO ({max})</span></div>
    </>
  );
}

// ── Gráfico de barras SVG ──────────────────────────────────────────────────
function GroupedWellnessChart({ data }: { data: WellnessPoint[] }) {
  const W = 600; const H = 200; const PAD = { top: 20, bottom: 40, left: 30, right: 10 };
  const barW = 14; const groupGap = 40;
  const chartW = Math.max(W, data.length * (barW * 3 + groupGap + 10));
  const maxVal = 10;
  const yScale = (v: number) => PAD.top + (H - PAD.top - PAD.bottom) * (1 - v / maxVal);
  const colors = ['#f5c518', '#00e676', '#4fc3f7'];
  return (
    <div className="wellness-chart-wrap">
      <svg className="wellness-chart-svg" width={chartW} height={H} viewBox={`0 0 ${chartW} ${H}`}>
        {[0, 2, 4, 6, 8, 10].map(v => (
          <g key={v}>
            <line x1={PAD.left} x2={chartW - PAD.right} y1={yScale(v)} y2={yScale(v)} stroke="#2a2d3e" strokeWidth={1} />
            <text x={PAD.left - 4} y={yScale(v) + 4} textAnchor="end" fontSize={9} fill="#8b8fa8">{v}</text>
          </g>
        ))}
        {data.map((d, i) => {
          const x0 = PAD.left + i * (barW * 3 + groupGap);
          return (
            <g key={i}>
              {[d.rpe, d.fisico, d.animo].map((v, j) => (
                <rect key={j} x={x0 + j * (barW + 2)} y={yScale(v)} width={barW}
                  height={H - PAD.bottom - yScale(v)} fill={colors[j]} rx={3} opacity={.85} />
              ))}
              <text x={x0 + barW * 1.5} y={H - PAD.bottom + 14} textAnchor="middle" fontSize={10} fill="#8b8fa8">{d.label}</text>
            </g>
          );
        })}
        {/* Leyenda */}
        {['ESFUERZO', 'FÍSICO', 'ÁNIMO'].map((l, i) => (
          <g key={l} transform={`translate(${PAD.left + i * 90}, ${H - 8})`}>
            <rect width={10} height={10} fill={colors[i]} rx={2} />
            <text x={14} y={9} fontSize={9} fill="#8b8fa8">{l}</text>
          </g>
        ))}
      </svg>
    </div>
  );
}

function CategoryAveragesChart({ data }: { data: { label: string; value: number; colorClass: string }[] }) {
  return (
    <div className="wellness-category-chart">
      {data.map(item => {
        const widthPct = `${Math.max(0, Math.min(100, (item.value / 10) * 100))}%`;
        return (
          <div className="wellness-category-row" key={item.label}>
            <div className="wellness-category-row-top">
              <span>{item.label}</span>
              <strong>{item.value > 0 ? item.value.toFixed(1) : '—'}</strong>
            </div>
            <div className="wellness-category-track">
              <div className={`wellness-category-fill ${item.colorClass}`} style={{ width: widthPct }} />
            </div>
          </div>
        );
      })}
    </div>
  );
}

function WellnessWeeklyRanking({ playerId }: { playerId?: string }) {
  const jugadores = usePlantilla();
  const [responses, setResponses] = useState<WellnessResponse[]>([]);
  const [loading, setLoading] = useState(true);
  const currentWeekStart = weekStart(todayISO());
  const currentWeekEnd = addDays(currentWeekStart, 6);
  const weekLabel = `${isoToDisplay(currentWeekStart)} - ${isoToDisplay(currentWeekEnd)}`;

  useEffect(() => {
    let cancelled = false;

    const loadResponses = async () => {
      const { data } = await supabase
        .from('wellness_responses')
        .select('id, player_id, event_date, event_type, rpe, animo, fisico, molestias, created_at')
        .gte('event_date', currentWeekStart)
        .lte('event_date', currentWeekEnd);

      if (!cancelled) {
        setResponses((data as WellnessResponse[]) || []);
        setLoading(false);
      }
    };

    void loadResponses();
    return () => { cancelled = true; };
  }, [currentWeekStart, currentWeekEnd]);

   const rankingRows = useMemo(() => { 
    const weeklyCounts = new Map<string, number>();
    responses.forEach(response => {
      const key = String(response.player_id);
      weeklyCounts.set(key, (weeklyCounts.get(key) || 0) + 1);
    });

    return jugadores
      .filter(isValidWellnessPlayer)
      .map(jugador => ({
        id: String(jugador.id),
        nombre: jugador.nombre,
        respuestas: weeklyCounts.get(String(jugador.id)) || 0,
      }))
      .sort((a, b) => {
        if (b.respuestas !== a.respuestas) return b.respuestas - a.respuestas;
        return a.nombre.localeCompare(b.nombre, 'es-ES');
      });
  }, [jugadores, responses]);

  return (
    <div className="card wellness-weekly-ranking">
      <div className="section-header" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
        <div>
          <small>{weekLabel}</small>
          <h2>Clasificación semanal</h2>
        </div>
        <div className="wellness-section-actions">
          <span className="wellness-responses-count">Respuestas wellness</span>
          <WellnessExportButton selector=".wellness-weekly-ranking" fileName="wellness-clasificacion-semanal" />
        </div>
      </div>
      {loading ? (
        <p style={{ color: 'var(--text-muted)', fontSize: 13, padding: '16px 0' }}>Cargando clasificación...</p>
      ) : rankingRows.length === 0 ? (
        <p style={{ color: 'var(--text-muted)', fontSize: 13, padding: '16px 0' }}>No hay jugadores en plantilla.</p>
      ) : (
        <div style={{ overflowX: 'auto' }}>
          <table className="wellness-table">
            <thead>
              <tr>
                <th>#</th>
                <th>JUGADOR</th>
                <th>RESPUESTAS</th>
              </tr>
            </thead>
            <tbody>
              {rankingRows.map((row, index) => (
                <tr key={row.id} className={row.id === playerId ? 'wellness-ranking-current' : undefined}>
                  <td>{index + 1}</td>
                  <td>
                    <div className="player-cell">
                      <div className="wellness-avatar">{String(row.nombre).charAt(0)}</div>
                      {row.nombre}{row.id === playerId ? ' (TÚ)' : ''}
                    </div>
                  </td>
                  <td>{row.respuestas}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

// ══════════════════════════════════════════════════════════════════════════
// VISTA JUGADOR
// ══════════════════════════════════════════════════════════════════════════
function WellnessJugador({ playerId }: { playerId: string }) {
  const today = todayISO();
  const supabaseProjectRef = getSupabaseProjectRef();
  const [calEvents, setCalEvents] = useState<CalendarEvent[]>([]);
  const [now, setNow] = useState(() => new Date());
  const [testType, setTestType] = useState<WellnessTestType>('pre_entrenamiento');
  const [rpe, setRpe] = useState(3);
  const [animo, setAnimo] = useState(3);
  const [fisico, setFisico] = useState(3);
  const [comentario, setComentario] = useState('');
  const [saving, setSaving] = useState(false);
  const [alreadySent, setAlreadySent] = useState(false);
  const [statusMsg, setStatusMsg] = useState('');
  const [statusType, setStatusType] = useState<'error' | 'success'>('error');
  const [loadingExisting, setLoadingExisting] = useState(false);
  const [matchPayload, setMatchPayload] = useState<WellnessStoredPayload>({});
  const [matchPreFisico, setMatchPreFisico] = useState(3);
  const [matchPreComentario, setMatchPreComentario] = useState('');
  const [matchPreSaving, setMatchPreSaving] = useState(false);
  const [matchPreAlreadySent, setMatchPreAlreadySent] = useState(false);
  const [matchPreStatusMsg, setMatchPreStatusMsg] = useState('');
  const [matchPreStatusType, setMatchPreStatusType] = useState<'error' | 'success'>('error');
  const [matchPreLoadingExisting, setMatchPreLoadingExisting] = useState(false);
  const [matchPostFisico, setMatchPostFisico] = useState(3);
  const [matchPostComentario, setMatchPostComentario] = useState('');
  const [matchPostSaving, setMatchPostSaving] = useState(false);
  const [matchPostAlreadySent, setMatchPostAlreadySent] = useState(false);
  const [matchPostStatusMsg, setMatchPostStatusMsg] = useState('');
  const [matchPostStatusType, setMatchPostStatusType] = useState<'error' | 'success'>('error');
  const [matchPostLoadingExisting, setMatchPostLoadingExisting] = useState(false);

  useEffect(() => {
    let cancelled = false;

    const loadCalendarEvents = async () => {
      const { data, error } = await supabase
        .from('calendar_events')
        .select('id, date, type, time');

      if (!cancelled && !error && data) {
        setCalEvents(data as CalendarEvent[]);
        localStorage.setItem('calendarEvents', JSON.stringify(data));
        return;
      }

      // El calendario local permite seguir mostrando el formulario si falla la red.
      if (!cancelled) {
        try {
          const raw = localStorage.getItem('calendarEvents');
          if (raw) setCalEvents(JSON.parse(raw));
        } catch { /* ignore */ }
      }
    };

    void loadCalendarEvents();
    const interval = window.setInterval(() => setNow(new Date()), 30_000);
    return () => {
      cancelled = true;
      window.clearInterval(interval);
    };
  }, []);

  useEffect(() => {
    try {
      const raw = localStorage.getItem('calendarEvents');
      if (raw && calEvents.length === 0) setCalEvents(JSON.parse(raw));
    } catch { /* ignore */ }
  }, [calEvents.length]);

  const hasTrainingToday = useMemo(() => {
    const display = isoToDisplay(today);
    return calEvents.some(e => e.date === display && e.type === 'entrenamiento');
  }, [calEvents, today]);

  const hasMatchToday = useMemo(() => {
    const display = isoToDisplay(today);
    return calEvents.some(e => e.date === display && e.type === 'partido');
  }, [calEvents, today]);

  const hasActivityToday = hasTrainingToday || hasMatchToday;

  const todayEvents = useMemo(() => {
    const display = isoToDisplay(today);
    return calEvents
      .filter(event => event.date === display && (event.type === 'entrenamiento' || event.type === 'partido'))
      .sort((a, b) => (calendarEventDate(a)?.getTime() || 0) - (calendarEventDate(b)?.getTime() || 0));
  }, [calEvents, today]);

  const nextActivityStart = useMemo(() => {
    return calEvents
      .filter(event => (event.type === 'entrenamiento' || event.type === 'partido') && event.date !== isoToDisplay(today))
      .map(event => ({ event, date: calendarEventDayStart(event) }))
      .filter(item => item.date && item.date.getTime() > new Date(today + 'T23:59:59').getTime())
      .sort((a, b) => (a.date?.getTime() || 0) - (b.date?.getTime() || 0))[0]?.date || null;
  }, [calEvents, today]);

  const todayTrainingEvent = todayEvents.find(event => event.type === 'entrenamiento');
  const todayMatchEvent = todayEvents.find(event => event.type === 'partido');
  const currentTrainingStart = todayTrainingEvent ? calendarEventDate(todayTrainingEvent) : null;
  const currentMatchStart = todayMatchEvent ? calendarEventDate(todayMatchEvent) : null;
  const matchTimeKnown = todayMatchEvent ? matchTimeIsKnown(todayMatchEvent) : false;
  const matchDayEnd = new Date(`${today}T23:59:59.999`);
  const preOpen = Boolean(currentTrainingStart && now < currentTrainingStart);
  const postOpen = !nextActivityStart || now < nextActivityStart;
  const selectedTestOpen = testType === 'pre_entrenamiento' ? preOpen : postOpen;
  const matchPreOpen = Boolean(matchTimeKnown && currentMatchStart && now < currentMatchStart);
  const matchPostOpen = Boolean(matchTimeKnown && currentMatchStart && now >= currentMatchStart && now <= matchDayEnd);

  useEffect(() => {
    void syncAllLocalWellnessToSupabase();
  }, []);

  useEffect(() => {
    let cancelled = false;

    if (!hasTrainingToday || !playerId) {
      setAlreadySent(false);
      setRpe(3);
      setAnimo(3);
      setFisico(3);
      setComentario('');
      return;
    }

    const loadExisting = async () => {
      setLoadingExisting(true);
      setStatusMsg('');
      try {
        const { data, error } = await supabase
          .from('wellness_responses')
          .select('*')
          .eq('player_id', playerId)
          .eq('event_date', today)
          .eq('event_type', testType)
          .order('created_at', { ascending: false })
          .limit(1);

        if (cancelled) return;

        if (!error && data && data.length > 0) {
          const existing = data[0] as WellnessResponse;
          const payload = parseWellnessStoredPayload(existing);
          const entry = testType === 'pre_entrenamiento' ? payload.pre : payload.post;
          if (entry) {
            setRpe(testType === 'post_entrenamiento' ? (entry.rpe ?? 3) : 3);
            setAnimo(testType === 'pre_entrenamiento' ? (entry.animo ?? 3) : 3);
            setFisico(testType === 'pre_entrenamiento' ? (entry.fisico ?? 3) : 3);
            setComentario(entry.comentario?.trim() || '');
            setAlreadySent(true);
            return;
          }
        }

        const local = readLocalWellnessRecord(playerId, today, testType);
        if (local) {
          setRpe(testType === 'post_entrenamiento' ? (local.rpe ?? 3) : 3);
          setAnimo(testType === 'pre_entrenamiento' ? (local.animo ?? 3) : 3);
          setFisico(testType === 'pre_entrenamiento' ? (local.fisico ?? 3) : 3);
          setComentario(local.molestias?.trim() || '');
          setAlreadySent(true);
          return;
        }

        setAlreadySent(false);
        setRpe(3);
        setAnimo(3);
        setFisico(3);
        setComentario('');
      } catch (err) {
        if (cancelled) return;
        console.error('Error cargando wellness:', err);
        const local = readLocalWellnessRecord(playerId, today, testType);
        if (local) {
          setRpe(testType === 'post_entrenamiento' ? (local.rpe ?? 3) : 3);
          setAnimo(testType === 'pre_entrenamiento' ? (local.animo ?? 3) : 3);
          setFisico(testType === 'pre_entrenamiento' ? (local.fisico ?? 3) : 3);
          setComentario(local.molestias?.trim() || '');
          setAlreadySent(true);
        } else {
          setAlreadySent(false);
          setRpe(3);
          setAnimo(3);
          setFisico(3);
          setComentario('');
        }
      } finally {
        if (!cancelled) setLoadingExisting(false);
      }
    };

    void loadExisting();
    return () => { cancelled = true; };
  }, [hasTrainingToday, playerId, testType, today]);

  useEffect(() => {
    if (!hasMatchToday || !playerId) {
      setMatchPayload({});
      setMatchPreAlreadySent(false);
      setMatchPreFisico(3);
      setMatchPreComentario('');
      setMatchPostAlreadySent(false);
      setMatchPostFisico(3);
      setMatchPostComentario('');
      return;
    }

    const loadExisting = async () => {
      setMatchPreLoadingExisting(true);
      setMatchPostLoadingExisting(true);
      setMatchPreStatusMsg('');
      setMatchPostStatusMsg('');
      try {
        const { data, error } = await supabase
          .from('wellness_responses')
          .select('*')
          .eq('player_id', playerId)
          .eq('event_date', today)
          .eq('event_type', 'partido')
          .order('created_at', { ascending: false })
          .limit(1);

        if (!error && data && data.length > 0) {
          const existing = data[0] as WellnessResponse;
          const payload = parseWellnessStoredPayload(existing);
          const normalizedPayload = normalizeMatchPayload(payload);
          setMatchPayload(normalizedPayload);
          const preEntry = normalizedPayload.partidoPre;
          const postEntry = normalizedPayload.partidoPost;
          setMatchPreFisico(preEntry?.fisico ?? 3);
          setMatchPreComentario(preEntry?.comentario?.trim() || '');
          setMatchPreAlreadySent(Boolean(preEntry));
          setMatchPostFisico(postEntry?.fisico ?? 3);
          setMatchPostComentario(postEntry?.comentario?.trim() || '');
          setMatchPostAlreadySent(Boolean(postEntry));
          return;
        }

        const local = readLocalWellnessRecord(playerId, today, 'partido');
        if (local) {
          const payload = parseWellnessPayloadText(local.molestias?.trim());
          const normalizedPayload = normalizeMatchPayload(payload);
          setMatchPayload(normalizedPayload);
          const preEntry = normalizedPayload.partidoPre;
          const postEntry = normalizedPayload.partidoPost;
          setMatchPreFisico(preEntry?.fisico ?? 3);
          setMatchPreComentario(preEntry?.comentario?.trim() || '');
          setMatchPreAlreadySent(Boolean(preEntry));
          setMatchPostFisico(postEntry?.fisico ?? 3);
          setMatchPostComentario(postEntry?.comentario?.trim() || '');
          setMatchPostAlreadySent(Boolean(postEntry));
          return;
        }

        setMatchPayload({});
        setMatchPreAlreadySent(false);
        setMatchPreFisico(3);
        setMatchPreComentario('');
        setMatchPostAlreadySent(false);
        setMatchPostFisico(3);
        setMatchPostComentario('');
      } catch (err) {
        console.error('Error cargando wellness de partido:', err);
        const local = readLocalWellnessRecord(playerId, today, 'partido');
        if (local) {
          const payload = parseWellnessPayloadText(local.molestias?.trim());
          const normalizedPayload = normalizeMatchPayload(payload);
          setMatchPayload(normalizedPayload);
          const preEntry = normalizedPayload.partidoPre;
          const postEntry = normalizedPayload.partidoPost;
          setMatchPreFisico(preEntry?.fisico ?? 3);
          setMatchPreComentario(preEntry?.comentario?.trim() || '');
          setMatchPreAlreadySent(Boolean(preEntry));
          setMatchPostFisico(postEntry?.fisico ?? 3);
          setMatchPostComentario(postEntry?.comentario?.trim() || '');
          setMatchPostAlreadySent(Boolean(postEntry));
        } else {
          setMatchPayload({});
          setMatchPreAlreadySent(false);
          setMatchPreFisico(3);
          setMatchPreComentario('');
          setMatchPostAlreadySent(false);
          setMatchPostFisico(3);
          setMatchPostComentario('');
        }
      } finally {
        setMatchPreLoadingExisting(false);
        setMatchPostLoadingExisting(false);
      }
    };

    void loadExisting();
  }, [hasMatchToday, playerId, today]);

  const handleSubmit = async () => {
    if (!hasTrainingToday || !playerId || !selectedTestOpen) {
      setStatusType('error');
      setStatusMsg('Este formulario ya no admite respuestas en este momento.');
      return;
    }
    setSaving(true);
    setStatusMsg('');

    // Validate values before saving
    const validAnimo = testType === 'pre_entrenamiento' && animo != null ? Math.max(1, Math.min(5, Math.round(Number(animo)))) : null;
    const validFisico = testType === 'pre_entrenamiento' && fisico != null ? Math.max(1, Math.min(5, Math.round(Number(fisico)))) : null;
    const validRpe = testType === 'post_entrenamiento' && rpe != null ? Math.max(1, Math.min(5, Math.round(Number(rpe)))) : null;

    const localRecord: LocalWellnessRecord = {
      player_id: playerId,
      event_date: today,
      event_type: testType,
      rpe: validRpe,
      animo: validAnimo,
      fisico: validFisico,
      molestias: serializeWellnessPayload(buildWellnessStoredPayload(parseWellnessPayloadText(null), testType, {
        animo: validAnimo,
        fisico: validFisico,
        rpe: validRpe,
        comentario: comentario.trim() || null,
      })),
      updated_at: new Date().toISOString(),
    };

    writeLocalWellnessResponse(localRecord);
    const syncResult = await syncWellnessRecordToSupabase(localRecord);

    setAlreadySent(true);
    if (syncResult.ok) {
      setStatusType('success');
      setStatusMsg(`${testTypeLabel(testType)} guardado y sincronizado.`);
    } else {
      setStatusType('error');
      setStatusMsg(`Guardado local. Sin sincronizar: ${syncResult.errorMessage || 'revisa conexión o permisos de Supabase'}.`);
    }
    setSaving(false);
  };

  const handleDelete = async () => {
    if (!hasTrainingToday || !playerId || !selectedTestOpen) return;
    setSaving(true);
    setStatusMsg('');

    deleteLocalWellnessResponse(playerId, today, testType);
    const syncResult = await deleteWellnessRecordFromSupabase(playerId, today, testType);
    setAlreadySent(false);
    setRpe(3);
    setAnimo(3);
    setFisico(3);
    setComentario('');
    if (syncResult.ok) {
      setStatusType('success');
      setStatusMsg(`${testTypeLabel(testType)} eliminado y sincronizado.`);
    } else {
      setStatusType('error');
      setStatusMsg(`Eliminado local. Sin sincronizar: ${syncResult.errorMessage || 'revisa conexión o permisos de Supabase'}.`);
    }
    setSaving(false);
  };

  const persistMatchPayload = async (payload: WellnessStoredPayload) => {
    const localRecord: LocalWellnessRecord = {
      player_id: playerId,
      event_date: today,
      event_type: 'partido',
      rpe: null,
      animo: null,
      fisico: null,
      molestias: serializeWellnessPayload(payload),
      updated_at: new Date().toISOString(),
    };
    writeLocalWellnessResponse(localRecord);
    return syncWellnessRecordToSupabase(localRecord);
  };

  const handleMatchPreSubmit = async () => {
    if (!hasMatchToday || !playerId || !matchPreOpen) return;
    setMatchPreSaving(true);
    setMatchPreStatusMsg('');
    const nextPayload = {
      ...normalizeMatchPayload(matchPayload),
      partidoPre: { fisico: matchPreFisico, comentario: matchPreComentario.trim() || null, saved_at: new Date().toISOString() },
    };
    const syncResult = await persistMatchPayload(nextPayload);
    setMatchPayload(nextPayload);
    setMatchPreAlreadySent(true);
    setMatchPreStatusType(syncResult.ok ? 'success' : 'error');
    setMatchPreStatusMsg(syncResult.ok ? 'Formulario previo al partido guardado y sincronizado.' : `Guardado local. Sin sincronizar: ${syncResult.errorMessage || 'revisa conexión o permisos de Supabase'}.`);
    setMatchPreSaving(false);
  };

  const handleMatchPostSubmit = async () => {
    if (!hasMatchToday || !playerId || !matchPostOpen) return;
    setMatchPostSaving(true);
    setMatchPostStatusMsg('');
    const nextPayload = {
      ...normalizeMatchPayload(matchPayload),
      partidoPost: { fisico: matchPostFisico, comentario: matchPostComentario.trim() || null, saved_at: new Date().toISOString() },
    };
    const syncResult = await persistMatchPayload(nextPayload);
    setMatchPayload(nextPayload);
    setMatchPostAlreadySent(true);
    setMatchPostStatusType(syncResult.ok ? 'success' : 'error');
    setMatchPostStatusMsg(syncResult.ok ? 'Formulario posterior al partido guardado y sincronizado.' : `Guardado local. Sin sincronizar: ${syncResult.errorMessage || 'revisa conexión o permisos de Supabase'}.`);
    setMatchPostSaving(false);
  };

  const handleMatchDelete = async (kind: 'pre' | 'post') => {
    const isPre = kind === 'pre';
    const isOpen = isPre ? matchPreOpen : matchPostOpen;
    if (!hasMatchToday || !playerId || !isOpen) return;
    if (isPre) setMatchPreSaving(true); else setMatchPostSaving(true);
    const nextPayload = { ...normalizeMatchPayload(matchPayload) };
    if (isPre) {
      delete nextPayload.partidoPre;
      setMatchPreFisico(3);
      setMatchPreComentario('');
      setMatchPreAlreadySent(false);
    } else {
      delete nextPayload.partidoPost;
      setMatchPostFisico(3);
      setMatchPostComentario('');
      setMatchPostAlreadySent(false);
    }
    const hasOtherEntry = Boolean(nextPayload.partidoPre || nextPayload.partidoPost);
    const syncResult = hasOtherEntry
      ? await persistMatchPayload(nextPayload)
      : await deleteWellnessRecordFromSupabase(playerId, today, 'partido');
    if (!hasOtherEntry) deleteLocalWellnessResponse(playerId, today, 'partido');
    setMatchPayload(nextPayload);
    const message = syncResult.ok ? 'Respuesta eliminada y sincronizada.' : `Eliminada localmente. Sin sincronizar: ${syncResult.errorMessage || 'revisa conexión o permisos de Supabase'}.`;
    if (isPre) {
      setMatchPreStatusType(syncResult.ok ? 'success' : 'error');
      setMatchPreStatusMsg(message);
      setMatchPreSaving(false);
    } else {
      setMatchPostStatusType(syncResult.ok ? 'success' : 'error');
      setMatchPostStatusMsg(message);
      setMatchPostSaving(false);
    }
  };

  const dayName = new Date(today + 'T12:00:00').toLocaleDateString('es-ES', { weekday: 'long', day: 'numeric', month: 'long' });

  if (!hasActivityToday) {
    return (
      <>
        <div className="wellness-no-event card">
          <svg width="48" height="48" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5">
            <rect x="3" y="4" width="18" height="18" rx="2" /><line x1="16" y1="2" x2="16" y2="6" /><line x1="8" y1="2" x2="8" y2="6" /><line x1="3" y1="10" x2="21" y2="10" />
          </svg>
          <p>Hoy no hay entrenamiento ni partido programado.</p>
          <small>Los formularios de wellness aparecen cuando el calendario tiene un entrenamiento o un partido.</small>
        </div>
        <WellnessWeeklyRanking playerId={playerId} />
      </>
    );
  }

  return (
    <div className="wellness-two-col">
      {hasTrainingToday && (
        <div className="card wellness-form-card">
          <div className="wellness-test-switch" role="tablist" aria-label="Tipo de test">
          {WELLNESS_TEST_OPTIONS.map(option => (
            <button
              key={option.type}
              type="button"
              className={testType === option.type ? 'active' : ''}
              onClick={() => setTestType(option.type)}
              disabled={saving || loadingExisting}
            >
              {option.shortLabel}
            </button>
          ))}
        </div>
        <div className="wellness-form-title">
          <div>
            <h2>{testTypeLabel(testType)}</h2>
          </div>
          <div className="wellness-icon">
            <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
              <polyline points="22 12 18 12 15 21 9 3 6 12 2 12" />
            </svg>
          </div>
        </div>
        <p className="wellness-form-subtitle">{dayName.toUpperCase()}</p>
        <p className="wellness-response-hint">Proyecto Supabase: {supabaseProjectRef}</p>
        {loadingExisting ? (
          <p className="wellness-response-hint">Cargando tu respuesta de hoy...</p>
        ) : alreadySent ? (
          <p className="wellness-response-hint success">Ya has enviado tu {testTypeLabel(testType)} de hoy. Puedes editar o eliminar la respuesta.</p>
        ) : null}
        {!selectedTestOpen && (
          <p className="wellness-response-hint">El plazo de este formulario ha finalizado y ya no admite respuestas.</p>
        )}

        {testType === 'pre_entrenamiento' ? (
          <>
            <div className="wellness-slider-group">
              <div className="wellness-slider-label">
                <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="#00e676" strokeWidth="2"><polyline points="22 12 18 12 15 21 9 3 6 12 2 12" /></svg>
                ESTADO FÍSICO
                <span className="wellness-slider-value val-fisico">{fisico}</span>
              </div>
              <WellnessSlider value={fisico} onChange={setFisico} min={1} max={5} colorClass="fisico" labelMin="BAJO" labelMax="ÓPTIMO" disabled={!selectedTestOpen} />
            </div>

            <div className="wellness-slider-group">
              <div className="wellness-slider-label">
                <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="#4fc3f7" strokeWidth="2"><circle cx="12" cy="12" r="10" /><path d="M8 14s1.5 2 4 2 4-2 4-2" /><line x1="9" y1="9" x2="9.01" y2="9" /><line x1="15" y1="9" x2="15.01" y2="9" /></svg>
                ESTADO ANÍMICO
                <span className="wellness-slider-value val-animo">{animo}</span>
              </div>
              <WellnessSlider value={animo} onChange={setAnimo} min={1} max={5} colorClass="animo" labelMin="BAJO" labelMax="ÓPTIMO" disabled={!selectedTestOpen} />
            </div>
          </>
        ) : (
          <div className="wellness-slider-group">
            <div className="wellness-slider-label">
              <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="#f5c518" strokeWidth="2"><polygon points="13 2 3 14 12 14 11 22 21 10 12 10 13 2" /></svg>
              ESFUERZO PERCIBIDO
              <span className="wellness-slider-value val-rpe">{rpe}</span>
            </div>
            <WellnessSlider value={rpe} onChange={setRpe} min={1} max={5} colorClass="rpe" labelMin="MUY SUAVE" labelMax="MUY ALTO" disabled={!selectedTestOpen} />
          </div>
        )}

        <div className="wellness-slider-group">
          <div className="wellness-slider-label">
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><rect x="3" y="3" width="18" height="18" rx="2" /><line x1="8" y1="12" x2="16" y2="12" /></svg>
            {testType === 'pre_entrenamiento' ? 'ACLARACIONES' : 'OBSERVACIÓN O MOLESTIA'}
          </div>
          <textarea
            className="wellness-textarea"
            placeholder={testType === 'pre_entrenamiento' ? 'Escribe cualquier aclaración previa al entrenamiento...' : 'Escribe cualquier observación o molestia tras el entrenamiento...'}
            value={comentario}
            onChange={e => setComentario(e.target.value)}
            disabled={!selectedTestOpen}
          />
        </div>

        {statusMsg && (
          <p style={{ color: statusType === 'error' ? '#ff7b7b' : '#9af5c3', fontSize: 13, marginBottom: 8 }}>
            {statusMsg}
          </p>
        )}

        <div className="wellness-actions">
          <button className="wellness-submit" onClick={handleSubmit} disabled={saving || loadingExisting || !selectedTestOpen}>
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><polyline points="9 11 12 14 22 4" /><path d="M21 12v7a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11" /></svg>
            {saving ? 'GUARDANDO...' : alreadySent ? 'GUARDAR CAMBIOS' : `ENVIAR ${WELLNESS_TEST_OPTIONS.find(option => option.type === testType)?.shortLabel}`}
          </button>
          {alreadySent && (
              <button className="wellness-delete" onClick={handleDelete} disabled={saving || loadingExisting || !selectedTestOpen}>
              ELIMINAR {WELLNESS_TEST_OPTIONS.find(option => option.type === testType)?.shortLabel}
            </button>
          )}
        </div>
      </div>
      )}

      {/*
      {hasMatchToday && (
        <div className="card wellness-form-card" style={{ marginTop: 16 }}>
          <div className="wellness-form-title">
            <div>
              <h2>PARTIDO</h2>
            </div>
            <div className="wellness-icon">
              <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                <circle cx="12" cy="12" r="10" /><path d="M8 9h8" /><path d="M8 15h8" />
              </svg>
            </div>
          </div>
          <p className="wellness-form-subtitle">{dayName.toUpperCase()}</p>
          {matchLoadingExisting ? (
            <p className="wellness-response-hint">Cargando tu respuesta de hoy...</p>
          ) : matchAlreadySent ? (
            <p className="wellness-response-hint success">Ya has enviado tu formulario de partido de hoy. Puedes editarlo o eliminarlo.</p>
          ) : null}

          <div className="wellness-slider-group">
            <div className="wellness-slider-label">
              <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="#00e676" strokeWidth="2"><polyline points="22 12 18 12 15 21 9 3 6 12 2 12" /></svg>
              ESTADO FÍSICO AL INICIAR EL PARTIDO
              <span className="wellness-slider-value val-fisico">{matchInicio}</span>
            </div>
            <WellnessSlider value={matchInicio} onChange={setMatchInicio} min={1} max={5} colorClass="fisico" labelMin="BAJO" labelMax="ÓPTIMO" />
          </div>

          <div className="wellness-slider-group">
            <div className="wellness-slider-label">
              <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="#4fc3f7" strokeWidth="2"><circle cx="12" cy="12" r="10" /><path d="M8 14s1.5 2 4 2 4-2 4-2" /><line x1="9" y1="9" x2="9.01" y2="9" /><line x1="15" y1="9" x2="15.01" y2="9" /></svg>
              ESTADO FÍSICO AL FINALIZAR EL PARTIDO
              <span className="wellness-slider-value val-animo">{matchFin}</span>
            </div>
            <WellnessSlider value={matchFin} onChange={setMatchFin} min={1} max={5} colorClass="animo" labelMin="BAJO" labelMax="ÓPTIMO" />
          </div>

          <div className="wellness-slider-group">
            <div className="wellness-slider-label">
              <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><rect x="3" y="3" width="18" height="18" rx="2" /><line x1="8" y1="12" x2="16" y2="12" /></svg>
              OBSERVACIONES / ACLARACIONES
            </div>
            <textarea
              className="wellness-textarea"
              placeholder="Escribe cualquier aclaración o comentario del partido..."
              value={matchComentario}
              onChange={e => setMatchComentario(e.target.value)}
            />
          </div>

          {matchStatusMsg && (
            <p style={{ color: matchStatusType === 'error' ? '#ff7b7b' : '#9af5c3', fontSize: 13, marginBottom: 8 }}>
              {matchStatusMsg}
            </p>
          )}

          <div className="wellness-actions">
            <button className="wellness-submit" onClick={handleMatchSubmit} disabled={matchSaving || matchLoadingExisting}>
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><polyline points="9 11 12 14 22 4" /><path d="M21 12v7a2 2 0 0 1-2 2H5a2 2 0 0 1 2-2V5a2 2 0 0 1 2-2h11" /></svg>
              {matchSaving ? 'GUARDANDO...' : matchAlreadySent ? 'GUARDAR CAMBIOS' : 'ENVIAR PARTIDO'}
            </button>
            {matchAlreadySent && (
              <button className="wellness-delete" onClick={handleMatchDelete} disabled={matchSaving || matchLoadingExisting}>
                ELIMINAR PARTIDO
              </button>
            )}
          </div>
        </div>
      )}
      */}

      {hasMatchToday && (
        <div className="wellness-match-forms">
          <div className="card wellness-form-card">
            <h2>PREVIO AL PARTIDO</h2>
            <p className="wellness-form-subtitle">{dayName.toUpperCase()}</p>
            {!matchPreOpen && <p className="wellness-response-hint">Este formulario se cierra a la hora de inicio del partido.</p>}
            <div className="wellness-slider-group"><div className="wellness-slider-label">ESTADO FÍSICO PREVIO AL PARTIDO <span className={`wellness-slider-value val-fisico${matchPreFisico <= 3 ? ' wellness-low-value' : ''}`}>{matchPreFisico}</span></div><WellnessSlider value={matchPreFisico} onChange={setMatchPreFisico} min={1} max={5} colorClass="fisico" labelMin="BAJO" labelMax="ÓPTIMO" disabled={!matchPreOpen || matchPreLoadingExisting} /></div>
            <div className="wellness-slider-group"><div className="wellness-slider-label">OBSERVACIONES / ACLARACIONES</div><textarea className="wellness-textarea" value={matchPreComentario} onChange={e => setMatchPreComentario(e.target.value)} disabled={!matchPreOpen || matchPreLoadingExisting} /></div>
            {matchPreStatusMsg && <p className="wellness-response-hint">{matchPreStatusMsg}</p>}
            <button className="wellness-submit" onClick={() => void handleMatchPreSubmit()} disabled={matchPreSaving || matchPreLoadingExisting || !matchPreOpen}>{matchPreAlreadySent ? 'GUARDAR CAMBIOS' : 'ENVIAR PREVIO'}</button>
          </div>
          <div className="card wellness-form-card">
            <h2>POSTERIOR AL PARTIDO</h2>
            <p className="wellness-form-subtitle">{dayName.toUpperCase()}</p>
            {!matchPostOpen && <p className="wellness-response-hint">Se abrirá a la hora de inicio y se cerrará a las 23:59.</p>}
            <div className="wellness-slider-group"><div className="wellness-slider-label">ESTADO FÍSICO POSTERIOR AL PARTIDO <span className={`wellness-slider-value val-fisico${matchPostFisico <= 3 ? ' wellness-low-value' : ''}`}>{matchPostFisico}</span></div><WellnessSlider value={matchPostFisico} onChange={setMatchPostFisico} min={1} max={5} colorClass="fisico" labelMin="BAJO" labelMax="ÓPTIMO" disabled={!matchPostOpen || matchPostLoadingExisting} /></div>
            <div className="wellness-slider-group"><div className="wellness-slider-label">OBSERVACIONES / ACLARACIONES</div><textarea className="wellness-textarea" value={matchPostComentario} onChange={e => setMatchPostComentario(e.target.value)} disabled={!matchPostOpen || matchPostLoadingExisting} /></div>
            {matchPostStatusMsg && <p className="wellness-response-hint">{matchPostStatusMsg}</p>}
            <button className="wellness-submit" onClick={() => void handleMatchPostSubmit()} disabled={matchPostSaving || matchPostLoadingExisting || !matchPostOpen}>{matchPostAlreadySent ? 'GUARDAR CAMBIOS' : 'ENVIAR POSTERIOR'}</button>
          </div>
        </div>
      )}

      <div className="wellness-info-card">
        <div className="wellness-info-section">
          <h4>IMPORTANCIA DEL WELLNESS</h4>
          <ul>
            <li>Ajustar la carga individual de entrenamiento.</li>
            <li>Prevenir lesiones por sobreentrenamiento.</li>
            <li>Monitorizar el estado anímico del grupo.</li>
            <li>Comunicar molestias de forma rápida.</li>
          </ul>
        </div>
        <div className="wellness-info-section wellness-aviso">
          <h4>⚠ AVISO DIRECTO</h4>
          <p>Si tienes una molestia aguda o dolor que te pueda impedir entrenar en condiciones óptimas, además de rellenar este formulario, avisa directamente al fisioterapeuta o preparador físico lo antes posible para facilitar la planificación del entrenamiento. Gracias.</p>
        </div>
      </div>
      <WellnessWeeklyRanking playerId={playerId} />
    </div>
  );
}

// ══════════════════════════════════════════════════════════════════════════
// VISTA CUERPO TÉCNICO
// ══════════════════════════════════════════════════════════════════════════
function WellnessDashboard() {
  const { user } = useAuth();
  const jugadores = usePlantilla();
  const [refDate, setRefDate] = useState(todayISO());
  const [selectedWeekStart, setSelectedWeekStart] = useState(() => weekStart(todayISO()));
  const [testType, setTestType] = useState<WellnessTestType>('pre_entrenamiento');
  const [responses, setResponses] = useState<WellnessResponse[]>([]);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [dashboardMsg, setDashboardMsg] = useState<{ type: 'error' | 'success'; text: string } | null>(null);
  const canSeeWeeklyRanking = user?.role === 'entrenador' || user?.role === 'preparador_fisico';
  const canSeePlayerAverages = user?.role === 'entrenador' || user?.role === 'preparador_fisico';

  const dayFrom = refDate;
  const dayTo = refDate;
  const weekFrom = weekStart(refDate);
  const weekTo = addDays(weekFrom, 6);
  const monthFrom = monthStart(refDate);
  const monthTo = addDays(addMonths(monthFrom, 1), -1);
  const monthWeeks = useMemo(() => monthWeekStarts(monthFrom, monthTo), [monthFrom, monthTo]);
  const selectedWeekTo = addDays(selectedWeekStart, 6);
  // Las semanas que cruzan de mes necesitan respuestas de fuera del mes natural.
  const lastWeekEnd = addDays(monthWeeks[monthWeeks.length - 1], 6);
  const loadFrom = monthWeeks[0] < monthFrom ? monthWeeks[0] : monthFrom;
  const loadTo = lastWeekEnd > monthTo ? lastWeekEnd : monthTo;

  const weekLabel = `${isoToDisplay(weekFrom)} - ${isoToDisplay(weekTo)}`;
  const selectedWeekLabel = `${isoToDisplay(selectedWeekStart)} - ${isoToDisplay(selectedWeekTo)}`;
  const monthLabel = new Date(refDate + 'T12:00:00').toLocaleDateString('es-ES', { month: 'long', year: 'numeric' });

  useEffect(() => {
    setSelectedWeekStart(weekStart(refDate));
  }, [refDate]);

  useEffect(() => {
    void syncAllLocalWellnessToSupabase();
  }, []);

  useEffect(() => {
    const loadResponses = async () => {
      const { data, error } = await supabase
        .from('wellness_responses')
        .select('*')
        .gte('event_date', loadFrom)
        .lte('event_date', loadTo)
        .limit(5000);

      const remoteResponses = (data as WellnessResponse[]) || [];
      const localResponses = readLocalWellnessResponses()
        .filter(item => item.event_date >= loadFrom && item.event_date <= loadTo)
        .map(item => buildLocalWellnessResponse(item));

      const merged = new Map<string, WellnessResponse>();
      [...localResponses, ...remoteResponses].forEach(response => {
        const key = `${response.player_id}-${response.event_date}-${response.event_type}`;
        merged.set(key, response);
      });

      if (error) {
        setResponses([...merged.values()]);
        setDashboardMsg({ type: 'error', text: 'Se cargaron las respuestas guardadas localmente.' });
        return;
      }

      setResponses([...merged.values()]);
    };

    void loadResponses();
  }, [loadFrom, loadTo]);

  const navigate = (dir: 1 | -1) => setRefDate(d => addDays(d, dir));

  const responsesByType = useMemo(
    () => responses.filter(response => hasStoredEntryForType(response, testType)),
    [responses, testType],
  );

  const dayResponses = useMemo(
    () => responsesByType.filter(r => r.event_date >= dayFrom && r.event_date <= dayTo),
    [responsesByType, dayFrom, dayTo],
  );

  const weekResponses = useMemo(
    () => responsesByType.filter(r => r.event_date >= weekFrom && r.event_date <= weekTo),
    [responsesByType, weekFrom, weekTo],
  );

  const weeklyRankingRows = useMemo(() => {
    const weeklyCounts = new Map<string, number>();
    responses
      .filter(response => response.event_date >= selectedWeekStart && response.event_date <= selectedWeekTo)
      .forEach(response => {
        const key = String(response.player_id);
        const payload = parseWellnessStoredPayload(response);
        const forms = response.event_type === 'partido'
          ? Number(Boolean(payload.partidoPre || payload.partido)) + Number(Boolean(payload.partidoPost || payload.partido))
          : 1;
        weeklyCounts.set(key, (weeklyCounts.get(key) || 0) + forms);
      });

    return jugadores
      .filter(isValidWellnessPlayer)
      .map(jugador => ({
        id: String(jugador.id),
        nombre: jugador.nombre,
        respuestas: weeklyCounts.get(String(jugador.id)) || 0,
      }))
      .sort((a, b) => {
        if (b.respuestas !== a.respuestas) return b.respuestas - a.respuestas;
        return a.nombre.localeCompare(b.nombre, 'es-ES');
      });
  }, [responses, selectedWeekStart, selectedWeekTo, jugadores]);

  const monthResponses = useMemo(
    () => responsesByType.filter(r => r.event_date >= monthFrom && r.event_date <= monthTo),
    [responsesByType, monthFrom, monthTo],
  );
  const playersById = useMemo(() => new Map(jugadores.map(j => [String(j.id), j.nombre])), [jugadores]);

  const buildPlayerAverageRows = (periodResponses: WellnessResponse[]) => {
    const grouped = new Map<string, { nombre: string; fisicoSum: number; fisicoCount: number; animoSum: number; animoCount: number; rpeSum: number; rpeCount: number }>();

    periodResponses.forEach(response => {
      const payload = parseWellnessStoredPayload(response);
      const existing = grouped.get(String(response.player_id)) || {
        nombre: playersById.get(String(response.player_id)) || String(response.player_id),
        fisicoSum: 0,
        fisicoCount: 0,
        animoSum: 0,
        animoCount: 0,
        rpeSum: 0,
        rpeCount: 0,
      };

      if (payload.pre?.fisico != null) {
        existing.fisicoSum += payload.pre.fisico;
        existing.fisicoCount += 1;
      }

      if (payload.pre?.animo != null) {
        existing.animoSum += payload.pre.animo;
        existing.animoCount += 1;
      }

      if (payload.post?.rpe != null) {
        existing.rpeSum += payload.post.rpe;
        existing.rpeCount += 1;
      }

      grouped.set(String(response.player_id), existing);
    });

    return jugadores
      .filter(isValidWellnessPlayer)
      .map(jugador => {
        const stats = grouped.get(String(jugador.id));
        return {
          id: String(jugador.id),
          nombre: jugador.nombre,
          preFisico: stats?.fisicoCount ? +(stats.fisicoSum / stats.fisicoCount).toFixed(1) : null,
          preAnimo: stats?.animoCount ? +(stats.animoSum / stats.animoCount).toFixed(1) : null,
          postRpe: stats?.rpeCount ? +(stats.rpeSum / stats.rpeCount).toFixed(1) : null,
        };
      })
      .sort((a, b) => a.nombre.localeCompare(b.nombre, 'es-ES'));
  };

  const weeklyAverageRows = useMemo(() => {
    const periodResponses = responses.filter(response => response.event_date >= weekFrom && response.event_date <= weekTo);
    return buildPlayerAverageRows(periodResponses);
  }, [buildPlayerAverageRows, responses, weekFrom, weekTo]);

  const playerAverageRows = useMemo(() => {
    const periodResponses = responses.filter(response => response.event_date >= monthFrom && response.event_date <= monthTo);
    return buildPlayerAverageRows(periodResponses);
  }, [buildPlayerAverageRows, monthFrom, monthTo, responses]);

  const avgNullable = (arr: Array<number | null>) => {
    const valid = arr.filter((value): value is number => typeof value === 'number');
    return valid.length ? +(valid.reduce((sum, value) => sum + value, 0) / valid.length).toFixed(1) : 0;
  };

  const avgFisicoMes = avgNullable(monthResponses.map(response => testType === 'pre_entrenamiento' ? response.fisico : null));
  const avgAnimoMes = avgNullable(monthResponses.map(response => testType === 'pre_entrenamiento' ? response.animo : null));
  const avgRpeMes = avgNullable(monthResponses.map(response => testType === 'post_entrenamiento' ? response.rpe : null));

  const handleDeleteResponse = async (responseId: string) => {
    const shouldDelete = window.confirm('¿Quieres eliminar esta respuesta de wellness? Esta acción no se puede deshacer.');
    if (!shouldDelete) return;

    const response = responses.find(item => item.id === responseId);
    if (!response) return;

    setDeletingId(responseId);
    setDashboardMsg(null);

    deleteLocalWellnessResponse(response.player_id, response.event_date, response.event_type);
    const syncResult = await deleteWellnessRecordFromSupabase(response.player_id, response.event_date, response.event_type);

    setResponses(prev => prev.filter(item => item.id !== responseId));
    setDeletingId(null);
    if (syncResult.ok) {
      setDashboardMsg({ type: 'success', text: 'Respuesta eliminada y sincronizada.' });
    } else {
      setDashboardMsg({ type: 'error', text: `Respuesta eliminada localmente, pero no sincronizada: ${syncResult.errorMessage || 'revisa conexión o permisos de Supabase'}.` });
    }
  };

  const dayResponseRows = useMemo(() => {
    return [...dayResponses]
      .sort((a, b) => b.created_at.localeCompare(a.created_at))
      .map(response => {
        const payload = parseWellnessStoredPayload(response);
        const displayState = getWellnessDisplayState(payload, testType);
        return {
          ...response,
          jugador: playersById.get(String(response.player_id)) || String(response.player_id),
          displayState,
        };
      });
  }, [dayResponses, playersById, testType]);

  return (
    <div className="wellness-page">
      {/* Controles */}
      <div className="wellness-header">
        <div>
          <div className="badge">WELLNESS</div>
          <h1>Cuestionario Wellness</h1>
          <small style={{ color: 'var(--text-muted)' }}>SEGUIMIENTO PRE Y POST DE CADA ENTRENAMIENTO</small>
        </div>
        <div style={{ display: 'flex', alignItems: 'center', gap: 12, flexWrap: 'wrap' }}>
          <div className="wellness-test-switch" role="tablist" aria-label="Filtro de test">
            {WELLNESS_DASHBOARD_TEST_OPTIONS.map(option => (
              <button
                key={option.type}
                type="button"
                className={testType === option.type ? 'active' : ''}
                onClick={() => setTestType(option.type)}
              >
                {option.shortLabel}
              </button>
            ))}
          </div>
          <div className="wellness-date-nav">
            <button onClick={() => navigate(-1)}>‹</button>
            <span>{isoToDisplay(refDate)}</span>
            <button onClick={() => navigate(1)}>›</button>
          </div>
        </div>
      </div>

      {dashboardMsg && (
        <p className={`wellness-dashboard-message ${dashboardMsg.type === 'error' ? 'error' : 'success'}`}>
          {dashboardMsg.text}
        </p>
      )}

      {/* KPIs */}
      <div className="wellness-kpi-row">
        <div className="wellness-kpi">
          <div className="wellness-kpi-label">
            <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="#f5c518" strokeWidth="2"><polygon points="13 2 3 14 12 14 11 22 21 10 12 10 13 2" /></svg>
            RESPUESTAS DEL DÍA
          </div>
          <div className="wellness-kpi-value" style={{ color: '#f5c518' }}>{dayResponses.length}</div>
        </div>
        <div className="wellness-kpi">
          <div className="wellness-kpi-label">
            <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="#4fc3f7" strokeWidth="2"><circle cx="12" cy="12" r="10" /></svg>
            RESPUESTAS DE LA SEMANA
          </div>
          <div className="wellness-kpi-value" style={{ color: '#4fc3f7' }}>{weekResponses.length}</div>
        </div>
        <div className="wellness-kpi">
          <div className="wellness-kpi-label">
            <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="#00e676" strokeWidth="2"><polyline points="22 12 18 12 15 21 9 3 6 12 2 12" /></svg>
            RESPUESTAS DEL MES
          </div>
          <div className="wellness-kpi-value" style={{ color: '#00e676' }}>{monthResponses.length}</div>
        </div>
        <div className="wellness-kpi">
          <div className="wellness-kpi-label">
            <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="#8b8fa8" strokeWidth="2"><path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2" /><circle cx="9" cy="7" r="4" /></svg>
            {testType === 'pre_entrenamiento' ? 'PROMEDIO FÍSICO / ÁNIMO' : 'PROMEDIO ESFUERZO'}
          </div>
          <div className="wellness-kpi-value">
            {testType === 'pre_entrenamiento' ? `${avgFisicoMes || 0} / ${avgAnimoMes || 0}` : `${avgRpeMes || 0}`}
          </div>
        </div>
      </div>

      <div className="card wellness-export-section" id="wellness-detalle-dia">
        <div className="section-header" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
          <div>
            <small>Detalle editable por fecha</small>
            <h2>{testTypeLabel(testType)} del día seleccionado</h2>
          </div>
          <div className="wellness-section-actions">
            <span className="wellness-responses-count">{dayResponseRows.length} respuestas</span>
            <WellnessExportButton selector="#wellness-detalle-dia" fileName="wellness-detalle-dia" />
          </div>
        </div>
        {dayResponseRows.length === 0 ? (
          <p style={{ color: 'var(--text-muted)', fontSize: 13, padding: '16px 0' }}>No hay respuestas registradas para este día.</p>
        ) : (
          <div style={{ overflowX: 'auto' }}>
            <table className="wellness-table">
              <thead>
                <tr>
                  <th>JUGADOR</th>
                  <th>FECHA</th>
                  {testType === 'pre_entrenamiento' ? (
                    <>
                      <th>ESTADO FÍSICO</th>
                      <th>ESTADO ANÍMICO</th>
                      <th>ACLARACIÓN</th>
                    </>
                  ) : testType === 'partido' ? (
                    <>
                      <th>ESTADO INICIAL</th>
                      <th>ESTADO FINAL</th>
                      <th>OBSERVACIÓN PREVIA</th>
                      <th>OBSERVACIÓN POSTERIOR</th>
                    </>
                  ) : (
                    <>
                      <th>ESFUERZO PERCIBIDO</th>
                      <th>OBSERVACIÓN / MOLESTIA</th>
                    </>
                  )}
                  <th>ACCIÓN</th>
                </tr>
              </thead>
              <tbody>
                {dayResponseRows.map(response => (
                  <tr key={response.id}>
                    <td>
                      <div className="player-cell">
                        <div className="wellness-avatar">{String(response.jugador).charAt(0)}</div>
                        {String(response.jugador)}
                      </div>
                    </td>
                    <td>{isoToDisplay(response.event_date)}</td>
                    {testType === 'pre_entrenamiento' ? (
                      <>
                        <td><span className={`wellness-dot dot-fisico${response.displayState.fisico != null && response.displayState.fisico <= 3 ? ' wellness-low' : ''}`}>{response.displayState.fisico ?? '-'}</span></td>
                        <td><span className={`wellness-dot dot-animo${response.displayState.animo != null && response.displayState.animo <= 3 ? ' wellness-low' : ''}`}>{response.displayState.animo ?? '-'}</span></td>
                        <td><span className="wellness-molestia">{response.displayState.comentario?.trim() || 'Sin aclaración'}</span></td>
                      </>
                    ) : testType === 'partido' ? (
                      <>
                        <td><span className={`wellness-dot dot-fisico${response.displayState.estadoInicial != null && response.displayState.estadoInicial <= 3 ? ' wellness-low' : ''}`}>{response.displayState.estadoInicial ?? '-'}</span></td>
                        <td><span className={`wellness-dot dot-fisico${response.displayState.estadoFinal != null && response.displayState.estadoFinal <= 3 ? ' wellness-low' : ''}`}>{response.displayState.estadoFinal ?? '-'}</span></td>
                        <td><span className="wellness-molestia">{response.displayState.comentarioPartidoPre?.trim() || 'Sin observación'}</span></td>
                        <td><span className="wellness-molestia">{response.displayState.comentarioPartidoPost?.trim() || 'Sin observación'}</span></td>
                      </>
                    ) : (
                      <>
                        <td><span className="wellness-dot dot-rpe">{response.displayState.rpe ?? '-'}</span></td>
                        <td><span className="wellness-molestia">{response.displayState.comentario?.trim() || 'Sin observación'}</span></td>
                      </>
                    )}
                    <td>
                      <button
                        className="wellness-table-delete"
                        onClick={() => void handleDeleteResponse(response.id)}
                        disabled={deletingId === response.id}
                      >
                        {deletingId === response.id ? 'ELIMINANDO...' : 'ELIMINAR'}
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {canSeeWeeklyRanking && (
        <div className="card wellness-export-section" id="wellness-clasificacion-semana">
          <div className="section-header" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <div>
              <small>{selectedWeekLabel}</small>
              <h2>Clasificación de respuestas</h2>
            </div>
            <label className="wellness-week-select-label">
              <span>Semana</span>
              <select
                className="wellness-week-select"
                value={selectedWeekStart}
                onChange={event => setSelectedWeekStart(event.target.value)}
                aria-label="Seleccionar semana de la clasificación"
              >
                {monthWeeks.map(week => (
                  <option key={week} value={week}>
                    {isoToDisplay(week)} - {isoToDisplay(addDays(week, 6))}
                  </option>
                ))}
              </select>
            </label>
            <WellnessExportButton selector="#wellness-clasificacion-semana" fileName="wellness-clasificacion-semana" />
          </div>
          {weeklyRankingRows.length === 0 ? (
            <p style={{ color: 'var(--text-muted)', fontSize: 13, padding: '16px 0' }}>No hay jugadores en plantilla.</p>
          ) : (
            <div style={{ overflowX: 'auto' }}>
              <table className="wellness-table">
                <thead>
                  <tr>
                    <th>#</th>
                    <th>JUGADOR</th>
                    <th>RESPUESTAS (SEMANA)</th>
                  </tr>
                </thead>
                <tbody>
                  {weeklyRankingRows.map((row, index) => (
                    <tr key={row.id}>
                      <td>{index + 1}</td>
                      <td>
                        <div className="player-cell">
                          <div className="wellness-avatar">{String(row.nombre).charAt(0)}</div>
                          {row.nombre}
                        </div>
                      </td>
                      <td>{row.respuestas}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {canSeePlayerAverages && (
        <div className="card wellness-export-section" id="wellness-promedios-mes">
          <div className="section-header" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <div>
              <small>{monthLabel}</small>
              <h2>Promedios por jugador</h2>
            </div>
            <div className="wellness-section-actions">
              <span className="wellness-responses-count">{playerAverageRows.length} jugadores</span>
              <WellnessExportButton selector="#wellness-promedios-mes" fileName="wellness-promedios-mes" />
            </div>
          </div>
          {playerAverageRows.length === 0 ? (
            <p style={{ color: 'var(--text-muted)', fontSize: 13, padding: '16px 0' }}>No hay datos de wellness para este periodo.</p>
          ) : (
            <div style={{ overflowX: 'auto' }}>
              <table className="wellness-table">
                <thead>
                  <tr>
                    <th>JUGADOR</th>
                    <th>PRE FÍSICO</th>
                    <th>PRE ÁNIMO</th>
                    <th>POST ESFUERZO</th>
                  </tr>
                </thead>
                <tbody>
                  {playerAverageRows.map((row, index) => {
                    const weeklyRow = weeklyAverageRows[index];
                    return (
                      <tr key={row.id}>
                        <td>
                          <div className="player-cell">
                            <div className="wellness-avatar">{String(row.nombre).charAt(0)}</div>
                            {row.nombre}
                          </div>
                        </td>
                        <td>
                          <div className="wellness-average-stack">
                            <span className="wellness-average-pill">S: {weeklyRow?.preFisico != null ? weeklyRow.preFisico.toFixed(1) : '—'}</span>
                            <span className="wellness-average-pill">M: {row.preFisico != null ? row.preFisico.toFixed(1) : '—'}</span>
                          </div>
                        </td>
                        <td>
                          <div className="wellness-average-stack">
                            <span className="wellness-average-pill">S: {weeklyRow?.preAnimo != null ? weeklyRow.preAnimo.toFixed(1) : '—'}</span>
                            <span className="wellness-average-pill">M: {row.preAnimo != null ? row.preAnimo.toFixed(1) : '—'}</span>
                          </div>
                        </td>
                        <td>
                          <div className="wellness-average-stack">
                            <span className="wellness-average-pill">S: {weeklyRow?.postRpe != null ? weeklyRow.postRpe.toFixed(1) : '—'}</span>
                            <span className="wellness-average-pill">M: {row.postRpe != null ? row.postRpe.toFixed(1) : '—'}</span>
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}
    </div>
  );
}

// ══════════════════════════════════════════════════════════════════════════
// COMPONENTE RAÍZ
// ══════════════════════════════════════════════════════════════════════════
function Wellness() {
  const { user } = useAuth();
  const isJugador = user?.role === 'jugador';
  const isStaff = Boolean(user?.role && ['entrenador', 'preparador_fisico', 'directivo', 'SUPER_ADMIN'].includes(user.role));

  if (isJugador) {
    // VERIFICA SI HAY player_id EN EL USUARIO
    if (!user || !user.player_id) {
      return (
        <section className="page-section">
          <p style={{ color: 'var(--text-muted)' }}>Tu cuenta de jugador no está vinculada a ningún jugador de la plantilla. Contacta con el administrador.</p>
        </section>
      );
    }
    return (
      <section className="page-section">
        <div className="page-title">
          <div>
            <div className="badge">WELLNESS</div>
            <h1>Cuestionario Wellness</h1>
            <small style={{ color: 'var(--text-muted)' }}>SEGUIMIENTO DE CARGA Y ESTADO DEL DEPORTISTA</small>
          </div>
        </div>
        {/* PASA EL player_id DEL USUARIO AL COMPONENTE */}
        <WellnessJugador playerId={String(user.player_id)} /> 
      </section>
    );
  }

  if (isStaff) {
    return (
      <section className="page-section">
        <WellnessDashboard />
      </section>
    );
  }

  return (
    <section className="page-section">
      <WellnessDashboard />
    </section>
  );
}

export default Wellness;
