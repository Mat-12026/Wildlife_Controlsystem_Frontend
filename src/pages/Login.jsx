import React, { useState } from 'react';
import { useNavigate } from 'react-router-dom';

const RAW_API = (import.meta.env.VITE_API_URL || 'https://wildlife-controlsystem-backend.onrender.com/api').replace(/\/+$/, '');
const API_BASE = RAW_API.endsWith('/api') ? RAW_API : `${RAW_API}/api`;

const PATAGONIA_BG =
  'https://images.unsplash.com/photo-1464822759023-fed622ff2c3b?auto=format&fit=crop&w=1920&q=80';

const Login = () => {
  const [credenciales, setCredenciales] = useState({ username: '', password: '' });
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const navigate = useNavigate();

  const handleChange = (e) => {
    setCredenciales({ ...credenciales, [e.target.name]: e.target.value });
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError('');
    setLoading(true);

    try {
      const response = await fetch(`${API_BASE}/login/`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify(credenciales),
      });

      if (response.ok) {
        const data = await response.json();
        if (!data.token) {
          setError('El servidor no devolvió un token de sesión válido. Verifica el despliegue del backend.');
          return;
        }

        const fullName =
          data.nombre_completo ||
          [data.first_name, data.last_name].filter(Boolean).join(' ').trim() ||
          data.username;

        sessionStorage.setItem('auth_token', data.token);
        sessionStorage.setItem('operator_user', data.login_user || data.username);
        sessionStorage.setItem('operator_name', fullName);
        sessionStorage.setItem('operator_role', data.role === 'admin' ? 'admin' : 'operator');
        navigate('/admin/dashboard');
      } else if (response.status === 429) {
        setError('Demasiados intentos de inicio de sesión. Espera un minuto e inténtalo nuevamente.');
      } else {
        const errorData = await response.json().catch(() => ({}));
        setError(errorData.error || errorData.detail || 'Credenciales inválidas. Inténtalo nuevamente.');
      }
    } catch (err) {
      console.error('Login Error:', err);
      setError('Error de conexión. Verifica que el servidor backend esté activo.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div
      className="d-flex align-items-center justify-content-center px-3"
      style={{
        minHeight: '100vh',
        backgroundColor: '#0d1015',
        backgroundImage: `linear-gradient(rgba(10, 12, 16, 0.62), rgba(10, 12, 16, 0.84)), url("${PATAGONIA_BG}")`,
        backgroundSize: 'cover',
        backgroundPosition: 'center',
        backgroundRepeat: 'no-repeat',
      }}
    >
      <div
        className="card p-4 p-sm-5 shadow-lg text-light border border-secondary rounded-0"
        style={{
          width: '100%',
          maxWidth: '460px',
          backgroundColor: 'rgba(18, 20, 24, 0.90)',
          backdropFilter: 'blur(6px)',
          borderTop: '3px solid var(--tp-gold)',
        }}
      >
        <div className="text-center mb-4">
          <p
            className="text-uppercase mb-1"
            style={{
              color: 'var(--tp-gold)',
              fontWeight: '700',
              letterSpacing: '3px',
              fontSize: '0.78rem',
            }}
          >
            WILD LIFE ADVENTURE
          </p>
          <h2
            className="fw-bold text-uppercase text-white mb-2"
            style={{ letterSpacing: '1.5px', fontSize: '1.65rem' }}
          >
            Control System
          </h2>
          <p className="small mb-0" style={{ color: '#c4c9d0' }}>
            Ingresa tus credenciales corporativas para acceder a la consola operativa de Patagonia.
          </p>
        </div>

        {error && (
          <div className="alert alert-danger rounded-0 small py-2 text-center" role="alert">
            {error}
          </div>
        )}

        <form onSubmit={handleSubmit}>
          <div className="mb-3">
            <label
              className="form-label text-light small text-uppercase fw-bold"
              style={{ letterSpacing: '0.5px' }}
            >
              Usuario Corporativo
            </label>
            <div className="input-group">
              <span className="input-group-text bg-black border-secondary text-light rounded-0">
                <i className="bi bi-person"></i>
              </span>
              <input
                type="text"
                name="username"
                autoComplete="username"
                className="form-control bg-black text-light border-secondary rounded-0"
                placeholder="ej. admin"
                onChange={handleChange}
                required
              />
            </div>
          </div>

          <div className="mb-4">
            <label
              className="form-label text-light small text-uppercase fw-bold"
              style={{ letterSpacing: '0.5px' }}
            >
              Contraseña
            </label>
            <div className="input-group">
              <span className="input-group-text bg-black border-secondary text-light rounded-0">
                <i className="bi bi-lock"></i>
              </span>
              <input
                type="password"
                name="password"
                autoComplete="current-password"
                className="form-control bg-black text-light border-secondary rounded-0"
                placeholder="••••••••"
                onChange={handleChange}
                required
              />
            </div>
          </div>

          <button
            type="submit"
            className="btn w-100 fw-bold text-uppercase rounded-0 py-3 mb-3"
            style={{ backgroundColor: 'var(--tp-gold)', color: '#000', letterSpacing: '1px' }}
            disabled={loading}
          >
            {loading ? 'Autenticando...' : 'Iniciar Sesión'}
          </button>
        </form>

        <div className="text-center mt-3">
          <a
            href="/"
            className="text-light opacity-75 text-decoration-none small text-uppercase"
            style={{ letterSpacing: '1px' }}
          >
            <i className="bi bi-arrow-left me-2"></i>Volver al Sitio Público
          </a>
        </div>
      </div>
    </div>
  );
};

export default Login;