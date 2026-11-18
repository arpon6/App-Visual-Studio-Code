import assert from 'node:assert/strict';
import { after, test } from 'node:test';
import { createServer } from 'vite';

const server = await createServer({ server: { middlewareMode: true }, appType: 'custom' });
after(() => server.close());
const { lastTwentySeconds, formatCutTime, createCutEndMonitor } = await server.ssrLoadModule('/src/lib/videoCutTiming.ts');

test('guarda los últimos 20 segundos de la línea temporal, con precisión de milisegundos', () => {
  for (const playbackRate of [1, 1.5, 2]) {
    const video = { currentTime: 125.678, playbackRate };
    const cut = lastTwentySeconds(video.currentTime);
    assert.deepEqual(cut, { start: 105.678, end: 125.678 });
    assert.ok(Math.abs((cut.end - cut.start) - 20) < 1e-9);
  }
});

test('limita el inicio al comienzo del vídeo y rechaza posiciones inválidas', () => {
  assert.deepEqual(lastTwentySeconds(8.125), { start: 0, end: 8.125 });
  assert.deepEqual(lastTwentySeconds(0), { start: 0, end: 0 });
  for (const time of [-1, NaN, Infinity]) {
    assert.throws(() => lastTwentySeconds(time));
  }
});

test('muestra las fracciones guardadas, también en vídeos de más de una hora', () => {
  assert.equal(formatCutTime(105.678), '01:45.678');
  assert.equal(formatCutTime(3600.005), '1:00:00.005');
  assert.equal(formatCutTime(60), '01:00');
});

test('la vista previa termina en el tiempo del vídeo y espera a que se complete la búsqueda', () => {
  for (const playbackRate of [1, 1.5, 2]) {
    const hasReachedEnd = createCutEndMonitor(120);
    assert.equal(hasReachedEnd(125), false);
    assert.equal(hasReachedEnd(undefined), false);
    assert.equal(hasReachedEnd(100), false);
    let wallTime = 0;
    while (100 + wallTime * playbackRate < 120) {
      assert.equal(hasReachedEnd(100 + wallTime * playbackRate), false);
      wallTime += 0.25;
    }
    assert.equal(hasReachedEnd(100 + wallTime * playbackRate), true);
    assert.ok(wallTime <= 20 / playbackRate + 0.25);
  }
});
