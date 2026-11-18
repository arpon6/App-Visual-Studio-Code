import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { after, test } from 'node:test';
import { runInNewContext } from 'node:vm';
import ts from 'typescript';
import { createServer } from 'vite';

const server = await createServer({ server: { middlewareMode: true }, appType: 'custom' });
after(() => server.close());
const readState = await server.ssrLoadModule('/src/lib/notificationReadState.ts');
const {
  allNotificationReadIds,
  notificationReadId,
  persistNotificationIds,
  readNotificationIds,
  unreadNotifications,
  wellnessNotificationId,
} = readState;

function createStorage() {
  const values = new Map();
  return {
    getItem: (key) => values.get(key) ?? null,
    setItem: (key, value) => values.set(key, value),
  };
}

test('marcar todas persiste mensajes y avisos Wellness, incluso los que no se muestran', () => {
  const storage = createStorage();
  const today = '2026-11-18';
  const pre = wellnessNotificationId('pre', today);
  const post = wellnessNotificationId('post', today);
  const visible = [{ id: 'message-one' }, { id: pre }];
  const allIds = allNotificationReadIds(new Set(['one', 'hidden']), new Set([pre, post]), visible);

  persistNotificationIds(storage, 'player', allIds, today);
  const afterRestart = readNotificationIds(storage, 'player');
  assert.deepEqual(unreadNotifications([
    ...visible, { id: 'message-hidden' }, { id: post }, { id: 'message-new' },
  ], afterRestart), [{ id: 'message-new' }]);
  assert.equal(readNotificationIds(storage, 'other-player').size, 0);
});

test('marcar individualmente respeta el formato anterior de mensajes y la fecha de Wellness', () => {
  const storage = createStorage();
  storage.setItem('app_read_message_ids:user', JSON.stringify(['old-message']));
  const ids = readNotificationIds(storage, 'user');
  const today = '2026-11-18';
  const pre = wellnessNotificationId('pre', today);
  ids.add(notificationReadId(pre));
  persistNotificationIds(storage, 'user', ids, today);

  const reloaded = readNotificationIds(storage, 'user');
  assert.deepEqual(unreadNotifications([
    { id: 'message-old-message' },
    { id: pre },
    { id: wellnessNotificationId('post', today) },
    { id: wellnessNotificationId('pre', '2026-11-19') },
  ], reloaded), [
    { id: wellnessNotificationId('post', today) },
    { id: wellnessNotificationId('pre', '2026-11-19') },
  ]);
  persistNotificationIds(storage, 'user', reloaded, '2026-11-19');
  assert.deepEqual([...readNotificationIds(storage, 'user')], ['old-message']);
});

test('los errores de lectura o escritura no se presentan como una operación exitosa', () => {
  const storage = createStorage();
  storage.setItem('app_read_message_ids:user', '{incorrecto');
  assert.throws(() => readNotificationIds(storage, 'user'));
  assert.throws(() => persistNotificationIds({
    setItem() { throw new Error('almacenamiento no disponible'); },
  }, 'user', new Set(['message']), '2026-11-18'), /almacenamiento no disponible/);
});

test('el hook mantiene las alertas vistas tras actualizar Wellness y reiniciar', async () => {
  const source = await readFile('src/lib/useAppNotifications.ts', 'utf8');
  const compiled = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 },
  }).outputText;
  const storage = createStorage();
  const now = new Date();
  const displayDate = `${String(now.getDate()).padStart(2, '0')}/${String(now.getMonth() + 1).padStart(2, '0')}/${now.getFullYear()}`;
  const user = { id: 'player', role: 'jugador', player_id: '1' };
  const message = { senderId: 'other', senderName: 'Entrenador', text: 'Hola', recipients: ['all_players'] };

  function mount() {
    const slots = [];
    let cursor = 0;
    let cleanup;
    let interval;
    const snapshots = new Map();
    const react = {
      useState(initial) {
        const index = cursor++;
        if (!(index in slots)) slots[index] = initial;
        return [slots[index], (next) => {
          slots[index] = typeof next === 'function' ? next(slots[index]) : next;
        }];
      },
      useRef(initial) {
        const index = cursor++;
        if (!(index in slots)) slots[index] = { current: initial };
        return slots[index];
      },
      useEffect(effect) {
        const index = cursor++;
        if (!(index in slots)) {
          slots[index] = true;
          cleanup = effect();
        }
      },
    };
    const firestore = {
      collection: (_db, name) => name,
      orderBy: () => null,
      limit: () => null,
      query: (name) => name,
      onSnapshot: (name, callback) => {
        snapshots.set(name, callback);
        return () => snapshots.delete(name);
      },
    };
    const supabase = {
      from(table) {
        const result = table === 'calendar_events' ? [{ date: displayDate, type: 'entrenamiento' }] : [];
        const chain = {
          select: () => chain,
          eq: () => chain,
          then: (resolve, reject) => Promise.resolve({ data: result }).then(resolve, reject),
        };
        return chain;
      },
    };
    const modules = {
      react,
      'firebase/firestore': firestore,
      './supabaseClient': { supabase },
      './firebaseClient': { firestore: {} },
      './notificationReadState': readState,
    };
    const exports = {};
    runInNewContext(compiled, {
      exports, require: (name) => modules[name], localStorage: storage, console, Set,
      window: {
        setInterval: (callback) => { interval = callback; return 1; },
        clearInterval: () => {},
        alert: (message) => { throw new Error(message); },
      },
    });
    const render = () => { cursor = 0; return exports.useAppNotifications(user); };
    render();
    snapshots.get('tablon_messages')({ docs: [{ id: 'one', data: () => message }] });
    snapshots.get('analisis_chat')({ docs: [] });
    return {
      render,
      refresh: () => interval(),
      emitMessages: (ids) => snapshots.get('tablon_messages')({
        docs: ids.map((id) => ({ id, data: () => message })),
      }),
      unmount: () => cleanup(),
    };
  }

  const first = mount();
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(first.render().notifications.length, 3);
  first.render().markAllNotificationsAsRead();
  assert.equal(first.render().notifications.length, 0);
  first.refresh();
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(first.render().notifications.length, 0);
  first.emitMessages([]);
  first.emitMessages(['one', 'new']);
  assert.deepEqual(Array.from(first.render().notifications, (item) => item.id), ['message-new']);
  first.render().markAllNotificationsAsRead();
  first.unmount();

  const restarted = mount();
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(restarted.render().notifications.length, 0);
  restarted.unmount();
});
