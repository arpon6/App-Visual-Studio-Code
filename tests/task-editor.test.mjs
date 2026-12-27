import assert from 'node:assert/strict';
import { after, test } from 'node:test';
import { createServer } from 'vite';

const server = await createServer({ server: { middlewareMode: true }, appType: 'custom' });
after(() => server.close());
const { drawScene, duplicateElement, editProject, interpolateScenes, undoProject } = await server.ssrLoadModule('/src/lib/taskEditor.ts');

const player = {
  id: 'player', kind: 'ficha', x: 100, y: 200, size: 1, rotation: 0,
  flipX: false, flipY: false, color: '#ffffff', secondColor: '#000000', text: '1', dashed: false,
};
const first = { id: 'one', name: 'Una', field: 'completo', surface: 'verde', elements: [player] };
const second = { ...first, id: 'two', elements: [{ ...player, x: 300, y: 400, size: 2, rotation: 90 }] };

test('interpola posición, tamaño y giro sin modificar las escenas originales', () => {
  const result = interpolateScenes(first, second, 0.5).elements[0];
  assert.deepEqual([result.x, result.y, result.size, result.rotation], [200, 300, 1.5, 45]);
  assert.equal(first.elements[0].x, 100);
  assert.equal(second.elements[0].x, 300);
  assert.equal(interpolateScenes(first, second, -1).elements[0].x, 100);
  assert.equal(interpolateScenes(first, second, 2).elements[0].x, 300);
});

test('los elementos añadidos o eliminados cambian en el punto medio', () => {
  const empty = { ...second, elements: [] };
  assert.equal(interpolateScenes(first, empty, 0.49).elements.length, 1);
  assert.equal(interpolateScenes(first, empty, 0.5).elements.length, 0);
  assert.equal(interpolateScenes(empty, first, 0.49).elements.length, 0);
  assert.equal(interpolateScenes(empty, first, 0.5).elements.length, 1);
});

test('la línea central y el círculo central se dibujan en trazados separados', () => {
  const calls = [];
  const ctx = new Proxy({}, {
    get(target, key) {
      if (key in target) return target[key];
      return (...args) => calls.push([key, ...args]);
    },
    set(target, key, value) { target[key] = value; return true; },
  });
  drawScene(ctx, { ...first, elements: [] });
  const circle = calls.findIndex((call) => call[0] === 'arc');
  assert.equal(calls[circle - 1][0], 'beginPath');
  assert.equal(calls[circle - 2][0], 'stroke');
});

function recordingContext() {
  const calls = [];
  const ctx = new Proxy({}, {
    get(target, key) {
      if (key in target) return target[key];
      if (key === 'createRadialGradient' || key === 'createLinearGradient') {
        return (...args) => {
          calls.push([key, ...args]);
          return { addColorStop: (...stop) => calls.push(['addColorStop', ...stop]) };
        };
      }
      return (...args) => calls.push([key, ...args]);
    },
    set(target, key, value) { target[key] = value; calls.push(['set', key, value]); return true; },
  });
  return { ctx, calls };
}

test('el campo blanco tiene franjas incluso sin marcas', () => {
  const { ctx, calls } = recordingContext();
  drawScene(ctx, { ...first, surface: 'blanco', field: 'sin-marcas', elements: [] });
  assert.ok(calls.some((call) => call[0] === 'set' && call[1] === 'fillStyle' && call[2] === '#f1f3f2'));
  assert.equal(calls.filter((call) => call[0] === 'fillRect').length, 6);
});

test('las dos áreas enfrentadas se encuentran en el centro y tienen puntos y semilunas', () => {
  const { ctx, calls } = recordingContext();
  drawScene(ctx, { ...first, field: 'areas', elements: [] });
  const rectangles = calls.filter((call) => call[0] === 'strokeRect');
  const leftArea = rectangles[1];
  const rightArea = rectangles[3];
  assert.equal(leftArea[1] + leftArea[3], 500);
  assert.equal(rightArea[1], 500);
  const arcs = calls.filter((call) => call[0] === 'arc');
  assert.equal(arcs.filter((call) => call[3] === 3.5).length, 2);
  assert.equal(arcs.filter((call) => call[3] > 100).length, 2);
  assert.equal(arcs.filter((call) => call[3] === 12).length, 4);
});

