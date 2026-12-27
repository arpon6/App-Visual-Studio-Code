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

test('una flecha discontinua conserva la punta continua', () => {
  const { ctx, calls } = recordingContext();
  drawScene(ctx, { ...first, field: 'sin-marcas', elements: [{ ...player, kind: 'flecha', dashed: true }] });
  assert.ok(calls.some((call) => call[0] === 'setLineDash' && call[1].join(',') === '10,7'));
  assert.ok(calls.some((call) => call[0] === 'setLineDash' && call[1].length === 0));
  assert.ok(calls.some((call) => call[0] === 'lineTo' && call[1] === 45 && call[2] === -11));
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
