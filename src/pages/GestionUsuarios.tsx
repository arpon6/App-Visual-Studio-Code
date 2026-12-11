import { useEffect, useState } from 'react';
import { supabase } from '../lib/supabaseClient';
import { useAuth, type UserRole } from '../lib/AuthContext';

interface AppUserRow {
  id: string;
  username: string;
  role: UserRole;
}

function GestionUsuarios() {
  const { user } = useAuth();
  const canView = Boolean(user && user.role !== 'jugador');
  const canManage = user?.role === 'SUPER_ADMIN';
  const [appUsers, setAppUsers] = useState<AppUserRow[]>([]);
  const [error, setError] = useState('');

  useEffect(() => {
    if (!canView) return;
    let active = true;
    void supabase.from('app_users').select('id, username, role').then(({ data, error: fetchError }) => {
      if (!active) return;
      if (fetchError) {
        setError('No se pudieron cargar los usuarios.');
        return;
      }
      setAppUsers((data || []).map((row) => ({
        ...row,
        role: row.role === 'cuerpo_tecnico' ? 'entrenador' : row.role,
      })));
    });
    return () => { active = false; };
  }, [canView]);

  async function updateRole(userId: string, role: UserRole) {
    const { data, error: updateError } = await supabase.from('app_users').update({ role }).eq('id', userId).select('id');
    if (updateError || !data?.length) {
      setError('No se pudo actualizar el rol.');
      return;
    }
    setError('');
    setAppUsers((previous) => previous.map((entry) => entry.id === userId ? { ...entry, role } : entry));
  }

  if (!canView) return <div style={{ padding: '20px' }}>No tienes permisos para ver esta sección.</div>;

  return (
    <section className="page-section">
      <div className="page-title"><h1>Gestión de usuarios</h1></div>
      <div className="card">
        <h2>Usuarios registrados</h2>
        <p>Las contraseñas se gestionan en Supabase Auth. Solo un administrador puede cambiar los roles.</p>
        {error && <p role="alert">{error}</p>}
        <table className="list-table">
          <thead><tr><th>Usuario</th><th>Rol</th></tr></thead>
          <tbody>
            {appUsers.map((entry) => (
              <tr key={entry.id}>
                <td>{entry.username}</td>
                <td>
                  <select
                    value={entry.role}
                    disabled={!canManage}
                    onChange={(event) => void updateRole(entry.id, event.target.value as UserRole)}
                  >
                    <option value="jugador">Jugador</option>
                    <option value="entrenador">Entrenador</option>
                    <option value="preparador_fisico">Preparador físico</option>
                    <option value="directivo">Directivo</option>
                    <option value="SUPER_ADMIN">SUPER_ADMIN</option>
                  </select>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}

export default GestionUsuarios;
