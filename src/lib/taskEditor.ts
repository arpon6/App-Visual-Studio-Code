export type FieldKind = 'completo' | 'medio' | 'areas' | 'sin-marcas' | 'cuadrado' | 'rectangulo' | 'triangulo' | 'circulo' | 'pentagono' | 'hexagono' | 'octogono';
export type ElementKind = 'ficha' | 'jugador' | 'balon' | 'porteria' | 'miniporteria' | 'valla' | 'pica' | 'cono' | 'chino' | 'muneco' | 'cuadrado' | 'rectangulo' | 'triangulo' | 'circulo' | 'pentagono' | 'hexagono' | 'octogono' | 'linea' | 'curva' | 'flecha' | 'texto';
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
export type ProjectHistory = { current: TaskProject; past: TaskProject[] };

export function editProject(history: ProjectHistory, update: (project: TaskProject) => TaskProject, record = true): ProjectHistory {
  const next = update(history.current);
  if (next === history.current) return history;
  return { current: next, past: record ? [...history.past.slice(-99), history.current] : history.past };
}

export function undoProject(history: ProjectHistory): ProjectHistory {
  if (!history.past.length) return history;
  return { current: history.past[history.past.length - 1], past: history.past.slice(0, -1) };
}

export function duplicateElement(item: EditorElement): EditorElement {
  return { ...item, id: newId(), x: item.x > WIDTH - 40 ? item.x - 30 : item.x + 30, y: item.y > HEIGHT - 40 ? item.y - 30 : item.y + 30 };
}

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
  ctx.fillStyle = scene.surface === 'verde' ? 'rgba(255,255,255,.07)' : '#f1f3f2';
  for (let x = 0; x < WIDTH; x += 200) ctx.fillRect(x, 0, 100, HEIGHT);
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
  const right = left + w, bottom = top + h, centerY = top + h / 2;
  ctx.strokeRect(left, top, w, h);
  if (scene.field === 'completo') {
    ctx.beginPath(); ctx.moveTo(500, top); ctx.lineTo(500, top + h); ctx.stroke();
    ctx.beginPath(); ctx.arc(500, 325, 85, 0, Math.PI * 2); ctx.stroke();
    ctx.fillStyle = ctx.strokeStyle;
    ctx.beginPath(); ctx.arc(500, centerY, 3.5, 0, Math.PI * 2); ctx.fill();
  } else if (scene.field === 'medio') {
    ctx.beginPath(); ctx.arc(left, 325, 85, -Math.PI / 2, Math.PI / 2); ctx.stroke();
  }
  const depth = scene.field === 'areas' ? w / 2 : 145;
  const areaHeight = scene.field === 'areas' ? 460 : 290;
  const goalDepth = depth / 3;
  const goalHeight = scene.field === 'areas' ? 210 : 150;
  const spotDistance = depth * 11 / 16.5;
  const arcRadius = depth * 9.15 / 16.5 * (scene.field === 'areas' ? 0.85 : 1);
  const arcAngle = Math.acos((depth - spotDistance) / arcRadius);
  const drawPenaltyArea = (side: 'left' | 'right') => {
    const isLeft = side === 'left';
    const goalLine = isLeft ? left : right;
    const spot = goalLine + (isLeft ? spotDistance : -spotDistance);
    ctx.strokeRect(isLeft ? left : right - depth, centerY - areaHeight / 2, depth, areaHeight);
    ctx.strokeRect(isLeft ? left : right - goalDepth, centerY - goalHeight / 2, goalDepth, goalHeight);
    ctx.fillStyle = ctx.strokeStyle;
    ctx.beginPath(); ctx.arc(spot, centerY, 3.5, 0, Math.PI * 2); ctx.fill();
    ctx.beginPath();
    ctx.arc(spot, centerY, arcRadius, isLeft ? -arcAngle : Math.PI - arcAngle, isLeft ? arcAngle : Math.PI + arcAngle);
    ctx.stroke();
  };
  if (scene.field !== 'medio') drawPenaltyArea('left');
  drawPenaltyArea('right');
  const goalWidth = areaHeight * 7.32 / 40.32;
  const drawGoal = (side: 'left' | 'right') => {
    const goalX = side === 'left' ? left - 24 : right;
    const goalTop = centerY - goalWidth / 2;
    ctx.save();
    ctx.fillStyle = 'rgba(25,35,30,.12)';
    ctx.fillRect(goalX, goalTop, 24, goalWidth);
    ctx.strokeStyle = scene.surface === 'verde' ? '#d5ddd9' : '#606b68';
    ctx.lineWidth = 2;
    ctx.strokeRect(goalX, goalTop, 24, goalWidth);
    ctx.globalAlpha = 0.45;
    ctx.lineWidth = 1;
    ctx.beginPath();
    for (let y = goalTop + 8; y < goalTop + goalWidth; y += 8) {
      ctx.moveTo(goalX, y); ctx.lineTo(goalX + 24, y);
    }
    for (let x = goalX + 8; x < goalX + 24; x += 8) {
      ctx.moveTo(x, goalTop); ctx.lineTo(x, goalTop + goalWidth);
    }
    ctx.stroke();
    ctx.restore();
  };
  if (scene.field !== 'medio') drawGoal('left');
  drawGoal('right');
  const cornerRadius = 12;
  ctx.beginPath();
  if (scene.field !== 'medio') {
    ctx.arc(left, top, cornerRadius, 0, Math.PI / 2);
    ctx.moveTo(left, bottom - cornerRadius);
    ctx.arc(left, bottom, cornerRadius, -Math.PI / 2, 0);
  }
  ctx.moveTo(right, top + cornerRadius);
  ctx.arc(right, top, cornerRadius, Math.PI / 2, Math.PI);
  ctx.moveTo(right - cornerRadius, bottom);
  ctx.arc(right, bottom, cornerRadius, Math.PI, Math.PI * 1.5);
  ctx.stroke();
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
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';
  const k = item.kind;
  if (k === 'ficha') {
    ctx.shadowColor = 'rgba(0,0,0,.4)'; ctx.shadowBlur = 7; ctx.shadowOffsetY = 3;
    ctx.beginPath(); ctx.arc(0, 0, 22, 0, Math.PI * 2); ctx.fill();
    ctx.shadowColor = 'transparent'; ctx.shadowOffsetY = 0;
    ctx.strokeStyle = item.secondColor; ctx.lineWidth = 5; ctx.stroke();
    ctx.strokeStyle = 'rgba(0,0,0,.45)'; ctx.lineWidth = 1.5; ctx.stroke();
    if (item.text) { ctx.fillStyle = '#ffffff'; ctx.strokeStyle = '#222'; ctx.lineWidth = 3; ctx.font = 'bold 19px sans-serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.strokeText(item.text, 0, 1); ctx.fillText(item.text, 0, 1); }
  } else if (k === 'jugador') {
    ctx.setLineDash([]);
    ctx.fillStyle = '#d9a77f'; ctx.strokeStyle = '#49382f'; ctx.lineWidth = 1.5;
    ctx.beginPath(); ctx.arc(0, -27, 9, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
    ctx.fillStyle = '#303d4b'; ctx.fillRect(-13, 14, 26, 10);
    ctx.strokeStyle = '#d9a77f'; ctx.lineWidth = 6; ctx.beginPath(); ctx.moveTo(-7, 23); ctx.lineTo(-9, 35); ctx.moveTo(7, 23); ctx.lineTo(9, 35); ctx.stroke();
    ctx.strokeStyle = '#1c2731'; ctx.lineWidth = 5; ctx.beginPath(); ctx.moveTo(-9, 35); ctx.lineTo(-12, 39); ctx.moveTo(9, 35); ctx.lineTo(12, 39); ctx.stroke();
    ctx.fillStyle = item.color; ctx.strokeStyle = '#26323a'; ctx.lineWidth = 1.5;
    ctx.beginPath(); ctx.moveTo(-12, -16); ctx.lineTo(-21, -11); ctx.lineTo(-25, 1); ctx.lineTo(-19, 4); ctx.lineTo(-14, -3); ctx.lineTo(-13, 15); ctx.lineTo(13, 15); ctx.lineTo(14, -3); ctx.lineTo(19, 4); ctx.lineTo(25, 1); ctx.lineTo(21, -11); ctx.lineTo(12, -16); ctx.closePath(); ctx.fill(); ctx.stroke();
    ctx.fillStyle = item.secondColor; ctx.fillRect(-3, -15, 6, 29);
    ctx.strokeStyle = item.secondColor; ctx.lineWidth = 2; ctx.beginPath(); ctx.moveTo(-5, -16); ctx.lineTo(0, -12); ctx.lineTo(5, -16); ctx.stroke();
    if (item.text) { ctx.font = 'bold 13px sans-serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillStyle = '#ffffff'; ctx.strokeStyle = '#222'; ctx.lineWidth = 3; ctx.strokeText(item.text, 0, 3); ctx.fillText(item.text, 0, 3); }
  } else if (k === 'balon') {
    ctx.fillStyle = 'rgba(0,0,0,.25)'; ctx.beginPath(); ctx.ellipse(2, 15, 12, 3, 0, 0, Math.PI * 2); ctx.fill();
    const ball = ctx.createRadialGradient(-5, -7, 1, 0, 0, 16);
    ball.addColorStop(0, '#ffffff'); ball.addColorStop(.7, '#ededeb'); ball.addColorStop(1, '#8b9090');
    ctx.fillStyle = ball; ctx.strokeStyle = '#50565a'; ctx.lineWidth = 1;
    ctx.beginPath(); ctx.arc(0, 0, 15, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
    ctx.save(); ctx.beginPath(); ctx.arc(0, 0, 14.5, 0, Math.PI * 2); ctx.clip();
    ctx.fillStyle = '#171a1c';
    const patch = (x: number, y: number, rx: number, ry: number, rotation: number) => {
      ctx.beginPath(); ctx.ellipse(x, y, rx, ry, rotation, 0, Math.PI * 2); ctx.fill();
    };
    patch(0, -12, 5.2, 3.2, 0); patch(-11, 2, 3.6, 5, -.3);
    patch(9, 3, 4.5, 5.5, .45); patch(-1, 14, 6, 3, 0);
    ctx.restore();
  } else if (k === 'porteria' || k === 'miniporteria') {
    const scale = k === 'porteria' ? 1 : .6;
    ctx.scale(scale, scale);
    ctx.fillStyle = 'rgba(0,0,0,.2)';
    ctx.beginPath(); ctx.ellipse(-4, 25, 54, 7, -.1, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = 'rgba(45,55,50,.12)';
    ctx.beginPath(); ctx.moveTo(-50, -9); ctx.lineTo(50, -23); ctx.lineTo(50, 13); ctx.lineTo(-50, 27); ctx.closePath(); ctx.fill();
    ctx.strokeStyle = 'rgba(38,48,46,.55)'; ctx.lineWidth = 1;
    ctx.beginPath();
    for (let x = -40; x <= 40; x += 10) {
      const top = -9 - (x + 50) * .14;
      ctx.moveTo(x, top); ctx.lineTo(x - 7, top + 36);
    }
    for (let y = 8; y < 36; y += 8) {
      ctx.moveTo(-50 - y * .2, -9 + y); ctx.lineTo(50 - y * .2, -23 + y);
    }
    ctx.stroke();
    ctx.strokeStyle = '#323b3b'; ctx.lineWidth = 5;
    ctx.beginPath(); ctx.moveTo(-50, 27); ctx.lineTo(-50, -9); ctx.lineTo(50, -23); ctx.lineTo(50, 13); ctx.stroke();
    ctx.strokeStyle = '#d4d8d6'; ctx.lineWidth = 2.5;
    ctx.beginPath(); ctx.moveTo(-50, 23); ctx.lineTo(-50, -9); ctx.lineTo(50, -23); ctx.lineTo(50, 9); ctx.stroke();
  } else if (k === 'valla') {
    ctx.lineWidth = 5; ctx.beginPath(); ctx.moveTo(-30, 12); ctx.lineTo(-30, -10); ctx.lineTo(30, -10); ctx.lineTo(30, 12); ctx.stroke();
    ctx.lineWidth = 3; ctx.beginPath(); ctx.moveTo(-37, 12); ctx.lineTo(-23, 12); ctx.moveTo(23, 12); ctx.lineTo(37, 12); ctx.stroke();
  } else if (k === 'pica') {
    ctx.lineWidth = 6; ctx.beginPath(); ctx.moveTo(0, -30); ctx.lineTo(0, 26); ctx.stroke();
    ctx.fillStyle = '#26313c'; ctx.beginPath(); ctx.ellipse(0, 28, 12, 4, 0, 0, Math.PI * 2); ctx.fill();
  } else if (k === 'cono') {
    ctx.beginPath(); ctx.ellipse(0, 20, 23, 6, 0, 0, Math.PI * 2); ctx.fill();
    ctx.beginPath(); ctx.moveTo(0, -24); ctx.lineTo(17, 18); ctx.quadraticCurveTo(0, 24, -17, 18); ctx.closePath(); ctx.fill();
    ctx.strokeStyle = '#fff'; ctx.lineWidth = 4; ctx.beginPath(); ctx.moveTo(-9, 2); ctx.lineTo(9, 2); ctx.stroke();
  } else if (k === 'chino') {
    ctx.beginPath(); ctx.ellipse(0, 0, 22, 10, 0, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = 'rgba(255,255,255,.8)'; ctx.lineWidth = 2; ctx.stroke();
    ctx.beginPath(); ctx.ellipse(0, -2, 5, 2, 0, 0, Math.PI * 2); ctx.stroke();
  } else if (k === 'muneco') {
    ctx.fillStyle = 'rgba(0,0,0,.28)'; ctx.beginPath(); ctx.ellipse(2, 38, 19, 4, 0, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#26302f'; ctx.beginPath(); ctx.ellipse(0, 34, 9, 4, 0, 0, Math.PI * 2); ctx.fill();
    ctx.fillRect(-8, 26, 16, 8);
    ctx.fillStyle = '#313938'; ctx.beginPath(); ctx.ellipse(0, -28, 8, 4, 0, 0, Math.PI * 2); ctx.fill();
    ctx.fillRect(-7, -28, 14, 10);
    ctx.fillStyle = '#d2d4d0'; ctx.beginPath(); ctx.ellipse(0, -24, 5, 6, 0, 0, Math.PI * 2); ctx.fill();
    const body = ctx.createLinearGradient(-14, 0, 14, 0);
    body.addColorStop(0, '#4b5050'); body.addColorStop(.2, item.color);
    body.addColorStop(.55, '#ffffff'); body.addColorStop(.85, item.color); body.addColorStop(1, '#535b59');
    ctx.fillStyle = body; ctx.strokeStyle = '#4d5754'; ctx.lineWidth = 1;
    ctx.beginPath(); ctx.moveTo(-7, -19); ctx.quadraticCurveTo(-14, -17, -14, -9);
    ctx.lineTo(-11, 27); ctx.quadraticCurveTo(0, 31, 11, 27); ctx.lineTo(14, -9);
    ctx.quadraticCurveTo(14, -17, 7, -19); ctx.closePath(); ctx.fill(); ctx.stroke();
    ctx.save(); ctx.clip();
    ctx.fillStyle = '#202726'; ctx.fillRect(-15, 0, 30, 8); ctx.fillRect(-15, 21, 30, 4);
    ctx.strokeStyle = 'rgba(255,255,255,.45)'; ctx.lineWidth = 1;
    ctx.beginPath(); ctx.moveTo(-10, -5); ctx.lineTo(10, -5); ctx.moveTo(-9, 16); ctx.lineTo(9, 16); ctx.stroke();
    ctx.restore();
  } else if (k === 'linea' || k === 'curva' || k === 'flecha') {
    ctx.lineWidth = 4; ctx.beginPath(); ctx.moveTo(-65, 0);
    if (k === 'curva') ctx.quadraticCurveTo(0, -65, 65, 0); else ctx.lineTo(65, 0);
    ctx.stroke();
    if (k === 'flecha') {
      ctx.setLineDash([]); ctx.beginPath(); ctx.moveTo(65, 0); ctx.lineTo(45, -11); ctx.moveTo(65, 0); ctx.lineTo(45, 11); ctx.stroke();
    }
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
      ctx.translate(item.x, item.y); ctx.rotate(item.rotation * Math.PI / 180);
      const wide = ['linea', 'curva', 'flecha', 'rectangulo', 'triangulo', 'pentagono', 'hexagono', 'octogono', 'texto', 'porteria'].includes(item.kind);
      const halfWidth = (wide ? 75 : 42) * item.size;
      ctx.strokeRect(-halfWidth, -48 * item.size, 2 * halfWidth, 96 * item.size); ctx.restore();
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
