export type FieldKind = 'completo' | 'medio' | 'areas' | 'sin-marcas' | 'cuadrado' | 'rectangulo' | 'triangulo' | 'circulo' | 'pentagono' | 'hexagono' | 'octogono';
export type ElementKind = 'ficha' | 'jugador' | 'balon' | 'porteria' | 'miniporteria' | 'valla' | 'pica' | 'cono' | 'chino' | 'muneco' | 'cuadrado' | 'rectangulo' | 'triangulo' | 'circulo' | 'pentagono' | 'hexagono' | 'octogono' | 'linea' | 'curva' | 'texto';
export type EditorElement = {
  id: string;
  kind: ElementKind;
  x: number;
  y: number;
  size: number;
  rotation: number;
  flipX: boolean;
  flipY: boolean;
  color: string;
  secondColor: string;
  text: string;
  dashed: boolean;
};
export type Scene = { id: string; name: string; field: FieldKind; surface: 'verde' | 'blanco'; elements: EditorElement[] };
export type TaskProject = { id: string; name: string; transitionSeconds: number; scenes: Scene[] };

export const WIDTH = 1000;
export const HEIGHT = 650;
export const fields: { value: FieldKind; label: string }[] = [
  { value: 'completo', label: 'Campo completo' }, { value: 'medio', label: 'Medio campo' },
  { value: 'areas', label: 'Dos áreas enfrentadas' }, { value: 'sin-marcas', label: 'Sin marcar' },
  { value: 'cuadrado', label: 'Cuadrado' }, { value: 'rectangulo', label: 'Rectángulo' },
  { value: 'triangulo', label: 'Triángulo' }, { value: 'circulo', label: 'Círculo' },
  { value: 'pentagono', label: 'Pentágono' }, { value: 'hexagono', label: 'Hexágono' },
  { value: 'octogono', label: 'Octógono' },
];

// Equipaciones principales de referencia de la temporada 2025-26.
export const teams = [
  ['Athletic Club', '#e52329', '#ffffff'], ['Atlético de Madrid', '#ed2633', '#ffffff'],
  ['FC Barcelona', '#a50044', '#004d98'], ['Real Betis', '#008b50', '#ffffff'],
  ['Celta', '#8ac3e9', '#ffffff'], ['Elche', '#ffffff', '#168b50'],
  ['Espanyol', '#1464b4', '#ffffff'], ['Getafe', '#1453a4', '#1453a4'],
  ['Girona', '#e83333', '#ffffff'], ['Levante', '#9c1749', '#183a82'],
  ['Mallorca', '#d31920', '#161616'], ['Osasuna', '#c8172c', '#192d63'],
  ['Rayo Vallecano', '#ffffff', '#df1f27'], ['Real Madrid', '#ffffff', '#ffffff'],
  ['Real Oviedo', '#164f9c', '#164f9c'], ['Real Sociedad', '#1768b6', '#ffffff'],
  ['Sevilla', '#ffffff', '#e82b31'], ['Valencia', '#ffffff', '#171717'],
  ['Villarreal', '#f7e21b', '#f7e21b'], ['Alavés', '#1760aa', '#ffffff'],
] as const;

export function newId() {
  return crypto.randomUUID();
}

export function newProject(): TaskProject {
  return { id: newId(), name: '', transitionSeconds: 2, scenes: [{ id: newId(), name: 'Escena 1', field: 'completo', surface: 'verde', elements: [] }] };
}

