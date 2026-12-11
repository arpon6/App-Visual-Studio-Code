import { useState } from 'react';
import { useAuth } from '../lib/AuthContext';

function Login() {
  const { signIn } = useAuth();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState(false);
  const [submitting, setSubmitting] = useState(false);

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    if (submitting) return;
    setError(false);
    setSubmitting(true);
    try {
      const success = await signIn(email, password);
      if (!success) setError(true);
    } catch (signInError) {
      console.error('Error al iniciar sesión:', signInError);
      setError(true);
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div style={{
      display: 'flex', flexDirection: 'column', alignItems: 'center',
      justifyContent: 'center', height: '100vh', gap: '24px',
      background: 'var(--bg, #0f1117)', color: 'var(--text, #f4f7ff)'
    }}>
      <div style={{ textAlign: 'center' }}>
        <h1 style={{ margin: 0 }}>SD Oyonesa</h1>
        <p style={{ opacity: 0.6, marginTop: '8px' }}>Introduce tus credenciales</p>
      </div>
      
      <form onSubmit={handleLogin} style={{ display: 'flex', flexDirection: 'column', gap: '12px', width: '300px' }}>
        <input 
          type="email"
          placeholder="Correo electrónico"
          autoComplete="username"
          required
          value={email}
          onChange={e => setEmail(e.target.value)}
          style={{ padding: '12px', borderRadius: '8px', border: '1px solid #333', background: '#1c1f26', color: '#fff' }}
        />
        <input 
          type="password"
          placeholder="Contraseña" 
          autoComplete="current-password"
          required
          value={password} 
          onChange={e => setPassword(e.target.value)}
          style={{ padding: '12px', borderRadius: '8px', border: '1px solid #333', background: '#1c1f26', color: '#fff' }}
        />
        {error && <p style={{ color: '#f44242', fontSize: '0.8rem', textAlign: 'center' }}>No se pudo iniciar sesión. Comprueba tus credenciales y contacta con el administrador si el problema continúa.</p>}
        <button type="submit" className="primary-button" disabled={submitting} style={{ padding: '12px' }}>
          {submitting ? 'Entrando...' : 'Entrar'}
        </button>
      </form>
    </div>
  );
}

export default Login;