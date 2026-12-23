import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { runInNewContext } from 'node:vm';
import { test } from 'node:test';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import jsxRuntime from 'react/jsx-runtime';
import ts from 'typescript';

async function loadModule(path, requireModule, globals = {}) {
  const source = await readFile(path, 'utf8');
  const compiled = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX, target: ts.ScriptTarget.ES2020 },
  }).outputText;
  const exports = {};
  runInNewContext(compiled, { exports, require: requireModule, ...globals });
  return exports;
}

let currentUser;
let players;
let stateValues;
let stateIndex;
let fetchResponse;
const hooks = {
  useEffect: () => {},
  useMemo: (callback) => callback(),
  useState: () => [stateValues[stateIndex++], () => {}],
};

const page = await loadModule('src/pages/RegistroDePesos.tsx', (name) => {
  if (name === 'react') return hooks;
  if (name === 'react/jsx-runtime') return jsxRuntime;
  if (name === '../lib/AuthContext') return { useAuth: () => ({ user: currentUser }) };
  if (name === '../lib/usePlantilla') return { usePlantilla: () => players };
  if (name.endsWith('.css')) return {};
  throw new Error(`Dependencia inesperada: ${name}`);
}, { fetch: async () => fetchResponse });

function renderPage(role, rows, dorsal = 3) {
  currentUser = { role, player_id: 'p1' };
  players = [{ id: 'p1', dorsal }];
  stateValues = [rows, false, ''];
  stateIndex = 0;
  return renderToStaticMarkup(React.createElement(page.default));
}

const sampleRows = [
  ['Dorsal', 'Jugador', 'Microciclo'],
  ['', '', '1'],
  ['', '', 'lunes 1/1'],
  ['3', 'Jugador A', '70'],
  ['5', 'Jugador B', '80'],
  ['Promedio', '', '75'],
];

test('el personal ve la tabla completa con sus cabeceras y pie', () => {
  const html = renderPage('entrenador', sampleRows);
  assert.match(html, /Microciclo/);
  assert.match(html, /lunes 1\/1/);
  assert.match(html, /Jugador A/);
  assert.match(html, /Jugador B/);
  assert.match(html, /Promedio/);
});

test('el jugador ve únicamente su fila y no el pie', () => {
  const html = renderPage('jugador', sampleRows);
  assert.match(html, /Jugador A/);
  assert.match(html, />70<\/td>/);
  assert.doesNotMatch(html, /Jugador B|Promedio|>80<\/td>/);
});

test('un dorsal ausente o duplicado no muestra filas de otros jugadores', () => {
  const missing = renderPage('jugador', sampleRows, null);
  assert.match(missing, /No se ha encontrado tu registro/);
  assert.doesNotMatch(missing, /Jugador A|Jugador B/);

  const duplicate = renderPage('jugador', [...sampleRows, ['3', 'Jugador C', '90']]);
  assert.match(duplicate, /varios jugadores con tu dorsal/);
  assert.doesNotMatch(duplicate, /Jugador A|Jugador B|Jugador C/);
});

test('la API conserva celdas CSV entrecomilladas y no cachea los datos', async () => {
  const csvHelpers = await import('../server/sheet-csv.js');
  const api = await loadModule('api/registro-pesos.ts', (name) => {
    if (name === '../server/sheet-csv.js') return csvHelpers;
    throw new Error(`Dependencia inesperada: ${name}`);
  }, {
    fetch: async () => ({ ok: true, text: async () => 'Dorsal,Jugador,Peso\r\n3,"Apellido, Nombre","70,5"\r\n' }),
  });
  const headers = {};
  let status;
  let payload;
  const res = {
    setHeader: (name, value) => { headers[name] = value; },
    status: (code) => { status = code; return { json: (body) => { payload = body; } }; },
  };
  await api.default({ method: 'GET' }, res);
  assert.equal(status, 200);
  assert.equal(headers['Cache-Control'], 'no-store');
  assert.equal(JSON.stringify(payload.rows), JSON.stringify([
    ['Dorsal', 'Jugador', 'Peso'],
    ['3', 'Apellido, Nombre', '70,5'],
  ]));
});

test('una respuesta de error no JSON muestra el estado HTTP en lugar del error de Safari', async () => {
  fetchResponse = {
    ok: false,
    status: 500,
    headers: { get: () => 'text/plain; charset=utf-8' },
    json: () => { throw new Error('The string did not match the expected pattern'); },
  };
  await assert.rejects(page.fetchRegistroPesos(), /respuesta inesperada del servidor \(HTTP 500\)/);
});

test('la carga acepta datos válidos y avisa si el JSON está mal formado', async () => {
  fetchResponse = {
    ok: true,
    status: 200,
    headers: { get: () => 'application/json; charset=utf-8' },
    json: async () => ({ ok: true, rows: sampleRows }),
  };
  assert.equal(await page.fetchRegistroPesos(), sampleRows);
  fetchResponse.json = async () => { throw new SyntaxError('JSON inválido'); };
  await assert.rejects(page.fetchRegistroPesos(), /No se pudo leer la respuesta/);
});

test('la API de Champions sigue usando el lector CSV compartido', async () => {
  const csvHelpers = await import('../server/sheet-csv.js');
  const api = await loadModule('api/champions-sheet.ts', (name) => {
    if (name === '../server/sheet-csv.js') return csvHelpers;
    throw new Error(`Dependencia inesperada: ${name}`);
  }, {
    process: { env: {} },
    fetch: async () => ({ ok: true, text: async () => 'Dorsal,Jugador\r\n3,"Apellido, Nombre"\r\n' }),
  });
  let payload;
  await api.default({ method: 'GET' }, {
    setHeader: () => {},
    status: (code) => {
      assert.equal(code, 200);
      return { json: (body) => { payload = body; } };
    },
  });
  assert.equal(JSON.stringify(payload.rows), JSON.stringify([
    ['Dorsal', 'Jugador'],
    ['3', 'Apellido, Nombre'],
  ]));
});
