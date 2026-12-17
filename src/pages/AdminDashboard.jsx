import React, { useState, useEffect, useRef } from 'react';
import { useNavigate } from 'react-router-dom';

const RAW_API = (import.meta.env.VITE_API_URL || 'https://wildlife-controlsystem-backend.onrender.com/api').replace(/\/+$/, '');
const API_BASE = RAW_API.endsWith('/api') ? RAW_API : `${RAW_API}/api`;

// Helper autenticado SOLO para el backend propio (nunca usar en APIs externas como Nominatim)
const apiFetch = async (url, options = {}) => {
  const token = sessionStorage.getItem('auth_token') || '';
  const headers = {
    ...(options.headers || {}),
    ...(token ? { Authorization: `Token ${token}` } : {}),
  };

  const res = await fetch(url, { ...options, headers });

  if (res.status === 401) {
    sessionStorage.clear();
    if (window.location.pathname !== '/login') {
      window.location.replace('/login');
    }
  }
  return res;
};

// --- CAPACIDAD AUTOMÁTICA POR TIPO DE VEHÍCULO ---
const CAPACIDAD_POR_TIPO = {
  AUTO: 2,
  VAN: 4,
  MINIVAN: 10,
  MINIBUS_19: 19,
  MINIBUS_24: 24,
  BUS_46: 46,
};

