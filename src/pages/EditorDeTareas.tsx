import { useEffect, useReducer, useRef, useState, type PointerEvent } from 'react';
import { supabase } from '../lib/supabaseClient';
import { drawScene, duplicateElement, editProject, fields, HEIGHT, interpolateScenes, newId, newProject, teams, undoProject, WIDTH, type EditorElement, type ElementKind, type FieldKind, type ProjectHistory, type Scene, type TaskProject } from '../lib/taskEditor';
import './EditorDeTareas.css';

const PREFIX = 'task_editor_v1:';
const materials: { value: ElementKind; label: string }[] = [
  { value: 'balon', label: 'Balón' }, { value: 'porteria', label: 'Portería' },
  { value: 'miniporteria', label: 'Miniportería' }, { value: 'valla', label: 'Valla' },
  { value: 'pica', label: 'Pica' }, { value: 'cono', label: 'Cono' },
  { value: 'chino', label: 'Chino' }, { value: 'muneco', label: 'Muñeco hinchable' },
];
const drawings: { value: ElementKind; label: string }[] = [
  ...fields.filter((field) => ['cuadrado', 'rectangulo', 'triangulo', 'circulo', 'pentagono', 'hexagono', 'octogono'].includes(field.value)).map((field) => ({ value: field.value as ElementKind, label: field.label })),
  { value: 'linea', label: 'Línea recta' }, { value: 'curva', label: 'Línea curva' }, { value: 'flecha', label: 'Flecha' }, { value: 'texto', label: 'Texto' },
];
type SavedProject = { project: TaskProject; updatedAt: string };
type HistoryAction =
  | { type: 'edit'; update: (project: TaskProject) => TaskProject; record: boolean }
  | { type: 'undo' }
  | { type: 'reset'; project: TaskProject };

function historyReducer(state: ProjectHistory, action: HistoryAction): ProjectHistory {
  if (action.type === 'reset') return { current: action.project, past: [] };
  if (action.type === 'undo') return undoProject(state);
  return editProject(state, action.update, action.record);
}

