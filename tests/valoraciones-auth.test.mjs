import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { runInNewContext } from 'node:vm';
import { test } from 'node:test';
import ts from 'typescript';

const source = await readFile('src/lib/AuthContext.tsx', 'utf8');
const compiled = ts.transpileModule(source, {
  compilerOptions: { module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX, target: ts.ScriptTarget.ES2020 },
}).outputText;

function createAuthHarness(currentToken = 'valid-token') {
  const states = [];
  const requestedIds = [];
  let signedOut = false;
  const session = { access_token: 'valid-token', user: { id: 'spoofed-admin' } };
  const supabase = {
    auth: {
      signInWithPassword: async () => ({ data: { session }, error: null }),
      getUser: async () => ({ data: { user: { id: 'verified-player', email: 'player@example.test' } }, error: null }),
      getSession: async () => ({ data: { session: { access_token: currentToken } }, error: null }),
      signOut: async () => { signedOut = true; return { error: null }; },
    },
    from: () => ({
      select: () => ({
        eq: (_column, id) => {
          requestedIds.push(id);
          return { single: async () => ({ data: { id, username: 'Jugador', role: 'jugador', player_id: 1 }, error: null }) };
        },
      }),
    }),
  };
  const react = {
    createContext: () => ({ Provider: 'provider' }),
    useContext: () => null,
    useEffect: () => {},
    useRef: (value) => ({ current: value }),
    useState: (initial) => {
      const index = states.length;
      states.push(initial);
      return [initial, (value) => { states[index] = value; }];
    },
  };
  const exports = {};
  runInNewContext(compiled, {
    exports,
    require: (name) => {
      if (name === 'react') return react;
      if (name === 'react/jsx-runtime') return { jsx: (_component, props) => props };
      if (name === './supabaseClient') return { supabase };
      throw new Error(`Unexpected dependency: ${name}`);
    },
    console,
  });
  const provider = exports.AuthProvider({ children: null });
  return { signIn: provider.value.signIn, states, requestedIds, wasSignedOut: () => signedOut };
}

test('el perfil se obtiene con la identidad verificada, no con la sesión almacenada', async () => {
  const auth = createAuthHarness();
  assert.equal(await auth.signIn('player@example.test', 'password'), true);
  assert.deepEqual(auth.requestedIds, ['verified-player']);
  assert.equal(auth.states[0].id, 'verified-player');
  assert.equal(auth.states[0].role, 'jugador');
});

test('una sesión cambiada durante el inicio no carga el perfil anterior', async () => {
  const auth = createAuthHarness('different-token');
  assert.equal(await auth.signIn('player@example.test', 'password'), false);
  assert.equal(auth.states[0], null);
});
