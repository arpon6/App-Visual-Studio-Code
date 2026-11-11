import { useEffect, useMemo, useRef, useState } from 'react';
import * as pdfjsLib from 'pdfjs-dist';
import { supabase } from '../lib/supabaseClient';
import { useAuth } from '../lib/AuthContext';
import { parseFederationActa } from '../lib/parseFederationActa';
import { extractActaPdfCards } from '../lib/extractActaPdfCards';
import { useSharedState } from '../lib/useSharedState';

pdfjsLib.GlobalWorkerOptions.workerSrc = new URL(
  'pdfjs-dist/build/pdf.worker.min.mjs',
  import.meta.url,
).toString();

interface PlantillaJugador {
  id: string;
  dorsal: number;
  nombre: string;
  posicion: string;
}

interface EstadisticasLinea {
  pj: number;
  pt: number;
  goles: number;
  asistencias: number;
  tarjetas: number;
  tarjetas_rojas: number;
  minutos: number;
}

type AjustesManuales = Record<string, EstadisticasLinea>;

interface EstadisticaActaLinea {
  dorsal: number;
  nombre: string;
  titular: boolean;
  goles: number;
  asistencias: number;
  tarjetas: number;
  tarjetas_rojas: number;
  minutos: number;
}

interface ActaPartido {
  id: string;
  fecha: string;
  rival: string;
  resultado: string | null;
  competicion: string | null;
  estadisticas_actas?: EstadisticaActaLinea[];
}

const posicionOrder: Record<string, number> = {
  Portero: 0,
  Defensa: 1,
  Centrocampista: 2,
  Delantero: 3,
};

const posicionColor: Record<string, string> = {
  Portero: '#4a9eff', Defensa: '#90f4ae', Centrocampista: '#f4c842', Delantero: '#f47c42',
};

const inputStyle = {
  padding: '8px 12px', borderRadius: '8px',
  border: '1px solid rgba(255,255,255,0.12)',
  background: 'rgba(10,18,30,0.9)', color: '#fff', fontSize: '0.9rem', width: '100%',
};

const smallInputStyle = {
  width: '54px', textAlign: 'center' as const, padding: '4px',
  borderRadius: '6px', border: '1px solid rgba(255,255,255,0.12)',
  background: 'rgba(10,18,30,0.9)', color: '#fff',
};

interface ActaJugador {
  playerId: string;
  dorsal: number; nombre: string; titular: boolean;
  goles: number; asistencias: number; tarjetas: number; tarjetas_rojas: number; minutos: number;
}

interface ActaForm {
  fecha: string; rival: string; resultado: string; competicion: string;
  jugadores: ActaJugador[];
}

const statsEnCero = (): EstadisticasLinea => ({ pj: 0, pt: 0, goles: 0, asistencias: 0, tarjetas: 0, tarjetas_rojas: 0, minutos: 0 });

const getPlayerKey = (id: string) => String(id);

const createActaJugadores = (players: PlantillaJugador[]): ActaJugador[] =>
  players.map(p => ({
    playerId: p.id,
    dorsal: p.dorsal,
    nombre: p.nombre,
    titular: false,
    goles: 0,
    asistencias: 0,
    tarjetas: 0,
    tarjetas_rojas: 0,
    minutos: 0,
  }));

const mergeActaJugadores = (players: PlantillaJugador[], current: ActaJugador[]): ActaJugador[] => {
  const byId = new Map(current.map(j => [j.playerId, j]));
  return players.map((p) => {
    const prev = byId.get(p.id);
    return {
      playerId: p.id,
      dorsal: p.dorsal,
      nombre: p.nombre,
      titular: prev?.titular ?? false,
      goles: prev?.goles ?? 0,
      asistencias: prev?.asistencias ?? 0,
      tarjetas: prev?.tarjetas ?? 0,
      tarjetas_rojas: prev?.tarjetas_rojas ?? 0,
      minutos: prev?.minutos ?? 0,
    };
  });
};