function download(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = filename;
  anchor.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function filename(name: string) {
  return (name.trim() || 'tarea').replace(/[<>:"/\\|?*\x00-\x1f]/g, '-');
}

function EditorDeTareas() {
  const [history, dispatch] = useReducer(historyReducer, undefined, () => ({ current: newProject(), past: [] }));
  const project = history.current;
  const [sceneIndex, setSceneIndex] = useState(0);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [saved, setSaved] = useState<SavedProject[]>([]);
  const [savedVersion, setSavedVersion] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [loading, setLoading] = useState(true);
  const [message, setMessage] = useState('');
  const [team, setTeam] = useState(0);
  const [goalkeeper, setGoalkeeper] = useState(false);
  const [playerKind, setPlayerKind] = useState<'ficha' | 'jugador'>('ficha');
  const [number, setNumber] = useState('');
  const [material, setMaterial] = useState<ElementKind>('balon');
  const [drawing, setDrawing] = useState<ElementKind>('linea');
  const [color, setColor] = useState('#f6d629');
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const dragRef = useRef<{ id: string; dx: number; dy: number; x: number; y: number; moved: boolean } | null>(null);
  const scene = project.scenes[sceneIndex];
  const selected = scene.elements.find((item) => item.id === selectedId);

  useEffect(() => {
    let active = true;
    async function load() {
      const { data, error } = await supabase.from('shared_state').select('key, value, updated_at').like('key', 'task%');
      if (!active) return;
      if (error) setMessage(`No se pudieron cargar las tareas compartidas: ${error.message}`);
      else setSaved((data || []).filter((row) => row.key.startsWith(PREFIX) && row.value && Array.isArray(row.value.scenes) && row.value.scenes.length > 0).map((row) => ({ project: row.value as TaskProject, updatedAt: row.updated_at as string })));
      setLoading(false);
    }
    void load();
    return () => { active = false; };
  }, []);

  useEffect(() => {
    if (busy) return;
    const ctx = canvasRef.current?.getContext('2d');
    if (ctx) drawScene(ctx, scene, selectedId);
  }, [scene, selectedId, busy]);

  function setProject(update: TaskProject | ((current: TaskProject) => TaskProject), record = true) {
    dispatch({ type: 'edit', update: typeof update === 'function' ? update : () => update, record });
  }

  function resetProject(value: TaskProject) {
    dispatch({ type: 'reset', project: value });
  }

  function undo() {
    const previous = history.past[history.past.length - 1];
    if (!previous) return;
    dispatch({ type: 'undo' });
    setSceneIndex(Math.min(sceneIndex, previous.scenes.length - 1));
    setSelectedId(null);
  }

  function updateScene(update: (value: Scene) => Scene, record = true) {
    setProject((current) => ({ ...current, scenes: current.scenes.map((item, index) => index === sceneIndex ? update(item) : item) }), record);
  }

  function updateElement(id: string, patch: Partial<EditorElement>, record = true) {
    updateScene((current) => ({ ...current, elements: current.elements.map((item) => item.id === id ? { ...item, ...patch } : item) }), record);
  }

  function addElement(kind: ElementKind) {
    const kit = teams[team];
    const item: EditorElement = {
      id: newId(), kind, x: WIDTH / 2, y: HEIGHT / 2, size: 1, rotation: 0,
      flipX: false, flipY: false,
      color: kind === 'ficha' || kind === 'jugador' ? (goalkeeper ? '#ffb500' : kit[1]) : color,
      secondColor: kind === 'ficha' || kind === 'jugador' ? (goalkeeper ? '#202632' : kit[2]) : '#ffffff',
      text: kind === 'ficha' || kind === 'jugador' ? number : kind === 'texto' ? 'Texto' : '',
      dashed: false,
    };
    updateScene((current) => ({ ...current, elements: [...current.elements, item] }));
    setSelectedId(item.id);
  }

  function canvasPoint(event: PointerEvent<HTMLCanvasElement>) {
    const rect = event.currentTarget.getBoundingClientRect();
    return { x: Math.max(0, Math.min(WIDTH, (event.clientX - rect.left) * WIDTH / rect.width)), y: Math.max(0, Math.min(HEIGHT, (event.clientY - rect.top) * HEIGHT / rect.height)) };
  }

  function pointerDown(event: PointerEvent<HTMLCanvasElement>) {
    if (busy) return;
    const point = canvasPoint(event);
    const hit = [...scene.elements].reverse().find((item) => {
      const radius = (['linea', 'curva', 'flecha', 'rectangulo', 'triangulo', 'pentagono', 'hexagono', 'octogono', 'texto', 'porteria'].includes(item.kind) ? 75 : 40) * item.size;
      return Math.abs(item.x - point.x) <= radius && Math.abs(item.y - point.y) <= radius;
    });
    setSelectedId(hit?.id || null);
    if (hit) {
      dragRef.current = { id: hit.id, dx: hit.x - point.x, dy: hit.y - point.y, x: hit.x, y: hit.y, moved: false };
      event.currentTarget.setPointerCapture(event.pointerId);
    }
  }

  function pointerMove(event: PointerEvent<HTMLCanvasElement>) {
    if (!dragRef.current || busy) return;
    const point = canvasPoint(event);
    const drag = dragRef.current;
    const x = Math.max(0, Math.min(WIDTH, point.x + drag.dx));
    const y = Math.max(0, Math.min(HEIGHT, point.y + drag.dy));
    if (x === drag.x && y === drag.y) return;
    updateElement(drag.id, { x, y }, !drag.moved);
    drag.x = x; drag.y = y; drag.moved = true;
  }

  async function saveProject() {
    if (!project.name.trim()) { setMessage('Escribe un nombre antes de guardar la tarea.'); return; }
    setBusy(true); setMessage('');
    const key = PREFIX + project.id;
    const updatedAt = new Date().toISOString();
    const query = savedVersion
      ? supabase.from('shared_state').update({ value: project, updated_at: updatedAt }).eq('key', key).eq('updated_at', savedVersion)
      : supabase.from('shared_state').insert({ key, value: project, updated_at: updatedAt });
    const { data, error } = await query.select('updated_at');
    if (error) setMessage(`No se pudo guardar: ${error.message}`);
    else if (!data?.length) setMessage('Esta tarea ha cambiado en otro dispositivo. Vuelve a cargarla antes de guardar para evitar sobrescribir cambios.');
    else {
      const version = data[0].updated_at as string;
      setSavedVersion(version);
      setSaved((items) => [...items.filter((item) => item.project.id !== project.id), { project, updatedAt: version }]);
      setMessage('Tarea guardada y compartida.');
    }
    setBusy(false);
  }

  async function refreshProjects() {
    setLoading(true); setMessage('');
    const { data, error } = await supabase.from('shared_state').select('key, value, updated_at').like('key', 'task%');
    if (error) setMessage(`No se pudieron actualizar las tareas: ${error.message}`);
    else setSaved((data || []).filter((row) => row.key.startsWith(PREFIX) && row.value && Array.isArray(row.value.scenes) && row.value.scenes.length > 0).map((row) => ({ project: row.value as TaskProject, updatedAt: row.updated_at as string })));
    setLoading(false);
  }

  function openProject(id: string) {
    if (!id) return;
    const item = saved.find((entry) => entry.project.id === id);
    if (!item || !window.confirm('Se sustituirá la tarea abierta. ¿Continuar?')) return;
    resetProject(item.project); setSavedVersion(item.updatedAt); setSceneIndex(0); setSelectedId(null); setMessage('');
  }

  async function removeProject() {
    if (!savedVersion || !window.confirm('¿Eliminar esta tarea compartida? Esta acción no se puede deshacer.')) return;
    setBusy(true);
    const { data, error } = await supabase.from('shared_state').update({ value: { deleted: true }, updated_at: new Date().toISOString() }).eq('key', PREFIX + project.id).eq('updated_at', savedVersion).select('key');
    if (error) setMessage(`No se pudo eliminar: ${error.message}`);
    else if (!data?.length) setMessage('La tarea ha cambiado o ya no existe. Actualiza la lista antes de eliminarla.');
    else {
      setSaved((items) => items.filter((item) => item.project.id !== project.id));
      resetProject(newProject()); setSavedVersion(null); setSceneIndex(0); setSelectedId(null); setMessage('Tarea eliminada.');
    }
    setBusy(false);
  }

  function addScene() {
    const copy: Scene = { ...scene, id: newId(), name: `Escena ${project.scenes.length + 1}`, elements: scene.elements.map((item) => ({ ...item })) };
    setProject((current) => ({ ...current, scenes: [...current.scenes, copy] }));
    setSceneIndex(project.scenes.length); setSelectedId(null);
  }

  function removeScene() {
    if (project.scenes.length <= 1 || !window.confirm('¿Eliminar esta escena?')) return;
    setProject((current) => ({ ...current, scenes: current.scenes.filter((_, index) => index !== sceneIndex) }));
    setSceneIndex(Math.max(0, sceneIndex - 1)); setSelectedId(null);
  }

  async function animate(ctx: CanvasRenderingContext2D) {
    const scenes = project.scenes;
    const segment = project.transitionSeconds * 1000;
    const total = Math.max(1, scenes.length - 1) * segment;
    await new Promise<void>((resolve) => {
      let start: number | null = null;
      function frame(now: number) {
        if (start === null) start = now;
        const elapsed = Math.min(now - start, total);
        const index = Math.min(Math.floor(elapsed / segment), scenes.length - 2);
        drawScene(ctx, scenes.length === 1 ? scenes[0] : interpolateScenes(scenes[index], scenes[index + 1], (elapsed - index * segment) / segment));
        if (elapsed < total) requestAnimationFrame(frame); else resolve();
      }
      requestAnimationFrame(frame);
    });
  }

  async function holdFrame(ctx: CanvasRenderingContext2D, frame: Scene, milliseconds: number) {
    await new Promise<void>((resolve) => {
      let start: number | null = null;
      function render(now: number) {
        if (start === null) start = now;
        drawScene(ctx, frame);
        if (now - start < milliseconds) requestAnimationFrame(render); else resolve();
      }
      requestAnimationFrame(render);
    });
  }

  async function play() {
    const ctx = canvasRef.current?.getContext('2d');
    if (!ctx) { setMessage('No se pudo iniciar el lienzo.'); return; }
    setBusy(true); setMessage('Reproduciendo secuencia…');
    try { await animate(ctx); setMessage('Reproducción terminada.'); }
    catch (error) { setMessage(`No se pudo reproducir: ${String(error)}`); }
    finally { setBusy(false); }
  }

  function exportImage() {
    const canvas = canvasRef.current;
    const ctx = canvas?.getContext('2d');
    if (!canvas || !ctx) { setMessage('No se pudo exportar la imagen.'); return; }
    drawScene(ctx, scene);
    canvas.toBlob((blob) => {
      if (blob) download(blob, `${filename(project.name)}-${filename(scene.name)}.png`);
      else setMessage('No se pudo generar la imagen PNG.');
      drawScene(ctx, scene, selectedId);
    }, 'image/png');
  }

  async function exportVideo() {
    const canvas = canvasRef.current;
    const ctx = canvas?.getContext('2d');
    if (!canvas || !ctx || typeof MediaRecorder === 'undefined' || !canvas.captureStream) { setMessage('Este navegador no permite grabar la secuencia en MP4.'); return; }
    const mime = ['video/mp4;codecs=avc1', 'video/mp4'].find((type) => MediaRecorder.isTypeSupported(type));
    if (!mime) { setMessage('Este navegador no admite grabación MP4. Prueba otro navegador compatible.'); return; }
    setBusy(true); setMessage('Grabando vídeo en tiempo real…');
    let stream: MediaStream | null = null;
    try {
      drawScene(ctx, project.scenes[0]);
      stream = canvas.captureStream(30);
      const recorder = new MediaRecorder(stream, { mimeType: mime });
      const chunks: Blob[] = [];
      const result = new Promise<{ blob?: Blob; error?: Error }>((resolve) => {
        recorder.ondataavailable = (event) => { if (event.data.size) chunks.push(event.data); };
        recorder.onerror = () => resolve({ error: new Error('Falló la grabación del vídeo.') });
        recorder.onstop = () => resolve(chunks.length ? { blob: new Blob(chunks, { type: 'video/mp4' }) } : { error: new Error('El vídeo generado está vacío.') });
      });
      recorder.start();
      try {
        await holdFrame(ctx, project.scenes[0], 500);
        await animate(ctx);
        await holdFrame(ctx, project.scenes[project.scenes.length - 1], 500);
      } finally { if (recorder.state !== 'inactive') recorder.stop(); }
      const recorded = await result;
      if (recorded.error || !recorded.blob) throw recorded.error || new Error('El vídeo generado está vacío.');
      download(recorded.blob, `${filename(project.name)}.mp4`);
      setMessage('Vídeo MP4 exportado.');
    } catch (error) { setMessage(`No se pudo exportar el vídeo: ${error instanceof Error ? error.message : String(error)}`); }
    finally { stream?.getTracks().forEach((track) => track.stop()); setBusy(false); }
  }

  return (
    <div className="task-editor page-section">
      <header><h1>Editor de tareas</h1><p>Diseña escenas, mueve los elementos y crea una secuencia de entrenamiento.</p></header>
      <div className="task-project-bar">
        <label>Nombre de la tarea<input value={project.name} disabled={busy} onChange={(event) => setProject({ ...project, name: event.target.value })} placeholder="Nombre de la tarea" /></label>
        <label>Abrir tarea compartida<select value="" disabled={busy || loading} onChange={(event) => openProject(event.target.value)}><option value="">{loading ? 'Cargando…' : 'Selecciona una tarea'}</option>{saved.map((item) => <option key={item.project.id} value={item.project.id}>{item.project.name}</option>)}</select></label>
        <button disabled={busy || loading} onClick={() => void refreshProjects()}>Actualizar lista</button>
        <button disabled={busy} onClick={() => { if (window.confirm('Se sustituirá la tarea abierta. ¿Continuar?')) { resetProject(newProject()); setSavedVersion(null); setSceneIndex(0); setSelectedId(null); setMessage(''); } }}>Nueva tarea</button>
        <button disabled={busy || loading} onClick={() => void saveProject()}>Guardar</button>
        <button disabled={busy || !savedVersion} onClick={() => void removeProject()}>Eliminar tarea</button>
      </div>
      <p className="task-editor-notice">Las tareas se comparten mediante el sistema actual de la aplicación; la restricción por rol solo se aplica a la interfaz.</p>
      {message && <p className="task-editor-message" role="status">{message}</p>}
      <div className="task-editor-layout">
        <aside className="task-editor-tools">
          <fieldset disabled={busy}>
            <legend>Campo</legend>
            <label>Tipo<select value={scene.field} onChange={(event) => updateScene((s) => ({ ...s, field: event.target.value as FieldKind }))}>{fields.map((field) => <option key={field.value} value={field.value}>{field.label}</option>)}</select></label>
            <label>Superficie<select value={scene.surface} onChange={(event) => updateScene((s) => ({ ...s, surface: event.target.value as Scene['surface'] }))}><option value="verde">Verde con franjas</option><option value="blanco">Blanco</option></select></label>
          </fieldset>
          <fieldset disabled={busy}>
            <legend>Jugadores</legend>
            <label>Representación<select value={playerKind} onChange={(event) => setPlayerKind(event.target.value as 'ficha' | 'jugador')}><option value="ficha">Ficha circular</option><option value="jugador">Jugador</option></select></label>
            <label>Equipo<select value={team} onChange={(event) => setTeam(Number(event.target.value))}>{teams.map((item, index) => <option key={item[0]} value={index}>{item[0]}</option>)}</select></label>
            <label>Número opcional<input value={number} maxLength={3} onChange={(event) => setNumber(event.target.value)} /></label>
            <label className="task-check"><input type="checkbox" checked={goalkeeper} onChange={(event) => setGoalkeeper(event.target.checked)} /> Portero (equipación distinta)</label>
            <button type="button" onClick={() => addElement(playerKind)}>Añadir jugador</button>
            <small>Colores principales de referencia 2025-26.</small>
          </fieldset>
          <fieldset disabled={busy}>
            <legend>Material y dibujo</legend>
            <label>Color<input type="color" value={color} onChange={(event) => setColor(event.target.value)} /></label>
            <label>Material<select value={material} onChange={(event) => setMaterial(event.target.value as ElementKind)}>{materials.map((item) => <option key={item.value} value={item.value}>{item.label}</option>)}</select></label>
            <button type="button" onClick={() => addElement(material)}>Añadir material</button>
            <label>Figura o anotación<select value={drawing} onChange={(event) => setDrawing(event.target.value as ElementKind)}>{drawings.map((item) => <option key={item.value} value={item.value}>{item.label}</option>)}</select></label>
            <button type="button" onClick={() => addElement(drawing)}>Añadir figura</button>
          </fieldset>
        </aside>
        <div className="task-editor-workspace">
          <div className="task-workspace-toolbar">
            <strong>Pizarra táctica</strong>
            <button type="button" disabled={busy || history.past.length === 0} onClick={undo} title="Deshacer el último cambio">↶ Deshacer</button>
          </div>
          <canvas ref={canvasRef} width={WIDTH} height={HEIGHT} aria-label="Campo de entrenamiento. Selecciona y arrastra los elementos." onPointerDown={pointerDown} onPointerMove={pointerMove} onPointerUp={() => { dragRef.current = null; }} onPointerCancel={() => { dragRef.current = null; }} />
          <p>Selecciona y arrastra los elementos dentro del campo. Duplica una escena para conservar sus elementos y cambiar sus posiciones.</p>
          <div className="task-scenes">
            {project.scenes.map((item, index) => <button key={item.id} disabled={busy} className={index === sceneIndex ? 'active' : ''} onClick={() => { setSceneIndex(index); setSelectedId(null); }}>{item.name}</button>)}
            <button disabled={busy} onClick={addScene}>+ Duplicar escena</button>
            <button disabled={busy || project.scenes.length === 1} onClick={removeScene}>Eliminar escena</button>
          </div>
          <div className="task-export">
            <label>Nombre de escena<input disabled={busy} value={scene.name} onChange={(event) => updateScene((s) => ({ ...s, name: event.target.value }))} /></label>
            <label>Segundos por transición<select disabled={busy} value={project.transitionSeconds} onChange={(event) => setProject({ ...project, transitionSeconds: Number(event.target.value) })}>{[0.5, 1, 2, 3, 5, 10, 15, 30].map((seconds) => <option key={seconds} value={seconds}>{seconds}</option>)}</select></label>
            <button disabled={busy} onClick={() => void play()}>▶ Reproducir</button>
            <button disabled={busy} onClick={exportImage}>Exportar escena PNG</button>
            <button disabled={busy} onClick={() => void exportVideo()}>Exportar secuencia MP4</button>
          </div>
        </div>
        <aside className="task-editor-properties">
          <h2>Elemento seleccionado</h2>
          {selected ? <fieldset disabled={busy}>
            <label>Tamaño <input type="range" min="0.3" max="3" step="0.1" value={selected.size} onChange={(event) => updateElement(selected.id, { size: Number(event.target.value) })} /></label>
            <label>Giro: {selected.rotation}° <input type="range" min="-180" max="180" value={selected.rotation} onChange={(event) => updateElement(selected.id, { rotation: Number(event.target.value) })} /></label>
            <label>Posición horizontal<input type="number" min="0" max={WIDTH} value={Math.round(selected.x)} onChange={(event) => updateElement(selected.id, { x: Math.max(0, Math.min(WIDTH, Number(event.target.value))) })} /></label>
            <label>Posición vertical<input type="number" min="0" max={HEIGHT} value={Math.round(selected.y)} onChange={(event) => updateElement(selected.id, { y: Math.max(0, Math.min(HEIGHT, Number(event.target.value))) })} /></label>
            <label className="task-check"><input type="checkbox" checked={selected.flipX} onChange={(event) => updateElement(selected.id, { flipX: event.target.checked })} /> Voltear horizontalmente</label>
            <label className="task-check"><input type="checkbox" checked={selected.flipY} onChange={(event) => updateElement(selected.id, { flipY: event.target.checked })} /> Voltear verticalmente</label>
            <label>Color principal<input type="color" value={selected.color} onChange={(event) => updateElement(selected.id, { color: event.target.value })} /></label>
            {(selected.kind === 'ficha' || selected.kind === 'jugador') && <label>Color secundario<input type="color" value={selected.secondColor} onChange={(event) => updateElement(selected.id, { secondColor: event.target.value })} /></label>}
            {(selected.kind === 'texto' || selected.kind === 'ficha' || selected.kind === 'jugador') && <label>{selected.kind === 'texto' ? 'Texto' : 'Número'}<input value={selected.text} maxLength={selected.kind === 'texto' ? 100 : 3} onChange={(event) => updateElement(selected.id, { text: event.target.value })} /></label>}
            {(selected.kind === 'linea' || selected.kind === 'curva' || selected.kind === 'flecha') && <label>Estilo de línea<select value={selected.dashed ? 'discontinua' : 'continua'} onChange={(event) => updateElement(selected.id, { dashed: event.target.value === 'discontinua' })}><option value="continua">Continua</option><option value="discontinua">Discontinua</option></select></label>}
            <button type="button" onClick={() => { const copy = duplicateElement(selected); updateScene((s) => ({ ...s, elements: [...s.elements, copy] })); setSelectedId(copy.id); }}>Duplicar elemento</button>
            <button type="button" onClick={() => { updateScene((s) => ({ ...s, elements: s.elements.filter((item) => item.id !== selected.id) })); setSelectedId(null); }}>Eliminar elemento</button>
          </fieldset> : <p>Selecciona un elemento del campo para editarlo.</p>}
        </aside>
      </div>
    </div>
  );
}

export default EditorDeTareas;
