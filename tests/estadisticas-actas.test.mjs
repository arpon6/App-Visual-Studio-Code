import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { after, test } from 'node:test';
import * as pdfjs from 'pdfjs-dist/legacy/build/pdf.mjs';
import { createServer } from 'vite';

const server = await createServer({ server: { middlewareMode: true }, appType: 'custom' });
after(() => server.close());
const { extractActaPdfCards } = await server.ssrLoadModule('/src/lib/extractActaPdfCards.ts');
const { parseFederationActa } = await server.ssrLoadModule('/src/lib/parseFederationActa.ts');
const { findActaPlayerLine, isActaParticipation } = await server.ssrLoadModule('/src/lib/actaPlayerMatching.ts');

const roster = (names) => names.map((nombre, index) => ({ id: String(index), dorsal: index + 1, nombre }));

test('identifica las líneas del acta por nombre, no por un dorsal coincidente', () => {
  const lines = [
    { dorsal: 10, nombre: 'Otro Jugador', minutos: 90 },
    { dorsal: 7, nombre: 'Adrian Gonzalez Sarasa', minutos: 20 },
  ];

  assert.equal(findActaPlayerLine(lines, { dorsal: 10, nombre: 'Adrián González Sarasa' }), lines[1]);
  assert.equal(findActaPlayerLine([lines[0]], { dorsal: 10, nombre: 'Adrián González Sarasa' }), undefined);
});

test('una tarjeta desde el banquillo no cuenta como partido jugado', () => {
  assert.equal(isActaParticipation({ titular: false, minutos: 0 }), false);
  assert.equal(isActaParticipation({ titular: false, minutos: 15 }), true);
  assert.equal(isActaParticipation({ titular: true, minutos: 0 }), true);
});

test('extrae las tarjetas del acta, incluida la roja por doble amarilla', async () => {
  const data = new Uint8Array(await readFile('J3 Oyonesa-Casalarreina.pdf'));
  const loadingTask = pdfjs.getDocument({ data, useSystemFonts: true });
  const doc = await loadingTask.promise;
  const page = await doc.getPage(1);
  const content = await page.getTextContent();
  const items = content.items.flatMap((item) =>
    'str' in item && 'transform' in item
      ? [{ str: item.str, x: item.transform[4], y: item.transform[5] }]
      : []);
  const cards = await extractActaPdfCards(page);
  const away = roster([
    'Arturo Ortega Arnaiz', 'Pablo Cuesta Melgosa', 'Baba Dia Cisse',
    'Raul Lopez D Monge', 'Antonio Alberto Iglesias Ducha', 'Sekhou Sylla Diop',
    'Jose Agostinho Coelho Oliveira', 'Jon Marrero Aragon', 'Adam Abderahman El Oufir Ayyad',
    'Hamadi Stephen Diabira', 'Abderrahman Akbache Larbi',
  ]);
  const parsed = parseFederationActa(items, page.getViewport({ scale: 1 }).width, away, cards);
  assert.ok(parsed);
  const expelled = parsed.jugadores.find((player) => player.nombre === 'Hamadi Stephen Diabira');
  assert.equal(expelled.tarjetas, 2);
  assert.equal(expelled.tarjetas_rojas, 1);
  assert.equal(parsed.jugadores.reduce((sum, player) => sum + player.tarjetas_rojas, 0), 1);
  assert.equal(parsed.tarjetasSinIdentificar, 0);

  const withoutCards = parseFederationActa(items, page.getViewport({ scale: 1 }).width, away);
  assert.ok(withoutCards.tarjetasSinIdentificar > 0);
  assert.equal(withoutCards.jugadores.find((player) => player.nombre === 'Hamadi Stephen Diabira').tarjetas_rojas, 0);

  const home = roster([
    'Millan Honrubia Basalo', 'Asier Benito Sanchez', 'Oscar Loza Merino',
    'Pablo Baños Lasheras', 'Alex Maestresalas Andueza', 'Jose Eizaguirre Bengoechea',
    'Ruben Perez Ortega', 'Iñaki Rivas Prado', 'Peio Cordoba Esteban',
    'Ismael Ramos Santana', 'Marc Lucena Rodriguez', 'Adrian Gonzalez Sarasa',
    'Marcos Garcia Asensio', 'Jorge Olarte Saenz', 'Ivan Munilla Monreal',
  ]);
  const own = parseFederationActa(items, page.getViewport({ scale: 1 }).width, home, cards);
  assert.ok(own);
  assert.equal(own.jugadores.reduce((sum, player) => sum + player.tarjetas, 0), 5);
  assert.equal(own.jugadores.reduce((sum, player) => sum + player.tarjetas_rojas, 0), 0);
  assert.equal(own.tarjetasSinIdentificar, 0);
  const adrian = own.jugadores.find((player) => player.nombre === 'Adrian Gonzalez Sarasa');
  assert.ok(adrian);
  assert.equal(adrian.tarjetas, 1);
  assert.equal(isActaParticipation(adrian), false);

  const directRed = cards.map((card) =>
    card.color === 'yellow' && Math.abs(card.y - 182.7) < 1 && card.x < 100
      ? { ...card, color: 'red' }
      : card);
  const withDirectRed = parseFederationActa(items, page.getViewport({ scale: 1 }).width, home, directRed);
  assert.equal(withDirectRed.jugadores.find((player) => player.nombre === 'Peio Cordoba Esteban').tarjetas_rojas, 1);
  const withRedText = items.map((item) =>
    item.str.includes('CORDOBA ESTEBAN, PEIO (34')
      ? { ...item, str: `${item.str} tarjeta roja` }
      : item);
  const parsedText = parseFederationActa(withRedText, page.getViewport({ scale: 1 }).width, home);
  const cordoba = parsedText.jugadores.find((player) => player.nombre === 'Peio Cordoba Esteban');
  assert.equal(cordoba.tarjetas_rojas, 1);
  assert.equal(cordoba.tarjetas, 2);
  await loadingTask.destroy();
});
