import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { runInNewContext } from 'node:vm';
import { test } from 'node:test';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import jsxRuntime from 'react/jsx-runtime';
import ts from 'typescript';

const source = await readFile('src/pages/ValoracionesNutricionales.tsx', 'utf8');
const compiled = ts.transpileModule(source, {
  compilerOptions: { module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX, target: ts.ScriptTarget.ES2020 },
}).outputText;

function renderPage(role, rows) {
  let stateIndex = 0;
  const react = {
    Fragment: React.Fragment,
    useEffect: () => {},
    useMemo: (callback) => callback(),
    useState: (initial) => {
      const index = stateIndex++;
      return [index === 0 ? rows : index === 1 ? false : initial, () => {}];
    },
  };
  const exports = {};
  runInNewContext(compiled, {
    exports,
    require: (name) => {
      if (name === 'react') return react;
      if (name === 'react/jsx-runtime') return jsxRuntime;
      if (name === '../lib/AuthContext') return { useAuth: () => ({ user: { role, player_id: 'p1' } }) };
      if (name === '../lib/usePlantilla') return { usePlantilla: () => [{ id: 'p1', dorsal: 3 }] };
      if (name === '../lib/supabaseClient') return { supabase: {} };
      if (name.endsWith('.css')) return {};
      throw new Error(`Dependencia inesperada: ${name}`);
    },
  });
  return renderToStaticMarkup(React.createElement(exports.default));
}

test('entrenador ve agosto seguido de diciembre por jugador, incluso si falta una valoración', () => {
  const html = renderPage('entrenador', [
    { periodo: '2026-08', periodo_label: 'Agosto 2026', dorsal: 3, jugador: 'Jugador A', peso: 70 },
    { periodo: '2026-12', periodo_label: 'Diciembre 2026', dorsal: 3, jugador: 'Jugador A', peso: 72 },
    { periodo: '2026-08', periodo_label: 'Agosto 2026', dorsal: 5, jugador: 'Jugador B', peso: 75 },
    { periodo: '2027-01', periodo_label: 'Enero 2027', dorsal: 7, jugador: 'Jugador C', peso: 76 },
  ]);
  const body = html.split('<tbody>')[1].split('</tbody>')[0];
  const rows = [...body.matchAll(/<tr[^>]*>.*?<\/tr>/g)].map((match) => match[0]);
  assert.equal(rows.length, 4);
  assert.match(rows[0], /Jugador A.*Agosto 2026.*>70<\/td>/);
  assert.match(rows[1], /Diciembre 2026.*>72<\/td>/);
  assert.match(rows[2], /Jugador B.*Agosto 2026.*>75<\/td>/);
  assert.match(rows[3], /Diciembre 2026/);
  assert.ok(!rows[3].includes('>75</td>'));
  assert.doesNotMatch(html, /Jugador C|Enero 2027/);
});

test('jugador ve sus dos valoraciones en orden y no las de otros dorsales', () => {
  const html = renderPage('jugador', [
    { periodo: '2026-08', periodo_label: 'Agosto 2026', dorsal: 3, jugador: 'Jugador A', peso: 70 },
    { periodo: '2026-12', periodo_label: 'Diciembre 2026', dorsal: 3, jugador: 'Jugador A', peso: 72 },
    { periodo: '2026-08', periodo_label: 'Agosto 2026', dorsal: 5, jugador: 'Jugador B', peso: 75 },
  ]);
  assert.match(html, /Jugador A/);
  assert.doesNotMatch(html, /Jugador B/);
  const rows = [...html.split('<tbody>')[1].matchAll(/<tr[^>]*>.*?<\/tr>/g)].map((match) => match[0]);
  assert.equal(rows.length, 2);
  assert.match(rows[0], /Agosto 2026.*>70<\/td>/);
  assert.match(rows[1], /Diciembre 2026.*>72<\/td>/);
});

test('jugador ve la fila de diciembre vacía si todavía no hay valoración', () => {
  const html = renderPage('jugador', [
    { periodo: '2026-08', periodo_label: 'Agosto 2026', dorsal: 3, jugador: 'Jugador A', peso: 70 },
    { periodo: '2026-12', periodo_label: 'Diciembre 2026', dorsal: 5, jugador: 'Jugador B', peso: 75 },
  ]);
  const rows = [...html.split('<tbody>')[1].matchAll(/<tr[^>]*>.*?<\/tr>/g)].map((match) => match[0]);
  assert.equal(rows.length, 2);
  assert.match(rows[0], /Agosto 2026.*>70<\/td>/);
  assert.match(rows[1], /Diciembre 2026.*>—<\/td>/);
  assert.doesNotMatch(html, /Jugador B|>75<\/td>/);
});