test('los campos completos y de áreas tienen dos porterías y el medio campo una, en ambas superficies', () => {
  for (const surface of ['verde', 'blanco']) {
    for (const [field, expectedX] of [['completo', [16, 960]], ['areas', [16, 960]], ['medio', [960]], ['sin-marcas', []]]) {
      const { ctx, calls } = recordingContext();
      drawScene(ctx, { ...first, field, surface, elements: [] });
      const goals = calls.filter((call) => call[0] === 'strokeRect' && call[3] === 24);
      assert.deepEqual(goals.map((goal) => goal[1]), expectedX, `${field}, ${surface}`);
      for (const goal of goals) assert.ok(Math.abs(goal[2] + goal[4] / 2 - 325) < 0.001);
    }
  }
});

test('las semilunas de áreas enfrentadas son más pequeñas y conectan con el borde del área', () => {
  const { ctx, calls } = recordingContext();
  drawScene(ctx, { ...first, field: 'areas', elements: [] });
  const arcs = calls.filter((call) => call[0] === 'arc' && call[3] > 100);
  const originalRadius = 460 * 9.15 / 16.5;
  assert.equal(arcs.length, 2);
  for (const arc of arcs) {
    assert.ok(arc[3] < originalRadius);
    const edgeX = arc[1] + arc[3] * Math.cos(arc[4]);
    assert.ok(Math.abs(edgeX - 500) < 0.001);
  }
});

test('una flecha discontinua conserva la punta continua', () => {
  const { ctx, calls } = recordingContext();
  drawScene(ctx, { ...first, field: 'sin-marcas', elements: [{ ...player, kind: 'flecha', dashed: true }] });
  assert.ok(calls.some((call) => call[0] === 'setLineDash' && call[1].join(',') === '10,7'));
  assert.ok(calls.some((call) => call[0] === 'setLineDash' && call[1].length === 0));
  assert.ok(calls.some((call) => call[0] === 'lineTo' && call[1] === 45 && call[2] === -11));
});

test('el balón, las porterías y el muñeco se dibujan en el lienzo conservando las transformaciones y el color', () => {
  for (const kind of ['balon', 'porteria', 'miniporteria', 'muneco']) {
    const { ctx, calls } = recordingContext();
    drawScene(ctx, { ...first, field: 'sin-marcas', elements: [{ ...player, kind, color: '#ff5522', size: 2, rotation: 90 }] });
    assert.ok(calls.some((call) => call[0] === 'translate' && call[1] === 100 && call[2] === 200), kind);
    assert.ok(calls.some((call) => call[0] === 'rotate' && call[1] === Math.PI / 2), kind);
    assert.ok(calls.some((call) => call[0] === 'scale' && call[1] === 2 && call[2] === 2), kind);
    if (kind === 'balon') assert.ok(calls.some((call) => call[0] === 'createRadialGradient'));
    if (kind === 'muneco') assert.ok(calls.some((call) => call[0] === 'addColorStop' && call[2] === '#ff5522'));
    if (kind === 'porteria' || kind === 'miniporteria') assert.ok(calls.filter((call) => call[0] === 'lineTo').length > 15);
  }
});

test('duplicar crea un elemento independiente y deshacer revierte un arrastre agrupado', () => {
  const copy = duplicateElement(player);
  assert.notEqual(copy.id, player.id);
  assert.notEqual(copy.x, player.x);
  assert.equal(copy.text, player.text);
  const project = { id: 'project', name: '', transitionSeconds: 2, scenes: [first] };
  let history = { current: project, past: [] };
  history = editProject(history, (p) => ({ ...p, scenes: [{ ...p.scenes[0], elements: [...p.scenes[0].elements, copy] }] }));
  history = editProject(history, (p) => ({ ...p, name: 'movido una vez' }));
  history = editProject(history, (p) => ({ ...p, name: 'movido otra vez' }), false);
  history = undoProject(history);
  assert.equal(history.current.name, '');
  assert.equal(history.current.scenes[0].elements.length, 2);
  history = undoProject(history);
  assert.equal(history.current.scenes[0].elements.length, 1);
  assert.equal(undoProject(history), history);
});