// --- UTILIDADES DE FECHA ---
const formatLocalDate = (dateObj) => {
  const year = dateObj.getFullYear();
  const month = String(dateObj.getMonth() + 1).padStart(2, '0');
  const day = String(dateObj.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
};

const formatDisplayDate = (dateStr) => {
  if (!dateStr) return 'N/R';
  const str = String(dateStr).trim();
  const match = str.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (match) {
    return `${match[3]}-${match[2]}-${match[1]}`;
  }
  return str;
};

const formatDisplayDateTime = (isoStr) => {
  if (!isoStr) return 'Nunca';
  const date = new Date(isoStr);
  if (Number.isNaN(date.getTime())) return String(isoStr);
  const day = String(date.getDate()).padStart(2, '0');
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const year = date.getFullYear();
  const hours = String(date.getHours()).padStart(2, '0');
  const minutes = String(date.getMinutes()).padStart(2, '0');
  return `${day}-${month}-${year} ${hours}:${minutes}`;
};

const formatDatesInText = (text) => {
  if (!text) return '';
  return String(text).replace(/\b(\d{4})-(\d{2})-(\d{2})\b/g, '$3-$2-$1');
};

const formatearErrorBackend = (errObj) => {
  if (!errObj) return 'Error desconocido.';
  if (typeof errObj === 'string') return errObj;
  if (errObj.error) return String(errObj.error);
  if (errObj.detail) return String(errObj.detail);
  return Object.entries(errObj)
    .map(([campo, mensajes]) => {
      const texto = Array.isArray(mensajes) ? mensajes.join(', ') : String(mensajes);
      return `${campo}: ${texto}`;
    })
    .join('\n');
};

const addBusinessDays = (startDate, businessDays) => {
  const result = new Date(startDate.getFullYear(), startDate.getMonth(), startDate.getDate());
  let added = 0;
  while (added < businessDays) {
    result.setDate(result.getDate() + 1);
    const dayOfWeek = result.getDay();
    if (dayOfWeek !== 0 && dayOfWeek !== 6) {
      added++;
    }
  }
  return result;
};

const isWeekendDate = (dateStr) => {
  if (!dateStr) return false;
  const d = new Date(`${dateStr}T00:00:00`);
  const day = d.getDay();
  return day === 0 || day === 6;
};

// --- UTILIDADES DE RUT CHILENO ---
const limpiarRut = (rut) => (rut || '').replace(/[^0-9kK]/g, '').toUpperCase();

const formatearRutChileno = (valor) => {
  const limpio = limpiarRut(valor);
  if (!limpio) return '';
  if (limpio.length === 1) return limpio;
  const cuerpo = limpio.slice(0, -1);
  const dv = limpio.slice(-1);
  const cuerpoFormateado = cuerpo.replace(/\B(?=(\d{3})+(?!\d))/g, '.');
  return `${cuerpoFormateado}-${dv}`;
};

const validarRutChileno = (rut) => {
  const limpio = limpiarRut(rut);
  if (limpio.length < 7 || limpio.length > 9) return false;
  const cuerpo = limpio.slice(0, -1);
  const dv = limpio.slice(-1);
  if (!/^\d+$/.test(cuerpo) || Number(cuerpo) < 500000) return false;

  let suma = 0;
  let multiplicador = 2;
  for (let i = cuerpo.length - 1; i >= 0; i--) {
    suma += parseInt(cuerpo[i], 10) * multiplicador;
    multiplicador = multiplicador === 7 ? 2 : multiplicador + 1;
  }

  const resto = 11 - (suma % 11);
  const dvEsperado = resto === 11 ? '0' : resto === 10 ? 'K' : String(resto);
  return dv === dvEsperado;
};

// --- UTILIDADES DE MAPA INTERACTIVO LEAFLET ---
const getInitialCoordsForOrigin = (originText) => {
  const origin = (originText || '').toLowerCase();
  if (origin.includes('natales') || origin.includes('paine')) return [-51.7299, -72.5060];
  if (origin.includes('calafate') || origin.includes('chalten') || origin.includes('chaltén')) return [-50.3379, -72.2648];
  return [-53.1638, -70.9171];
};

const parseCoordsFromPickup = (pickupStr) => {
  if (!pickupStr) return null;
  const match = pickupStr.match(/\((-?\d+\.\d+),\s*(-?\d+\.\d+)\)/);
  if (match) {
    return [parseFloat(match[1]), parseFloat(match[2])];
  }
  return null;
};

const loadLeafletAssets = () =>
  new Promise((resolve, reject) => {
    if (window.L) {
      resolve(window.L);
      return;
    }
    if (!document.getElementById('leaflet-css')) {
      const link = document.createElement('link');
      link.id = 'leaflet-css';
      link.rel = 'stylesheet';
      link.href = 'https://unpkg.com/leaflet@1.9.4/dist/leaflet.css';
      document.head.appendChild(link);
    }
    const existingScript = document.getElementById('leaflet-js');
    if (existingScript) {
      existingScript.addEventListener('load', () => resolve(window.L));
      return;
    }
    const script = document.createElement('script');
    script.id = 'leaflet-js';
    script.src = 'https://unpkg.com/leaflet@1.9.4/dist/leaflet.js';
    script.async = true;
    script.onload = () => resolve(window.L);
    script.onerror = reject;
    document.body.appendChild(script);
  });

// --- CÁLCULO DE TARIFA SEGÚN PAQUETE Y PASAJEROS ---
const calcularTarifaPaquete = (paquete, cantidadPax) => {
  if (!paquete) return 0;
  const pax = Number(cantidadPax) || 1;
  const tiers = [
    { max: 2, val: paquete.pax_2 },
    { max: 4, val: paquete.pax_4 },
    { max: 10, val: paquete.pax_10 },
    { max: 19, val: paquete.pax_19 },
    { max: 24, val: paquete.pax_24 },
    { max: 46, val: paquete.pax_46 },
  ];

  for (const tier of tiers) {
    if (tier.max >= pax && tier.val !== null && tier.val !== undefined && tier.val !== '') {
      return Number(tier.val);
    }
  }
  const available = tiers
    .map((t) => Number(t.val))
    .filter((v) => !Number.isNaN(v) && v > 0);
  return available.length > 0 ? available[available.length - 1] : 0;
};

const normalizarTipoServicio = (categoria) => {
  if (categoria === 'EXCURSION') return 'Tour';
  if (categoria === 'TRASLADO') return 'Transfer';
  return categoria || 'Transfer';
};

const createEmptyExtraPassenger = (index) => ({
  id: Date.now() + index,
  nombre: '',
  nacionalidad: '',
  edad: '',
  rut: '',
  dieta: '',
});

const getNotifKey = (n) =>
  n.id !== undefined && n.id !== null
    ? `id:${n.id}`
    : `${n.categoria || ''}|${n.titulo || ''}|${n.mensaje || ''}`;

const getEstadoVehiculo = (v) =>
  Object.prototype.hasOwnProperty.call(v, 'disponibilidad')
    ? v.disponibilidad || 'DISPONIBLE'
    : v.estado || 'DISPONIBLE';

const AdminDashboard = () => {
  const [vistaActiva, setVistaActiva] = useState('inicio');
  const [busqueda, setBusqueda] = useState('');
  const [loading, setLoading] = useState(true);
  const [errorConexion, setErrorConexion] = useState('');
  const [errorUsuarios, setErrorUsuarios] = useState('');

  // Datos desde PostgreSQL
  const [asignaciones, setAsignaciones] = useState([]);
  const [reservas, setReservas] = useState([]);
  const [clientes, setClientes] = useState([]);
  const [tarifas, setTarifas] = useState([]);
  const [vehiculos, setVehiculos] = useState([]);
  const [conductores, setConductores] = useState([]);
  const [notificaciones, setNotificaciones] = useState([]);
  const [usuarios, setUsuarios] = useState([]);

  // Estado del formulario CRUD dinámico (Crear / Editar)
  const [mostrarForm, setMostrarForm] = useState(false);
  const [editId, setEditId] = useState(null);
  const [formData, setFormData] = useState({});
  const [pasajerosAdicionales, setPasajerosAdicionales] = useState([]);
  const [guardandoReserva, setGuardandoReserva] = useState(false);
  const [guardandoUsuario, setGuardandoUsuario] = useState(false);
  const [rutError, setRutError] = useState('');

  // Estados para consulta de patente chilena en Flota
  const [consultandoPatente, setConsultandoPatente] = useState(false);
  const [patenteStatusMsg, setPatenteStatusMsg] = useState('');

  // Estados y referencias para el mapa interactivo en Reservas
  const [mapSearchQuery, setMapSearchQuery] = useState('');
  const [mapStatusMsg, setMapStatusMsg] = useState('Haz clic en el mapa, arrastra el pin o busca una dirección para fijar el punto de pick-up.');
  const [locatingGps, setLocatingGps] = useState(false);
  const [searchingPlace, setSearchingPlace] = useState(false);
  const mapContainerRef = useRef(null);
  const mapInstanceRef = useRef(null);
  const markerRef = useRef(null);

  const navigate = useNavigate();
  const operatorUser = sessionStorage.getItem('operator_user') || '';
  const operatorDisplayName = sessionStorage.getItem('operator_name') || operatorUser || 'Usuario';
  const storedRole = sessionStorage.getItem('operator_role');
  const role = storedRole === 'admin' ? 'admin' : 'operator';
  const isAdmin = role === 'admin';

  // Fechas límite
  const hoyStr = formatLocalDate(new Date());
  const minFechaHabil = formatLocalDate(addBusinessDays(new Date(), 30));

  // Matriz de permisos: Admin todo (incluye cuentas); Operador solo Clientes, Reservas y Despacho
  const puedeEditarTabla = (tabla) => {
    if (isAdmin) {
      return ['clientes', 'reservas', 'asignaciones', 'tarifas', 'vehiculos', 'conductores', 'usuarios'].includes(tabla);
    }
    return ['clientes', 'reservas', 'asignaciones'].includes(tabla);
  };

  const handleLogout = async () => {
    try {
      if (sessionStorage.getItem('auth_token')) {
        await apiFetch(`${API_BASE}/logout/`, { method: 'POST' });
      }
    } catch {
      // Aunque falle la red, limpiamos la sesión local
    } finally {
      sessionStorage.clear();
      navigate('/login');
    }
  };

  const cargarTodo = async () => {
    setLoading(true);
    setErrorConexion('');
    try {
      const peticiones = [
        apiFetch(`${API_BASE}/manage/asignaciones/`),
        apiFetch(`${API_BASE}/manage/reservas/`),
        apiFetch(`${API_BASE}/manage/clientes/`),
        apiFetch(`${API_BASE}/manage/tarifas/`),
        apiFetch(`${API_BASE}/manage/vehiculos/`),
        apiFetch(`${API_BASE}/manage/conductores/`),
        apiFetch(`${API_BASE}/dashboard/notificaciones/`),
      ];

      if (isAdmin) {
        peticiones.push(apiFetch(`${API_BASE}/manage/usuarios/`).catch(() => null));
      }

      const [rAsig, rRes, rCli, rTar, rVeh, rCond, rNotif, rUsu] = await Promise.all(peticiones);

      if (
        rAsig.status === 401 ||
        rRes.status === 401 ||
        rCli.status === 401
      ) {
        return;
      }

      if (!rAsig.ok && !rRes.ok && !rCli.ok) {
        throw new Error(`El servidor respondió con estado ${rRes.status}`);
      }

      if (rAsig.ok) setAsignaciones(await rAsig.json());
      if (rRes.ok) setReservas(await rRes.json());
      if (rCli.ok) setClientes(await rCli.json());
      if (rTar.ok) setTarifas(await rTar.json());
      if (rVeh.ok) setVehiculos(await rVeh.json());
      if (rCond.ok) setConductores(await rCond.json());
      if (rNotif.ok) {
        const rawNotifs = await rNotif.json();
        const dismissed = JSON.parse(localStorage.getItem('dismissed_notifications') || '[]');
        setNotificaciones(rawNotifs.filter((n) => !dismissed.includes(getNotifKey(n))));
      }

      if (isAdmin) {
        if (rUsu && rUsu.ok) {
          setUsuarios(await rUsu.json());
          setErrorUsuarios('');
        } else if (rUsu && rUsu.status === 403) {
          setUsuarios([]);
          setErrorUsuarios('No tienes permisos de administrador para gestionar cuentas de usuario.');
        } else if (rUsu && rUsu.status === 404) {
          setUsuarios([]);
          setErrorUsuarios('El endpoint /api/manage/usuarios/ aún no está habilitado o desplegado en el backend.');
        } else {
          setUsuarios([]);
          setErrorUsuarios('No se pudieron cargar las cuentas de usuario desde el servidor.');
        }
      }
    } catch (err) {
      console.error('Error cargando datos desde PostgreSQL:', err);
      setErrorConexion('No se pudieron cargar los datos desde el servidor. Verifica que Render esté activo e intenta recargar.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (!sessionStorage.getItem('operator_user') || !sessionStorage.getItem('auth_token')) {
      navigate('/login', { replace: true });
      return;
    }
    cargarTodo();
  }, [navigate]);

  const cambiarTab = (nuevaVista) => {
    if (nuevaVista === 'usuarios' && !isAdmin) return;
    setVistaActiva(nuevaVista);
    setBusqueda('');
    setMostrarForm(false);
    setEditId(null);
    setFormData({});
    setPasajerosAdicionales([]);
    setPatenteStatusMsg('');
    setRutError('');
  };

  // --- CONSULTA DE PATENTE CHILENA ---
  const handleConsultarPatente = async () => {
    const patenteLimpia = (formData.patente || '').replace(/[^a-zA-Z0-9]/g, '').toUpperCase();
    if (patenteLimpia.length !== 6) {
      setPatenteStatusMsg('Ingresa una patente válida de 6 caracteres (ej: KJHS45).');
      return;
    }

    setConsultandoPatente(true);
    setPatenteStatusMsg('Consultando datos del vehículo...');
    try {
      const res = await apiFetch(`${API_BASE}/vehiculos/consultar-patente/${patenteLimpia}/`);
      const data = await res.json().catch(() => ({}));

      if (res.ok && data.encontrado) {
        setFormData((prev) => ({
          ...prev,
          patente: patenteLimpia,
          marca: data.marca || prev.marca || '',
          modelo: data.modelo || prev.modelo || '',
          anio: data.anio || prev.anio || '',
        }));
        setPatenteStatusMsg('Datos del vehículo completados automáticamente.');
      } else {
        setPatenteStatusMsg(
          data.mensaje || data.error || data.detail || 'No se encontraron datos automáticos. Ingresa marca, modelo y año manualmente.'
        );
      }
    } catch (err) {
      console.error('Error consultando patente:', err);
      setPatenteStatusMsg('No se pudo conectar con el servicio de patentes. Completa los campos manualmente.');
    } finally {
      setConsultandoPatente(false);
    }
  };

  // --- MAPA INTERACTIVO EN FORMULARIO DE RESERVAS ---
  const actualizarPickupDesdeCoords = async (lat, lng, customLabel = null) => {
    const roundedLat = Number(lat).toFixed(6);
    const roundedLng = Number(lng).toFixed(6);

    if (customLabel) {
      setFormData((prev) => ({
        ...prev,
        punto_pickup: `${customLabel} (${roundedLat}, ${roundedLng})`,
      }));
      setMapStatusMsg('Coordenadas de pick-up confirmadas en el mapa.');
      return;
    }

    setMapStatusMsg('Obteniendo dirección exacta...');
    try {
      const res = await fetch(
        `https://nominatim.openstreetmap.org/reverse?format=jsonv2&lat=${roundedLat}&lon=${roundedLng}`
      );
      const data = await res.json();
      const addressLabel = data.display_name
        ? data.display_name.split(',').slice(0, 3).join(',').trim()
        : 'Ubicación Patagonia';

      setFormData((prev) => ({
        ...prev,
        punto_pickup: `${addressLabel} (${roundedLat}, ${roundedLng})`,
      }));
      setMapStatusMsg('Punto de pick-up fijado correctamente.');
    } catch {
      setFormData((prev) => ({
        ...prev,
        punto_pickup: `Pin GPS (${roundedLat}, ${roundedLng})`,
      }));
      setMapStatusMsg('Coordenadas GPS guardadas.');
    }
  };

  useEffect(() => {
    if (!mostrarForm || vistaActiva !== 'reservas' || !mapContainerRef.current) return;
    let isMounted = true;

    const coordsGuardadas = parseCoordsFromPickup(formData.punto_pickup);
    const initialCoords = coordsGuardadas || [-50.3379, -72.2648];

    loadLeafletAssets()
      .then((L) => {
        if (!isMounted || mapInstanceRef.current) return;

        const map = L.map(mapContainerRef.current).setView(initialCoords, 13);
        L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
          attribution: '&copy; OpenStreetMap contributors',
          maxZoom: 19,
        }).addTo(map);

        const pinIcon = L.divIcon({
          className: 'custom-pickup-pin',
          html: `<div style="background:#d4af37;border:3px solid #000;width:22px;height:22px;border-radius:50%;box-shadow:0 0 12px rgba(0,0,0,0.9);"></div>`,
          iconSize: [22, 22],
          iconAnchor: [11, 11],
        });

        const marker = L.marker(initialCoords, { draggable: true, icon: pinIcon }).addTo(map);

        marker.on('dragend', () => {
          const pos = marker.getLatLng();
          actualizarPickupDesdeCoords(pos.lat, pos.lng);
        });

        map.on('click', (e) => {
          marker.setLatLng(e.latlng);
          actualizarPickupDesdeCoords(e.latlng.lat, e.latlng.lng);
        });

        mapInstanceRef.current = map;
        markerRef.current = marker;
        setTimeout(() => map.invalidateSize(), 150);
      })
      .catch((err) => {
        console.error('Error inicializando mapa:', err);
        setMapStatusMsg('No se pudo cargar el mapa interactivo.');
      });

    return () => {
      isMounted = false;
      if (mapInstanceRef.current) {
        mapInstanceRef.current.remove();
        mapInstanceRef.current = null;
      }
    };
  }, [mostrarForm, vistaActiva]);

  const handleBuscarEnMapa = async () => {
    if (!mapSearchQuery.trim()) return;
    setSearchingPlace(true);
    setMapStatusMsg(`Buscando "${mapSearchQuery}"...`);
    try {
      const query = encodeURIComponent(`${mapSearchQuery}, Patagonia`);
      const res = await fetch(`https://nominatim.openstreetmap.org/search?format=json&limit=1&q=${query}`);
      const results = await res.json();
      if (results && results.length > 0) {
        const place = results[0];
        const lat = parseFloat(place.lat);
        const lon = parseFloat(place.lon);
        if (mapInstanceRef.current && markerRef.current) {
          mapInstanceRef.current.setView([lat, lon], 15);
          markerRef.current.setLatLng([lat, lon]);
        }
        const shortName = place.display_name.split(',').slice(0, 3).join(',').trim();
        await actualizarPickupDesdeCoords(lat, lon, shortName);
      } else {
        setMapStatusMsg('No se encontró el lugar. Haz clic directamente sobre el mapa.');
      }
    } catch {
      setMapStatusMsg('Error al buscar dirección. Marca el punto directamente en el mapa.');
    } finally {
      setSearchingPlace(false);
    }
  };

  const handleUbicacionActualGps = () => {
    if (!navigator.geolocation) {
      setMapStatusMsg('Tu navegador no soporta geolocalización.');
      return;
    }
    setLocatingGps(true);
    setMapStatusMsg('Detectando ubicación GPS...');
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        const { latitude, longitude } = pos.coords;
        if (mapInstanceRef.current && markerRef.current) {
          mapInstanceRef.current.setView([latitude, longitude], 15);
          markerRef.current.setLatLng([latitude, longitude]);
        }
        actualizarPickupDesdeCoords(latitude, longitude);
        setLocatingGps(false);
      },
      () => {
        setMapStatusMsg('Permiso GPS denegado. Selecciona el punto manualmente en el mapa.');
        setLocatingGps(false);
      },
      { enableHighAccuracy: true, timeout: 10000 }
    );
  };

  // --- OPERACIONES CRUD GENÉRICAS ---
  const abrirCrear = (valoresIniciales = {}) => {
    setEditId(null);
    setPasajerosAdicionales([]);
    setPatenteStatusMsg('');
    setRutError('');
    setMapSearchQuery('');
    setMapStatusMsg('Haz clic en el mapa, arrastra el pin o busca una dirección para fijar el punto de pick-up.');
    if (vistaActiva === 'reservas') {
      setFormData({
        cantidad_pasajeros: 1,
        costo_total: 0,
        estado_reserva: 'RESERVADO',
        ...valoresIniciales,
      });
    } else if (vistaActiva === 'vehiculos') {
      setFormData({
        patente: '',
        marca: '',
        modelo: '',
        anio: '',
        tipo_vehiculo: 'VAN',
        capacidad_pax: CAPACIDAD_POR_TIPO.VAN,
        ...valoresIniciales,
      });
    } else if (vistaActiva === 'usuarios') {
      setFormData({
        username: '',
        first_name: '',
        last_name: '',
        email: '',
        role: 'operator',
        is_active: true,
        password: '',
        password_confirm: '',
        ...valoresIniciales,
      });
    } else {
      setFormData(valoresIniciales);
    }
    setMostrarForm(true);
  };

  const abrirEditar = (item) => {
    setEditId(item.id);
    setPatenteStatusMsg('');
    setRutError('');
    if (vistaActiva === 'reservas') {
      const matchedTarifa = tarifas.find(
        (t) => (t.servicio || '').toLowerCase() === (item.destino || '').toLowerCase()
      );
      const totalPax = Math.max(1, Number(item.cantidad_pasajeros) || 1);
      setPasajerosAdicionales(
        Array.from({ length: totalPax - 1 }, (_, i) => createEmptyExtraPassenger(i))
      );
      setFormData({
        ...item,
        paquete_id: matchedTarifa ? matchedTarifa.id : '',
      });
    } else if (vistaActiva === 'vehiculos') {
      const tipo = item.tipo_vehiculo || 'VAN';
      setFormData({
        ...item,
        marca: item.marca || '',
        modelo: item.modelo || '',
        anio: item.anio || '',
        tipo_vehiculo: tipo,
        capacidad_pax: CAPACIDAD_POR_TIPO[tipo] || item.capacidad_pax || 4,
      });
    } else if (vistaActiva === 'conductores') {
      setFormData({
        ...item,
        rut_dni: formatearRutChileno(item.rut_dni || ''),
      });
    } else if (vistaActiva === 'usuarios') {
      setFormData({
        id: item.id,
        username: item.username || '',
        first_name: item.first_name || '',
        last_name: item.last_name || '',
        email: item.email || '',
        role: item.role || (item.is_superuser || item.is_staff ? 'admin' : 'operator'),
        is_active: item.is_active !== undefined ? Boolean(item.is_active) : true,
        password: '',
        password_confirm: '',
      });
    } else {
      setFormData({ ...item });
    }
    setMostrarForm(true);
  };

  // Selección de paquete turístico desde PostgreSQL + cálculo automático de tarifa
  const handleSelectPaqueteReserva = (paqueteId) => {
    const paquete = tarifas.find((t) => String(t.id) === String(paqueteId));
    if (!paquete) {
      setFormData((prev) => ({
        ...prev,
        paquete_id: '',
        destino: '',
        tipo_servicio: 'Transfer',
        costo_total: 0,
      }));
      return;
    }

    const totalPax = 1 + pasajerosAdicionales.length;
    const costoCalculado = calcularTarifaPaquete(paquete, totalPax);

    if (!formData.punto_pickup && mapInstanceRef.current && markerRef.current) {
      const coords = getInitialCoordsForOrigin(paquete.origen);
      mapInstanceRef.current.setView(coords, 13);
      markerRef.current.setLatLng(coords);
    }

    setFormData((prev) => ({
      ...prev,
      paquete_id: paquete.id,
      destino: paquete.servicio,
      tipo_servicio: normalizarTipoServicio(paquete.categoria),
      cantidad_pasajeros: totalPax,
      costo_total: costoCalculado,
    }));
  };

  // Manejo dinámico de pasajeros adicionales
  const handleCambiarCantidadPasajeros = (nuevaCantidadRaw) => {
    const nuevaCantidad = Math.max(1, Math.min(46, parseInt(nuevaCantidadRaw, 10) || 1));
    const extrasNecesarios = nuevaCantidad - 1;

    setPasajerosAdicionales((prev) => {
      if (extrasNecesarios > prev.length) {
        const nuevos = Array.from(
          { length: extrasNecesarios - prev.length },
          (_, i) => createEmptyExtraPassenger(prev.length + i)
        );
        return [...prev, ...nuevos];
      }
      return prev.slice(0, extrasNecesarios);
    });

    const paquete = tarifas.find((t) => String(t.id) === String(formData.paquete_id));
    setFormData((prev) => ({
      ...prev,
      cantidad_pasajeros: nuevaCantidad,
      costo_total: paquete ? calcularTarifaPaquete(paquete, nuevaCantidad) : prev.costo_total,
    }));
  };

  const actualizarPasajeroAdicional = (index, campo, valor) => {
    setPasajerosAdicionales((prev) =>
      prev.map((p, idx) => (idx === index ? { ...p, [campo]: valor } : p))
    );
  };

  // Guardado especializado para Reservas
  const guardarReserva = async (e) => {
    e.preventDefault();

    if (!formData.fecha_viaje || formData.fecha_viaje < minFechaHabil) {
      alert(`La fecha de viaje debe ser con al menos 30 días hábiles de anticipación (desde ${formatDisplayDate(minFechaHabil)}).`);
      return;
    }

    if (isWeekendDate(formData.fecha_viaje)) {
      alert('La fecha seleccionada cae en fin de semana. Por favor elige un día hábil (lunes a viernes).');
      return;
    }

    if (!formData.punto_pickup || !formData.punto_pickup.trim()) {
      alert('Debes fijar el punto de pick-up en el mapa interactivo antes de guardar.');
      return;
    }

    if (!formData.destino) {
      alert('Selecciona un paquete turístico de la base de datos.');
      return;
    }

    setGuardandoReserva(true);
    try {
      const titularObj = clientes.find((c) => String(c.id) === String(formData.cliente));

      for (let i = 0; i < pasajerosAdicionales.length; i++) {
        const extra = pasajerosAdicionales[i];
        if (!extra.nombre.trim()) continue;

        await apiFetch(`${API_BASE}/manage/clientes/`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({
            nombre: extra.nombre.trim(),
            email: titularObj?.email || `acompanante${i + 2}@wildlife.local`,
            telefono: titularObj?.telefono || 'N/A',
            nacionalidad: extra.nacionalidad.trim() || titularObj?.nacionalidad || 'No especificada',
            edad: Number(extra.edad) || 18,
            origen: 'Directo',
            dieta: extra.dieta.trim() || null,
          }),
        });
      }

      const url = editId ? `${API_BASE}/manage/reservas/${editId}/` : `${API_BASE}/manage/reservas/`;
      const method = editId ? 'PATCH' : 'POST';

      const payload = {
        cliente: formData.cliente,
        fecha_viaje: formData.fecha_viaje,
        punto_pickup: formData.punto_pickup,
        destino: formData.destino,
        tipo_servicio: formData.tipo_servicio || 'Transfer',
        cantidad_pasajeros: 1 + pasajerosAdicionales.length,
        costo_total: Number(formData.costo_total) || 0,
        estado_reserva: editId ? (formData.estado_reserva || 'RESERVADO') : 'RESERVADO',
      };

      const res = await apiFetch(url, {
        method,
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify(payload),
      });

      if (res.ok) {
        setMostrarForm(false);
        setEditId(null);
        setFormData({});
        setPasajerosAdicionales([]);
        cargarTodo();
      } else {
        const err = await res.json().catch(() => ({}));
        alert('Error de validación al guardar reserva:\n' + formatearErrorBackend(err));
      }
    } catch (error) {
      console.error('Error guardando reserva:', error);
      alert('Error de conexión con el servidor al guardar la reserva.');
    } finally {
      setGuardandoReserva(false);
    }
  };

  // Guardado especializado para Cuentas de Usuario (Admin / Operador en auth_user)
  const guardarUsuario = async (e) => {
    e.preventDefault();
    if (!isAdmin) return;

    const usernameLimpio = (formData.username || '').trim();
    if (!usernameLimpio) {
      alert('El nombre de usuario es obligatorio.');
      return;
    }
    if (/\s/.test(usernameLimpio)) {
      alert('El nombre de usuario no puede contener espacios.');
      return;
    }

    const password = formData.password || '';
    const passwordConfirm = formData.password_confirm || '';

    if (!editId && !password) {
      alert('Debes ingresar una contraseña para crear la cuenta.');
      return;
    }
    if (password && password !== passwordConfirm) {
      alert('Las contraseñas no coinciden.');
      return;
    }

    const payload = {
      username: usernameLimpio,
      first_name: (formData.first_name || '').trim(),
      last_name: (formData.last_name || '').trim(),
      email: (formData.email || '').trim(),
      role: formData.role || 'operator',
      is_active: formData.is_active !== false && String(formData.is_active) !== 'false',
    };

    if (password) {
      payload.password = password;
    }

    const cuentaEditada = editId ? usuarios.find((u) => u.id === editId) : null;
    const editandoMiCuenta =
      Boolean(cuentaEditada) &&
      (cuentaEditada.username || '').toLowerCase() === operatorUser.toLowerCase();

    const url = editId
      ? `${API_BASE}/manage/usuarios/${editId}/`
      : `${API_BASE}/manage/usuarios/`;
    const method = editId ? 'PATCH' : 'POST';

    setGuardandoUsuario(true);
    try {
      const res = await apiFetch(url, {
        method,
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });

      if (res.ok) {
        const saved = await res.json().catch(() => ({}));
        if (editandoMiCuenta) {
          const nuevoUser = saved.username || payload.username;
          const nuevoNombre =
            saved.nombre_completo ||
            [saved.first_name, saved.last_name].filter(Boolean).join(' ').trim() ||
            nuevoUser;
          sessionStorage.setItem('operator_user', nuevoUser);
          sessionStorage.setItem('operator_name', nuevoNombre);
          sessionStorage.setItem('operator_role', saved.role === 'admin' ? 'admin' : 'operator');
        }
        setMostrarForm(false);
        setEditId(null);
        setFormData({});
        cargarTodo();
      } else {
        const err = await res.json().catch(() => ({}));
        alert('Error al guardar la cuenta:\n' + formatearErrorBackend(err));
      }
    } catch (error) {
      console.error('Error guardando usuario:', error);
      alert('Error de conexión con el servidor al guardar la cuenta.');
    } finally {
      setGuardandoUsuario(false);
    }
  };

  const eliminarUsuario = async (usuario) => {
    if (!isAdmin) return;
    if ((usuario.username || '').toLowerCase() === operatorUser.toLowerCase()) {
      alert('No puedes eliminar tu propia cuenta mientras tienes la sesión abierta.');
      return;
    }
    if (
      !window.confirm(
        `¿Estás seguro de eliminar permanentemente la cuenta "${usuario.username}" de la base de datos y del admin de Django?`
      )
    ) {
      return;
    }
    try {
      const res = await apiFetch(`${API_BASE}/manage/usuarios/${usuario.id}/`, {
        method: 'DELETE',
      });
      if (res.ok) {
        cargarTodo();
      } else {
        const err = await res.json().catch(() => ({}));
        alert('No se pudo eliminar la cuenta:\n' + formatearErrorBackend(err));
      }
    } catch (error) {
      console.error('Error eliminando usuario:', error);
      alert('Error de conexión con el servidor al eliminar la cuenta.');
    }
  };

  const guardarRegistro = async (e, endpoint) => {
    e.preventDefault();
    const url = editId ? `${API_BASE}/manage/${endpoint}/${editId}/` : `${API_BASE}/manage/${endpoint}/`;
    const method = editId ? 'PATCH' : 'POST';

    const payload = { ...formData };
    delete payload.id;
    delete payload.created_at;
    delete payload.updated_at;
    delete payload.monto_abono_10;
    delete payload.saldo_pendiente_90;
    delete payload.cliente_detalles;
    delete payload.solicitud_detalles;
    delete payload.conductor_nombre;
    delete payload.vehiculo_patente;
    delete payload.foto_documento;

    const camposNulables = [
      'pax_2', 'pax_4', 'pax_10', 'pax_19', 'pax_24', 'pax_46',
      'fecha_soap', 'fecha_permiso_circulacion', 'conductor_actual',
      'dieta', 'imagen', 'descripcion',
      'marca', 'modelo', 'anio',
    ];
    camposNulables.forEach((campo) => {
      if (payload[campo] === '') {
        payload[campo] = null;
      }
    });

    // Validación específica para Conductores
    if (endpoint === 'conductores') {
      if (!validarRutChileno(payload.rut_dni)) {
        setRutError('El RUT chileno ingresado no es válido (verifica número y dígito verificador).');
        alert('El RUT chileno ingresado no es válido. Por favor verifica el número y dígito verificador.');
        return;
      }
      payload.rut_dni = formatearRutChileno(payload.rut_dni);
      if (!editId) {
        payload.disponibilidad = 'DISPONIBLE';
      } else {
        delete payload.disponibilidad;
      }
    }

    // Validaciones específicas para Flota de Vehículos
    if (endpoint === 'vehiculos') {
      if (payload.fecha_revision_tecnica && payload.fecha_revision_tecnica < hoyStr) {
        alert('La fecha de vencimiento de la Revisión Técnica no puede ser anterior al día de hoy.');
        return;
      }
      if (payload.fecha_soap && payload.fecha_soap < hoyStr) {
        alert('La fecha de vencimiento del SOAP no puede ser anterior al día de hoy.');
        return;
      }
      if (payload.fecha_permiso_circulacion && payload.fecha_permiso_circulacion < hoyStr) {
        alert('La fecha de vencimiento del Permiso de Circulación no puede ser anterior al día de hoy.');
        return;
      }

      const tipoSeleccionado = payload.tipo_vehiculo || 'VAN';
      payload.tipo_vehiculo = tipoSeleccionado;
      payload.capacidad_pax = CAPACIDAD_POR_TIPO[tipoSeleccionado] || 4;
      payload.patente = (payload.patente || '').trim().toUpperCase();
      payload.marca = payload.marca ? String(payload.marca).trim() : null;
      payload.modelo = payload.modelo ? String(payload.modelo).trim() : null;
      payload.anio = payload.anio !== null && payload.anio !== undefined ? Number(payload.anio) : null;
      if (!editId && !payload.estado) {
        payload.estado = 'DISPONIBLE';
      }
      delete payload.conductor_actual;
    }

    try {
      const res = await apiFetch(url, {
        method,
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify(payload),
      });

      if (res.ok) {
        setMostrarForm(false);
        setEditId(null);
        setFormData({});
        setPatenteStatusMsg('');
        setRutError('');
        cargarTodo();
      } else {
        const err = await res.json().catch(() => ({}));
        alert('Error de validación:\n' + formatearErrorBackend(err));
      }
    } catch (error) {
      console.error('Error guardando registro:', error);
      alert('Error de conexión con el servidor al guardar.');
    }
  };

  const eliminarRegistro = async (endpoint, id) => {
    if (!window.confirm(`¿Estás seguro de eliminar el registro #${id} de PostgreSQL?`)) return;
    try {
      const res = await apiFetch(`${API_BASE}/manage/${endpoint}/${id}/`, {
        method: 'DELETE',
      });
      if (res.ok) {
        cargarTodo();
      } else {
        const err = await res.json().catch(() => ({}));
        alert('No se pudo eliminar el registro:\n' + formatearErrorBackend(err));
      }
    } catch (error) {
      console.error('Error eliminando registro:', error);
      alert('Error de conexión con el servidor al eliminar.');
    }
  };

  const actualizarAsignacionRapida = async (opId, campo, valor) => {
    try {
      const res = await apiFetch(`${API_BASE}/manage/asignaciones/${opId}/`, {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ [campo]: valor || null }),
      });
      if (res.ok) {
        cargarTodo();
      } else {
        const err = await res.json().catch(() => ({}));
        alert('No se pudo actualizar el despacho:\n' + formatearErrorBackend(err));
      }
    } catch (error) {
      console.error('Error actualizando despacho:', error);
      alert('Error de conexión con el servidor al actualizar el despacho.');
    }
  };

  // Cambio rápido de estado en tabla sin editar registro (Conductores y Flota)
  const actualizarEstadoRapido = async (endpoint, id, campo, nuevoValor) => {
    try {
      const res = await apiFetch(`${API_BASE}/manage/${endpoint}/${id}/`, {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ [campo]: nuevoValor }),
      });
      if (res.ok) {
        const updated = await res.json().catch(() => ({}));
        if (endpoint === 'conductores') {
          setConductores((prev) =>
            prev.map((item) => (item.id === id ? { ...item, ...updated, [campo]: nuevoValor } : item))
          );
        } else if (endpoint === 'vehiculos') {
          setVehiculos((prev) =>
            prev.map((item) => (item.id === id ? { ...item, ...updated, [campo]: nuevoValor } : item))
          );
        }
      } else {
        const err = await res.json().catch(() => ({}));
        alert('Error al actualizar estado:\n' + formatearErrorBackend(err));
      }
    } catch (error) {
      console.error('Error actualizando estado:', error);
      alert('Error de conexión con el servidor al cambiar el estado.');
    }
  };

  // Eliminación de notificaciones
  const eliminarNotificacion = async (notif) => {
    const key = getNotifKey(notif);
    const dismissed = JSON.parse(localStorage.getItem('dismissed_notifications') || '[]');
    if (!dismissed.includes(key)) {
      localStorage.setItem('dismissed_notifications', JSON.stringify([...dismissed, key]));
    }
    setNotificaciones((prev) => prev.filter((item) => getNotifKey(item) !== key));

    if (notif.id !== undefined && notif.id !== null) {
      try {
        await apiFetch(`${API_BASE}/dashboard/notificaciones/${notif.id}/`, { method: 'DELETE' });
      } catch {
        // Ignorar si la ruta de notificaciones es generada dinámicamente
      }
    }
  };

  const eliminarTodasNotificaciones = () => {
    if (!window.confirm('¿Estás seguro de borrar todas las notificaciones activas?')) return;
    const dismissed = JSON.parse(localStorage.getItem('dismissed_notifications') || '[]');
    const nuevasKeys = notificaciones.map(getNotifKey);
    const merged = Array.from(new Set([...dismissed, ...nuevasKeys]));
    localStorage.setItem('dismissed_notifications', JSON.stringify(merged));
    setNotificaciones([]);
  };

  // --- RENDERIZADO DE FORMULARIOS CRUD ---
  const renderFormularioCRUD = () => {
    if (!mostrarForm || !puedeEditarTabla(vistaActiva)) return null;

    const cuentaEnEdicion = editId && vistaActiva === 'usuarios' ? usuarios.find((u) => u.id === editId) : null;
    const esCuentaPropia =
      Boolean(cuentaEnEdicion) &&
      (cuentaEnEdicion.username || '').toLowerCase() === operatorUser.toLowerCase();

    return (
      <div className="p-4 mb-4 border border-warning rounded-0 shadow" style={{ backgroundColor: '#1a1a1a' }}>
        <div className="d-flex justify-content-between align-items-center mb-3 pb-2 border-bottom border-secondary">
          <h5 className="mb-0 text-uppercase fw-bold" style={{ color: 'var(--tp-gold)', letterSpacing: '1px' }}>
            {vistaActiva === 'usuarios'
              ? editId
                ? `Editar Cuenta #${editId}`
                : 'Nueva Cuenta de Usuario (Admin / Operador)'
              : editId
              ? `Editar Registro #${editId}`
              : 'Nuevo Registro en PostgreSQL'}
          </h5>
          <button
            type="button"
            className="btn btn-sm btn-outline-light rounded-0"
            onClick={() => {
              setMostrarForm(false);
              setPasajerosAdicionales([]);
              setPatenteStatusMsg('');
              setRutError('');
            }}
          >
            <i className="bi bi-x-lg"></i>
          </button>
        </div>

        {/* FORMULARIO CUENTAS DE USUARIO (SOLO ADMIN - TABLA auth_user DE DJANGO) */}
        {vistaActiva === 'usuarios' && isAdmin && (
          <form onSubmit={guardarUsuario}>
            <div className="row g-3">
              <div className="col-md-4">
                <label className="small text-uppercase text-light opacity-75">Usuario (Login)</label>
                <input
                  type="text"
                  autoComplete="off"
                  placeholder="ej. operador2"
                  className="form-control bg-black text-white border-secondary rounded-0"
                  value={formData.username || ''}
                  onChange={(e) => setFormData({ ...formData, username: e.target.value })}
                  required
                />
              </div>

              <div className="col-md-4">
                <label className="small text-uppercase text-light opacity-75">Rol del Sistema</label>
                <select
                  className="form-select bg-black text-white border-secondary rounded-0"
                  value={formData.role || 'operator'}
                  onChange={(e) => setFormData({ ...formData, role: e.target.value })}
                  disabled={esCuentaPropia}
                >
                  <option value="operator">Operador (Clientes, Reservas, Despacho)</option>
                  <option value="admin">Administrador (Acceso Total + Django Admin)</option>
                </select>
                {esCuentaPropia && (
                  <small className="text-warning d-block mt-1">
                    No puedes quitarte privilegios de administrador en tu propia sesión.
                  </small>
                )}
              </div>

              <div className="col-md-4">
                <label className="small text-uppercase text-light opacity-75">Estado de la Cuenta</label>
                <select
                  className="form-select bg-black text-white border-secondary rounded-0"
                  value={String(formData.is_active !== false)}
                  onChange={(e) => setFormData({ ...formData, is_active: e.target.value === 'true' })}
                  disabled={esCuentaPropia}
                >
                  <option value="true">Activa (Puede iniciar sesión)</option>
                  <option value="false">Inactiva (Acceso bloqueado)</option>
                </select>
                {esCuentaPropia && (
                  <small className="text-warning d-block mt-1">
                    No puedes desactivar tu propia cuenta activa.
                  </small>
                )}
              </div>

              <div className="col-md-4">
                <label className="small text-uppercase text-light opacity-75">Nombre</label>
                <input
                  type="text"
                  placeholder="Ej. María"
                  className="form-control bg-black text-white border-secondary rounded-0"
                  value={formData.first_name || ''}
                  onChange={(e) => setFormData({ ...formData, first_name: e.target.value })}
                />
              </div>

              <div className="col-md-4">
                <label className="small text-uppercase text-light opacity-75">Apellido</label>
                <input
                  type="text"
                  placeholder="Ej. González"
                  className="form-control bg-black text-white border-secondary rounded-0"
                  value={formData.last_name || ''}
                  onChange={(e) => setFormData({ ...formData, last_name: e.target.value })}
                />
              </div>

              <div className="col-md-4">
                <label className="small text-uppercase text-light opacity-75">Correo Electrónico</label>
                <input
                  type="email"
                  placeholder="usuario@wildlife.cl"
                  className="form-control bg-black text-white border-secondary rounded-0"
                  value={formData.email || ''}
                  onChange={(e) => setFormData({ ...formData, email: e.target.value })}
                />
              </div>

              <div className="col-md-6">
                <label className="small text-uppercase text-light opacity-75">
                  Contraseña {editId && <span className="text-warning">(opcional, dejar en blanco para conservar)</span>}
                </label>
                <input
                  type="password"
                  autoComplete="new-password"
                  placeholder={editId ? '•••••••• (sin cambios)' : 'Mínimo 8 caracteres'}
                  className="form-control bg-black text-white border-secondary rounded-0"
                  value={formData.password || ''}
                  onChange={(e) => setFormData({ ...formData, password: e.target.value })}
                  required={!editId}
                />
              </div>

              <div className="col-md-6">
                <label className="small text-uppercase text-light opacity-75">Confirmar Contraseña</label>
                <input
                  type="password"
                  autoComplete="new-password"
                  placeholder="Repite la contraseña"
                  className="form-control bg-black text-white border-secondary rounded-0"
                  value={formData.password_confirm || ''}
                  onChange={(e) => setFormData({ ...formData, password_confirm: e.target.value })}
                  required={!editId || Boolean(formData.password)}
                />
              </div>
            </div>

            <small className="d-block mt-2" style={{ color: '#adb5bd' }}>
              Estas cuentas corresponden directamente a la tabla de usuarios de Django (`auth_user`). Las contraseñas se validan y cifran en el backend.
            </small>

            <button
              type="submit"
              disabled={guardandoUsuario}
              className="btn rounded-0 fw-bold text-uppercase mt-3 px-4"
              style={{ backgroundColor: 'var(--tp-gold)', color: '#000' }}
            >
              {guardandoUsuario
                ? 'Guardando...'
                : editId
                ? 'Guardar Cambios'
                : 'Crear Cuenta'}
            </button>
          </form>
        )}

        {/* FORMULARIO CLIENTES */}
        {vistaActiva === 'clientes' && (
          <form onSubmit={(e) => guardarRegistro(e, 'clientes')}>
            <div className="row g-3">
              <div className="col-md-4">
                <label className="small text-uppercase text-light opacity-75">Nombre Completo</label>
                <input type="text" className="form-control bg-black text-white border-secondary rounded-0" value={formData.nombre || ''} onChange={e => setFormData({ ...formData, nombre: e.target.value })} required />
              </div>
              <div className="col-md-4">
                <label className="small text-uppercase text-light opacity-75">Correo Electrónico</label>
                <input type="email" className="form-control bg-black text-white border-secondary rounded-0" value={formData.email || ''} onChange={e => setFormData({ ...formData, email: e.target.value })} required />
              </div>
              <div className="col-md-4">
                <label className="small text-uppercase text-light opacity-75">Teléfono</label>
                <input type="text" className="form-control bg-black text-white border-secondary rounded-0" value={formData.telefono || ''} onChange={e => setFormData({ ...formData, telefono: e.target.value })} required />
              </div>
              <div className="col-md-3">
                <label className="small text-uppercase text-light opacity-75">Nacionalidad</label>
                <input type="text" className="form-control bg-black text-white border-secondary rounded-0" value={formData.nacionalidad || ''} onChange={e => setFormData({ ...formData, nacionalidad: e.target.value })} required />
              </div>
              <div className="col-md-3">
                <label className="small text-uppercase text-light opacity-75">Edad</label>
                <input type="number" className="form-control bg-black text-white border-secondary rounded-0" value={formData.edad || ''} onChange={e => setFormData({ ...formData, edad: e.target.value })} required />
              </div>
              <div className="col-md-3">
                <label className="small text-uppercase text-light opacity-75">Origen</label>
                <select className="form-select bg-black text-white border-secondary rounded-0" value={formData.origen || 'Directo'} onChange={e => setFormData({ ...formData, origen: e.target.value })}>
                  <option value="Directo">Directo</option>
                  <option value="Agencia">Agencia</option>
                  <option value="Empresa">Empresa</option>
                </select>
              </div>
              <div className="col-md-3">
                <label className="small text-uppercase text-light opacity-75">Dieta / Alergias</label>
                <input type="text" className="form-control bg-black text-white border-secondary rounded-0" value={formData.dieta || ''} onChange={e => setFormData({ ...formData, dieta: e.target.value })} />
              </div>
            </div>
            <button type="submit" className="btn rounded-0 fw-bold text-uppercase mt-3 px-4" style={{ backgroundColor: 'var(--tp-gold)', color: '#000' }}>
              Guardar Cliente
            </button>
          </form>
        )}

        {/* FORMULARIO RESERVAS */}
        {vistaActiva === 'reservas' && (
          <form onSubmit={guardarReserva}>
            <div className="row g-3 mb-4">
              <div className="col-md-4">
                <label className="small text-uppercase text-light opacity-75">Cliente Titular (Pasajero 1)</label>
                <select
                  className="form-select bg-black text-white border-secondary rounded-0"
                  value={formData.cliente || ''}
                  onChange={(e) => setFormData({ ...formData, cliente: e.target.value })}
                  required
                >
                  <option value="">Seleccionar cliente titular...</option>
                  {clientes.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.nombre} ({c.email})
                    </option>
                  ))}
                </select>
              </div>

              <div className="col-md-5">
                <label className="small text-uppercase text-light opacity-75">
                  Paquete Turístico / Servicio (Base de Datos)
                </label>
                <select
                  className="form-select bg-black text-white border-secondary rounded-0"
                  value={formData.paquete_id || ''}
                  onChange={(e) => handleSelectPaqueteReserva(e.target.value)}
                  required
                >
                  <option value="">Seleccionar paquete turístico...</option>
                  {tarifas.map((t) => (
                    <option key={t.id} value={t.id}>
                      {t.servicio} — ({t.origen} • {t.categoria})
                    </option>
                  ))}
                </select>
              </div>

              <div className="col-md-3">
                <label className="small text-uppercase text-light opacity-75">
                  Fecha de Viaje <span className="text-warning">(Mín. 30 días hábiles)</span>
                </label>
                <input
                  type="date"
                  className="form-control bg-black text-white border-secondary rounded-0"
                  min={minFechaHabil}
                  value={formData.fecha_viaje || ''}
                  onChange={(e) => {
                    const val = e.target.value;
                    if (val && isWeekendDate(val)) {
                      alert('Selecciona un día hábil (lunes a viernes).');
                      return;
                    }
                    setFormData({ ...formData, fecha_viaje: val });
                  }}
                  required
                />
              </div>

              <div className="col-md-4">
                <label className="small text-uppercase text-light opacity-75">Total de Pasajeros</label>
                <div className="input-group">
                  <input
                    type="number"
                    min="1"
                    max="46"
                    className="form-control bg-black text-white border-secondary rounded-0"
                    value={1 + pasajerosAdicionales.length}
                    onChange={(e) => handleCambiarCantidadPasajeros(e.target.value)}
                    required
                  />
                  <button
                    type="button"
                    className="btn btn-outline-warning rounded-0 text-uppercase fw-bold"
                    style={{ fontSize: '0.75rem' }}
                    onClick={() => handleCambiarCantidadPasajeros(1 + pasajerosAdicionales.length + 1)}
                  >
                    <i className="bi bi-person-plus-fill me-1"></i>+ Pasajero
                  </button>
                </div>
              </div>

              <div className="col-md-4">
                <label className="small text-uppercase text-light opacity-75">
                  Costo Total (USD) <span className="text-light opacity-75">(Automático / Editable)</span>
                </label>
                <input
                  type="number"
                  step="0.01"
                  min="0"
                  className="form-control bg-black text-white border-secondary rounded-0 fw-bold"
                  value={formData.costo_total ?? 0}
                  onChange={(e) => setFormData({ ...formData, costo_total: e.target.value })}
                  required
                />
              </div>
            </div>

            {pasajerosAdicionales.length > 0 && (
              <div className="p-3 mb-4 border border-secondary" style={{ backgroundColor: '#121212' }}>
                <div className="d-flex justify-content-between align-items-center mb-3 pb-2 border-bottom border-secondary">
                  <span className="small text-uppercase fw-bold" style={{ color: 'var(--tp-gold)', letterSpacing: '1px' }}>
                    <i className="bi bi-people-fill me-2"></i>
                    Datos de Pasajeros Acompañantes ({pasajerosAdicionales.length})
                  </span>
                </div>

                {pasajerosAdicionales.map((pax, idx) => (
                  <div key={pax.id} className="p-3 mb-3 border border-secondary bg-black">
                    <div className="d-flex justify-content-between align-items-center mb-2">
                      <span className="small fw-bold text-uppercase text-white">
                        Pasajero {idx + 2}
                      </span>
                      <button
                        type="button"
                        className="btn btn-sm btn-outline-danger rounded-0 py-0 px-2"
                        onClick={() => {
                          const filtrados = pasajerosAdicionales.filter((_, i) => i !== idx);
                          setPasajerosAdicionales(filtrados);
                          const paquete = tarifas.find((t) => String(t.id) === String(formData.paquete_id));
                          const nuevoTotal = 1 + filtrados.length;
                          setFormData((prev) => ({
                            ...prev,
                            cantidad_pasajeros: nuevoTotal,
                            costo_total: paquete ? calcularTarifaPaquete(paquete, nuevoTotal) : prev.costo_total,
                          }));
                        }}
                      >
                        <i className="bi bi-trash"></i>
                      </button>
                    </div>

                    <div className="row g-2">
                      <div className="col-md-4">
                        <label className="small text-uppercase text-light opacity-75">Nombre Completo</label>
                        <input
                          type="text"
                          className="form-control form-control-sm bg-dark text-white border-secondary rounded-0"
                          placeholder="Nombre y Apellido"
                          value={pax.nombre}
                          onChange={(e) => actualizarPasajeroAdicional(idx, 'nombre', e.target.value)}
                          required
                        />
                      </div>
                      <div className="col-md-3">
                        <label className="small text-uppercase text-light opacity-75">Nacionalidad</label>
                        <input
                          type="text"
                          className="form-control form-control-sm bg-dark text-white border-secondary rounded-0"
                          placeholder="Ej. Chile"
                          value={pax.nacionalidad}
                          onChange={(e) => actualizarPasajeroAdicional(idx, 'nacionalidad', e.target.value)}
                          required
                        />
                      </div>
                      <div className="col-md-2">
                        <label className="small text-uppercase text-light opacity-75">Edad</label>
                        <input
                          type="number"
                          min="2"
                          max="100"
                          className="form-control form-control-sm bg-dark text-white border-secondary rounded-0"
                          value={pax.edad}
                          onChange={(e) => actualizarPasajeroAdicional(idx, 'edad', e.target.value)}
                          required
                        />
                      </div>
                      <div className="col-md-3">
                        <label className="small text-uppercase text-light opacity-75">RUT / Pasaporte</label>
                        <input
                          type="text"
                          className="form-control form-control-sm bg-dark text-white border-secondary rounded-0"
                          placeholder="N° Documento"
                          value={pax.rut}
                          onChange={(e) => actualizarPasajeroAdicional(idx, 'rut', e.target.value)}
                          required
                        />
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            )}

            <div className="p-3 mb-4 border border-secondary" style={{ backgroundColor: '#121212' }}>
              <div className="d-flex justify-content-between align-items-center flex-wrap gap-2 mb-2">
                <label className="small text-uppercase fw-bold mb-0" style={{ color: 'var(--tp-gold)', letterSpacing: '1px' }}>
                  <i className="bi bi-geo-alt-fill me-2"></i>Punto de Pick-Up (Mapa Interactivo)
                </label>
                <button
                  type="button"
                  onClick={handleUbicacionActualGps}
                  disabled={locatingGps}
                  className="btn btn-sm rounded-0 fw-bold text-uppercase"
                  style={{ backgroundColor: 'var(--tp-gold)', color: '#000', fontSize: '0.72rem' }}
                >
                  <i className="bi bi-crosshair me-1"></i>
                  {locatingGps ? 'Detectando GPS...' : 'Usar Ubicación GPS'}
                </button>
              </div>

              <div className="input-group input-group-sm mb-2">
                <input
                  type="text"
                  className="form-control bg-black text-white border-secondary rounded-0"
                  placeholder="Buscar hotel o dirección (ej. Hotel EOLO, El Calafate, Puerto Natales)..."
                  value={mapSearchQuery}
                  onChange={(e) => setMapSearchQuery(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      handleBuscarEnMapa();
                    }
                  }}
                />
                <button
                  type="button"
                  onClick={handleBuscarEnMapa}
                  disabled={searchingPlace}
                  className="btn btn-outline-light rounded-0 text-uppercase fw-bold"
                >
                  <i className="bi bi-search me-1"></i>
                  {searchingPlace ? 'Buscando...' : 'Ubicar'}
                </button>
              </div>

              <div
                ref={mapContainerRef}
                className="border border-secondary mb-2"
                style={{ height: '250px', width: '100%', zIndex: 1 }}
              />

              <div className="p-2 bg-black border border-secondary small">
                <span className="text-white fw-semibold d-block">
                  {formData.punto_pickup || 'Ningún punto marcado aún en el mapa.'}
                </span>
                <small className="text-light opacity-75">{mapStatusMsg}</small>
              </div>
            </div>

            <button
              type="submit"
              disabled={guardandoReserva}
              className="btn rounded-0 fw-bold text-uppercase px-4 py-2"
              style={{ backgroundColor: 'var(--tp-gold)', color: '#000' }}
            >
              {guardandoReserva ? 'Guardando Reserva...' : 'Guardar Reserva'}
            </button>
          </form>
        )}

        {/* FORMULARIO TARIFAS (SOLO ADMIN) */}
        {vistaActiva === 'tarifas' && isAdmin && (
          <form onSubmit={(e) => guardarRegistro(e, 'tarifas')}>
            <div className="row g-3">
              <div className="col-md-5">
                <label className="small text-uppercase text-light opacity-75">Nombre del Servicio</label>
                <input type="text" className="form-control bg-black text-white border-secondary rounded-0" value={formData.servicio || ''} onChange={e => setFormData({ ...formData, servicio: e.target.value })} required />
              </div>
              <div className="col-md-3">
                <label className="small text-uppercase text-light opacity-75">Categoría</label>
                <select className="form-select bg-black text-white border-secondary rounded-0" value={formData.categoria || 'TRASLADO'} onChange={e => setFormData({ ...formData, categoria: e.target.value })}>
                  <option value="TRASLADO">Traslado</option>
                  <option value="EXCURSION">Excursión</option>
                  <option value="HOTEL">Hotel / Estancia</option>
                  <option value="CHALTEN">Chaltén</option>
                  <option value="CHILE">Chile</option>
                  <option value="OTRO">Otro</option>
                </select>
              </div>
              <div className="col-md-4">
                <label className="small text-uppercase text-light opacity-75">Origen</label>
                <input type="text" className="form-control bg-black text-white border-secondary rounded-0" value={formData.origen || 'El Calafate'} onChange={e => setFormData({ ...formData, origen: e.target.value })} required />
              </div>
              <div className="col-md-2">
                <label className="small text-uppercase text-light opacity-75">USD 2 Pax</label>
                <input type="number" step="0.01" className="form-control bg-black text-white border-secondary rounded-0" value={formData.pax_2 || ''} onChange={e => setFormData({ ...formData, pax_2: e.target.value })} />
              </div>
              <div className="col-md-2">
                <label className="small text-uppercase text-light opacity-75">USD 4 Pax</label>
                <input type="number" step="0.01" className="form-control bg-black text-white border-secondary rounded-0" value={formData.pax_4 || ''} onChange={e => setFormData({ ...formData, pax_4: e.target.value })} />
              </div>
              <div className="col-md-2">
                <label className="small text-uppercase text-light opacity-75">USD 10 Pax</label>
                <input type="number" step="0.01" className="form-control bg-black text-white border-secondary rounded-0" value={formData.pax_10 || ''} onChange={e => setFormData({ ...formData, pax_10: e.target.value })} />
              </div>
              <div className="col-md-6">
                <label className="small text-uppercase text-light opacity-75">URL Imagen</label>
                <input type="url" className="form-control bg-black text-white border-secondary rounded-0" value={formData.imagen || ''} onChange={e => setFormData({ ...formData, imagen: e.target.value })} />
              </div>
              <div className="col-12">
                <label className="small text-uppercase text-light opacity-75">Descripción</label>
                <input type="text" className="form-control bg-black text-white border-secondary rounded-0" value={formData.descripcion || ''} onChange={e => setFormData({ ...formData, descripcion: e.target.value })} />
              </div>
            </div>
            <button type="submit" className="btn rounded-0 fw-bold text-uppercase mt-3 px-4" style={{ backgroundColor: 'var(--tp-gold)', color: '#000' }}>
              Guardar Tarifa
            </button>
          </form>
        )}

        {/* FORMULARIO VEHÍCULOS (SOLO ADMIN) */}
        {vistaActiva === 'vehiculos' && isAdmin && (
          <form onSubmit={(e) => guardarRegistro(e, 'vehiculos')}>
            <div className="row g-3">
              <div className="col-md-6">
                <label className="small text-uppercase text-light opacity-75">Patente</label>
                <div className="input-group">
                  <input
                    type="text"
                    maxLength={6}
                    placeholder="Ej: KJHS45"
                    className="form-control bg-black text-white border-secondary rounded-0 text-uppercase fw-bold"
                    value={formData.patente || ''}
                    onChange={(e) =>
                      setFormData({
                        ...formData,
                        patente: e.target.value.replace(/[^a-zA-Z0-9]/g, '').toUpperCase(),
                      })
                    }
                    required
                  />
                  <button
                    type="button"
                    onClick={handleConsultarPatente}
                    disabled={consultandoPatente}
                    className="btn btn-outline-warning rounded-0 text-uppercase fw-bold"
                    style={{ fontSize: '0.78rem' }}
                  >
                    <i className="bi bi-search me-1"></i>
                    {consultandoPatente ? 'Consultando...' : 'Consultar'}
                  </button>
                </div>
                {patenteStatusMsg && (
                  <small className="text-warning d-block mt-1">{patenteStatusMsg}</small>
                )}
              </div>

              <div className="col-md-6">
                <label className="small text-uppercase text-light opacity-75">Tipo de Vehículo</label>
                <select
                  className="form-select bg-black text-white border-secondary rounded-0"
                  value={formData.tipo_vehiculo || 'VAN'}
                  onChange={(e) => {
                    const tipo = e.target.value;
                    setFormData({
                      ...formData,
                      tipo_vehiculo: tipo,
                      capacidad_pax: CAPACIDAD_POR_TIPO[tipo] || 4,
                    });
                  }}
                >
                  <option value="AUTO">Automóvil / SUV (H/2 Pax)</option>
                  <option value="VAN">Van Corta (H/4 Pax)</option>
                  <option value="MINIVAN">Minivan (H/10 Pax)</option>
                  <option value="MINIBUS_19">Minibús (H/19 Pax)</option>
                  <option value="MINIBUS_24">Minibús (H/24 Pax)</option>
                  <option value="BUS_46">Bus (H/46 Pax)</option>
                </select>
              </div>

              <div className="col-md-4">
                <label className="small text-uppercase text-light opacity-75">Marca</label>
                <input
                  type="text"
                  placeholder="Ej: Hyundai, Mercedes-Benz"
                  className="form-control bg-black text-white border-secondary rounded-0"
                  value={formData.marca || ''}
                  onChange={(e) => setFormData({ ...formData, marca: e.target.value })}
                />
              </div>

              <div className="col-md-4">
                <label className="small text-uppercase text-light opacity-75">Modelo</label>
                <input
                  type="text"
                  placeholder="Ej: H1, Sprinter"
                  className="form-control bg-black text-white border-secondary rounded-0"
                  value={formData.modelo || ''}
                  onChange={(e) => setFormData({ ...formData, modelo: e.target.value })}
                />
              </div>

              <div className="col-md-4">
                <label className="small text-uppercase text-light opacity-75">Año</label>
                <input
                  type="number"
                  min="1990"
                  max={new Date().getFullYear() + 1}
                  placeholder="Ej: 2022"
                  className="form-control bg-black text-white border-secondary rounded-0"
                  value={formData.anio || ''}
                  onChange={(e) => setFormData({ ...formData, anio: e.target.value })}
                />
              </div>

              <div className="col-md-4">
                <label className="small text-uppercase text-light opacity-75">Venc. Revisión Técnica</label>
                <input
                  type="date"
                  min={hoyStr}
                  className="form-control bg-black text-white border-secondary rounded-0"
                  value={formData.fecha_revision_tecnica || ''}
                  onChange={(e) => setFormData({ ...formData, fecha_revision_tecnica: e.target.value })}
                  required
                />
              </div>

              <div className="col-md-4">
                <label className="small text-uppercase text-light opacity-75">Venc. SOAP</label>
                <input
                  type="date"
                  min={hoyStr}
                  className="form-control bg-black text-white border-secondary rounded-0"
                  value={formData.fecha_soap || ''}
                  onChange={(e) => setFormData({ ...formData, fecha_soap: e.target.value })}
                />
              </div>

              <div className="col-md-4">
                <label className="small text-uppercase text-light opacity-75">Venc. Permiso Circulación</label>
                <input
                  type="date"
                  min={hoyStr}
                  className="form-control bg-black text-white border-secondary rounded-0"
                  value={formData.fecha_permiso_circulacion || ''}
                  onChange={(e) => setFormData({ ...formData, fecha_permiso_circulacion: e.target.value })}
                />
              </div>
            </div>

            <button type="submit" className="btn rounded-0 fw-bold text-uppercase mt-3 px-4" style={{ backgroundColor: 'var(--tp-gold)', color: '#000' }}>
              Guardar Vehículo
            </button>
          </form>
        )}

        {/* FORMULARIO CONDUCTORES (SOLO ADMIN) */}
        {vistaActiva === 'conductores' && isAdmin && (
          <form onSubmit={(e) => guardarRegistro(e, 'conductores')}>
            <div className="row g-3">
              <div className="col-md-4">
                <label className="small text-uppercase text-light opacity-75">Nombre Completo</label>
                <input
                  type="text"
                  className="form-control bg-black text-white border-secondary rounded-0"
                  value={formData.nombre || ''}
                  onChange={(e) => setFormData({ ...formData, nombre: e.target.value })}
                  required
                />
              </div>
              <div className="col-md-3">
                <label className="small text-uppercase text-light opacity-75">RUT Chileno</label>
                <input
                  type="text"
                  maxLength={12}
                  placeholder="Ej: 12.345.678-9"
                  className={`form-control bg-black text-white rounded-0 ${rutError ? 'border-danger' : 'border-secondary'}`}
                  value={formData.rut_dni || ''}
                  onChange={(e) => {
                    const formateado = formatearRutChileno(e.target.value);
                    setFormData({ ...formData, rut_dni: formateado });
                    if (limpiarRut(formateado).length >= 7 && !validarRutChileno(formateado)) {
                      setRutError('RUT chileno inválido.');
                    } else {
                      setRutError('');
                    }
                  }}
                  required
                />
                {rutError && <small className="text-danger d-block mt-1">{rutError}</small>}
              </div>
              <div className="col-md-2">
                <label className="small text-uppercase text-light opacity-75">Teléfono</label>
                <input
                  type="text"
                  className="form-control bg-black text-white border-secondary rounded-0"
                  value={formData.telefono || ''}
                  onChange={(e) => setFormData({ ...formData, telefono: e.target.value })}
                  required
                />
              </div>
              <div className="col-md-3">
                <label className="small text-uppercase text-light opacity-75">Vencimiento Licencia</label>
                <input
                  type="date"
                  className="form-control bg-black text-white border-secondary rounded-0"
                  value={formData.vencimiento_licencia || ''}
                  onChange={(e) => setFormData({ ...formData, vencimiento_licencia: e.target.value })}
                  required
                />
              </div>
            </div>
            <button type="submit" className="btn rounded-0 fw-bold text-uppercase mt-3 px-4" style={{ backgroundColor: 'var(--tp-gold)', color: '#000' }}>
              Guardar Conductor
            </button>
          </form>
        )}
      </div>
    );
  };

  // --- RENDERIZADO VISTA INICIO (RESUMEN SOLO LECTURA) ---
  const renderContenidoInicio = () => {
    if (loading) {
      return (
        <div className="text-center py-5 border border-secondary" style={{ backgroundColor: '#181818' }}>
          <div className="spinner-border" role="status" style={{ color: 'var(--tp-gold)' }}></div>
          <p className="mt-3 text-light opacity-75 text-uppercase" style={{ letterSpacing: '1px' }}>Cargando resumen del sistema...</p>
        </div>
      );
    }

    const ultimasAsignaciones = [...asignaciones].sort((a, b) => (b.id || 0) - (a.id || 0)).slice(0, 5);
    const ultimasReservas = [...reservas].sort((a, b) => (b.id || 0) - (a.id || 0)).slice(0, 5);
    const alertasPreview = notificaciones.slice(0, 4);
    const clientesPreview = [...clientes].sort((a, b) => (b.id || 0) - (a.id || 0)).slice(0, 4);
    const tarifasPreview = tarifas.slice(0, 4);
    const usuariosPreview = usuarios.slice(0, 4);

    const vehDisponibles = vehiculos.filter((v) => getEstadoVehiculo(v) === 'DISPONIBLE').length;
    const vehEnRuta = vehiculos.filter((v) => getEstadoVehiculo(v) === 'EN_RUTA').length;
    const vehOtros = vehiculos.length - vehDisponibles - vehEnRuta;

    const condDisponibles = conductores.filter((c) => (c.disponibilidad || 'DISPONIBLE') === 'DISPONIBLE').length;
    const condEnRuta = conductores.filter((c) => c.disponibilidad === 'EN_RUTA').length;
    const condOtros = conductores.length - condDisponibles - condEnRuta;

    const despachosSinAsignar = asignaciones.filter((a) => !a.vehiculo || !a.conductor).length;
    const pagosPendientes = asignaciones.filter((a) => a.estado_pago_90 !== 'PAGADO').length;

    const totalAdmins = usuarios.filter((u) => u.role === 'admin' || u.is_superuser || u.is_staff).length;
    const totalOperadores = usuarios.length - totalAdmins;

    return (
      <div className="d-flex flex-column gap-4">
        {/* Aviso contextual de bienvenida */}
        <div className="p-3 border border-secondary d-flex flex-wrap justify-content-between align-items-center gap-2" style={{ backgroundColor: '#161616' }}>
          <div>
            <span className="text-white fw-semibold d-block">
              Bienvenido, {operatorDisplayName}
            </span>
            <small style={{ color: '#adb5bd' }}>
              Vista de resumen general (solo lectura). Usa los botones de cada bloque para abrir su tabla y realizar operaciones.
            </small>
          </div>
          <div className="d-flex gap-2 flex-wrap">
            {despachosSinAsignar > 0 && (
              <span className="badge rounded-0 bg-warning text-dark text-uppercase py-2 px-2">
                {despachosSinAsignar} despacho(s) sin asignar
              </span>
            )}
            {pagosPendientes > 0 && (
              <span className="badge rounded-0 bg-secondary text-white text-uppercase py-2 px-2">
                {pagosPendientes} saldo(s) 90% pendientes
              </span>
            )}
          </div>
        </div>

        {/* Fila 1: Despacho + Alertas */}
        <div className="row g-4">
          <div className="col-12 col-xl-7">
            <div className="border border-secondary h-100 d-flex flex-column" style={{ backgroundColor: '#181818' }}>
              <div className="p-3 border-bottom border-secondary d-flex justify-content-between align-items-center gap-2">
                <h6 className="mb-0 text-uppercase fw-bold" style={{ color: 'var(--tp-gold)', letterSpacing: '1px' }}>
                  <i className="bi bi-signpost-split me-2"></i>Despacho & Rutas ({asignaciones.length})
                </h6>
                <button
                  type="button"
                  className="btn btn-sm btn-outline-warning rounded-0 text-uppercase fw-bold"
                  style={{ fontSize: '0.72rem' }}
                  onClick={() => cambiarTab('asignaciones')}
                >
                  Gestionar Despacho <i className="bi bi-arrow-right ms-1"></i>
                </button>
              </div>
              <div className="table-responsive flex-grow-1">
                <table className="table table-dark table-bordered border-secondary align-middle mb-0 small">
                  <thead style={{ backgroundColor: '#0e0e0e' }}>
                    <tr className="text-uppercase" style={{ color: '#adb5bd', fontSize: '0.72rem' }}>
                      <th>Op</th>
                      <th>Servicio / Fecha</th>
                      <th>Vehículo</th>
                      <th>Conductor</th>
                      <th>Saldo 90%</th>
                    </tr>
                  </thead>
                  <tbody>
                    {ultimasAsignaciones.length > 0 ? ultimasAsignaciones.map((a) => (
                      <tr key={a.id}>
                        <td className="fw-bold">#OP-{a.id}</td>
                        <td>
                          <span className="d-block text-white fw-semibold">{a.solicitud_detalles?.destino || `Reserva #${a.solicitud}`}</span>
                          <span style={{ color: '#adb5bd' }}>
                            {a.solicitud_detalles?.fecha_viaje ? formatDisplayDate(a.solicitud_detalles.fecha_viaje) : 'N/R'}
                          </span>
                        </td>
                        <td>{a.vehiculo_patente || <span className="text-warning">Sin asignar</span>}</td>
                        <td>{a.conductor_nombre || <span className="text-warning">Sin asignar</span>}</td>
                        <td>
                          <span className={`badge rounded-0 ${a.estado_pago_90 === 'PAGADO' ? 'bg-success' : 'bg-warning text-dark'}`}>
                            {a.estado_pago_90 === 'PAGADO' ? 'PAGADO' : 'EN ESPERA'}
                          </span>
                        </td>
                      </tr>
                    )) : (
                      <tr><td colSpan="5" className="text-center py-4 text-light opacity-75">Sin asignaciones registradas.</td></tr>
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          </div>

          <div className="col-12 col-xl-5">
            <div className="border border-secondary h-100 d-flex flex-column" style={{ backgroundColor: '#181818' }}>
              <div className="p-3 border-bottom border-secondary d-flex justify-content-between align-items-center gap-2">
                <h6 className="mb-0 text-uppercase fw-bold" style={{ color: 'var(--tp-gold)', letterSpacing: '1px' }}>
                  <i className="bi bi-bell me-2"></i>Alertas Activas ({notificaciones.length})
                </h6>
                <button
                  type="button"
                  className="btn btn-sm btn-outline-warning rounded-0 text-uppercase fw-bold"
                  style={{ fontSize: '0.72rem' }}
                  onClick={() => cambiarTab('notificaciones')}
                >
                  Ver Alertas <i className="bi bi-arrow-right ms-1"></i>
                </button>
              </div>
              <div className="p-3 d-flex flex-column gap-2 flex-grow-1">
                {alertasPreview.length > 0 ? alertasPreview.map((n, idx) => (
                  <div key={getNotifKey(n) || idx} className={`p-2 border border-${n.tipo || 'secondary'}`} style={{ backgroundColor: '#121212' }}>
                    <div className="d-flex justify-content-between align-items-center mb-1">
                      <span className={`badge rounded-0 bg-${n.tipo || 'warning'} text-uppercase`} style={{ fontSize: '0.65rem' }}>
                        {n.categoria}
                      </span>
                    </div>
                    <div className="small fw-bold text-white">{formatDatesInText(n.titulo)}</div>
                    <div className="small text-light opacity-75">{formatDatesInText(n.mensaje)}</div>
                  </div>
                )) : (
                  <div className="text-center py-5 text-light opacity-75 small">
                    <i className="bi bi-check-circle fs-4 d-block mb-2 text-success"></i>
                    No hay alertas activas en este momento.
                  </div>
                )}
              </div>
            </div>
          </div>
        </div>

        {/* Fila 2: Reservas + Flota/Conductores */}
        <div className="row g-4">
          <div className="col-12 col-xl-7">
            <div className="border border-secondary h-100 d-flex flex-column" style={{ backgroundColor: '#181818' }}>
              <div className="p-3 border-bottom border-secondary d-flex justify-content-between align-items-center gap-2">
                <h6 className="mb-0 text-uppercase fw-bold" style={{ color: 'var(--tp-gold)', letterSpacing: '1px' }}>
                  <i className="bi bi-journal-bookmark me-2"></i>Reservas Recientes ({reservas.length})
                </h6>
                <button
                  type="button"
                  className="btn btn-sm btn-outline-warning rounded-0 text-uppercase fw-bold"
                  style={{ fontSize: '0.72rem' }}
                  onClick={() => cambiarTab('reservas')}
                >
                  Gestionar Reservas <i className="bi bi-arrow-right ms-1"></i>
                </button>
              </div>
              <div className="table-responsive flex-grow-1">
                <table className="table table-dark table-bordered border-secondary align-middle mb-0 small">
                  <thead style={{ backgroundColor: '#0e0e0e' }}>
                    <tr className="text-uppercase" style={{ color: '#adb5bd', fontSize: '0.72rem' }}>
                      <th>ID</th>
                      <th>Cliente</th>
                      <th>Destino</th>
                      <th>Fecha</th>
                      <th>Pax</th>
                      <th>Estado</th>
                    </tr>
                  </thead>
                  <tbody>
                    {ultimasReservas.length > 0 ? ultimasReservas.map((r) => (
                      <tr key={r.id}>
                        <td className="fw-bold">#{r.id}</td>
                        <td>{r.cliente_detalles?.nombre || `Cliente #${r.cliente}`}</td>
                        <td>{r.destino}</td>
                        <td>{formatDisplayDate(r.fecha_viaje)}</td>
                        <td>{r.cantidad_pasajeros}</td>
                        <td>
                          <span className={`badge rounded-0 ${r.estado_reserva === 'RESERVADO' ? 'bg-success' : 'bg-danger'}`}>
                            {r.estado_reserva}
                          </span>
                        </td>
                      </tr>
                    )) : (
                      <tr><td colSpan="6" className="text-center py-4 text-light opacity-75">Sin reservas registradas.</td></tr>
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          </div>

          <div className="col-12 col-xl-5">
            <div className="d-flex flex-column gap-4 h-100">
              {/* Flota */}
              <div className="border border-secondary" style={{ backgroundColor: '#181818' }}>
                <div className="p-3 border-bottom border-secondary d-flex justify-content-between align-items-center gap-2">
                  <h6 className="mb-0 text-uppercase fw-bold" style={{ color: 'var(--tp-gold)', letterSpacing: '1px' }}>
                    <i className="bi bi-truck me-2"></i>Flota Vehicular ({vehiculos.length})
                  </h6>
                  <button
                    type="button"
                    className="btn btn-sm btn-outline-warning rounded-0 text-uppercase fw-bold"
                    style={{ fontSize: '0.72rem' }}
                    onClick={() => cambiarTab('vehiculos')}
                  >
                    {isAdmin ? 'Gestionar' : 'Ver Tabla'} <i className="bi bi-arrow-right ms-1"></i>
                  </button>
                </div>
                <div className="p-3 row g-2 text-center">
                  <div className="col-4">
                    <div className="p-2 border border-secondary bg-black">
                      <div className="fs-4 fw-bold text-success">{vehDisponibles}</div>
                      <small className="text-uppercase" style={{ fontSize: '0.66rem', color: '#adb5bd' }}>Disponibles</small>
                    </div>
                  </div>
                  <div className="col-4">
                    <div className="p-2 border border-secondary bg-black">
                      <div className="fs-4 fw-bold text-warning">{vehEnRuta}</div>
                      <small className="text-uppercase" style={{ fontSize: '0.66rem', color: '#adb5bd' }}>En Ruta</small>
                    </div>
                  </div>
                  <div className="col-4">
                    <div className="p-2 border border-secondary bg-black">
                      <div className="fs-4 fw-bold text-danger">{vehOtros}</div>
                      <small className="text-uppercase" style={{ fontSize: '0.66rem', color: '#adb5bd' }}>Mant. / No Disp.</small>
                    </div>
                  </div>
                </div>
              </div>

              {/* Conductores */}
              <div className="border border-secondary flex-grow-1" style={{ backgroundColor: '#181818' }}>
                <div className="p-3 border-bottom border-secondary d-flex justify-content-between align-items-center gap-2">
                  <h6 className="mb-0 text-uppercase fw-bold" style={{ color: 'var(--tp-gold)', letterSpacing: '1px' }}>
                    <i className="bi bi-person-vcard me-2"></i>Conductores ({conductores.length})
                  </h6>
                  <button
                    type="button"
                    className="btn btn-sm btn-outline-warning rounded-0 text-uppercase fw-bold"
                    style={{ fontSize: '0.72rem' }}
                    onClick={() => cambiarTab('conductores')}
                  >
                    {isAdmin ? 'Gestionar' : 'Ver Tabla'} <i className="bi bi-arrow-right ms-1"></i>
                  </button>
                </div>
                <div className="p-3 row g-2 text-center">
                  <div className="col-4">
                    <div className="p-2 border border-secondary bg-black">
                      <div className="fs-4 fw-bold text-success">{condDisponibles}</div>
                      <small className="text-uppercase" style={{ fontSize: '0.66rem', color: '#adb5bd' }}>Disponibles</small>
                    </div>
                  </div>
                  <div className="col-4">
                    <div className="p-2 border border-secondary bg-black">
                      <div className="fs-4 fw-bold text-warning">{condEnRuta}</div>
                      <small className="text-uppercase" style={{ fontSize: '0.66rem', color: '#adb5bd' }}>En Ruta</small>
                    </div>
                  </div>
                  <div className="col-4">
                    <div className="p-2 border border-secondary bg-black">
                      <div className="fs-4 fw-bold text-danger">{condOtros}</div>
                      <small className="text-uppercase" style={{ fontSize: '0.66rem', color: '#adb5bd' }}>Lic. / No Disp.</small>
                    </div>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </div>

        {/* Fila 3: Clientes + Tarifas (+ Cuentas del Sistema solo para Admin) */}
        <div className="row g-4">
          <div className={`col-12 ${isAdmin ? 'col-lg-4' : 'col-lg-6'}`}>
            <div className="border border-secondary h-100 d-flex flex-column" style={{ backgroundColor: '#181818' }}>
              <div className="p-3 border-bottom border-secondary d-flex justify-content-between align-items-center gap-2">
                <h6 className="mb-0 text-uppercase fw-bold" style={{ color: 'var(--tp-gold)', letterSpacing: '1px' }}>
                  <i className="bi bi-people me-2"></i>Clientes ({clientes.length})
                </h6>
                <button
                  type="button"
                  className="btn btn-sm btn-outline-warning rounded-0 text-uppercase fw-bold"
                  style={{ fontSize: '0.72rem' }}
                  onClick={() => cambiarTab('clientes')}
                >
                  Abrir <i className="bi bi-arrow-right ms-1"></i>
                </button>
              </div>
              <div className="p-3 d-flex flex-column gap-2 flex-grow-1 small">
                {clientesPreview.length > 0 ? clientesPreview.map((c) => (
                  <div key={c.id} className="d-flex justify-content-between align-items-center border-bottom border-secondary pb-2">
                    <div className="text-truncate me-2">
                      <span className="text-white fw-semibold d-block text-truncate">{c.nombre}</span>
                      <span style={{ color: '#adb5bd' }}>{c.nacionalidad}</span>
                    </div>
                    <span className="badge bg-secondary rounded-0">{c.origen}</span>
                  </div>
                )) : (
                  <div className="text-light opacity-75 text-center py-3">Sin clientes registrados.</div>
                )}
              </div>
            </div>
          </div>

          <div className={`col-12 ${isAdmin ? 'col-lg-4' : 'col-lg-6'}`}>
            <div className="border border-secondary h-100 d-flex flex-column" style={{ backgroundColor: '#181818' }}>
              <div className="p-3 border-bottom border-secondary d-flex justify-content-between align-items-center gap-2">
                <h6 className="mb-0 text-uppercase fw-bold" style={{ color: 'var(--tp-gold)', letterSpacing: '1px' }}>
                  <i className="bi bi-tags me-2"></i>Tarifas ({tarifas.length})
                </h6>
                <button
                  type="button"
                  className="btn btn-sm btn-outline-warning rounded-0 text-uppercase fw-bold"
                  style={{ fontSize: '0.72rem' }}
                  onClick={() => cambiarTab('tarifas')}
                >
                  {isAdmin ? 'Gestionar' : 'Ver Tabla'} <i className="bi bi-arrow-right ms-1"></i>
                </button>
              </div>
              <div className="p-3 d-flex flex-column gap-2 flex-grow-1 small">
                {tarifasPreview.length > 0 ? tarifasPreview.map((t) => (
                  <div key={t.id} className="d-flex justify-content-between align-items-center border-bottom border-secondary pb-2">
                    <div className="text-truncate me-2">
                      <span className="text-white fw-semibold d-block text-truncate">{t.servicio}</span>
                      <span style={{ color: '#adb5bd' }}>{t.origen}</span>
                    </div>
                    <span className="badge bg-dark border border-secondary rounded-0">{t.categoria}</span>
                  </div>
                )) : (
                  <div className="text-light opacity-75 text-center py-3">Sin tarifas registradas.</div>
                )}
              </div>
            </div>
          </div>

          {isAdmin && (
            <div className="col-12 col-lg-4">
              <div className="border border-secondary h-100 d-flex flex-column" style={{ backgroundColor: '#181818' }}>
                <div className="p-3 border-bottom border-secondary d-flex justify-content-between align-items-center gap-2">
                  <h6 className="mb-0 text-uppercase fw-bold" style={{ color: 'var(--tp-gold)', letterSpacing: '1px' }}>
                    <i className="bi bi-shield-lock me-2"></i>Cuentas ({usuarios.length})
                  </h6>
                  <button
                    type="button"
                    className="btn btn-sm btn-outline-warning rounded-0 text-uppercase fw-bold"
                    style={{ fontSize: '0.72rem' }}
                    onClick={() => cambiarTab('usuarios')}
                  >
                    Administrar <i className="bi bi-arrow-right ms-1"></i>
                  </button>
                </div>
                <div className="p-3 d-flex flex-column gap-2 flex-grow-1 small">
                  {errorUsuarios ? (
                    <div className="text-warning small py-2">{errorUsuarios}</div>
                  ) : (
                    <>
                      <div className="d-flex gap-2 mb-1">
                        <span className="badge rounded-0 text-dark" style={{ backgroundColor: 'var(--tp-gold)' }}>
                          {totalAdmins} Admin
                        </span>
                        <span className="badge rounded-0 bg-info text-dark">
                          {totalOperadores} Operador
                        </span>
                      </div>
                      {usuariosPreview.length > 0 ? usuariosPreview.map((u) => {
                        const uAdmin = u.role === 'admin' || u.is_superuser || u.is_staff;
                        return (
                          <div key={u.id} className="d-flex justify-content-between align-items-center border-bottom border-secondary pb-2">
                            <div className="text-truncate me-2">
                              <span className="text-white fw-semibold d-block text-truncate">{u.username}</span>
                              <span style={{ color: '#adb5bd' }}>{u.nombre_completo || u.email || 'Sin nombre'}</span>
                            </div>
                            <span
                              className={`badge rounded-0 text-uppercase ${uAdmin ? 'text-dark' : 'bg-info text-dark'}`}
                              style={{ backgroundColor: uAdmin ? 'var(--tp-gold)' : undefined, fontSize: '0.62rem' }}
                            >
                              {uAdmin ? 'Admin' : 'Operador'}
                            </span>
                          </div>
                        );
                      }) : (
                        <div className="text-light opacity-75 text-center py-3">Sin cuentas cargadas.</div>
                      )}
                    </>
                  )}
                </div>
              </div>
            </div>
          )}
        </div>
      </div>
    );
  };

  // --- RENDERIZADO DE TABLAS ---
  const renderContenidoTabla = () => {
    if (loading) {
      return (
        <div className="text-center py-5">
          <div className="spinner-border" role="status" style={{ color: 'var(--tp-gold)' }}></div>
          <p className="mt-3 text-light opacity-75 text-uppercase" style={{ letterSpacing: '1px' }}>Sincronizando con PostgreSQL...</p>
        </div>
      );
    }

    const q = busqueda.toLowerCase();

    switch (vistaActiva) {
      case 'usuarios': {
        if (!isAdmin) {
          return (
            <div className="p-5 text-center text-light opacity-75">
              No tienes permisos para administrar cuentas de usuario.
            </div>
          );
        }

        if (errorUsuarios) {
          return (
            <div className="p-4 text-center">
              <div className="alert alert-warning rounded-0 mb-3" role="alert">
                <i className="bi bi-exclamation-triangle me-2"></i>{errorUsuarios}
              </div>
              <button
                type="button"
                className="btn btn-sm btn-outline-warning rounded-0 text-uppercase fw-bold"
                onClick={cargarTodo}
              >
                <i className="bi bi-arrow-clockwise me-1"></i>Reintentar
              </button>
            </div>
          );
        }

        const usuariosFiltrados = usuarios.filter((u) =>
          (u.username || '').toLowerCase().includes(q) ||
          (u.nombre_completo || '').toLowerCase().includes(q) ||
          (u.first_name || '').toLowerCase().includes(q) ||
          (u.last_name || '').toLowerCase().includes(q) ||
          (u.email || '').toLowerCase().includes(q) ||
          (u.role || '').toLowerCase().includes(q)
        );

        return (
          <div className="table-responsive">
            <table className="table table-dark table-hover table-bordered border-secondary rounded-0 align-middle mb-0">
              <thead style={{ backgroundColor: '#0a0a0a' }}>
                <tr className="text-uppercase small" style={{ color: 'var(--tp-gold)', letterSpacing: '1px' }}>
                  <th>ID</th>
                  <th>Usuario</th>
                  <th>Nombre Completo</th>
                  <th>Correo</th>
                  <th>Rol</th>
                  <th>Estado</th>
                  <th>Último Acceso</th>
                  <th>Acciones</th>
                </tr>
              </thead>
              <tbody>
                {usuariosFiltrados.length > 0 ? usuariosFiltrados.map((u) => {
                  const uAdmin = u.role === 'admin' || u.is_superuser || u.is_staff;
                  const esMia = (u.username || '').toLowerCase() === operatorUser.toLowerCase();
                  return (
                    <tr key={u.id}>
                      <td className="fw-bold">#{u.id}</td>
                      <td>
                        <span className="fw-bold text-white">{u.username}</span>
                        {esMia && (
                          <span className="badge bg-secondary rounded-0 ms-2 text-uppercase" style={{ fontSize: '0.6rem' }}>
                            Tu sesión
                          </span>
                        )}
                      </td>
                      <td>{u.nombre_completo || [u.first_name, u.last_name].filter(Boolean).join(' ') || 'N/R'}</td>
                      <td className="small">{u.email || 'N/R'}</td>
                      <td>
                        <span
                          className={`badge rounded-0 text-uppercase ${uAdmin ? 'text-dark' : 'bg-info text-dark'}`}
                          style={{ backgroundColor: uAdmin ? 'var(--tp-gold)' : undefined }}
                        >
                          {uAdmin ? 'ADMIN' : 'OPERADOR'}
                        </span>
                      </td>
                      <td>
                        <span className={`badge rounded-0 ${u.is_active ? 'bg-success' : 'bg-danger'}`}>
                          {u.is_active ? 'ACTIVA' : 'INACTIVA'}
                        </span>
                      </td>
                      <td className="small" style={{ color: '#adb5bd' }}>
                        {formatDisplayDateTime(u.last_login)}
                      </td>
                      <td>
                        <button
                          className="btn btn-sm btn-outline-warning rounded-0 me-1"
                          onClick={() => abrirEditar(u)}
                          title="Editar cuenta"
                        >
                          <i className="bi bi-pencil"></i>
                        </button>
                        <button
                          className="btn btn-sm btn-outline-danger rounded-0"
                          onClick={() => eliminarUsuario(u)}
                          disabled={esMia}
                          title={esMia ? 'No puedes eliminar tu propia cuenta activa' : 'Eliminar cuenta'}
                        >
                          <i className="bi bi-trash"></i>
                        </button>
                      </td>
                    </tr>
                  );
                }) : (
                  <tr><td colSpan="8" className="text-center py-4 text-light opacity-75">No se encontraron cuentas de usuario.</td></tr>
                )}
              </tbody>
            </table>
          </div>
        );
      }

      case 'notificaciones':
        return (
          <div className="p-3 row g-3">
            {notificaciones.length > 0 && (
              <div className="col-12 d-flex justify-content-end">
                <button
                  type="button"
                  className="btn btn-sm btn-outline-danger rounded-0 text-uppercase fw-bold"
                  style={{ fontSize: '0.75rem' }}
                  onClick={eliminarTodasNotificaciones}
                >
                  <i className="bi bi-trash me-1"></i>Borrar Todas
                </button>
              </div>
            )}
            {notificaciones.length > 0 ? notificaciones.map((n, idx) => (
              <div key={getNotifKey(n) || idx} className="col-12">
                <div className={`p-3 border rounded-0 bg-dark d-flex align-items-center justify-content-between border-${n.tipo}`}>
                  <div className="d-flex align-items-center">
                    <i className={`bi bi-exclamation-triangle-fill fs-3 me-3 text-${n.tipo}`}></i>
                    <div>
                      <span className={`badge rounded-0 bg-${n.tipo} text-uppercase mb-1`}>{n.categoria}</span>
                      <h6 className="mb-1 fw-bold text-white">{formatDatesInText(n.titulo)}</h6>
                      <p className="mb-0 small text-light opacity-75">{formatDatesInText(n.mensaje)}</p>
                    </div>
                  </div>
                  <button
                    type="button"
                    className="btn btn-sm btn-outline-danger rounded-0 ms-3 flex-shrink-0"
                    onClick={() => eliminarNotificacion(n)}
                    title="Borrar notificación"
                  >
                    <i className="bi bi-trash"></i>
                  </button>
                </div>
              </div>
            )) : (
              <div className="col-12 text-center py-5 text-light opacity-75">No hay alertas activas en este momento.</div>
            )}
          </div>
        );

      case 'asignaciones': {
        const asigFiltradas = asignaciones.filter(a =>
          `#${a.solicitud}`.includes(q) ||
          (a.vehiculo_patente || '').toLowerCase().includes(q) ||
          (a.conductor_nombre || '').toLowerCase().includes(q)
        );
        return (
          <div className="table-responsive">
            <table className="table table-dark table-hover table-bordered border-secondary rounded-0 align-middle mb-0">
              <thead style={{ backgroundColor: '#0a0a0a' }}>
                <tr className="text-uppercase small" style={{ color: 'var(--tp-gold)', letterSpacing: '1px' }}>
                  <th>Op ID</th>
                  <th>Reserva Ref.</th>
                  <th>Destino / Fecha</th>
                  <th>Vehículo Asignado</th>
                  <th>Conductor Asignado</th>
                  <th>Pago Saldo (90%)</th>
                </tr>
              </thead>
              <tbody>
                {asigFiltradas.length > 0 ? asigFiltradas.map(a => (
                  <tr key={a.id}>
                    <td className="fw-bold">#OP-{a.id}</td>
                    <td>Reserva #{a.solicitud}</td>
                    <td className="small">
                      <span className="d-block text-white fw-semibold">{a.solicitud_detalles?.destino || 'Servicio'}</span>
                      <span style={{ color: '#adb5bd' }}>
                        {a.solicitud_detalles?.fecha_viaje ? formatDisplayDate(a.solicitud_detalles.fecha_viaje) : ''}
                      </span>
                    </td>
                    <td>
                      <select
                        className="form-select form-select-sm bg-black text-white border-secondary rounded-0"
                        value={a.vehiculo || ''}
                        onChange={(e) => actualizarAsignacionRapida(a.id, 'vehiculo', e.target.value)}
                      >
                        <option value="">-- Sin Vehículo --</option>
                        {vehiculos.map(v => (
                          <option key={v.id} value={v.id}>
                            {v.patente}{v.marca || v.modelo ? ` - ${[v.marca, v.modelo].filter(Boolean).join(' ')}` : ''} ({v.tipo_vehiculo})
                          </option>
                        ))}
                      </select>
                    </td>
                    <td>
                      <select
                        className="form-select form-select-sm bg-black text-white border-secondary rounded-0"
                        value={a.conductor || ''}
                        onChange={(e) => actualizarAsignacionRapida(a.id, 'conductor', e.target.value)}
                      >
                        <option value="">-- Sin Chofer --</option>
                        {conductores.map(c => <option key={c.id} value={c.id}>{c.nombre}</option>)}
                      </select>
                    </td>
                    <td>
                      <select
                        className={`form-select form-select-sm rounded-0 fw-bold ${a.estado_pago_90 === 'PAGADO' ? 'bg-success text-white border-success' : 'bg-black text-warning border-warning'}`}
                        value={a.estado_pago_90}
                        onChange={(e) => actualizarAsignacionRapida(a.id, 'estado_pago_90', e.target.value)}
                      >
                        <option value="EN_ESPERA">EN ESPERA (90%)</option>
                        <option value="PAGADO">PAGADO (100%)</option>
                      </select>
                    </td>
                  </tr>
                )) : (
                  <tr><td colSpan="6" className="text-center py-4 text-light opacity-75">No hay asignaciones operativas registradas.</td></tr>
                )}
              </tbody>
            </table>
          </div>
        );
      }

      case 'reservas': {
        const resFiltradas = reservas.filter(r =>
          (r.cliente_detalles?.nombre || '').toLowerCase().includes(q) ||
          (r.destino || '').toLowerCase().includes(q)
        );
        return (
          <div className="table-responsive">
            <table className="table table-dark table-hover table-bordered border-secondary rounded-0 align-middle mb-0">
              <thead style={{ backgroundColor: '#0a0a0a' }}>
                <tr className="text-uppercase small" style={{ color: 'var(--tp-gold)', letterSpacing: '1px' }}>
                  <th>ID</th>
                  <th>Cliente</th>
                  <th>Servicio / Destino</th>
                  <th>Fecha Viaje</th>
                  <th>Pax</th>
                  <th>Total</th>
                  <th>Estado</th>
                  <th>Acciones</th>
                </tr>
              </thead>
              <tbody>
                {resFiltradas.length > 0 ? resFiltradas.map(r => (
                  <tr key={r.id}>
                    <td className="fw-bold">#{r.id}</td>
                    <td>{r.cliente_detalles?.nombre || `Cliente #${r.cliente}`}</td>
                    <td>{r.tipo_servicio} - {r.destino}</td>
                    <td>{formatDisplayDate(r.fecha_viaje)}</td>
                    <td>{r.cantidad_pasajeros}</td>
                    <td className="fw-bold">${r.costo_total}</td>
                    <td>
                      <span className={`badge rounded-0 ${r.estado_reserva === 'RESERVADO' ? 'bg-success' : 'bg-danger'}`}>
                        {r.estado_reserva}
                      </span>
                    </td>
                    <td>
                      <button className="btn btn-sm btn-outline-warning rounded-0 me-1" onClick={() => abrirEditar(r)} title="Editar">
                        <i className="bi bi-pencil"></i>
                      </button>
                      <button className="btn btn-sm btn-outline-danger rounded-0" onClick={() => eliminarRegistro('reservas', r.id)} title="Eliminar">
                        <i className="bi bi-trash"></i>
                      </button>
                    </td>
                  </tr>
                )) : (
                  <tr><td colSpan="8" className="text-center py-4 text-light opacity-75">No hay reservas registradas.</td></tr>
                )}
              </tbody>
            </table>
          </div>
        );
      }

      case 'clientes': {
        const cliFiltrados = clientes.filter(c =>
          (c.nombre || '').toLowerCase().includes(q) ||
          (c.email || '').toLowerCase().includes(q) ||
          (c.nacionalidad || '').toLowerCase().includes(q)
        );
        return (
          <div className="table-responsive">
            <table className="table table-dark table-hover table-bordered border-secondary rounded-0 align-middle mb-0">
              <thead style={{ backgroundColor: '#0a0a0a' }}>
                <tr className="text-uppercase small" style={{ color: 'var(--tp-gold)', letterSpacing: '1px' }}>
                  <th>ID</th>
                  <th>Nombre</th>
                  <th>Email / Teléfono</th>
                  <th>Nacionalidad</th>
                  <th>Edad</th>
                  <th>Origen</th>
                  <th>Acciones</th>
                </tr>
              </thead>
              <tbody>
                {cliFiltrados.length > 0 ? cliFiltrados.map(c => (
                  <tr key={c.id}>
                    <td className="fw-bold">#{c.id}</td>
                    <td className="fw-semibold text-white">{c.nombre}</td>
                    <td className="small">
                      <span className="d-block">{c.email}</span>
                      <span style={{ color: '#adb5bd' }}>{c.telefono}</span>
                    </td>
                    <td>{c.nacionalidad}</td>
                    <td>{c.edad}</td>
                    <td><span className="badge bg-secondary rounded-0">{c.origen}</span></td>
                    <td>
                      <button className="btn btn-sm btn-outline-warning rounded-0 me-1" onClick={() => abrirEditar(c)} title="Editar">
                        <i className="bi bi-pencil"></i>
                      </button>
                      <button className="btn btn-sm btn-outline-danger rounded-0" onClick={() => eliminarRegistro('clientes', c.id)} title="Eliminar">
                        <i className="bi bi-trash"></i>
                      </button>
                    </td>
                  </tr>
                )) : (
                  <tr><td colSpan="7" className="text-center py-4 text-light opacity-75">No hay clientes registrados.</td></tr>
                )}
              </tbody>
            </table>
          </div>
        );
      }

      case 'tarifas': {
        const tarFiltradas = tarifas.filter(t =>
          (t.servicio || '').toLowerCase().includes(q) ||
          (t.origen || '').toLowerCase().includes(q)
        );
        return (
          <div className="table-responsive">
            <table className="table table-dark table-hover table-bordered border-secondary rounded-0 align-middle mb-0">
              <thead style={{ backgroundColor: '#0a0a0a' }}>
                <tr className="text-uppercase small" style={{ color: 'var(--tp-gold)', letterSpacing: '1px' }}>
                  <th>ID</th>
                  <th>Servicio</th>
                  <th>Categoría</th>
                  <th>Origen</th>
                  <th>2 Pax</th>
                  <th>4 Pax</th>
                  <th>10 Pax</th>
                  {isAdmin && <th>Acciones</th>}
                </tr>
              </thead>
              <tbody>
                {tarFiltradas.length > 0 ? tarFiltradas.map(t => (
                  <tr key={t.id}>
                    <td className="fw-bold">#{t.id}</td>
                    <td className="fw-semibold text-white">{t.servicio}</td>
                    <td><span className="badge bg-dark border border-secondary rounded-0">{t.categoria}</span></td>
                    <td>{t.origen}</td>
                    <td>{t.pax_2 ? `$${t.pax_2}` : '-'}</td>
                    <td>{t.pax_4 ? `$${t.pax_4}` : '-'}</td>
                    <td>{t.pax_10 ? `$${t.pax_10}` : '-'}</td>
                    {isAdmin && (
                      <td>
                        <button className="btn btn-sm btn-outline-warning rounded-0 me-1" onClick={() => abrirEditar(t)}><i className="bi bi-pencil"></i></button>
                        <button className="btn btn-sm btn-outline-danger rounded-0" onClick={() => eliminarRegistro('tarifas', t.id)}><i className="bi bi-trash"></i></button>
                      </td>
                    )}
                  </tr>
                )) : (
                  <tr><td colSpan={isAdmin ? 8 : 7} className="text-center py-4 text-light opacity-75">No hay tarifas registradas.</td></tr>
                )}
              </tbody>
            </table>
          </div>
        );
      }

      case 'vehiculos': {
        const vehFiltrados = vehiculos.filter(v =>
          (v.patente || '').toLowerCase().includes(q) ||
          (v.marca || '').toLowerCase().includes(q) ||
          (v.modelo || '').toLowerCase().includes(q) ||
          String(v.anio || '').includes(q) ||
          (v.tipo_vehiculo || '').toLowerCase().includes(q)
        );
        return (
          <div className="table-responsive">
            <table className="table table-dark table-hover table-bordered border-secondary rounded-0 align-middle mb-0">
              <thead style={{ backgroundColor: '#0a0a0a' }}>
                <tr className="text-uppercase small" style={{ color: 'var(--tp-gold)', letterSpacing: '1px' }}>
                  <th>Patente</th>
                  <th>Marca / Modelo</th>
                  <th>Año</th>
                  <th>Tipo</th>
                  <th>Capacidad</th>
                  <th>Rev. Técnica</th>
                  <th>SOAP</th>
                  <th>Permiso Circulación</th>
                  <th>Estado</th>
                  {isAdmin && <th>Acciones</th>}
                </tr>
              </thead>
              <tbody>
                {vehFiltrados.length > 0 ? vehFiltrados.map(v => {
                  const campoEstadoVehiculo = Object.prototype.hasOwnProperty.call(v, 'disponibilidad')
                    ? 'disponibilidad'
                    : 'estado';
                  const estadoActual = v[campoEstadoVehiculo] || 'DISPONIBLE';
                  return (
                    <tr key={v.id}>
                      <td className="fw-bold text-white">{v.patente}</td>
                      <td>{[v.marca, v.modelo].filter(Boolean).join(' ') || 'N/R'}</td>
                      <td>{v.anio || 'N/R'}</td>
                      <td>{v.tipo_vehiculo}</td>
                      <td>{v.capacidad_pax} Pax</td>
                      <td>{formatDisplayDate(v.fecha_revision_tecnica)}</td>
                      <td>{formatDisplayDate(v.fecha_soap)}</td>
                      <td>{formatDisplayDate(v.fecha_permiso_circulacion)}</td>
                      <td>
                        {isAdmin ? (
                          <select
                            className={`form-select form-select-sm rounded-0 fw-bold ${
                              estadoActual === 'DISPONIBLE'
                                ? 'bg-success text-white border-success'
                                : estadoActual === 'EN_RUTA'
                                ? 'bg-warning text-dark border-warning'
                                : 'bg-danger text-white border-danger'
                            }`}
                            value={estadoActual}
                            onChange={(e) =>
                              actualizarEstadoRapido('vehiculos', v.id, campoEstadoVehiculo, e.target.value)
                            }
                          >
                            <option value="DISPONIBLE">DISPONIBLE</option>
                            <option value="EN_RUTA">EN RUTA</option>
                            <option value="MANTENCION">EN MANTENCIÓN</option>
                            <option value="NO_DISPONIBLE">NO DISPONIBLE</option>
                          </select>
                        ) : (
                          <span
                            className={`badge rounded-0 ${
                              estadoActual === 'DISPONIBLE'
                                ? 'bg-success'
                                : estadoActual === 'EN_RUTA'
                                ? 'bg-warning text-dark'
                                : 'bg-danger'
                            }`}
                          >
                            {estadoActual}
                          </span>
                        )}
                      </td>
                      {isAdmin && (
                        <td>
                          <button className="btn btn-sm btn-outline-warning rounded-0 me-1" onClick={() => abrirEditar(v)}><i className="bi bi-pencil"></i></button>
                          <button className="btn btn-sm btn-outline-danger rounded-0" onClick={() => eliminarRegistro('vehiculos', v.id)}><i className="bi bi-trash"></i></button>
                        </td>
                      )}
                    </tr>
                  );
                }) : (
                  <tr><td colSpan={isAdmin ? 10 : 9} className="text-center py-4 text-light opacity-75">No hay vehículos registrados en la flota.</td></tr>
                )}
              </tbody>
            </table>
          </div>
        );
      }

      case 'conductores': {
        const condFiltrados = conductores.filter(c =>
          (c.nombre || '').toLowerCase().includes(q) ||
          (c.rut_dni || '').toLowerCase().includes(q)
        );
        return (
          <div className="table-responsive">
            <table className="table table-dark table-hover table-bordered border-secondary rounded-0 align-middle mb-0">
              <thead style={{ backgroundColor: '#0a0a0a' }}>
                <tr className="text-uppercase small" style={{ color: 'var(--tp-gold)', letterSpacing: '1px' }}>
                  <th>RUT</th>
                  <th>Nombre</th>
                  <th>Teléfono</th>
                  <th>Venc. Licencia</th>
                  <th>Estado</th>
                  {isAdmin && <th>Acciones</th>}
                </tr>
              </thead>
              <tbody>
                {condFiltrados.length > 0 ? condFiltrados.map(c => (
                  <tr key={c.id}>
                    <td>{formatearRutChileno(c.rut_dni)}</td>
                    <td className="fw-bold text-white">{c.nombre}</td>
                    <td>{c.telefono}</td>
                    <td>{formatDisplayDate(c.vencimiento_licencia)}</td>
                    <td>
                      {isAdmin ? (
                        <select
                          className={`form-select form-select-sm rounded-0 fw-bold ${
                            c.disponibilidad === 'DISPONIBLE'
                              ? 'bg-success text-white border-success'
                              : c.disponibilidad === 'EN_RUTA'
                              ? 'bg-warning text-dark border-warning'
                              : 'bg-danger text-white border-danger'
                          }`}
                          value={c.disponibilidad || 'DISPONIBLE'}
                          onChange={(e) =>
                            actualizarEstadoRapido('conductores', c.id, 'disponibilidad', e.target.value)
                          }
                        >
                          <option value="DISPONIBLE">DISPONIBLE</option>
                          <option value="EN_RUTA">EN RUTA</option>
                          <option value="LICENCIA">CON LICENCIA</option>
                          <option value="NO_DISPONIBLE">NO DISPONIBLE</option>
                        </select>
                      ) : (
                        <span className={`badge rounded-0 ${c.disponibilidad === 'DISPONIBLE' ? 'bg-success' : 'bg-warning text-dark'}`}>
                          {c.disponibilidad}
                        </span>
                      )}
                    </td>
                    {isAdmin && (
                      <td>
                        <button className="btn btn-sm btn-outline-warning rounded-0 me-1" onClick={() => abrirEditar(c)}><i className="bi bi-pencil"></i></button>
                        <button className="btn btn-sm btn-outline-danger rounded-0" onClick={() => eliminarRegistro('conductores', c.id)}><i className="bi bi-trash"></i></button>
                      </td>
                    )}
                  </tr>
                )) : (
                  <tr><td colSpan={isAdmin ? 6 : 5} className="text-center py-4 text-light opacity-75">No hay conductores registrados.</td></tr>
                )}
              </tbody>
            </table>
          </div>
        );
      }

      default:
        return null;
    }
  };

  // --- CONFIGURACIÓN VISUAL DEL MENÚ LATERAL ---
  const menuOperaciones = [
    { id: 'asignaciones', label: 'Despacho & Rutas', icon: 'bi-signpost-split', editable: true },
    { id: 'reservas', label: 'Reservas', icon: 'bi-journal-bookmark', editable: true },
    { id: 'clientes', label: 'Clientes', icon: 'bi-people', editable: true },
    { id: 'notificaciones', label: 'Centro de Alertas', icon: 'bi-bell', badge: notificaciones.length, editable: false },
  ];

  const menuCatalogoFlota = [
    { id: 'tarifas', label: 'Tarifas & Servicios', icon: 'bi-tags', editable: isAdmin },
    { id: 'vehiculos', label: 'Flota de Vehículos', icon: 'bi-truck', editable: isAdmin },
    { id: 'conductores', label: 'Conductores', icon: 'bi-person-vcard', editable: isAdmin },
  ];

  const titulosVista = {
    inicio: 'Resumen General del Panel',
    asignaciones: 'Despacho y Asignación Operativa',
    reservas: 'Gestión de Solicitudes de Reserva',
    clientes: 'Directorio de Clientes',
    notificaciones: 'Centro de Notificaciones y Vencimientos',
    tarifas: 'Tarifario Oficial de Servicios',
    vehiculos: 'Control de Flota Vehicular',
    conductores: 'Plantilla de Conductores',
    usuarios: 'Gestión de Cuentas (Admin / Operador)',
  };

  return (
    <div
      className="d-flex"
      data-bs-theme="dark"
      style={{ minHeight: '100vh', backgroundColor: '#121212', colorScheme: 'dark' }}
    >
      {/* SIDEBAR */}
      <aside className="d-flex flex-column border-end border-secondary" style={{ width: '280px', backgroundColor: '#0a0a0a', flexShrink: 0 }}>
        <div className="p-4 border-bottom border-secondary">
          <a href="/" className="text-decoration-none d-block">
            <span className="d-block small text-uppercase fw-bold" style={{ color: 'var(--tp-gold)', letterSpacing: '3px', fontSize: '0.65rem' }}>
              WILDLIFE ADVENTURE
            </span>
            <span className="fs-5 fw-bold text-white text-uppercase" style={{ letterSpacing: '1.5px' }}>
              Control System
            </span>
          </a>
        </div>

        <div className="p-3 mx-3 mt-3 border border-secondary" style={{ backgroundColor: '#141414' }}>
          <div className="d-flex align-items-center justify-content-between mb-1">
            <span className="small text-white fw-bold text-truncate">{operatorDisplayName}</span>
            <span className={`badge rounded-0 text-uppercase ${isAdmin ? 'text-dark' : 'bg-info text-dark'}`} style={{ backgroundColor: isAdmin ? 'var(--tp-gold)' : undefined, fontSize: '0.65rem' }}>
              {isAdmin ? 'Admin' : 'Operador'}
            </span>
          </div>
          <small className="d-block" style={{ fontSize: '0.72rem', color: '#adb5bd' }}>
            {isAdmin ? 'Acceso CRUD total + Cuentas' : 'CRUD en Clientes, Reservas y Despacho'}
          </small>
        </div>

        <div className="px-3 py-4 flex-grow-1 overflow-auto">
          <div className="text-uppercase fw-bold px-2 mb-2" style={{ fontSize: '0.68rem', color: '#adb5bd', letterSpacing: '1.5px' }}>
            Principal
          </div>
          <ul className="nav flex-column mb-4">
            <li className="nav-item mb-1">
              <button
                onClick={() => cambiarTab('inicio')}
                className="btn w-100 text-start rounded-0 d-flex align-items-center justify-content-between py-2 px-3"
                style={{
                  backgroundColor: vistaActiva === 'inicio' ? '#1c1c1c' : 'transparent',
                  color: vistaActiva === 'inicio' ? 'var(--tp-gold)' : '#e0e0e0',
                  borderLeft: vistaActiva === 'inicio' ? '3px solid var(--tp-gold)' : '3px solid transparent',
                  fontWeight: vistaActiva === 'inicio' ? '700' : '500',
                  fontSize: '0.88rem',
                  transition: 'all 0.2s ease',
                }}
              >
                <span><i className="bi bi-house-door me-3"></i>Inicio</span>
              </button>
            </li>
          </ul>

          <div className="text-uppercase fw-bold px-2 mb-2" style={{ fontSize: '0.68rem', color: '#adb5bd', letterSpacing: '1.5px' }}>
            Operaciones Diarias
          </div>
          <ul className="nav flex-column mb-4">
            {menuOperaciones.map(item => {
              const activo = vistaActiva === item.id;
              return (
                <li className="nav-item mb-1" key={item.id}>
                  <button
                    onClick={() => cambiarTab(item.id)}
                    className="btn w-100 text-start rounded-0 d-flex align-items-center justify-content-between py-2 px-3"
                    style={{
                      backgroundColor: activo ? '#1c1c1c' : 'transparent',
                      color: activo ? 'var(--tp-gold)' : '#e0e0e0',
                      borderLeft: activo ? '3px solid var(--tp-gold)' : '3px solid transparent',
                      fontWeight: activo ? '700' : '500',
                      fontSize: '0.88rem',
                      transition: 'all 0.2s ease',
                    }}
                  >
                    <span><i className={`bi ${item.icon} me-3`}></i>{item.label}</span>
                    {item.badge > 0 && (
                      <span className="badge rounded-pill bg-danger" style={{ fontSize: '0.7rem' }}>{item.badge}</span>
                    )}
                  </button>
                </li>
              );
            })}
          </ul>

          <div className="text-uppercase fw-bold px-2 mb-2" style={{ fontSize: '0.68rem', color: '#adb5bd', letterSpacing: '1.5px' }}>
            Catálogo & Recursos
          </div>
          <ul className={`nav flex-column ${isAdmin ? 'mb-4' : ''}`}>
            {menuCatalogoFlota.map(item => {
              const activo = vistaActiva === item.id;
              return (
                <li className="nav-item mb-1" key={item.id}>
                  <button
                    onClick={() => cambiarTab(item.id)}
                    className="btn w-100 text-start rounded-0 d-flex align-items-center justify-content-between py-2 px-3"
                    style={{
                      backgroundColor: activo ? '#1c1c1c' : 'transparent',
                      color: activo ? 'var(--tp-gold)' : '#e0e0e0',
                      borderLeft: activo ? '3px solid var(--tp-gold)' : '3px solid transparent',
                      fontWeight: activo ? '700' : '500',
                      fontSize: '0.88rem',
                      transition: 'all 0.2s ease',
                    }}
                  >
                    <span><i className={`bi ${item.icon} me-3`}></i>{item.label}</span>
                    {!item.editable && (
                      <i className="bi bi-lock-fill text-light opacity-50 small" title="Solo lectura para Operador"></i>
                    )}
                  </button>
                </li>
              );
            })}
          </ul>

          {/* Sección exclusiva para Administradores */}
          {isAdmin && (
            <>
              <div className="text-uppercase fw-bold px-2 mb-2" style={{ fontSize: '0.68rem', color: '#adb5bd', letterSpacing: '1.5px' }}>
                Administración
              </div>
              <ul className="nav flex-column">
                <li className="nav-item mb-1">
                  <button
                    onClick={() => cambiarTab('usuarios')}
                    className="btn w-100 text-start rounded-0 d-flex align-items-center justify-content-between py-2 px-3"
                    style={{
                      backgroundColor: vistaActiva === 'usuarios' ? '#1c1c1c' : 'transparent',
                      color: vistaActiva === 'usuarios' ? 'var(--tp-gold)' : '#e0e0e0',
                      borderLeft: vistaActiva === 'usuarios' ? '3px solid var(--tp-gold)' : '3px solid transparent',
                      fontWeight: vistaActiva === 'usuarios' ? '700' : '500',
                      fontSize: '0.88rem',
                      transition: 'all 0.2s ease',
                    }}
                  >
                    <span><i className="bi bi-shield-lock me-3"></i>Cuentas y Roles</span>
                  </button>
                </li>
              </ul>
            </>
          )}
        </div>

        <div className="p-3 border-top border-secondary">
          <button
            onClick={handleLogout}
            className="btn btn-outline-danger w-100 rounded-0 text-uppercase fw-bold py-2"
            style={{ fontSize: '0.78rem', letterSpacing: '1px' }}
          >
            <i className="bi bi-box-arrow-right me-2"></i>Cerrar Sesión
          </button>
        </div>
      </aside>

      {/* ÁREA DE CONTENIDO PRINCIPAL */}
      <main className="flex-grow-1 p-4 p-lg-5 text-light overflow-auto">
        {errorConexion && (
          <div className="alert alert-danger rounded-0 d-flex justify-content-between align-items-center mb-4" role="alert">
            <span><i className="bi bi-wifi-off me-2"></i>{errorConexion}</span>
            <button type="button" className="btn btn-sm btn-outline-light rounded-0" onClick={cargarTodo}>
              Reintentar
            </button>
          </div>
        )}

        {/* Tarjetas KPI Superiores (clicables para ir a su módulo) */}
        <div className="row g-3 mb-4">
          <div className="col-6 col-xl-3">
            <button
              type="button"
              onClick={() => cambiarTab('reservas')}
              className="p-3 border border-secondary w-100 text-start"
              style={{ backgroundColor: '#181818' }}
            >
              <small className="text-uppercase d-block" style={{ fontSize: '0.72rem', letterSpacing: '1px', color: '#adb5bd' }}>Reservas Totales</small>
              <span className="fs-3 fw-bold text-white">{reservas.length}</span>
            </button>
          </div>
          <div className="col-6 col-xl-3">
            <button
              type="button"
              onClick={() => cambiarTab('notificaciones')}
              className="p-3 border border-secondary w-100 text-start"
              style={{ backgroundColor: '#181818' }}
            >
              <small className="text-uppercase d-block" style={{ fontSize: '0.72rem', letterSpacing: '1px', color: '#adb5bd' }}>Alertas Activas</small>
              <span className="fs-3 fw-bold text-danger">{notificaciones.length}</span>
            </button>
          </div>
          <div className="col-6 col-xl-3">
            <button
              type="button"
              onClick={() => cambiarTab('vehiculos')}
              className="p-3 border border-secondary w-100 text-start"
              style={{ backgroundColor: '#181818' }}
            >
              <small className="text-uppercase d-block" style={{ fontSize: '0.72rem', letterSpacing: '1px', color: '#adb5bd' }}>Vehículos en Flota</small>
              <span className="fs-3 fw-bold" style={{ color: 'var(--tp-gold)' }}>{vehiculos.length}</span>
            </button>
          </div>
          <div className="col-6 col-xl-3">
            <button
              type="button"
              onClick={() => cambiarTab('conductores')}
              className="p-3 border border-secondary w-100 text-start"
              style={{ backgroundColor: '#181818' }}
            >
              <small className="text-uppercase d-block" style={{ fontSize: '0.72rem', letterSpacing: '1px', color: '#adb5bd' }}>Conductores</small>
              <span className="fs-3 fw-bold text-success">{conductores.length}</span>
            </button>
          </div>
        </div>

        {/* Cabecera de Vista + Buscador + Botón Crear */}
        <div className="d-flex flex-wrap justify-content-between align-items-center gap-3 mb-4 pb-3 border-bottom border-secondary">
          <div>
            <h3 className="fw-bold text-uppercase text-white mb-1" style={{ letterSpacing: '1px' }}>
              {titulosVista[vistaActiva]}
            </h3>
            {vistaActiva === 'inicio' && (
              <span className="badge bg-dark border border-secondary rounded-0 text-uppercase" style={{ fontSize: '0.68rem', color: '#adb5bd' }}>
                <i className="bi bi-eye me-1"></i>Resumen de Solo Lectura
              </span>
            )}
            {vistaActiva !== 'inicio' && !puedeEditarTabla(vistaActiva) && vistaActiva !== 'notificaciones' && (
              <span className="badge bg-secondary rounded-0 text-uppercase" style={{ fontSize: '0.68rem' }}>
                <i className="bi bi-eye me-1"></i>Vista de Solo Lectura (Rol Operador)
              </span>
            )}
          </div>

          <div className="d-flex gap-2 flex-wrap">
            {vistaActiva === 'inicio' ? (
              <button
                type="button"
                className="btn btn-sm btn-outline-light rounded-0 fw-bold text-uppercase px-3"
                style={{ letterSpacing: '0.5px' }}
                onClick={cargarTodo}
                disabled={loading}
              >
                <i className="bi bi-arrow-clockwise me-1"></i>Actualizar Resumen
              </button>
            ) : (
              <>
                {vistaActiva !== 'notificaciones' && (
                  <input
                    type="text"
                    className="form-control form-control-sm bg-black text-white border-secondary rounded-0"
                    style={{ width: '240px' }}
                    placeholder="Filtrar registros..."
                    value={busqueda}
                    onChange={(e) => setBusqueda(e.target.value)}
                  />
                )}

                {['clientes', 'reservas', 'tarifas', 'vehiculos', 'conductores', 'usuarios'].includes(vistaActiva) &&
                  puedeEditarTabla(vistaActiva) &&
                  !(vistaActiva === 'usuarios' && errorUsuarios) && (
                    <button
                      className="btn btn-sm rounded-0 fw-bold text-uppercase px-3"
                      style={{ backgroundColor: 'var(--tp-gold)', color: '#000', letterSpacing: '0.5px' }}
                      onClick={() => abrirCrear()}
                    >
                      <i className="bi bi-plus-lg me-1"></i>
                      {vistaActiva === 'usuarios' ? 'Nueva Cuenta' : 'Nuevo Registro'}
                    </button>
                  )}
              </>
            )}
          </div>
        </div>

        {/* Formulario dinámico de Creación / Edición */}
        {renderFormularioCRUD()}

        {/* Contenido Principal: Resumen de Inicio o Tabla Activa */}
        {vistaActiva === 'inicio' ? (
          renderContenidoInicio()
        ) : (
          <div className="border border-secondary" style={{ backgroundColor: '#181818' }}>
            {renderContenidoTabla()}
          </div>
        )}
      </main>
    </div>
  );
};

export default AdminDashboard;