function polygon(ctx: CanvasRenderingContext2D, sides: number, rx: number, ry: number) {
  ctx.beginPath();
  for (let i = 0; i < sides; i++) {
    const a = -Math.PI / 2 + i * Math.PI * 2 / sides;
    const x = Math.cos(a) * rx;
    const y = Math.sin(a) * ry;
    if (i === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
  }
  ctx.closePath();
}

function shape(ctx: CanvasRenderingContext2D, kind: string, w: number, h: number) {
  ctx.beginPath();
  if (kind === 'circulo') ctx.ellipse(0, 0, w / 2, h / 2, 0, 0, Math.PI * 2);
  else if (kind === 'cuadrado' || kind === 'rectangulo') ctx.rect(-w / 2, -h / 2, w, h);
  else polygon(ctx, ({ triangulo: 3, pentagono: 5, hexagono: 6, octogono: 8 } as Record<string, number>)[kind] || 4, w / 2, h / 2);
}

function drawField(ctx: CanvasRenderingContext2D, scene: Scene) {
  ctx.fillStyle = scene.surface === 'verde' ? '#3d9952' : '#ffffff';
  ctx.fillRect(0, 0, WIDTH, HEIGHT);
  if (scene.surface === 'verde') {
    ctx.fillStyle = 'rgba(255,255,255,.07)';
    for (let x = 0; x < WIDTH; x += 200) ctx.fillRect(x, 0, 100, HEIGHT);
  }
  if (scene.field === 'sin-marcas') return;
  ctx.strokeStyle = scene.surface === 'verde' ? '#ffffff' : '#333333';
  ctx.lineWidth = 3;
  ctx.save();
  if (!['completo', 'medio', 'areas'].includes(scene.field)) {
    ctx.translate(WIDTH / 2, HEIGHT / 2);
    const round = scene.field === 'circulo';
    const square = scene.field === 'cuadrado' || round;
    shape(ctx, scene.field, square ? 540 : 850, 540);
    ctx.stroke();
    ctx.restore();
    return;
  }
  const left = 40, top = 40, w = 920, h = 570;
  ctx.strokeRect(left, top, w, h);
  if (scene.field === 'completo') {
    ctx.beginPath(); ctx.moveTo(500, top); ctx.lineTo(500, top + h); ctx.stroke();
    ctx.beginPath(); ctx.arc(500, 325, 85, 0, Math.PI * 2); ctx.stroke();
  } else if (scene.field === 'medio') {
    ctx.beginPath(); ctx.arc(left, 325, 85, -Math.PI / 2, Math.PI / 2); ctx.stroke();
  }
  if (scene.field !== 'medio') {
    ctx.strokeRect(left, 180, 145, 290); ctx.strokeRect(left, 250, 55, 150);
  }
  ctx.strokeRect(left + w - 145, 180, 145, 290);
  ctx.strokeRect(left + w - 55, 250, 55, 150);
  ctx.restore();
}

function drawElement(ctx: CanvasRenderingContext2D, item: EditorElement) {
  ctx.save();
  ctx.translate(item.x, item.y);
  ctx.rotate(item.rotation * Math.PI / 180);
  ctx.scale(item.size * (item.flipX ? -1 : 1), item.size * (item.flipY ? -1 : 1));
  ctx.lineWidth = 3;
  ctx.strokeStyle = item.color;
  ctx.fillStyle = item.color;
  ctx.setLineDash(item.dashed ? [10, 7] : []);
  const k = item.kind;
  if (k === 'ficha') {
    ctx.beginPath(); ctx.arc(0, 0, 22, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = item.secondColor; ctx.lineWidth = 5; ctx.stroke();
    if (item.text) { ctx.fillStyle = '#ffffff'; ctx.strokeStyle = '#222'; ctx.lineWidth = 3; ctx.font = 'bold 19px sans-serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.strokeText(item.text, 0, 1); ctx.fillText(item.text, 0, 1); }
  } else if (k === 'jugador') {
    ctx.setLineDash([]);
    ctx.fillStyle = '#e5b48d'; ctx.beginPath(); ctx.arc(0, -26, 10, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = '#202632'; ctx.lineWidth = 6; ctx.beginPath(); ctx.moveTo(-7, 18); ctx.lineTo(-11, 38); ctx.moveTo(7, 18); ctx.lineTo(11, 38); ctx.stroke();
    ctx.fillStyle = item.color; ctx.fillRect(-15, -15, 30, 34);
    ctx.fillStyle = item.secondColor; ctx.fillRect(-4, -15, 8, 34);
    ctx.strokeStyle = item.color; ctx.lineWidth = 8; ctx.beginPath(); ctx.moveTo(-13, -10); ctx.lineTo(-23, 8); ctx.moveTo(13, -10); ctx.lineTo(23, 8); ctx.stroke();
    if (item.text) { ctx.font = 'bold 13px sans-serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillStyle = '#ffffff'; ctx.strokeStyle = '#222'; ctx.lineWidth = 3; ctx.strokeText(item.text, 0, 3); ctx.fillText(item.text, 0, 3); }
  } else if (k === 'balon') {
    ctx.fillStyle = '#fff'; ctx.strokeStyle = '#222'; ctx.beginPath(); ctx.arc(0, 0, 14, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
    ctx.fillStyle = '#222'; polygon(ctx, 5, 6, 6); ctx.fill();
  } else if (k === 'porteria' || k === 'miniporteria') {
    ctx.strokeStyle = '#303947'; ctx.lineWidth = 4;
    const w = k === 'porteria' ? 100 : 55;
    ctx.strokeRect(-w / 2, -16, w, 32);
    ctx.lineWidth = 1; for (let x = -w / 2 + 10; x < w / 2; x += 10) { ctx.beginPath(); ctx.moveTo(x, -16); ctx.lineTo(x, 16); ctx.stroke(); }
  } else if (k === 'valla') {
    ctx.lineWidth = 5; ctx.beginPath(); ctx.moveTo(-30, 10); ctx.lineTo(-30, -10); ctx.lineTo(30, -10); ctx.lineTo(30, 10); ctx.stroke();
  } else if (k === 'pica') {
    ctx.lineWidth = 7; ctx.beginPath(); ctx.moveTo(0, -30); ctx.lineTo(0, 30); ctx.stroke();
  } else if (k === 'cono') {
    ctx.beginPath(); ctx.moveTo(0, -24); ctx.lineTo(20, 20); ctx.lineTo(-20, 20); ctx.closePath(); ctx.fill(); ctx.strokeStyle = '#fff'; ctx.lineWidth = 3; ctx.beginPath(); ctx.moveTo(-11, 5); ctx.lineTo(11, 5); ctx.stroke();
  } else if (k === 'chino') {
    ctx.beginPath(); ctx.ellipse(0, 0, 22, 10, 0, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = '#fff'; ctx.lineWidth = 2; ctx.stroke();
  } else if (k === 'muneco') {
    ctx.beginPath(); ctx.arc(0, -20, 9, 0, Math.PI * 2); ctx.fill(); ctx.fillRect(-13, -10, 26, 35);
    ctx.lineWidth = 6; ctx.beginPath(); ctx.moveTo(-24, 0); ctx.lineTo(24, 0); ctx.moveTo(-9, 25); ctx.lineTo(-15, 38); ctx.moveTo(9, 25); ctx.lineTo(15, 38); ctx.stroke();
  } else if (k === 'linea' || k === 'curva') {
    ctx.lineWidth = 4; ctx.beginPath(); ctx.moveTo(-65, 0);
    if (k === 'curva') ctx.quadraticCurveTo(0, -65, 65, 0); else ctx.lineTo(65, 0);
    ctx.stroke();
  } else if (k === 'texto') {
    ctx.font = 'bold 24px sans-serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillText(item.text || 'Texto', 0, 0);
  } else {
    const square = k === 'cuadrado' || k === 'circulo';
    shape(ctx, k, square ? 90 : 130, 90); ctx.stroke();
  }
  ctx.restore();
}

export function drawScene(ctx: CanvasRenderingContext2D, scene: Scene, selectedId?: string | null) {
  ctx.clearRect(0, 0, WIDTH, HEIGHT);
  drawField(ctx, scene);
  for (const item of scene.elements) {
    drawElement(ctx, item);
    if (selectedId === item.id) {
      ctx.save(); ctx.strokeStyle = '#ffdb4d'; ctx.lineWidth = 2; ctx.setLineDash([6, 4]);
      ctx.strokeRect(item.x - 42 * item.size, item.y - 42 * item.size, 84 * item.size, 84 * item.size); ctx.restore();
    }
  }
}

export function interpolateScenes(a: Scene, b: Scene, progress: number): Scene {
  const t = Math.max(0, Math.min(1, progress));
  const from = new Map(a.elements.map((item) => [item.id, item]));
  const to = new Map(b.elements.map((item) => [item.id, item]));
  const base = t < 0.5 ? a : b;
  return { ...base, elements: base.elements.map((item) => {
    const start = from.get(item.id), end = to.get(item.id);
    if (!start || !end) return item;
    return { ...item, x: start.x + (end.x - start.x) * t, y: start.y + (end.y - start.y) * t, size: start.size + (end.size - start.size) * t, rotation: start.rotation + (end.rotation - start.rotation) * t };
  }) };
}
