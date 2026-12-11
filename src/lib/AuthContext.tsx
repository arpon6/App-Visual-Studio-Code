import { createContext, useContext, useEffect, useRef, useState } from 'react';
import type { Session } from '@supabase/supabase-js';
import { supabase } from './supabaseClient';

export type UserRole = 'jugador' | 'entrenador' | 'preparador_fisico' | 'directivo' | 'SUPER_ADMIN';

const VALID_ROLES: UserRole[] = ['jugador', 'entrenador', 'preparador_fisico', 'directivo', 'SUPER_ADMIN'];

interface AppUser {
  id: string;
  username: string;
  role: UserRole;
  player_id: string | null;
}

interface AuthContextValue {
  user: AppUser | null;
  loading: boolean;
  signIn: (email: string, password: string) => Promise<boolean>;
  signOut: () => void;
}

const AuthContext = createContext<AuthContextValue | null>(null);

async function loadProfile(session: Session): Promise<AppUser> {
  const { data: verified, error: authError } = await supabase.auth.getUser(session.access_token);
  if (authError || !verified.user) throw new Error('No se pudo verificar la sesión.');
  const { data, error } = await supabase
    .from('app_users')
    .select('id, username, role, player_id')
    .eq('id', verified.user.id)
    .single();

  if (error || !data) throw new Error('No se pudo cargar el perfil de usuario.');
  const role = data.role === 'cuerpo_tecnico' ? 'entrenador' : data.role;
  if (!VALID_ROLES.includes(role)) throw new Error('El perfil tiene un rol no válido.');
  if (role === 'jugador' && data.player_id == null) {
    throw new Error('Tu cuenta no está vinculada a un jugador. Contacta con el administrador.');
  }
  return {
    id: data.id,
    username: data.username || verified.user.email || '',
    role,
    player_id: data.player_id == null ? null : String(data.player_id),
  };
}

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<AppUser | null>(null);
  const [loading, setLoading] = useState(true);
  const generation = useRef(0);

  useEffect(() => {
    let active = true;
    localStorage.removeItem('app_user');

    const syncSession = async (session: Session | null) => {
      const current = ++generation.current;
      if (!session) {
        if (active) {
          setUser(null);
          setLoading(false);
        }
        return;
      }
      try {
        const profile = await loadProfile(session);
        if (active && current === generation.current) setUser(profile);
      } catch (error) {
        console.error('Error al cargar el perfil:', error);
        if (active && current === generation.current) setUser(null);
      } finally {
        if (active && current === generation.current) setLoading(false);
      }
    };

    const { data: { subscription } } = supabase.auth.onAuthStateChange((_event, session) => {
      window.setTimeout(() => { if (active) void syncSession(session); }, 0);
    });

    return () => {
      active = false;
      generation.current++;
      subscription.unsubscribe();
    };
  }, []);

  async function signIn(email: string, password: string): Promise<boolean> {
    const { data, error } = await supabase.auth.signInWithPassword({ email: email.trim(), password });
    if (error || !data.session) {
      console.error('Error al iniciar sesión:', error?.message);
      return false;
    }
    try {
      const profile = await loadProfile(data.session);
      const { data: current, error: sessionError } = await supabase.auth.getSession();
      if (sessionError || current.session?.access_token !== data.session.access_token) return false;
      setUser(profile);
      return true;
    } catch (profileError) {
      console.error('Error al cargar el perfil:', profileError);
      const { data: current } = await supabase.auth.getSession();
      if (current.session?.access_token === data.session.access_token) {
        const { error: signOutError } = await supabase.auth.signOut({ scope: 'local' });
        if (signOutError) console.error('Error al cerrar la sesión no válida:', signOutError);
      }
      return false;
    }
  }

  const signOut = () => {
    void supabase.auth.signOut({ scope: 'local' }).then(({ error }) => {
      if (error) alert('No se pudo cerrar la sesión. Inténtalo de nuevo.');
    }).catch((error) => {
      console.error('Error al cerrar la sesión:', error);
      alert('No se pudo cerrar la sesión. Inténtalo de nuevo.');
    });
  };

  return (
    <AuthContext.Provider value={{ user, loading, signIn, signOut }}>
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used inside AuthProvider');
  return ctx;
}
