import { BrowserRouter as Router, Routes, Route, Navigate } from 'react-router-dom';
import Home from './pages/Home';
import Catalogo from './pages/Catalogo';
import Login from './pages/Login';
import AdminDashboard from './pages/AdminDashboard';
import ReservaPage from './pages/ReservaPage';

const RutaProtegida = ({ children }) => {
  const usuarioActivo = sessionStorage.getItem('operator_user');
  if (!usuarioActivo) {
    return <Navigate to="/login" replace />;
  }
  return children;
};

function App() {
  return (
    <Router>
      <Routes>
        {/* Rutas Públicas */}
        <Route path="/" element={<Home />} />
        <Route path="/catalogo" element={<Catalogo />} />
        <Route path="/login" element={<Login />} />
        <Route path="/reservar" element={<ReservaPage />} />

        {/* Rutas Protegidas por Sesión de Pestaña */}
        <Route
          path="/admin/dashboard"
          element={
            <RutaProtegida>
              <AdminDashboard />
            </RutaProtegida>
          }
        />
      </Routes>
    </Router>
  );
}

export default App;