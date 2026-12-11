import assert from 'node:assert/strict';
import { after, test } from 'node:test';
import { createServer } from 'vite';

const server = await createServer({ server: { middlewareMode: true }, appType: 'custom' });
after(() => server.close());
const { parsePastedTable, comparisonRows, importMeasurements } = await server.ssrLoadModule('/src/lib/valoracionesNutricionales.ts');

test('importa columnas con huecos y decimales de una tabla copiada de Excel', () => {
  const parsed = parsePastedTable(
    'JUGADOR\t\tDORSAL\tEDAD\tPESO\t\t% GRASA\tKg GRASA\n' +
    'Jugador A\t\t5\t20\t70,5\t\t15,2\t10,72\n' +
    'Jugador B\t\t8\t21\t\t\t\t',
  );
  assert.equal(parsed.error, '');
  assert.deepEqual(parsed.rows, [
    { jugador: 'Jugador A', dorsal: 5, values: { edad: 20, peso: 70.5, grasa_pct: 15.2, grasa_kg: 10.72 } },
    { jugador: 'Jugador B', dorsal: 8, values: { edad: 21 } },
  ]);
  assert.equal(importMeasurements(parsed.rows[1]).peso, null);
  assert.equal(importMeasurements(parsed.rows[1]).edad, 21);
});

test('rechaza filas incompletas, valores inválidos y dorsales repetidos', () => {
  assert.match(parsePastedTable('JUGADOR\tDORSAL\tPESO\nA\t1\tincorrecto').error, /no numérico/);
  assert.match(parsePastedTable('JUGADOR\tDORSAL\nA\t1\nB\t1').error, /más de una vez/);
  assert.match(parsePastedTable('JUGADOR\tDORSAL\n\t2').error, /nombre o dorsal/);
  assert.match(parsePastedTable('DORSAL\tPESO\n1\t70').error, /JUGADOR y DORSAL/);
});

test('compara por jugador estable incluso si cambia su dorsal y separa filas sin vincular', () => {
  const rows = [
    { id: 1, player_id: 7, dorsal: 4, jugador: 'A', periodo: '2026-08' },
    { id: 2, player_id: 7, dorsal: 9, jugador: 'A', periodo: '2026-12' },
    { id: 3, player_id: null, dorsal: 9, jugador: 'Sin vincular', periodo: '2026-08' },
  ];
  const result = comparisonRows(rows);
  assert.equal(result.length, 2);
  const linked = result.find((player) => player.key === 'jugador:7');
  assert.equal(linked.dorsal, 9);
  assert.equal(linked.periods.get('2026-08').id, 1);
  assert.equal(linked.periods.get('2026-12').id, 2);
  assert.equal(result.find((player) => player.key === 'sin-vincular:3').periods.get('2026-08').id, 3);
});