// Intenta extraer datos de jugadores del texto del acta
function parsearTextoActa(texto: string, jugadores: ActaJugador[]): ActaJugador[] {
  const resultado = jugadores.map(j => ({ ...j }));
  const lineas = texto.split('\n');

  resultado.forEach(j => {
    // Busca el apellido principal del jugador en el texto
    const apellido = j.nombre.split(' ').slice(1).join(' ').toLowerCase();
    const nombre = j.nombre.toLowerCase();

    for (const linea of lineas) {
      const l = linea.toLowerCase();
      if (!l.includes(apellido) && !l.includes(nombre)) continue;

      // Titular: si aparece en alineación inicial (busca patrones comunes de actas RFEF)
      if (/titular|alineaci[oó]n|once|inicial/i.test(linea)) j.titular = true;

      // Minutos jugados: busca patrones como "90'", "45'", "(67)", "67 min"
      const minMatch = linea.match(/\b(\d{1,3})['\u2019\u2032]|\((\d{1,3})\)|(\d{1,3})\s*min/i);
      if (minMatch) {
        const min = parseInt(minMatch[1] || minMatch[2] || minMatch[3]);
        if (min > 0 && min <= 120) j.minutos = min;
      }

      // Goles: busca "gol", número de goles junto al nombre
      if (/gol/i.test(linea)) {
        const golMatch = linea.match(/(\d+)\s*gol|gol[^a-z]*(\d+)/i);
        j.goles += golMatch ? parseInt(golMatch[1] || golMatch[2]) : 1;
      }

      // Tarjetas
      if (/amarilla|yellow/i.test(linea)) j.tarjetas += 1;
      const sinNombre = l.replace(nombre, '').replace(apellido, '');
      if (/\broja\b|red card|expuls/i.test(sinNombre)) {
        j.tarjetas += 2;
        j.tarjetas_rojas += 1;
      }
    }
  });

  return resultado;
}

function Estadisticas() {
  const { user } = useAuth();
  const isReadOnly = user?.role === 'jugador';
  const [actas, setActas] = useState<ActaPartido[]>([]);
  const [players, setPlayers] = useState<PlantillaJugador[]>([]);
  const [loadingPlayers, setLoadingPlayers] = useState(true);
  const [showForm, setShowForm] = useState(false);
  const [editingActaId, setEditingActaId] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState('');
  const [parsing, setParsing] = useState(false);
  const [parseMsg, setParseMsg] = useState('');
  const [urlActa, setUrlActa] = useState('');
  const [manualStats, setManualStats] = useSharedState<AjustesManuales>('estadisticas_ajustes_manuales', {});
  const fileRef = useRef<HTMLInputElement>(null);
  const [form, setForm] = useState<ActaForm>({
    fecha: '', rival: '', resultado: '', competicion: '',
    jugadores: [],
  });

  useEffect(() => {
    fetchActas();
    fetchPlayers();
  }, []);

  const fetchActas = async () => {
    const { data } = await supabase.from('actas_partidos').select('*, estadisticas_actas(*)');
    setActas(data || []);
  };

  const fetchPlayers = async () => {
    setLoadingPlayers(true);
    const { data } = await supabase
      .from('plantilla')
      .select('id, number, first_name, last_name1, last_name2, position');

    const mapped: PlantillaJugador[] = ((data || []) as any[])
      .map((p) => ({
        id: String(p.id),
        dorsal: Number(p.number) || 0,
        nombre: [p.first_name, p.last_name1, p.last_name2].filter(Boolean).join(' ') || 'Sin nombre',
        posicion: p.position || 'Sin posicion',
      }))
      .filter((player) => player.dorsal !== 0 && player.nombre !== 'Sin nombre')
      .sort((a, b) => a.dorsal - b.dorsal);

    setPlayers(mapped);
    setForm((prev) => ({ ...prev, jugadores: mergeActaJugadores(mapped, prev.jugadores) }));
    setLoadingPlayers(false);
  };

  const statsFinales = useMemo(() => {
    return players.map((player) => {
      let pjActas = 0;
      let ptActas = 0;
      let golesActas = 0;
      let asistenciasActas = 0;
      let tarjetasActas = 0;
      let rojasActas = 0;
      let minutosActas = 0;

      actas.forEach((acta) => {
        const linea = acta.estadisticas_actas?.find((e) => {
          const mismoDorsal = e.dorsal === player.dorsal;
          const mismoNombre = e.nombre?.trim().toLowerCase() === player.nombre.trim().toLowerCase();
          return mismoDorsal || mismoNombre;
        });

        if (linea) {
          pjActas += 1;
          if (linea.titular) ptActas += 1;
          golesActas += linea.goles || 0;
          asistenciasActas += linea.asistencias || 0;
          tarjetasActas += linea.tarjetas || 0;
          rojasActas += linea.tarjetas_rojas || 0;
          minutosActas += linea.minutos || 0;
        }
      });

      const ajuste = manualStats[getPlayerKey(player.id)] || statsEnCero();
      return {
        ...player,
        pj: pjActas + (ajuste.pj || 0),
        pt: ptActas + (ajuste.pt || 0),
        goles: golesActas + (ajuste.goles || 0),
        asistencias: asistenciasActas + (ajuste.asistencias || 0),
        tarjetas: tarjetasActas + (ajuste.tarjetas || 0),
        tarjetas_rojas: rojasActas + (ajuste.tarjetas_rojas || 0),
        minutos: minutosActas + (ajuste.minutos || 0),
      };
    });
  }, [actas, manualStats, players]);

  // Última acta cargada (la más reciente por fecha)
  const ultimaActa = useMemo(() => {
    if (actas.length === 0) return null;
    return [...actas].sort((a, b) => {
      if (a.fecha > b.fecha) return -1;
      if (a.fecha < b.fecha) return 1;
      return 0;
    })[0];
  }, [actas]);

  // Stats de solo el último partido
  const statsUltimoPartido = useMemo(() => {
    return players.map((player) => {
      const linea = ultimaActa?.estadisticas_actas?.find((e) => {
        const mismoDorsal = e.dorsal === player.dorsal;
        const mismoNombre = e.nombre?.trim().toLowerCase() === player.nombre.trim().toLowerCase();
        return mismoDorsal || mismoNombre;
      });
      return {
        ...player,
        titular: linea?.titular ?? false,
        goles: linea?.goles ?? 0,
        asistencias: linea?.asistencias ?? 0,
        tarjetas: linea?.tarjetas ?? 0,
        tarjetas_rojas: linea?.tarjetas_rojas ?? 0,
        minutos: linea?.minutos ?? 0,
      };
    });
  }, [ultimaActa, players]);

  const handleManualStatChange = (playerId: string, field: keyof EstadisticasLinea, value: number) => {
    setManualStats((prev) => {
      const key = getPlayerKey(playerId);
      const current = prev[key] || statsEnCero();
      return {
        ...prev,
        [key]: {
          ...current,
          [field]: Math.max(0, Number.isFinite(value) ? value : 0),
        },
      };
    });
  };

  const resetManualStats = () => {
    const confirmReset = window.confirm('Esto pondra los ajustes manuales en 0 para todos los jugadores. Continuar?');
    if (!confirmReset) return;
    setManualStats({});
  };

  const reiniciarTemporada = async () => {
    const confirmReset = window.confirm(
      '¿Reiniciar la temporada? Se borrarán todas las actas registradas y los ajustes manuales. Esta acción no se puede deshacer.'
    );
    if (!confirmReset) return;
    await supabase.from('actas_partidos').delete().not('id', 'is', null);
    setManualStats({});
    await fetchActas();
  };

  const toggleForm = () => {
    setShowForm((prev) => {
      const next = !prev;
      if (next) {
        setEditingActaId(null);
        setForm({
          fecha: '',
          rival: '',
          resultado: '',
          competicion: '',
          jugadores: createActaJugadores(players),
        });
        setUrlActa('');
        setParseMsg('');
      }
      return next;
    });
  };

  const editarActa = (acta: ActaPartido) => {
    const lineasPorDorsal = new Map((acta.estadisticas_actas || []).map((linea) => [linea.dorsal, linea]));
    setEditingActaId(acta.id);
    setForm({
      fecha: acta.fecha,
      rival: acta.rival,
      resultado: acta.resultado || '',
      competicion: acta.competicion || '',
      jugadores: players.map((player) => {
        const linea = lineasPorDorsal.get(player.dorsal);
        return {
          playerId: player.id,
          dorsal: player.dorsal,
          nombre: linea?.nombre || player.nombre,
          titular: linea?.titular || false,
          goles: linea?.goles || 0,
          asistencias: linea?.asistencias || 0,
          tarjetas: linea?.tarjetas || 0,
          tarjetas_rojas: linea?.tarjetas_rojas || 0,
          minutos: linea?.minutos || 0,
        };
      }),
    });
    setParseMsg('');
    setSaveError('');
    setShowForm(true);
  };

  const handleJugadorChange = (idx: number, field: keyof ActaJugador, value: any) => {
    setForm(f => {
      const jugadores = [...f.jugadores];
      jugadores[idx] = { ...jugadores[idx], [field]: value };
      return { ...f, jugadores };
    });
  };

  const aplicarParser = (texto: string) => {
    const jugadoresParseados = parsearTextoActa(texto, form.jugadores);
    const conDatos = jugadoresParseados.filter(j => j.titular || j.goles > 0 || j.asistencias > 0 || j.tarjetas > 0 || j.tarjetas_rojas > 0 || j.minutos > 0);
    setForm(f => ({ ...f, jugadores: jugadoresParseados }));
    setParseMsg(conDatos.length > 0
      ? `✓ Se han detectado datos para ${conDatos.length} jugador${conDatos.length > 1 ? 'es' : ''}. Revisa y ajusta si es necesario.`
      : '⚠ No se han podido extraer datos automáticamente. Rellena la tabla manualmente.');
  };

  const handleArchivo = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setParsing(true);
    setParseMsg('');
    try {
      if (file.type === 'application/pdf' || file.name.toLowerCase().endsWith('.pdf')) {
        const buffer = await file.arrayBuffer();
        const pdf = await pdfjsLib.getDocument({ data: new Uint8Array(buffer) }).promise;
        const page = await pdf.getPage(1);
        const content = await page.getTextContent();
        const items = content.items.flatMap((item) => {
          if (!('str' in item) || !('transform' in item)) return [];
          return [{ str: item.str, x: item.transform[4], y: item.transform[5] }];
        });
        const cards = await extractActaPdfCards(page);
        const parsed = parseFederationActa(items, page.getViewport({ scale: 1 }).width, players, cards);

        if (!parsed) {
          setParseMsg('⚠ No se ha podido reconocer el acta. Asegúrate de que sea un PDF con texto seleccionable y del formato oficial de partido.');
          return;
        }

        const normalizeName = (value: string) => value
          .normalize('NFD')
          .replace(/[\u0300-\u036f]/g, '')
          .toLowerCase()
          .replace(/[^a-z0-9]+/g, ' ')
          .trim();
        const existingActa = actas.find((acta) =>
          acta.fecha === parsed.fecha && normalizeName(acta.rival) === normalizeName(parsed.rival));
        const jugadoresConMinutos = parsed.jugadores.filter((player) => player.minutos > 0).length;

        setEditingActaId(existingActa?.id ?? null);
        setSaveError('');
        setForm({
          fecha: parsed.fecha,
          rival: parsed.rival,
          resultado: parsed.resultado,
          competicion: parsed.competicion,
          jugadores: parsed.jugadores.map(({ id, ...player }) => {
            const existingLine = existingActa?.estadisticas_actas?.find((line) =>
              line.dorsal === player.dorsal || normalizeName(line.nombre) === normalizeName(player.nombre));
            const currentPlayer = (existingActa && existingActa.id === editingActaId) || (!existingActa && !editingActaId)
              ? form.jugadores.find((current) => current.playerId === id)
              : undefined;
            return { ...player, playerId: id, asistencias: currentPlayer?.asistencias ?? existingLine?.asistencias ?? 0 };
          }),
        });
        setParseMsg(
          `✓ Acta leída: ${parsed.rival} ${parsed.resultado} · ${jugadoresConMinutos} jugadores con minutos, `
          + `${parsed.jugadores.reduce((total, player) => total + player.goles, 0)} goles y `
          + `${parsed.jugadores.reduce((total, player) => total + player.tarjetas, 0)} tarjetas y `
          + `${parsed.jugadores.reduce((total, player) => total + player.tarjetas_rojas, 0)} rojas. `
          + (parsed.tarjetasSinIdentificar > 0
            ? `No se pudo identificar el color de ${parsed.tarjetasSinIdentificar} tarjeta(s); revisa las rojas manualmente. `
            : '')
          + `${existingActa ? 'Al guardar se actualizará el partido existente.' : 'Revisa los datos y guarda para registrar el partido.'}`,
        );
        return;
      }

      if (file.type === 'text/plain' || file.type === 'text/html' || file.type === 'text/csv' || file.name.toLowerCase().endsWith('.txt')) {
        const texto = await file.text();
        aplicarParser(texto);
      } else {
        setParseMsg('⚠ El archivo no es compatible. Usa un PDF o un texto .txt/.csv/.html.');
      }
    } catch (error) {
      console.error('Error leyendo archivo del acta:', error);
      setParseMsg('Error al leer el archivo. Comprueba que el PDF no esté corrupto o intenta pegar el texto manualmente.');
    } finally {
      setParsing(false);
      if (fileRef.current) fileRef.current.value = '';
    }
  };

  const handleUrl = async () => {
    if (!urlActa.trim()) return;
    setParsing(true);
    setParseMsg('');
    try {
      // Si es texto pegado directamente (no URL), parsear directamente
      if (!urlActa.startsWith('http')) {
        aplicarParser(urlActa);
        setParsing(false);
        return;
      }
      // Intento de fetch de la URL como texto
      const res = await fetch(urlActa);
      const texto = await res.text();
      // Eliminar etiquetas HTML si las hay
      const sinHtml = texto.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ');
      aplicarParser(sinHtml);
    } catch {
      setParseMsg('⚠ No se pudo acceder a la URL (CORS). Copia y pega el texto del acta directamente en el campo y pulsa "Extraer datos".');
    }
    setParsing(false);
  };

  const handleGuardar = async () => {
    if (!form.fecha || !form.rival) {
      setSaveError('Rellena la Fecha y el Rival antes de guardar.');
      return;
    }
    setSaving(true);
    setSaveError('');

    const { error: schemaError } = await supabase
      .from('estadisticas_actas')
      .select('asistencias, tarjetas_rojas')
      .limit(1);
    if (schemaError) {
      setSaveError('No se pudieron comprobar las columnas de estadísticas. Ejecuta la migración de asistencias y tarjetas rojas en Supabase: ' + schemaError.message);
      setSaving(false);
      return;
    }

    let acta: ActaPartido | null = null;
    let errorActa = null;

    if (editingActaId) {
      const response = await supabase
        .from('actas_partidos')
        .update({ fecha: form.fecha, rival: form.rival, resultado: form.resultado || null, competicion: form.competicion || null })
        .eq('id', editingActaId)
        .select()
        .single();
      acta = response.data;
      errorActa = response.error;
      if (!errorActa) {
        const { error: errorDelete } = await supabase.from('estadisticas_actas').delete().eq('acta_id', editingActaId);
        if (errorDelete) {
          setSaveError('No se pudieron actualizar las estadísticas: ' + errorDelete.message);
          setSaving(false);
          return;
        }
      }
    } else {
      const response = await supabase
        .from('actas_partidos')
        .insert({ fecha: form.fecha, rival: form.rival, resultado: form.resultado || null, competicion: form.competicion || null })
        .select()
        .single();
      acta = response.data;
      errorActa = response.error;
    }

    if (errorActa || !acta) {
      const msg = errorActa?.message || 'No se pudo crear el partido. Comprueba que la fecha y el rival están rellenos.';
      console.error('Error guardando acta:', errorActa);
      setSaveError(msg);
      setSaving(false);
      return;
    }

    const lineas = form.jugadores
      .filter(j => j.titular || j.goles > 0 || j.asistencias > 0 || j.tarjetas > 0 || j.tarjetas_rojas > 0 || j.minutos > 0)
      .map(j => ({ acta_id: acta.id, dorsal: j.dorsal, nombre: j.nombre, titular: j.titular, goles: j.goles, asistencias: j.asistencias, tarjetas: j.tarjetas, tarjetas_rojas: j.tarjetas_rojas, minutos: j.minutos }));

    if (lineas.length > 0) {
      const { error: errorStats } = await supabase.from('estadisticas_actas').insert(lineas);
      if (errorStats) {
        console.error('Error guardando estadísticas del acta:', errorStats);
        setSaveError('Partido guardado pero hubo un error al guardar las estadísticas: ' + errorStats.message);
        setSaving(false);
        await fetchActas();
        return;
      }
    }

    await fetchActas();
    setShowForm(false);
    setEditingActaId(null);
    setUrlActa('');
    setParseMsg('');
    setSaveError('');
    setForm({ fecha: '', rival: '', resultado: '', competicion: '', jugadores: createActaJugadores(players) });
    setSaving(false);
  };

  const handleEliminarActa = async (id: string) => {
    await supabase.from('actas_partidos').delete().eq('id', id);
    await fetchActas();
  };

  return (
    <section className="page-section">
      {/* ── Cabecera ── */}
      <div className="page-title">
        <div>
          <small>Temporada actual</small>
          <h1>Estadísticas</h1>
        </div>
        {!isReadOnly && (
          <div style={{ marginLeft: 'auto', display: 'flex', gap: '10px' }}>
            <button
              onClick={toggleForm}
              style={{ padding: '10px 20px', borderRadius: '12px', background: '#16d67a', color: '#071119', fontWeight: 700, border: 'none', cursor: 'pointer' }}
            >
              {showForm ? 'Cancelar' : '+ Nuevo partido'}
            </button>
            <button
              onClick={reiniciarTemporada}
              style={{ padding: '10px 20px', borderRadius: '12px', background: 'rgba(244,66,66,0.15)', color: '#f44242', fontWeight: 700, border: '1px solid rgba(244,66,66,0.35)', cursor: 'pointer' }}
            >
              Reiniciar temporada
            </button>
          </div>
        )}
      </div>

      {loadingPlayers && <div className="card" style={{ padding: '16px' }}>Cargando plantilla...</div>}

      {!loadingPlayers && players.length === 0 && (
        <div className="card" style={{ padding: '16px' }}>
          No hay jugadores en plantilla. Añade jugadores para ver y cargar estadísticas.
        </div>
      )}



      {/* ── TABLA 1: Estadísticas último partido ── */}
      {players.length > 0 && (
        <div className="card" style={{ padding: '24px', overflowX: 'auto' }}>
          <div className="section-header" style={{ marginBottom: '18px', display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', flexWrap: 'wrap', gap: '10px' }}>
            <div>
              <h2 style={{ margin: 0 }}>Estadísticas último partido</h2>
              {ultimaActa && !showForm && (
                <small style={{ color: '#7f96bc' }}>
                  {ultimaActa.fecha} · <strong style={{ color: '#fff' }}>{ultimaActa.rival}</strong>
                  {ultimaActa.resultado ? ` · ${ultimaActa.resultado}` : ''}
                  {ultimaActa.competicion ? ` · ${ultimaActa.competicion}` : ''}
                </small>
              )}
              {!ultimaActa && !showForm && <small style={{ color: '#7f96bc' }}>Aún no hay partidos registrados esta temporada.</small>}
            </div>
          </div>

          {/* Formulario de datos del partido — dentro de la misma tarjeta */}
          {showForm && !isReadOnly && (
            <div style={{ display: 'grid', gap: '16px', marginBottom: '24px', padding: '18px', borderRadius: '14px', border: '1px solid rgba(22,214,122,0.25)', background: 'rgba(22,214,122,0.05)' }}>
              <p style={{ margin: 0, fontWeight: 700, color: '#16d67a', fontSize: '0.9rem' }}>{editingActaId ? 'Editar partido' : 'Datos del partido'} <span style={{ color: '#f44242' }}>*</span><span style={{ color: '#7f96bc', fontWeight: 400 }}> — Fecha y Rival son obligatorios</span></p>
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(170px, 1fr))', gap: '12px' }}>
                {([['Fecha *', 'fecha', 'date'], ['Rival *', 'rival', 'text'], ['Resultado', 'resultado', 'text'], ['Competición', 'competicion', 'text']] as const).map(([label, field, type]) => (
                  <label key={field} style={{ display: 'flex', flexDirection: 'column', gap: '6px', fontSize: '0.85rem', color: '#7f96bc' }}>
                    {label}
                    <input
                      type={type}
                      value={(form as any)[field]}
                      onChange={e => setForm(f => ({ ...f, [field]: e.target.value }))}
                      style={{ ...inputStyle, borderColor: (field === 'fecha' || field === 'rival') && !(form as any)[field] ? 'rgba(244,66,66,0.5)' : 'rgba(255,255,255,0.12)' }}
                    />
                  </label>
                ))}
              </div>

              {/* Extracción automática */}
              <details>
                <summary style={{ cursor: 'pointer', color: '#7f96bc', fontSize: '0.85rem', userSelect: 'none' }}>Extracción automática desde acta (opcional)</summary>
                <div style={{ marginTop: '12px', display: 'grid', gap: '10px' }}>
                  <div style={{ display: 'grid', gridTemplateColumns: '1fr auto', gap: '10px', alignItems: 'end' }}>
                    <label style={{ display: 'flex', flexDirection: 'column', gap: '6px', fontSize: '0.85rem', color: '#7f96bc' }}>
                      URL del acta o pega el texto directamente
                      <textarea value={urlActa} onChange={e => setUrlActa(e.target.value)} rows={2} placeholder="https://... o pega aquí el texto del acta" style={{ ...inputStyle, resize: 'vertical', fontFamily: 'inherit' }} />
                    </label>
                    <button onClick={handleUrl} disabled={parsing || !urlActa.trim()} style={{ padding: '10px 16px', borderRadius: '10px', background: '#2d68ff', color: '#fff', fontWeight: 700, border: 'none', cursor: 'pointer', whiteSpace: 'nowrap' }}>
                      {parsing ? '...' : 'Extraer datos'}
                    </button>
                  </div>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
                    <span style={{ color: '#7f96bc', fontSize: '0.85rem' }}>O sube el acta oficial (PDF recomendado):</span>
                    <input ref={fileRef} type="file" accept=".pdf,.txt,.html,.csv" style={{ display: 'none' }} onChange={handleArchivo} />
                    <button onClick={() => fileRef.current?.click()} disabled={parsing} style={{ padding: '8px 14px', borderRadius: '10px', background: 'rgba(255,255,255,0.07)', color: '#fff', border: '1px solid rgba(255,255,255,0.12)', cursor: 'pointer', fontSize: '0.85rem' }}>{parsing ? 'Leyendo acta...' : 'Seleccionar acta'}</button>
                  </div>
                  {parseMsg && <p style={{ margin: 0, fontSize: '0.85rem', color: parseMsg.startsWith('✓') ? '#90f4ae' : '#f4c842' }}>{parseMsg}</p>}
                </div>
              </details>
            </div>
          )}

          <table className="list-table" style={{ minWidth: '820px' }}>
            <thead>
              <tr>
                <th>#</th>
                <th>Jugador</th>
                <th>Posición</th>
                <th style={{ textAlign: 'center' }}>Titular</th>
                <th style={{ textAlign: 'center' }}>Goles</th>
                <th style={{ textAlign: 'center' }}>Asistencias</th>
                <th style={{ textAlign: 'center' }}>Tarjetas</th>
                <th style={{ textAlign: 'center' }}>Tarjetas rojas</th>
                <th style={{ textAlign: 'center' }}>Min.</th>
              </tr>
            </thead>
            <tbody>
              {showForm
                ? form.jugadores.map((j, idx) => (
                    <tr key={j.playerId}>
                      <td style={{ color: '#7f96bc' }}>{j.dorsal}</td>
                      <td style={{ color: '#fff', fontWeight: 600 }}>{j.nombre}</td>
                      <td>
                        <span style={{ display: 'inline-block', padding: '2px 10px', borderRadius: '999px', fontSize: '0.78rem', fontWeight: 700, background: `${(posicionColor[players.find(p => p.id === j.playerId)?.posicion || ''] || '#7f96bc')}22`, color: posicionColor[players.find(p => p.id === j.playerId)?.posicion || ''] || '#7f96bc', border: `1px solid ${(posicionColor[players.find(p => p.id === j.playerId)?.posicion || ''] || '#7f96bc')}55` }}>
                          {players.find(p => p.id === j.playerId)?.posicion || '—'}
                        </span>
                      </td>
                      <td style={{ textAlign: 'center' }}>
                        <input type="checkbox" checked={j.titular} onChange={e => handleJugadorChange(idx, 'titular', e.target.checked)} />
                      </td>
                      <td style={{ textAlign: 'center' }}>
                        <input type="number" min={0} max={20} value={j.goles} onChange={e => handleJugadorChange(idx, 'goles', parseInt(e.target.value) || 0)} style={smallInputStyle} />
                      </td>
                      <td style={{ textAlign: 'center' }}>
                        <input type="number" min={0} value={j.asistencias} onChange={e => handleJugadorChange(idx, 'asistencias', Math.max(0, parseInt(e.target.value, 10) || 0))} style={smallInputStyle} aria-label={`Asistencias de ${j.nombre}`} />
                      </td>
                      <td style={{ textAlign: 'center' }}>
                        <input type="number" min={0} max={3} value={j.tarjetas} onChange={e => handleJugadorChange(idx, 'tarjetas', parseInt(e.target.value) || 0)} style={smallInputStyle} />
                      </td>
                      <td style={{ textAlign: 'center' }}>
                        <input type="number" min={0} value={j.tarjetas_rojas} onChange={e => handleJugadorChange(idx, 'tarjetas_rojas', Math.max(0, parseInt(e.target.value, 10) || 0))} style={smallInputStyle} aria-label={`Tarjetas rojas de ${j.nombre}`} />
                      </td>
                      <td style={{ textAlign: 'center' }}>
                        <input type="number" min={0} max={120} value={j.minutos} onChange={e => handleJugadorChange(idx, 'minutos', parseInt(e.target.value) || 0)} style={smallInputStyle} />
                      </td>
                    </tr>
                  ))
                : statsUltimoPartido.map((p) => (
                    <tr key={p.id}>
                      <td style={{ color: '#7f96bc', width: '40px' }}>{p.dorsal}</td>
                      <td style={{ fontWeight: 600, color: '#fff' }}>{p.nombre}</td>
                      <td>
                        <span style={{ display: 'inline-block', padding: '2px 10px', borderRadius: '999px', fontSize: '0.78rem', fontWeight: 700, background: `${(posicionColor[p.posicion] || '#7f96bc')}22`, color: posicionColor[p.posicion] || '#7f96bc', border: `1px solid ${(posicionColor[p.posicion] || '#7f96bc')}55` }}>
                          {p.posicion}
                        </span>
                      </td>
                      <td style={{ textAlign: 'center', color: p.titular ? '#16d67a' : '#7f96bc' }}>{p.titular ? 'Sí' : '—'}</td>
                      <td style={{ textAlign: 'center', color: p.goles > 0 ? '#90f4ae' : '#cdd4f1', fontWeight: p.goles > 0 ? 700 : 400 }}>{p.goles}</td>
                      <td style={{ textAlign: 'center' }}>{p.asistencias}</td>
                      <td style={{ textAlign: 'center', color: p.tarjetas > 0 ? '#f4c842' : '#cdd4f1' }}>{p.tarjetas}</td>
                      <td style={{ textAlign: 'center', color: p.tarjetas_rojas > 0 ? '#f44242' : '#cdd4f1' }}>{p.tarjetas_rojas}</td>
                      <td style={{ textAlign: 'center', color: '#7f96bc' }}>{p.minutos > 0 ? `${p.minutos}'` : '—'}</td>
                    </tr>
                  ))}
            </tbody>
          </table>

          {/* Botón guardar — al final de la tabla, siempre visible cuando el form está abierto */}
          {showForm && !isReadOnly && (
            <div style={{ marginTop: '20px', display: 'flex', alignItems: 'center', gap: '16px', flexWrap: 'wrap' }}>
              <button
                onClick={handleGuardar}
                disabled={saving}
                style={{
                  padding: '12px 28px', borderRadius: '12px', fontWeight: 700, border: 'none', cursor: saving ? 'not-allowed' : 'pointer',
                  background: saving ? '#555' : '#16d67a', color: '#071119', fontSize: '1rem',
                }}
              >
                {saving ? 'Guardando...' : editingActaId ? 'Guardar cambios' : 'Guardar partido'}
              </button>
              {(!form.fecha || !form.rival) && (
                <span style={{ color: '#f4c842', fontSize: '0.85rem' }}>
                  Rellena <strong>Fecha</strong> y <strong>Rival</strong> antes de guardar
                </span>
              )}
              {saveError && <span style={{ color: '#f44242', fontSize: '0.85rem' }}>{saveError}</span>}
            </div>
          )}
        </div>
      )}

      {/* ── TABLA 2: Estadísticas temporada ── */}
      {players.length > 0 && (
        <div className="card" style={{ padding: '24px', overflowX: 'auto' }}>
          <div className="section-header" style={{ marginBottom: '18px' }}>
            <h2>Estadísticas temporada</h2>
            <small style={{ color: '#7f96bc' }}>
              {actas.length === 0 ? 'Sin partidos registrados' : `${actas.length} partido${actas.length > 1 ? 's' : ''} registrado${actas.length > 1 ? 's' : ''}`}
            </small>
          </div>
          <table className="list-table" style={{ minWidth: '860px' }}>
            <thead>
              <tr>
                <th>#</th>
                <th>Jugador</th>
                <th>Posición</th>
                <th style={{ textAlign: 'center' }}>PJ</th>
                <th style={{ textAlign: 'center' }}>PT</th>
                <th style={{ textAlign: 'center' }}>Goles</th>
                <th style={{ textAlign: 'center' }}>Asistencias</th>
                <th style={{ textAlign: 'center' }}>Tarjetas</th>
                <th style={{ textAlign: 'center' }}>Tarjetas rojas</th>
                <th style={{ textAlign: 'center' }}>Min.</th>
              </tr>
            </thead>
            <tbody>
              {statsFinales.map((p) => (
                <tr key={p.id}>
                  <td style={{ color: '#7f96bc', width: '40px' }}>{p.dorsal}</td>
                  <td style={{ fontWeight: 600, color: '#fff' }}>{p.nombre}</td>
                  <td>
                    <span style={{ display: 'inline-block', padding: '2px 10px', borderRadius: '999px', fontSize: '0.78rem', fontWeight: 700, background: `${(posicionColor[p.posicion] || '#7f96bc')}22`, color: posicionColor[p.posicion] || '#7f96bc', border: `1px solid ${(posicionColor[p.posicion] || '#7f96bc')}55` }}>
                      {p.posicion}
                    </span>
                  </td>
                  <td style={{ textAlign: 'center' }}>{p.pj}</td>
                  <td style={{ textAlign: 'center', color: '#7f96bc' }}>{p.pt}</td>
                  <td style={{ textAlign: 'center', color: p.goles > 0 ? '#90f4ae' : '#cdd4f1', fontWeight: p.goles > 0 ? 700 : 400 }}>{p.goles}</td>
                  <td style={{ textAlign: 'center' }}>{p.asistencias}</td>
                  <td style={{ textAlign: 'center', color: p.tarjetas > 0 ? '#f4c842' : '#cdd4f1' }}>{p.tarjetas}</td>
                  <td style={{ textAlign: 'center', color: p.tarjetas_rojas > 0 ? '#f44242' : '#cdd4f1' }}>{p.tarjetas_rojas}</td>
                  <td style={{ textAlign: 'center', color: '#7f96bc' }}>{p.minutos > 0 ? `${p.minutos}'` : '0'}</td>
                </tr>
              ))}
            </tbody>
          </table>

          {/* Ajuste manual (desplegable dentro de estadísticas temporada) */}
          {!isReadOnly && (
            <details style={{ marginTop: '20px' }}>
              <summary style={{ cursor: 'pointer', color: '#7f96bc', fontSize: '0.9rem', padding: '8px 0', userSelect: 'none' }}>
                Ajuste manual de datos adicionales
              </summary>
              <div style={{ marginTop: '14px', display: 'grid', gap: '10px' }}>
                <p style={{ margin: 0, color: '#7f96bc', fontSize: '0.85rem' }}>
                  Suma valores extra a los acumulados de actas (por ejemplo, partidos de pretemporada sin acta registrada).
                </p>
                <button onClick={resetManualStats} style={{ justifySelf: 'start', padding: '6px 14px', borderRadius: '8px', background: 'rgba(255,255,255,0.07)', color: '#fff', border: '1px solid rgba(255,255,255,0.12)', cursor: 'pointer', fontSize: '0.85rem' }}>
                  Poner ajustes a 0
                </button>
                <div style={{ overflowX: 'auto' }}>
                  <table className="list-table" style={{ minWidth: '860px' }}>
                    <thead>
                      <tr>
                        <th>#</th><th>Jugador</th>
                        <th style={{ textAlign: 'center' }}>PJ</th><th style={{ textAlign: 'center' }}>PT</th>
                        <th style={{ textAlign: 'center' }}>Goles</th><th style={{ textAlign: 'center' }}>Asistencias</th>
                        <th style={{ textAlign: 'center' }}>Tarjetas</th><th style={{ textAlign: 'center' }}>Tarjetas rojas</th>
                        <th style={{ textAlign: 'center' }}>Min.</th>
                      </tr>
                    </thead>
                    <tbody>
                      {players.map((p) => {
                        const ajuste = manualStats[getPlayerKey(p.id)] || statsEnCero();
                        return (
                          <tr key={p.id}>
                            <td style={{ color: '#7f96bc', width: '40px' }}>{p.dorsal}</td>
                            <td style={{ color: '#fff' }}>{p.nombre}</td>
                            <td style={{ textAlign: 'center' }}><input type="number" min={0} value={ajuste.pj} onChange={(e) => handleManualStatChange(p.id, 'pj', parseInt(e.target.value, 10) || 0)} style={smallInputStyle} /></td>
                            <td style={{ textAlign: 'center' }}><input type="number" min={0} value={ajuste.pt} onChange={(e) => handleManualStatChange(p.id, 'pt', parseInt(e.target.value, 10) || 0)} style={smallInputStyle} /></td>
                            <td style={{ textAlign: 'center' }}><input type="number" min={0} value={ajuste.goles} onChange={(e) => handleManualStatChange(p.id, 'goles', parseInt(e.target.value, 10) || 0)} style={smallInputStyle} /></td>
                            <td style={{ textAlign: 'center' }}><input type="number" min={0} value={ajuste.asistencias ?? 0} onChange={(e) => handleManualStatChange(p.id, 'asistencias', parseInt(e.target.value, 10) || 0)} style={smallInputStyle} aria-label={`Ajuste de asistencias de ${p.nombre}`} /></td>
                            <td style={{ textAlign: 'center' }}><input type="number" min={0} value={ajuste.tarjetas} onChange={(e) => handleManualStatChange(p.id, 'tarjetas', parseInt(e.target.value, 10) || 0)} style={smallInputStyle} /></td>
                            <td style={{ textAlign: 'center' }}><input type="number" min={0} value={ajuste.tarjetas_rojas ?? 0} onChange={(e) => handleManualStatChange(p.id, 'tarjetas_rojas', parseInt(e.target.value, 10) || 0)} style={smallInputStyle} aria-label={`Ajuste de tarjetas rojas de ${p.nombre}`} /></td>
                            <td style={{ textAlign: 'center' }}><input type="number" min={0} value={ajuste.minutos} onChange={(e) => handleManualStatChange(p.id, 'minutos', parseInt(e.target.value, 10) || 0)} style={smallInputStyle} /></td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </div>
            </details>
          )}
        </div>
      )}

      {/* ── Actas registradas ── */}
      {actas.length > 0 && (
        <div className="card" style={{ padding: '24px' }}>
          <div className="section-header" style={{ marginBottom: '14px' }}>
            <h2>Partidos registrados ({actas.length})</h2>
          </div>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: '10px' }}>
            {[...actas].sort((a, b) => (b.fecha > a.fecha ? 1 : -1)).map(acta => (
              <div key={acta.id} style={{ display: 'flex', alignItems: 'center', gap: '10px', padding: '8px 14px', borderRadius: '10px', background: 'rgba(10,18,30,0.9)', border: '1px solid rgba(255,255,255,0.08)' }}>
                <span style={{ color: '#fff', fontSize: '0.9rem' }}>{acta.fecha} · <strong>{acta.rival}</strong>{acta.resultado ? ` · ${acta.resultado}` : ''}</span>
                {!isReadOnly && (
                  <>
                    <button onClick={() => editarActa(acta)} style={{ background: 'none', border: 'none', color: '#90b8ff', cursor: 'pointer', fontSize: '0.9rem' }} title="Editar acta">Editar</button>
                    <button onClick={() => handleEliminarActa(acta.id)} style={{ background: 'none', border: 'none', color: '#f44242', cursor: 'pointer', fontSize: '1rem' }} title="Eliminar acta">✕</button>
                  </>
                )}
              </div>
            ))}
          </div>
        </div>
      )}
    </section>
  );
}

export default Estadisticas;
