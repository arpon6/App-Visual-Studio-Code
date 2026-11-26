import assert from 'node:assert/strict';
import { after, test } from 'node:test';
import { createServer } from 'vite';

const server = await createServer({ server: { middlewareMode: true }, appType: 'custom' });
after(() => server.close());
const { default: handler } = await server.ssrLoadModule('/api/notify-birthday-admin.ts');

async function runNotification({ players, users, playersError = false, brevoStatus = 201, duplicate = false }) {
  const originalFetch = globalThis.fetch;
  const env = { ...process.env };
  Object.assign(process.env, {
    SUPABASE_URL: 'https://test.supabase.co',
    SUPABASE_SERVICE_ROLE_KEY: 'test-key',
    BREVO_API_KEY: 'test-brevo-key',
    BREVO_SENDER_EMAIL: 'sender@example.com',
    CRON_SECRET: 'test-secret',
  });
  const calls = [];
  let email;
  globalThis.fetch = async (input, init = {}) => {
    const url = new URL(String(input));
    const method = init.method || 'GET';
    calls.push({ path: url.pathname, method, query: url.searchParams });
    const json = (body, status = 200) => new Response(JSON.stringify(body), {
      status,
      headers: { 'Content-Type': 'application/json' },
    });
    if (url.hostname === 'api.brevo.com') {
      email = JSON.parse(init.body);
      return json({}, brevoStatus);
    }
    if (url.pathname.endsWith('/birthday_email_notifications')) {
      if (method === 'POST' && duplicate) return json({ message: 'duplicate key', code: '23505' }, 409);
      if (method === 'POST') return json([{ notification_date: '2026-01-01' }], 201);
      return new Response(null, { status: 204 });
    }
    if (url.pathname.endsWith('/plantilla')) {
      return playersError ? json({ message: 'query failed' }, 500) : json(players);
    }
    if (url.pathname.endsWith('/app_users')) {
      const roles = url.searchParams.get('role');
      return json(users.filter((user) => roles.includes(user.role)));
    }
    throw new Error(`Unexpected request: ${url}`);
  };
  const response = {
    setHeader() {},
    status(code) {
      return { json(body) { return { code, body }; } };
    },
  };
  try {
    const result = await handler({ method: 'GET', headers: { authorization: 'Bearer test-secret' } }, response);
    return { result, calls, email };
  } finally {
    globalThis.fetch = originalFetch;
    process.env = env;
  }
}

function todayBirthdays() {
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Europe/Madrid', month: '2-digit', day: '2-digit',
  }).formatToParts(new Date());
  const day = parts.find((part) => part.type === 'day').value;
  const month = parts.find((part) => part.type === 'month').value;
  return [
    { first_name: 'Uno', birth_date: `2000-${month}-${day}` },
    { first_name: 'Dos', birth_date: `${Number(day)}/${month}/2001` },
    { first_name: 'Tres', birth_date: `${day}-${month}-2002` },
  ];
}

test('avisa a todos los perfiles de personal y admite formatos anteriores de fecha', async () => {
  const users = [
    { role: 'entrenador', email: 'coach@example.com' },
    { role: 'cuerpo_tecnico', email: 'legacy@example.com' },
    { role: 'preparador_fisico', email: 'fitness@example.com' },
    { role: 'directivo', email: 'director@example.com' },
    { role: 'SUPER_ADMIN', email: 'admin@example.com' },
    { role: 'jugador', email: 'player@example.com' },
    { role: 'entrenador', email: ' COACH@example.com ' },
  ];
  const { result, email } = await runNotification({ players: todayBirthdays(), users });
  assert.equal(result.code, 200);
  assert.equal(result.body.birthdays, 3);
  assert.deepEqual(email.to.map((item) => item.email).sort(), [
    'admin@example.com', 'coach@example.com', 'director@example.com',
    'fitness@example.com', 'legacy@example.com',
  ]);
  assert.match(email.textContent, /Uno/);
  assert.match(email.textContent, /Dos/);
  assert.match(email.textContent, /Tres/);
});

test('no envía correos cuando no hay cumpleaños o ya se ha procesado el día', async () => {
  const noBirthdays = await runNotification({ players: [], users: [] });
  assert.equal(noBirthdays.result.code, 200);
  assert.equal(noBirthdays.email, undefined);
  const duplicate = await runNotification({ players: todayBirthdays(), users: [], duplicate: true });
  assert.equal(duplicate.result.body.skipped, 'Already sent today');
  assert.equal(duplicate.email, undefined);
});

test('los errores anteriores al envío permiten reintentar sin fingir éxito', async () => {
  const failure = await runNotification({ players: [], users: [], playersError: true });
  assert.equal(failure.result.code, 500);
  assert.ok(failure.calls.some((call) => call.method === 'DELETE'));
  const missingEmail = await runNotification({
    players: todayBirthdays(),
    users: [{ role: 'entrenador', email: '' }],
  });
  assert.equal(missingEmail.result.code, 500);
  assert.equal(missingEmail.email, undefined);
  assert.ok(missingEmail.calls.some((call) => call.method === 'DELETE'));
  const rejected = await runNotification({
    players: todayBirthdays(),
    users: [{ role: 'entrenador', email: 'coach@example.com' }],
    brevoStatus: 400,
  });
  assert.equal(rejected.result.code, 400);
  assert.ok(rejected.calls.some((call) => call.method === 'DELETE'));
  const uncertain = await runNotification({
    players: todayBirthdays(),
    users: [{ role: 'entrenador', email: 'coach@example.com' }],
    brevoStatus: 503,
  });
  assert.equal(uncertain.result.code, 502);
  assert.ok(!uncertain.calls.some((call) => call.method === 'DELETE'));
});
