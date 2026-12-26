import assert from 'node:assert/strict';
import { after, test } from 'node:test';
import { createServer } from 'vite';

const server = await createServer({ server: { middlewareMode: true }, appType: 'custom' });
after(() => server.close());
const { drawScene, interpolateScenes } = await server.ssrLoadModule('/src/lib/taskEditor.ts');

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
