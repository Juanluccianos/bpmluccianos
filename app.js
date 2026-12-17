/* =============================================================================
 *  Monitoreo BPM / POES — Lucciano's (frontend)
 *  Registro CAL-MN-05-REG-01.01 (Monitoreo BPM / POES · Planta Helados), digital.
 *  Vanilla JS, sin build. Habla con el Worker bpm-api (window.BPM_API).
 *  Rutas por hash: #/inicio, #/nueva, #/analisis, #/historial, #/inspeccion/ID, #/config, #/guia, #/cuenta
 *  Misma base visual y de código que Calidad y Asientos (marco común de Herramientas).
 * ============================================================================= */
'use strict';

/* Entrada desde Herramientas: si en este navegador quedó la sesión de OTRA persona,
   se descarta y el portal consigue la de quien está usando la compu. */
(function controlarCuenta() {
  const m = location.hash.match(/^#portal(?:!(\d+))?(?:=.*)?$/);
  if (!m) return;
  try {
    const uid = m[1];
    const token = localStorage.getItem('bpm_token') || '';
    const dueno = localStorage.getItem('herr_uid');
    if (token && uid && dueno !== uid) { localStorage.removeItem('bpm_token'); localStorage.removeItem('herr_uid'); }
    if (uid) history.replaceState(null, '', location.pathname + location.search + location.hash.replace('!' + uid, ''));
  } catch (e) { /* sin storage */ }
})();
try { if (localStorage.getItem('herr_portal') === '0') document.head.insertAdjacentHTML('beforeend', '<style>[aria-label="Volver al portal"]{display:none!important}</style>'); } catch (e) { /* sin storage */ }

// ---------------------------------------------------------------------------
//  Estado y utilidades
// ---------------------------------------------------------------------------
const API = (() => {
  try {
    const q = new URLSearchParams(location.search).get('api');
    if (q) localStorage.setItem('bpm_api', q);
    return (localStorage.getItem('bpm_api') || window.BPM_API).replace(/\/$/, '');
  } catch { return String(window.BPM_API).replace(/\/$/, ''); }
})();
const PORTAL = 'https://herramientas.luccianos.com.ar';
const ACCESO_API = 'https://acceso-api.lucciano-viaticos.workers.dev';
const ACCESO_APP = 'bpm';

const S = {
  token: null, user: null, ro: false, render: null, instalar: null,
  fa: null,       // filtros de Análisis
  fh: null,       // filtros de Historial
  paso: 0,        // paso de la inspección en curso
  vistos: new Map(), // inspecciones ya traídas (el detalle abre al instante y se actualiza de fondo)
};
function recordar(lista) { (lista || []).forEach(i => { if (i && i.id) S.vistos.set(Number(i.id), i); }); if (S.vistos.size > 3000) S.vistos.clear(); }
try { S.token = localStorage.getItem('bpm_token'); } catch { /* sin storage */ }

const $ = (sel, root = document) => root.querySelector(sel);
const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];
const esc = (v) => String(v ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const esAdmin = () => S.user && S.user.rol === 'admin';
const puedeCargar = () => S.user && !S.ro;

// Ítems del registro CAL-MN-05-REG-01.01 (iguales a los del Worker)
const CATS = [
  { n: 'Personal', items: [['P1', 'Indumentaria'], ['P2', 'Higiene'], ['P3', 'Manejo de materias primas, elem. laborales e insumos'], ['P4', 'Manejo de elem. de limpieza y prod. químicos']] },
  { n: 'Equipos', items: [['E1', 'Abatidores'], ['E2', 'Armarios (rótulos)'], ['E3', 'Balanzas'], ['E4', 'Chocolateras'], ['E5', 'Envasadoras'], ['E6', 'Fabricadoras'], ['E7', 'Lavavajilla industrial'], ['E8', 'Máquinas de fundido'], ['E9', "Máquinas de geladot's"], ['E10', 'Microondas'], ['E11', 'Mixers'], ['E12', 'Pasteurizadoras'], ['E13', 'Tinas de maduración'], ['E14', 'Túneles']] },
  { n: 'Elementos laborales', items: [['L1', 'Baldes / Canastos / Vasquetas'], ['L2', 'Carros'], ['L3', 'Mesadas'], ['L4', 'Pisos / Pallets'], ['L5', 'Plástico quebradizo'], ['L6', 'Utensilios de elaboración']] },
  { n: 'Instalaciones', items: [['I1', 'Canaletas portacables'], ['I2', 'Conductos de aire'], ['I3', 'Columnas'], ['I4', 'Estantes'], ['I5', 'Paredes'], ['I6', 'Piletas de lavado'], ['I7', 'Pisos / Desagües'], ['I8', 'Puertas'], ['I9', 'Vidrios']] },
  { n: 'Orden general', items: [['O1', 'Almacenamiento intermedio'], ['O2', 'Cámara de refrigeración'], ['O3', 'Elaboración pastas'], ['O4', 'Filtro sanitario'], ['O5', 'Sala de envasado'], ['O6', 'Sala de elaboración'], ['O7', 'Sala de lavado'], ['O8', 'Sala de pasteurización'], ['O9', 'Vestuarios']] },
];
// Sectores (Planta Helados y los que se sumen): cada uno con su registro y su checklist. Llegan de /api/yo;
// mientras tanto se usa la planta de helados. El elegido queda en S.sector y se cambia arriba a la derecha.
let SECTORES = [{ id: 'helados', nombre: 'Planta Helados', registro: 'CAL-MN-05-REG-01.01 · Rev. 10', cats: CATS }];
const secCache = new Map();
function secDe(id) {
  const sc = SECTORES.find(x => x.id === id) || SECTORES[0];
  if (!secCache.has(sc.id + sc.cats.length)) {
    const item = {};
    sc.cats.forEach(c => c.items.forEach(([code, name]) => { item[code] = { code, name, cat: c.n }; }));
    secCache.set(sc.id + sc.cats.length, { ...sc, item, orden: Object.keys(item), pasos: ['Datos', ...sc.cats.map(c => c.n), 'Cierre'] });
  }
  return secCache.get(sc.id + sc.cats.length);
}
const SEC = () => secDe(S.sector);
try { S.sector = localStorage.getItem('bpm_sector') || 'helados'; } catch { S.sector = 'helados'; }
function ponerSectores(lista) {
  if (Array.isArray(lista) && lista.length) { SECTORES = lista; secCache.clear(); }
  if (!SECTORES.some(x => x.id === S.sector)) S.sector = SECTORES[0].id;
}
const MOM = { 'Pre-O': 'Pre-operacional', 'Op': 'Operacional' };

function toast(msg, error = false) {
  const t = $('#toast');
  t.textContent = msg;
  t.className = 'ver' + (error ? ' error' : '');
  clearTimeout(toast._t);
  toast._t = setTimeout(() => { t.className = ''; }, error ? 6000 : 3000);
}

/* Redibujo suave: cuando llegan datos nuevos de fondo, la pantalla se actualiza sin saltos (sin animaciones,
   en el mismo lugar del scroll). Si la persona está escribiendo o tiene una ventana abierta, espera a que termine. */
let redibujoPendiente = null;
function ocupadoParaRedibujar() {
  const a = document.activeElement;
  if (a && a.matches && a.matches('input, textarea, select, [contenteditable="true"]')) return true;
  // Solo cuenta una ventana que se esté viendo de verdad (la caja de la ventana existe siempre, adentro de un contenedor oculto)
  return [...document.querySelectorAll('dialog[open], .modal-bg:not(.hidden), .modal.abierto, .hoja.abierta, .overlay.abierto, [aria-modal="true"]')]
    .some(e => !e.closest('[hidden]') && e.getClientRects().length > 0);
}
function redibujoSuave(dibujar) {
  clearTimeout(redibujoPendiente);
  if (ocupadoParaRedibujar()) { redibujoPendiente = setTimeout(() => redibujoSuave(dibujar), 2500); return; }
  if (!document.getElementById('estilo-redibujo')) document.head.insertAdjacentHTML('beforeend', '<style id="estilo-redibujo">.redibujo-suave *, .redibujo-suave *::before, .redibujo-suave *::after { animation: none !important; transition: none !important; }</style>');
  const y = window.scrollY, raiz = document.documentElement;
  const scrolls = [...document.querySelectorAll('main, .main, .contenido, .tabla-wrap')].map(e => [e, e.scrollTop]);
  raiz.classList.add('redibujo-suave');
  Promise.resolve().then(dibujar).catch(() => null).then(() => new Promise(r => setTimeout(r, 60))).then(() => {
    window.scrollTo(0, y);
    scrolls.forEach(([e, t]) => { if (e.isConnected) e.scrollTop = t; });
    requestAnimationFrame(() => requestAnimationFrame(() => raiz.classList.remove('redibujo-suave')));
  });
}

/* ---- Pantallas rápidas: el inicio y la salud muestran al instante lo último que se vio y se actualizan solas
   de fondo (si llegó algo nuevo, la pantalla se vuelve a dibujar). Se guarda en este navegador, por persona. ---- */
// TODAS las pantallas abren al instante con lo último guardado y se actualizan de fondo (menos las fotos, que se guardan aparte)
const RAPIDAS = /^\/api\/(?!fotos\/)/;
const RAPIDA_FRESCA_MS = 15000;
const rapidaEnCurso = new Set();
let rapidaRedibujo = null;
function rapidaClave(path) { let u = ''; try { u = localStorage.getItem('herr_uid') || ''; } catch (e) { /* sin storage */ } return 'rapida:' + u + ':' + path; }
function rapidaGuardar(k, d) { try { localStorage.setItem(k, JSON.stringify({ at: Date.now(), data: d })); } catch (e) { /* sin lugar: se ignora */ } }
async function api(path, opts = {}) {
  const metodo = String(opts.method || 'GET').toUpperCase();
  if (metodo !== 'GET') {
    // se cambió algo: lo guardado de las pantallas rápidas (inicio, contadores) ya no vale
    const r = await apiRed(path, opts);
    try { const pre = rapidaClave(''); Object.keys(localStorage).filter(k => k.startsWith(pre)).forEach(k => localStorage.removeItem(k)); } catch (e) { /* sin storage */ }
    return r;
  }
  if (opts.raw || !RAPIDAS.test(path)) return apiRed(path, opts);
  const k = rapidaClave(path);
  let c = null;
  try { c = JSON.parse(localStorage.getItem(k) || 'null'); } catch (e) { c = null; }
  if (c && Date.now() - c.at < RAPIDA_FRESCA_MS) return c.data;
  if (!c) { const d = await apiRed(path, opts); rapidaGuardar(k, d); return d; }
  if (!rapidaEnCurso.has(k)) {
    rapidaEnCurso.add(k);
    const hash = location.hash;
    apiRed(path, opts).then(d => {
      const cambio = JSON.stringify(d) !== JSON.stringify(c.data);
      rapidaGuardar(k, d);
      if (cambio && location.hash === hash) { clearTimeout(rapidaRedibujo); rapidaRedibujo = setTimeout(() => redibujoSuave(() => { if (typeof router === 'function') return router(); }), 150); }
    }).catch(() => { /* sin conexión: queda lo guardado */ }).finally(() => rapidaEnCurso.delete(k));
  }
  return c.data;
}

// Precarga silenciosa: mientras se mira el Inicio, se trae de fondo lo que se abre después (Análisis e Historial),
// así la primera vez que se entra ya está.
function precargar() {
  const ir = () => {
    if (!S.token) return;
    const F1 = S.fa || filtrosAnalisis(), F2 = S.fh || filtrosHistorial();
    [urlLista(F1), urlLista(F2, { q: F2.q || '', limite: 500 })].forEach(u => api(u).then(r => recordar(r.inspecciones)).catch(() => null));
  };
  (window.requestIdleCallback || ((f) => setTimeout(f, 600)))(ir);
}

async function apiRed(path, { method = 'GET', body } = {}) {
  let res;
  for (let intento = 0; ; intento++) {
    try {
      res = await fetch(API + path, {
        method,
        headers: { ...(body ? { 'Content-Type': 'application/json' } : {}), ...(S.token ? { Authorization: 'Bearer ' + S.token } : {}) },
        body: body ? JSON.stringify(body) : undefined,
      });
      if (method === 'GET' && [502, 503, 504].includes(res.status) && intento < 2) throw new TypeError('HTTP ' + res.status);
      break;
    } catch (e) {
      if (!(e instanceof TypeError)) throw e;
      if (method !== 'GET' || intento >= 2) throw new Error(method === 'GET' ? 'No hay conexión con el servidor. Probá de nuevo en unos segundos.' : 'Se cortó la conexión y no sé si se guardó. Probá de nuevo: si ya se había guardado, no se duplica.');
      await new Promise(r => setTimeout(r, 700 * (intento + 1)));
    }
  }
  if (res.status === 401 && S.token) {
    salir();
    throw new Error('La sesión se cerró. Volvé a entrar desde el portal.');
  }
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || 'HTTP ' + res.status);
  return data;
}

async function conBoton(btn, fn) {
  const txt = btn?.innerHTML;
  if (btn) { btn.disabled = true; btn.innerHTML = '<span class="cargando"></span>'; }
  try { return await fn(); }
  catch (e) { toast(e.message, true); }
  finally { if (btn && btn.isConnected) { btn.disabled = false; btn.innerHTML = txt; } }
}

function modal(html, { ancho = false, alMontar, foco = true } = {}) {
  const m = $('#modal');
  $('.modal-box', m).classList.toggle('ancho', ancho);
  $('.modal-cuerpo', m).innerHTML = html;
  m.hidden = false;
  document.body.classList.add('con-modal');
  const cerrar = () => { m.hidden = true; $('.modal-cuerpo', m).innerHTML = ''; document.body.classList.remove('con-modal'); };
  $('.modal-cerrar', m).onclick = cerrar;
  // un clic afuera solo cierra si empezó afuera (no al soltar después de seleccionar texto)
  let empezoAfuera = false;
  m.onmousedown = (e) => { empezoAfuera = e.target === m; };
  m.onclick = (e) => { if (e.target === m && empezoAfuera) cerrar(); };
  if (alMontar) alMontar($('.modal-cuerpo', m), cerrar);
  const primero = foco && matchMedia('(hover: hover)').matches ? $('input:not([type=checkbox]):not([disabled]), textarea:not([disabled])', m) : null;
  if (primero) setTimeout(() => primero.focus(), 30);
  return cerrar;
}
document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && !$('#modal').hidden) $('.modal-cerrar').click(); });

function confirmar(texto, { boton = 'Sí, seguir', peligro = false } = {}) {
  return new Promise((resolve) => {
    let hecho = false;
    modal(`<h2 style="margin-bottom:6px">¿Confirmás?</h2><p class="muted" style="white-space:pre-line;margin:0 0 18px">${esc(texto)}</p>
      <div class="acciones" style="justify-content:flex-end"><button class="btn" data-no>Cancelar</button><button class="btn ${peligro ? 'btn-rojo' : 'btn-acento'}" data-si>${esc(boton)}</button></div>`, {
      foco: false,
      alMontar: (el, cerrar) => {
        const fin = (v) => { if (hecho) return; hecho = true; cerrar(); resolve(v); };
        $('[data-si]', el).onclick = () => fin(true);
        $('[data-no]', el).onclick = () => fin(false);
        const obs = new MutationObserver(() => { if ($('#modal').hidden) { obs.disconnect(); if (!hecho) { hecho = true; resolve(false); } } });
        obs.observe($('#modal'), { attributes: true });
      },
    });
  });
}

// ---------------------------------------------------------------------------
//  Íconos (set de Facturas: trazo 2px estilo feather)
// ---------------------------------------------------------------------------
const svgI = (p) => `<svg class="i" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${p}</svg>`;
const ICO = {
  home: svgI('<path d="M3 10.5 12 3l9 7.5V20a1 1 0 0 1-1 1h-5v-6H9v6H4a1 1 0 0 1-1-1z"/>'),
  libro: svgI('<path d="M4 19.5A2.5 2.5 0 0 1 6.5 17H20"/><path d="M6.5 2H20v20H6.5A2.5 2.5 0 0 1 4 19.5v-15A2.5 2.5 0 0 1 6.5 2z"/>'),
  checklist: svgI('<rect x="5" y="3" width="14" height="18" rx="2"/><path d="M9 3h6v3H9zM9 12l2 2 4-4M9 17h6"/>'),
  chart: svgI('<path d="M3 3v18h18"/><rect x="7" y="12" width="3" height="6"/><rect x="12" y="8" width="3" height="10"/><rect x="17" y="4" width="3" height="14"/>'),
  hist: svgI('<path d="M3 12a9 9 0 1 0 3-6.7L3 8"/><path d="M3 3v5h5M12 7v5l3 2"/>'),
  gear: svgI('<circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 1 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06A1.65 1.65 0 0 0 4.68 15a1.65 1.65 0 0 0-1.51-1H3a2 2 0 1 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06A1.65 1.65 0 0 0 9 4.68a1.65 1.65 0 0 0 1-1.51V3a2 2 0 1 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06A1.65 1.65 0 0 0 19.4 9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 1 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z"/>'),
  mas: svgI('<path d="M12 5v14M5 12h14"/>'),
  search: svgI('<circle cx="11" cy="11" r="7"/><path d="m21 21-4.3-4.3"/>'),
  refresh: svgI('<path d="M21 12a9 9 0 1 1-2.64-6.36"/><path d="M21 3v6h-6"/>'),
  check: svgI('<path d="M20 6 9 17l-5-5"/>'),
  arrow: svgI('<path d="M5 12h14M13 6l6 6-6 6"/>'),
  back: svgI('<path d="M19 12H5M11 6l-6 6 6 6"/>'),
  x: svgI('<path d="M6 6l12 12M18 6 6 18"/>'),
  camera: svgI('<path d="M23 19a2 2 0 0 1-2 2H3a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h4l2-3h6l2 3h4a2 2 0 0 1 2 2z"/><circle cx="12" cy="13" r="4"/>'),
  trash: svgI('<path d="M3 6h18M8 6V4h8v2M19 6l-1 14H6L5 6M10 11v6M14 11v6"/>'),
  download: svgI('<path d="M12 3v12M8 11l4 4 4-4"/><path d="M4 17v2a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-2"/>'),
  copy: svgI('<rect x="9" y="9" width="12" height="12" rx="2"/><path d="M5 15V5a2 2 0 0 1 2-2h10"/>'),
  alert: svgI('<path d="M10.3 3.9 1.8 18a2 2 0 0 0 1.7 3h17a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0z"/><path d="M12 9v4M12 17h.01"/>'),
  shield: svgI('<path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z"/><path d="m9 12 2 2 4-4"/>'),
  sun: svgI('<circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/>'),
  moon: svgI('<path d="M21 12.8A9 9 0 1 1 11.2 3a7 7 0 0 0 9.8 9.8z"/>'),
  grid: svgI('<rect x="3" y="3" width="7" height="7" rx="1.5"/><rect x="14" y="3" width="7" height="7" rx="1.5"/><rect x="3" y="14" width="7" height="7" rx="1.5"/><rect x="14" y="14" width="7" height="7" rx="1.5"/>'),
  phone: svgI('<rect x="6" y="2" width="12" height="20" rx="2"/><path d="M11 18h2"/>'),
  clock: svgI('<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>'),
  chev: svgI('<path d="m6 9 6 6 6-6"/>'),
  factory: svgI('<path d="M2 20h20M4 20V10l5 3V10l5 3V6l6 3v11"/><path d="M8 17h2M14 17h2"/>'),
};
const iniciales = (s) => String(s || '?').replace(/[^\p{L}\p{N}\s]/gu, ' ').split(/\s+/).filter(w => w && !/^(y|e|de|del|la|el|los|las)$/i.test(w)).slice(0, 2).map(w => w[0]).join('').toUpperCase() || '?';

function temaActual() { const t = document.documentElement.dataset.theme; return t || (matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light'); }
function alternarTema() {
  const nuevo = temaActual() === 'dark' ? 'light' : 'dark';
  document.documentElement.dataset.theme = nuevo;
  try { localStorage.setItem('bpm_tema', nuevo); } catch { }
  const b = $('#b-tema'); if (b) b.innerHTML = nuevo === 'dark' ? ICO.sun : ICO.moon;
}

// ---------------------------------------------------------------------------
//  Fechas y números
// ---------------------------------------------------------------------------
const diaAR = (n = 0) => new Date(Date.now() - 3 * 3600e3 + n * 864e5).toISOString().slice(0, 10);
const hoy = () => diaAR(0);
const horaAR = () => new Date(Date.now() - 3 * 3600e3).toISOString().slice(11, 16);
const fmtF = (d) => { if (!d) return '—'; const p = String(d).slice(0, 10).split('-'); return p.length === 3 ? `${p[2]}/${p[1]}/${p[0]}` : d; };
const fmtFC = (d) => { if (!d) return '—'; const p = String(d).slice(0, 10).split('-'); return p.length === 3 ? `${p[2]}/${p[1]}` : d; };
const fmtFH = (iso) => { if (!iso) return '—'; const d = new Date(iso); return isNaN(d) ? iso : d.toLocaleString('es-AR', { day: '2-digit', month: '2-digit', year: '2-digit', hour: '2-digit', minute: '2-digit' }); };
const pct = (x) => Math.round(x * 100) + '%';
const dec1 = (x) => (Number(x) || 0).toFixed(1).replace('.', ',');
const diaSemana = (d) => { const s = new Date(d + 'T12:00:00').toLocaleDateString('es-AR', { weekday: 'long', day: 'numeric', month: 'long' }); return s.charAt(0).toUpperCase() + s.slice(1); };
function inicioSemana(s) { const d = new Date(s + 'T12:00:00Z'); const w = (d.getUTCDay() + 6) % 7; d.setUTCDate(d.getUTCDate() - w); return d.toISOString().slice(0, 10); }

// ---------------------------------------------------------------------------
//  Sesión (login único del portal)
// ---------------------------------------------------------------------------
function guardarToken(t) { S.token = t; try { t ? localStorage.setItem('bpm_token', t) : localStorage.removeItem('bpm_token'); } catch { } }
function salir() { guardarToken(null); S.user = null; vistaLogin(); }

async function canjearAcceso() {
  const mPortal = location.hash.match(/^#portal(?:=(.+))?$/);
  if (mPortal) {
    const destino = mPortal[1] ? decodeURIComponent(mPortal[1]) : '';
    history.replaceState(null, '', location.pathname + location.search + destino);
    if (!S.token) { location.replace(PORTAL + '/#ir=' + ACCESO_APP); return 'redirigiendo'; }
    return;
  }
  const m = location.hash.match(/^#acceso=([\w-]+)$/);
  if (!m) return;
  history.replaceState(null, '', location.pathname + location.search);
  try {
    const res = await fetch(ACCESO_API + '/canjear', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ codigo: m[1], app: ACCESO_APP }),
    });
    const r = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(r.error || 'No se pudo ingresar.');
    guardarToken(r.token);
    try {
      localStorage.setItem('herr_uid', String(r.usuario?.id || ''));
      localStorage.setItem('herr_portal', r.ve_portal === false ? '0' : '1');
    } catch (e2) { /* sin storage */ }
  } catch (e) {
    setTimeout(() => toast(e.message.includes('fetch') ? 'No se pudo conectar para ingresar. Volvé a entrar desde el portal.' : e.message, true), 400);
  }
}

function vistaLogin() {
  $('#app').innerHTML = `<div class="login">
    <div class="login-arte"><img src="logo-negro.png" alt="Lucciano's"><p class="login-sub">Monitoreo BPM / POES</p>
      <div class="login-txt"><h2>El registro de BPM y POES de la planta, en el celular.</h2><p>Se marca √ o X en cada ítem; cada X lleva su defecto, la acción correctiva y fotos. Después se ve qué se repite más.</p></div>
      <div class="pasos"><span>${ICO.checklist}Se recorre</span><span>${ICO.camera}Se documenta</span><span>${ICO.chart}Se analiza</span></div></div>
    <div class="login-form"><div class="caja">
      <h1>Ingresar</h1>
      <p>Entrá desde el portal de Herramientas, con tu usuario de Lucciano's.</p>
      <a class="btn btn-acento btn-grande" href="${PORTAL}/#ir=${ACCESO_APP}" style="text-decoration:none;justify-content:center">Ir al portal ${ICO.arrow}</a>
    </div></div></div>`;
}

// ---------------------------------------------------------------------------
//  Marco (barra lateral + barra superior + menú inferior) y router
// ---------------------------------------------------------------------------
const RUTAS = [
  { re: /^#\/inicio$/, v: vistaInicio, nav: 'inicio', miga: 'Trabajo / <b>Inicio</b>' },
  { re: /^#\/nueva$/, v: vistaNueva, nav: 'nueva', miga: 'Trabajo / <b>Nueva inspección</b>' },
  { re: /^#\/analisis$/, v: vistaAnalisis, nav: 'analisis', miga: 'Datos / <b>Análisis</b>' },
  { re: /^#\/historial$/, v: vistaHistorial, nav: 'historial', miga: 'Datos / <b>Historial</b>' },
  { re: /^#\/inspeccion\/(\d+)$/, v: vistaDetalle, nav: 'historial', miga: 'Datos / <b>Inspección</b>' },
  { re: /^#\/config$/, v: vistaConfig, nav: 'config', miga: '<b>Configuración</b>', admin: true },
  { re: /^#\/guia$/, v: vistaGuia, nav: 'guia', miga: '<b>Guía de uso</b>' },
  { re: /^#\/cuenta$/, v: vistaMiCuenta, nav: '', miga: '<b>Mi cuenta</b>' },
];
const rutaInicial = () => '#/inicio';
const nombreRol = () => S.ro ? 'Consulta' : esAdmin() ? 'Líder / Admin' : 'Equipo de Calidad';

function shell(ruta) {
  const a = ruta.nav;
  const it = (k, ic, t, cnt = '') => `<a href="#/${k}" class="${k === a ? 'activo' : ''}" ${k === a ? 'aria-current="page"' : ''}>${ICO[ic]}<span>${t}</span>${cnt}</a>`;
  return `<div class="app">
    <aside class="side">
      <a class="brand" href="${rutaInicial()}"><img src="logo-negro.png" alt="Lucciano's"><span>Monitoreo BPM / POES</span></a>
      <nav class="nav" aria-label="Secciones">
        <div class="grp-t">Trabajo</div>
        ${it('inicio', 'home', 'Inicio')}
        ${puedeCargar() ? it('nueva', 'checklist', 'Nueva inspección', '<span class="cnt hot" data-cnt="borrador"></span>') : ''}
        <div class="grp-t">Datos</div>
        ${it('analisis', 'chart', 'Análisis')}
        ${it('historial', 'hist', 'Historial', esAdmin() && !S.ro ? '<span class="cnt" data-cnt="sinverif"></span>' : '')}
        ${esAdmin() ? `<div class="grp-t">Configuración</div>${it('config', 'gear', 'Configuración')}` : ''}
        <div class="grp-t">Ayuda</div>
        ${it('guia', 'libro', 'Guía de uso')}
      </nav>
      <div class="me"><a class="av" href="#/cuenta" title="Mi cuenta">${esc(iniciales(S.user.nombre))}</a>
        <a class="who" href="#/cuenta"><b>${esc(S.user.nombre)}</b><small>${esc(nombreRol())}</small></a>
        <div class="ibtns"><button class="ibtn" id="b-tema" title="Claro / oscuro" aria-label="Cambiar tema">${temaActual() === 'dark' ? ICO.sun : ICO.moon}</button><a class="ibtn" href="${PORTAL}" title="Volver al portal" aria-label="Volver al portal">${ICO.grid}</a></div></div>
    </aside>
    <div style="min-width:0">
      <header class="top"><img class="marca-m" src="logo-negro.png" alt="Lucciano's"><div class="crumbs">${ruta.miga}</div>
        <label class="buscar">${ICO.search}<input id="buscar-global" placeholder="Buscar…" aria-label="Buscar en el historial (Ctrl K)" title="Buscar defecto, acción o persona (Ctrl K)"></label>
        ${S.ro ? '<span class="tag">Solo consulta</span>' : ''}
        ${selectorSector()}<button class="ibtn" id="b-actualizar" title="Actualizar" aria-label="Actualizar">${ICO.refresh}</button></header>
      <main id="vista"><div class="vacio"><span class="cargando"></span></div></main>
    </div></div>
    <nav class="mnav" aria-label="Secciones">
      <a href="#/inicio" class="${a === 'inicio' ? 'activo' : ''}">${ICO.home}Inicio</a>
      ${puedeCargar() ? `<a href="#/nueva" class="mnav-mas ${a === 'nueva' ? 'activo' : ''}">${ICO.mas}Inspección<span class="cnt hot" data-cnt="borrador"></span></a>` : ''}
      <a href="#/analisis" class="${a === 'analisis' ? 'activo' : ''}">${ICO.chart}Análisis</a>
      <a href="#/historial" class="${a === 'historial' || a === 'detalle' ? 'activo' : ''}">${ICO.hist}Historial</a>
    </nav>`;
}

// ---- Selector de sector (arriba, botón verde y lista, como el de sociedades de Facturas) ----
function selectorSector() {
  const act = SEC();
  return `<div class="soc-sel" id="soc-sel"><button type="button" class="soc-btn" aria-haspopup="listbox" aria-expanded="false" title="Sector que estás monitoreando">
      <span class="soc-ic">${ICO.factory}</span><span class="soc-nom">${esc(act.nombre)}</span><span class="soc-ch">${ICO.chev}</span></button>
    <div class="soc-pan" role="listbox" hidden><div class="soc-g">Sectores</div>${SECTORES.map(x => `<button type="button" class="soc-op ${x.id === S.sector ? 'sel' : ''}" role="option" aria-selected="${x.id === S.sector}" data-sector="${esc(x.id)}">
        <span class="soc-av">${ICO.factory}</span><span class="soc-t">${esc(x.nombre)}<small>${esc(x.registro || '')}</small></span><span class="soc-ok">${ICO.check}</span></button>`).join('')}
      ${SECTORES.length < 2 ? '<p class="soc-nota">Cuando se sumen otros sectores van a aparecer acá, cada uno con su checklist.</p>' : ''}</div></div>`;
}
function elegirSector(id) {
  S.sector = id; S.paso = 0;
  try { localStorage.setItem('bpm_sector', id); } catch { /* sin storage */ }
  const ruta = /^#\/(inicio|nueva|analisis|historial)$/.test(location.hash) ? location.hash : '#/inicio';
  if (location.hash === ruta) router(); else location.hash = ruta;
}
function conectarSector() {
  const w = $('#soc-sel');
  if (!w) return;
  const btn = $('.soc-btn', w), pan = $('.soc-pan', w);
  const cerrar = () => { pan.hidden = true; btn.setAttribute('aria-expanded', 'false'); document.removeEventListener('mousedown', fuera, true); document.removeEventListener('keydown', tecla, true); };
  const fuera = (e) => { if (!w.contains(e.target)) cerrar(); };
  const tecla = (e) => { if (e.key === 'Escape') { cerrar(); btn.focus(); } };
  btn.onclick = () => {
    if (!pan.hidden) return cerrar();
    pan.hidden = false; btn.setAttribute('aria-expanded', 'true');
    document.addEventListener('mousedown', fuera, true); document.addEventListener('keydown', tecla, true);
    ($('.soc-op.sel', pan) || $('.soc-op', pan))?.focus();
  };
  $$('.soc-op', pan).forEach(o => o.onclick = () => { cerrar(); if (o.dataset.sector !== S.sector) elegirSector(o.dataset.sector); });
}

let ultimoTablero = null;
function pintarContadores() {
  const c = { borrador: borrador() ? '1' : '', sinverif: ultimoTablero?.sin_verificar || '' };
  $$('[data-cnt]').forEach(x => { x.textContent = c[x.dataset.cnt] || ''; });
}

async function router() {
  if (!S.token) return vistaLogin();
  let h = location.hash;
  let r = RUTAS.find(x => x.re.test(h));
  if (!r || (r.admin && !esAdmin())) { h = rutaInicial(); history.replaceState(null, '', location.pathname + location.search + h); r = RUTAS.find(x => x.re.test(h)); }
  const m = h.match(r.re) || [];
  const clave = [S.user.id, S.user.rol, S.ro, S.sector, SECTORES.length].join('|');
  if (S.marco !== clave || !$('#vista')) {
    $('#app').innerHTML = shell(r);
    S.marco = clave;
    conectarSector();
  } else {
    // mismo marco: se marca la sección y se cambia la ruta de arriba, sin pantallazo
    $$('.side .nav a, .mnav a').forEach(a => { const on = a.getAttribute('href') === '#/' + r.nav; a.classList.toggle('activo', on); on ? a.setAttribute('aria-current', 'page') : a.removeAttribute('aria-current'); });
    const cr = $('header.top .crumbs'); if (cr) cr.innerHTML = r.miga;
  }
  $('#b-actualizar').onclick = actualizar;
  $('#b-tema').onclick = alternarTema;
  const bg = $('#buscar-global');
  bg.value = S.fh?.q || '';
  bg.onkeydown = (e) => {
    if (e.key === 'Escape' && bg.value) { e.preventDefault(); bg.value = ''; return; }
    if (e.key !== 'Enter') return;
    S.fh = { ...(S.fh || filtrosHistorial()), q: bg.value.trim(), desde: '' };
    if (location.hash === '#/historial') router(); else location.hash = '#/historial';
  };
  S.render = null;
  const redibujo = document.documentElement.classList.contains('redibujo-suave');
  if (!redibujo) window.scrollTo(0, 0);
  try { await r.v($('#vista'), ...m.slice(1)); pintarContadores(); }
  catch (e) {
    if (S.token && $('#vista')) {
      $('#vista').innerHTML = `<div class="panel panel-pad"><h2>No se pudo cargar</h2><p class="muted">${esc(e.message)}</p><button class="btn btn-acento" id="b-reint">${ICO.refresh}Reintentar</button></div>`;
      $('#b-reint').onclick = () => router();
    }
  }
}

async function actualizar() {
  const b = $('#b-actualizar');
  if (b) b.classList.add('girando');
  try {
    const reg = 'serviceWorker' in navigator ? await navigator.serviceWorker.getRegistration() : null;
    if (reg) { await reg.update().catch(() => null); if (reg.waiting || reg.installing) { location.reload(); return; } }
    try { const pre = rapidaClave(''); Object.keys(localStorage).filter(k => k.startsWith(pre)).forEach(k => localStorage.removeItem(k)); } catch (e) { /* sin storage */ }
    S.vistos.clear();
    const y = await api('/api/yo'); S.user = y.usuario; S.ro = !!y.usuario.solo_lectura; ponerSectores(y.sectores);
    await router();
    toast('Actualizado');
  } catch (e) { toast(e.message, true); }
  finally { const x = $('#b-actualizar'); if (x) x.classList.remove('girando'); }
}

async function iniciar() {
  if (await canjearAcceso() === 'redirigiendo') return;
  if (!S.token) return vistaLogin();
  try {
    const r = await api('/api/yo');
    S.user = r.usuario; S.ro = !!r.usuario.solo_lectura;
    ponerSectores(r.sectores);
  } catch (e) { if (S.token) { $('#app').innerHTML = `<div class="vacio"><span class="grande">No se pudo conectar</span>${esc(e.message)}<p><button class="btn btn-acento" onclick="location.reload()">Reintentar</button></p></div>`; } return; }
  if (!location.hash || !RUTAS.some(x => x.re.test(location.hash))) history.replaceState(null, '', location.pathname + location.search + rutaInicial());
  await router();
}
window.addEventListener('hashchange', router);
document.addEventListener('DOMContentLoaded', iniciar);
document.addEventListener('keydown', (e) => {
  if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') { const b = $('#buscar-global'); if (b) { e.preventDefault(); b.focus(); b.select(); } }
});

// ---------------------------------------------------------------------------
//  Piezas comunes
// ---------------------------------------------------------------------------
const kpi = (et, val, sub = '', { href = '', clase = '' } = {}) => href
  ? `<a class="kpi ${clase}" href="${href}"><div class="et">${et}</div><div class="val">${val}</div>${sub ? `<div class="sub">${sub}</div>` : ''}</a>`
  : `<div class="kpi ${clase}"><div class="et">${et}</div><div class="val">${val}</div>${sub ? `<div class="sub">${sub}</div>` : ''}</div>`;
const badgeX = (n) => n ? `<span class="bx-nc">${n} X</span>` : `<span class="bx-ok">${ICO.check}Todo OK</span>`;
const verificadoTxt = (i) => i.verificado_por ? `Verificó ${esc(i.verificado_por)}` : i.verifico ? `Verificó ${esc(i.verifico)}` : '';

// Fotos: se piden al Worker con la sesión y se muestran desde la memoria del navegador
const fotoURL = new Map();
async function urlFoto(id) {
  if (fotoURL.has(id)) return fotoURL.get(id);
  const p = (async () => {
    const res = await fetch(API + '/api/fotos/' + encodeURIComponent(id), { headers: { Authorization: 'Bearer ' + S.token } });
    if (!res.ok) throw new Error('No se pudo traer la foto');
    return URL.createObjectURL(await res.blob());
  })();
  fotoURL.set(id, p);
  p.catch(() => fotoURL.delete(id));
  return p;
}
function cargarFotos(root) {
  $$('img[data-foto]', root).forEach(img => {
    if (img.dataset.cargada) return;
    img.dataset.cargada = '1';
    urlFoto(img.dataset.foto).then(u => { img.src = u; img.closest('.ph')?.classList.remove('espera'); })
      .catch(() => { img.closest('.ph')?.classList.add('rota'); });
  });
}
function verFotoGrande(id) {
  modal(`<div class="foto-grande"><img data-foto="${esc(id)}" alt="Foto"></div>`, { ancho: true, foco: false, alMontar: (el) => cargarFotos(el) });
}
document.addEventListener('click', (e) => {
  const f = e.target.closest('[data-ver-foto]');
  if (f) { e.preventDefault(); verFotoGrande(f.dataset.verFoto); }
});
const miniFotos = (ids, quitar = null) => ids.map((id, i) => `<span class="ph espera"><button type="button" data-ver-foto="${esc(id)}" aria-label="Ver foto ${i + 1}"><img data-foto="${esc(id)}" alt="Foto ${i + 1}"></button>${quitar ? `<button type="button" class="rm" data-rm="${esc(quitar)}" data-i="${i}" aria-label="Quitar foto">${ICO.x}</button>` : ''}</span>`).join('');

// ---------------------------------------------------------------------------
//  INICIO
// ---------------------------------------------------------------------------
async function vistaInicio(el) {
  const sec = SEC();
  const t = await api('/api/tablero?sector=' + sec.id);
  ultimoTablero = t;
  recordar(t.ultimas);
  precargar();
  const primerNombre = String(S.user.nombre || '').split(' ')[0];
  const hora = new Date().getHours();
  const saludo = hora < 13 ? 'Buen día' : hora < 20 ? 'Buenas tardes' : 'Buenas noches';
  const b = borrador();
  const conX = t.mes.n ? pct(t.mes.con_x / t.mes.n) : '—';
  const maxTop = t.top30.length ? t.top30[0].n : 1;
  el.innerHTML = `<div class="encabezado"><div><h1>${saludo}${primerNombre ? ', ' + esc(primerNombre) : ''}</h1><p>${esc(diaSemana(hoy()))} · ${esc(sec.nombre)} · registro ${esc(sec.registro)}</p></div>
      ${puedeCargar() ? `<div class="acciones"><a class="btn btn-acento btn-grande" href="#/nueva">${ICO.checklist}${b ? 'Seguir la inspección' : 'Nueva inspección'}</a></div>` : ''}</div>
    ${b && puedeCargar() ? `<a class="panel panel-pad aviso-borrador" href="#/nueva">${ICO.clock}<span><b>Tenés una inspección sin terminar</b> (${esc(fmtF(b.fecha))} · ${esc(MOM[b.momento] || 'sin momento')} · ${Object.keys(b.nc).length} X). Queda guardada en este dispositivo hasta que la guardes.</span>${ICO.arrow}</a>` : ''}
    <div class="kpis">
      ${kpi('Inspecciones este mes', t.mes.n, t.hoy_n ? `${t.hoy_n} hoy` : 'Ninguna hoy', { clase: 'pista', href: '#/historial' })}
      ${kpi('No conformidades del mes', t.mes.x, t.mes.n ? `${dec1(t.mes.x / t.mes.n)} por inspección` : '—', { clase: t.mes.x ? 'alerta' : '', href: '#/analisis' })}
      ${kpi('Con al menos una X', conX, 'De las inspecciones del mes')}
      ${esAdmin() ? kpi('Sin verificar', t.sin_verificar, 'Últimos 30 días', { href: '#/historial', clase: t.sin_verificar ? '' : 'ok' }) : ''}
    </div>
    <div class="dos">
      <div class="panel"><div class="panel-titulo"><h2>Últimas inspecciones</h2><a class="btn btn-chico" href="#/historial">Ver todas</a></div>
        ${t.ultimas.length ? `<div class="lista-insp">${t.ultimas.map(filaInspeccion).join('')}</div>` : `<div class="vacio"><span class="grande">Todavía no hay inspecciones</span>${puedeCargar() ? 'Empezá por “Nueva inspección”.' : ''}</div>`}
      </div>
      <div class="panel"><div class="panel-titulo"><h2>Lo que más se repite</h2><span class="ayuda">Últimos 30 días</span></div>
        ${t.top30.length ? `<div class="panel-pad top-x">${t.top30.map(x => `<div class="tx"><div class="tx-t"><span><b>${esc(x.code)}</b> ${esc(sec.item[x.code]?.name || '')}</span><b>${x.n}</b></div><div class="track"><i style="width:${x.n / maxTop * 100}%"></i></div></div>`).join('')}
          <a class="btn-link small" href="#/analisis">Ver el análisis completo</a></div>` : '<div class="vacio">Sin no conformidades en los últimos 30 días.</div>'}
      </div>
    </div>`;
  pintarContadores();
}

function filaInspeccion(i) {
  return `<a class="fi" href="#/inspeccion/${i.id}">
    <span class="fi-f"><b>${esc(fmtFC(i.fecha))}</b><small>${esc(i.hora || '')}</small></span>
    <span class="fi-m"><b>${esc(i.monitoreo)}</b><small>${esc(MOM[i.momento] || i.momento)}${i.n_nc ? ' · ' + esc(i.codes.slice(0, 4).join(', ')) + (i.codes.length > 4 ? '…' : '') : ''}</small></span>
    ${badgeX(i.n_nc)}${i.verificado_por ? `<span class="fi-v" title="Verificada por ${esc(i.verificado_por)}">${ICO.shield}</span>` : ''}</a>`;
}

// ---------------------------------------------------------------------------
//  NUEVA INSPECCIÓN (por pasos; el borrador queda guardado en el dispositivo)
// ---------------------------------------------------------------------------
const claveBorrador = () => { let u = ''; try { u = localStorage.getItem('herr_uid') || ''; } catch { } return 'bpm_borrador:' + (u || S.user?.id || '') + ':' + S.sector; };
function borrador() { try { const d = JSON.parse(localStorage.getItem(claveBorrador()) || 'null'); return d && d.nc ? d : null; } catch { return null; } }
function guardarBorrador(f) { try { f ? localStorage.setItem(claveBorrador(), JSON.stringify(f)) : localStorage.removeItem(claveBorrador()); } catch { } }
function borradorNuevo() {
  let mon = ''; try { mon = localStorage.getItem('bpm_monitor') || ''; } catch { }
  return { clave: 'i' + Date.now().toString(36) + Math.random().toString(36).slice(2, 8), fecha: hoy(), hora: horaAR(), momento: horaAR() < '09:00' ? 'Pre-O' : '', monitoreo: mon || S.user.nombre, verifico: '', nc: {} };
}
let subiendo = 0;

async function vistaNueva(el) {
  if (!puedeCargar()) { el.innerHTML = '<div class="panel panel-pad"><h2>Solo consulta</h2><p class="muted">Con tu acceso podés ver las inspecciones, pero no cargar nuevas.</p></div>'; return; }
  let f = borrador();
  if (!f) { f = borradorNuevo(); guardarBorrador(f); S.paso = 0; }
  const sec = SEC(), CATS = sec.cats, ITEM = sec.item, ORDEN = sec.orden, PASOS = sec.pasos;
  if (S.paso >= PASOS.length) S.paso = 0;
  el.innerHTML = `<div class="encabezado enc-insp"><div><h1>Nueva inspección</h1><p>${esc(sec.nombre)} · ${esc(sec.registro)} · Aceptable √ · No aceptable X. Lo que no marques con X queda como aceptable.</p></div>
      <div class="acciones"><button class="btn btn-ghost" id="b-descartar">${ICO.trash}Descartar</button></div></div>
    <div class="pasos-insp" id="pasos" role="tablist"></div>
    <div id="paso"></div>
    <div class="barra-acciones barra-insp"><div class="principal resumen-x" id="res-x"></div>
      <button class="btn" id="b-ant">Anterior</button><button class="btn btn-acento" id="b-sig">Siguiente</button></div>`;

  const pintarPasos = () => {
    $('#pasos').innerHTML = PASOS.map((p, i) => {
      const c = CATS[i - 1]; const n = c ? c.items.filter(([k]) => f.nc[k]).length : 0;
      return `<button type="button" data-p="${i}" class="${i === S.paso ? 'on' : ''}" ${i === S.paso ? 'aria-current="step"' : ''}>${esc(p)}${n ? `<b>${n}</b>` : ''}</button>`;
    }).join('');
    const tot = Object.keys(f.nc).length;
    $('#res-x').innerHTML = tot ? `<b class="txt-neg">${tot}</b> no conformidad${tot > 1 ? 'es' : ''}` : `<span class="txt-pos">${ICO.check}Todo aceptable hasta ahora</span>`;
    $('#b-ant').disabled = S.paso === 0;
    const ultimo = S.paso === PASOS.length - 1;
    $('#b-sig').innerHTML = ultimo ? `${ICO.check}Guardar inspección` : `Siguiente ${ICO.arrow}`;
    const act = $('#pasos .on'); if (act) act.scrollIntoView({ block: 'nearest', inline: 'center' });
  };
  const ir = (p) => { S.paso = p; pintarPaso(); window.scrollTo({ top: 0 }); };

  const itemHTML = ([code, name]) => {
    const v = f.nc[code];
    return `<div class="it ${v ? 'nc' : ''}" data-it="${code}">
      <div class="it-fila"><span class="it-c">${code}</span><span class="it-n">${esc(name)}</span>
        <button type="button" class="tog" data-t="${code}" aria-pressed="${!!v}" aria-label="${esc(name)}: ${v ? 'no aceptable' : 'aceptable'}">${v ? 'X <small>No conf.</small>' : '√ <small>OK</small>'}</button></div>
      ${v ? `<div class="it-det">
        <div class="campo"><label for="o-${code}">Observación / defecto</label><textarea id="o-${code}" data-f="obs" data-c="${code}" rows="2" placeholder="Qué se encontró">${esc(v.obs)}</textarea></div>
        <div class="campo"><label for="a-${code}">Acción correctiva / corrección</label><textarea id="a-${code}" data-f="acc" data-c="${code}" rows="2" placeholder="Qué se hizo o se pidió">${esc(v.acc)}</textarea></div>
        <div class="fotos">${miniFotos(v.fotos, code)}${v.fotos.length < 8 ? `<label class="addph">${ICO.camera}Foto<input type="file" accept="image/*" multiple data-ph="${code}" hidden></label>` : ''}</div>
      </div>` : ''}</div>`;
  };

  function pintarPaso() {
    const p = $('#paso');
    if (S.paso === 0) {
      p.innerHTML = `<div class="panel panel-pad"><h2 style="margin-bottom:14px">Datos de la inspección</h2>
        <div class="fila">
          <div class="campo"><label for="f-fecha">Fecha</label><input type="date" id="f-fecha" data-k="fecha" value="${esc(f.fecha)}" max="${hoy()}"></div>
          <div class="campo"><label for="f-hora">Hora</label><input type="time" id="f-hora" data-k="hora" value="${esc(f.hora)}"></div>
        </div>
        <div class="campo"><label for="f-mon">Monitoreó</label><input id="f-mon" data-k="monitoreo" value="${esc(f.monitoreo)}" placeholder="Nombre y apellido" autocomplete="name"></div>
        <div class="campo"><label>Momento del control</label><div class="seg-mom">
          <button type="button" data-m="Pre-O" class="${f.momento === 'Pre-O' ? 'on' : ''}"><b>Pre-operacional</b><small>antes de comenzar</small></button>
          <button type="button" data-m="Op" class="${f.momento === 'Op' ? 'on' : ''}"><b>Operacional</b><small>durante la jornada</small></button>
        </div></div></div>`;
    } else if (S.paso <= CATS.length) {
      const c = CATS[S.paso - 1];
      p.innerHTML = `<div class="cat-tit"><h2>${esc(c.n)}</h2><span class="muted small">Tocá √ para marcar X en lo que no cumple.</span></div>${c.items.map(itemHTML).join('')}`;
    } else {
      const lista = ORDEN.filter(k => f.nc[k]);
      const falta = [!f.momento && 'el momento del control', !String(f.monitoreo || '').trim() && 'quién monitoreó'].filter(Boolean);
      p.innerHTML = `<div class="panel panel-pad" style="margin-bottom:14px"><h2 style="margin-bottom:14px">Cierre</h2>
          <div class="campo" style="margin:0"><label for="f-ver">Verificó <span class="muted">(opcional)</span></label><input id="f-ver" data-k="verifico" value="${esc(f.verifico)}" placeholder="Nombre y apellido"></div></div>
        <div class="panel"><div class="panel-titulo"><h2>Resumen</h2>${badgeX(lista.length)}</div>
          <div class="panel-pad">
            <p style="margin:0 0 10px">${esc(fmtF(f.fecha))} · ${esc(f.hora || '')} · ${f.momento ? esc(MOM[f.momento]) : '<b class="txt-neg">falta el momento</b>'} · ${String(f.monitoreo || '').trim() ? esc(f.monitoreo) : '<b class="txt-neg">falta quién monitoreó</b>'}</p>
            ${lista.length ? `<ul class="recap">${lista.map(k => { const v = f.nc[k]; return `<li><b>${k}</b> ${esc(ITEM[k].name)} <span class="muted small">· ${esc(ITEM[k].cat)}${v.fotos.length ? ` · ${v.fotos.length} foto${v.fotos.length > 1 ? 's' : ''}` : ''}${v.obs.trim() ? '' : ' · <span class="txt-warn">sin observación</span>'}</span></li>`; }).join('')}</ul>` : '<p class="muted" style="margin:0">Todos los ítems quedan como aceptables (√).</p>'}
            ${falta.length ? `<p class="txt-neg small" style="margin:10px 0 0">${ICO.alert} Antes de guardar falta ${falta.join(' y ')} (paso “Datos”).</p>` : ''}
            ${subiendo ? `<p class="muted small" style="margin:10px 0 0">Subiendo ${subiendo} foto${subiendo > 1 ? 's' : ''}…</p>` : ''}
          </div></div>`;
    }
    cargarFotos(p);
    pintarPasos();
  }

  // Eventos
  $('#pasos').onclick = (e) => { const b = e.target.closest('[data-p]'); if (b) ir(Number(b.dataset.p)); };
  $('#b-ant').onclick = () => { if (S.paso > 0) ir(S.paso - 1); };
  $('#b-sig').onclick = (e) => { if (S.paso < PASOS.length - 1) ir(S.paso + 1); else guardar(e.currentTarget); };
  $('#b-descartar').onclick = async () => {
    if (!(await confirmar('Se borra la inspección que estás cargando (no se guardó todavía).', { boton: 'Descartar', peligro: true }))) return;
    guardarBorrador(null); S.paso = 0; location.hash = '#/inicio';
  };
  const paso = $('#paso');
  paso.addEventListener('input', (e) => {
    const t = e.target;
    if (t.dataset.k) { f[t.dataset.k] = t.value; if (t.dataset.k === 'monitoreo') { try { localStorage.setItem('bpm_monitor', t.value); } catch { } } }
    else if (t.dataset.f && f.nc[t.dataset.c]) f.nc[t.dataset.c][t.dataset.f] = t.value;
    guardarBorrador(f);
  });
  paso.addEventListener('click', async (e) => {
    const m = e.target.closest('[data-m]');
    if (m) { f.momento = m.dataset.m; guardarBorrador(f); pintarPaso(); return; }
    const t = e.target.closest('[data-t]');
    if (t) {
      const c = t.dataset.t;
      if (f.nc[c]) {
        const v = f.nc[c];
        if ((v.obs || v.acc || v.fotos.length) && !(await confirmar(`${c} vuelve a quedar como aceptable (√) y se borra lo que cargaste en ese ítem.`, { boton: 'Marcar √' }))) return;
        delete f.nc[c];
      } else f.nc[c] = { obs: '', acc: '', fotos: [] };
      guardarBorrador(f); pintarPaso();
      if (f.nc[c]) setTimeout(() => $(`#o-${c}`)?.focus({ preventScroll: true }), 30);
      return;
    }
    const r = e.target.closest('[data-rm]');
    if (r) { const v = f.nc[r.dataset.rm]; if (v) { v.fotos.splice(Number(r.dataset.i), 1); guardarBorrador(f); pintarPaso(); } }
  });
  paso.addEventListener('change', (e) => { const t = e.target; if (t.dataset.ph) { subirFotos(t.dataset.ph, [...t.files]); t.value = ''; } });

  async function subirFotos(code, files) {
    for (const file of files) {
      const v = f.nc[code]; if (!v || v.fotos.length >= 8) break;
      subiendo++;
      const cont = $(`[data-it="${code}"] .fotos`);
      const tmp = URL.createObjectURL(file);
      if (cont) cont.insertAdjacentHTML('afterbegin', `<span class="ph subiendo" data-tmp><img src="${tmp}" alt=""></span>`);
      try {
        const { blob, mime } = await comprimir(file);
        const b64 = await aBase64(blob);
        const r = await api('/api/fotos', { method: 'POST', body: { b64, mime, codigo: code, sector: sec.id } });
        fotoURL.set(r.id, Promise.resolve(URL.createObjectURL(blob)));
        const vv = f.nc[code]; if (vv) vv.fotos.push(r.id);
        guardarBorrador(f);
      } catch (err) { toast(err.message || 'No se pudo subir la foto', true); }
      subiendo--;
      URL.revokeObjectURL(tmp);
      if (location.hash === '#/nueva') pintarPaso();
    }
  }

  async function guardar(btn) {
    if (!f.fecha || !f.momento || !String(f.monitoreo || '').trim()) { toast('Completá la fecha, el momento y quién monitoreó', true); ir(0); return; }
    if (subiendo) { toast('Esperá a que terminen de subir las fotos', true); return; }
    await conBoton(btn, async () => {
      const nc = ORDEN.filter(k => f.nc[k]).map(k => ({ code: k, obs: f.nc[k].obs.trim(), acc: f.nc[k].acc.trim(), fotos: f.nc[k].fotos }));
      const r = await api('/api/inspecciones', { method: 'POST', body: { sector: sec.id, clave: f.clave, fecha: f.fecha, hora: f.hora, momento: f.momento, monitoreo: f.monitoreo.trim(), verifico: f.verifico.trim(), nc } });
      guardarBorrador(null); S.paso = 0;
      recordar([r.inspeccion]);
      toast('Inspección guardada' + (nc.length ? ` con ${nc.length} no conformidad${nc.length > 1 ? 'es' : ''}` : ''));
      location.hash = '#/inspeccion/' + r.inspeccion.id;
    });
  }
  pintarPaso();
}

// Foto: se achica a 1600 px (JPEG 82%) antes de subir, como en la app anterior
function comprimir(file) {
  return new Promise((res) => {
    const url = URL.createObjectURL(file); const img = new Image();
    img.onload = () => {
      const k = Math.min(1, 1600 / Math.max(img.naturalWidth, img.naturalHeight));
      const c = document.createElement('canvas'); c.width = Math.round(img.naturalWidth * k); c.height = Math.round(img.naturalHeight * k);
      c.getContext('2d').drawImage(img, 0, 0, c.width, c.height); URL.revokeObjectURL(url);
      c.toBlob(b => res(b ? { blob: b, mime: 'image/jpeg' } : { blob: file, mime: file.type || 'image/jpeg' }), 'image/jpeg', 0.82);
    };
    img.onerror = () => { URL.revokeObjectURL(url); res({ blob: file, mime: file.type || 'image/jpeg' }); };
    img.src = url;
  });
}
function aBase64(blob) { return new Promise((res, rej) => { const r = new FileReader(); r.onload = () => res(String(r.result).split(',')[1] || ''); r.onerror = () => rej(new Error('No se pudo leer la foto')); r.readAsDataURL(blob); }); }

// ---------------------------------------------------------------------------
//  ANÁLISIS (Pareto, por categoría y por semana)
// ---------------------------------------------------------------------------
function filtrosAnalisis() { return { desde: diaAR(-30), hasta: hoy(), momento: '', preset: '30' }; }
const urlLista = (F, extra = {}) => '/api/inspecciones?' + new URLSearchParams({ sector: S.sector, desde: F.desde || '', hasta: F.hasta || '', momento: F.momento || '', ...extra });
async function vistaAnalisis(el) {
  const F = S.fa || (S.fa = filtrosAnalisis());
  const sec = SEC(), CATS = sec.cats, ITEM = sec.item, ORDEN = sec.orden;
  el.innerHTML = `<div class="encabezado"><div><h1>Análisis</h1><p>Qué ítems se marcan con X más seguido. Atacando los primeros del ranking se resuelve la mayor parte.</p></div>
      <div class="acciones"><button class="btn" id="b-csv">${ICO.download}Bajar a Excel</button></div></div>
    <div class="panel" style="margin-bottom:16px"><div class="filtros">
      <div class="seg seg-f" id="presets" style="margin:0">${[['30', '30 días'], ['90', '90 días'], ['365', '12 meses'], ['0', 'Todo']].map(([v, t]) => `<button type="button" data-p="${v}" class="${F.preset === v ? 'on' : ''}">${t}</button>`).join('')}</div>
      <div class="campo"><label for="a-d">Desde</label><input type="date" id="a-d" value="${esc(F.desde)}"></div>
      <div class="campo"><label for="a-h">Hasta</label><input type="date" id="a-h" value="${esc(F.hasta)}"></div>
      <div class="campo"><label for="a-m">Momento</label><select id="a-m"><option value="">Todos</option><option value="Pre-O" ${F.momento === 'Pre-O' ? 'selected' : ''}>Pre-operacional</option><option value="Op" ${F.momento === 'Op' ? 'selected' : ''}>Operacional</option></select></div>
    </div></div>
    <div id="ana"><div class="vacio"><span class="cargando"></span></div></div>`;
  let filas = [];
  const cargar = async () => {
    const r = await api(urlLista(F));
    filas = r.inspecciones; recordar(filas);
    pintar(r.hay_mas);
  };
  const pintar = (hayMas) => {
    const n = filas.length, a = $('#ana');
    if (!n) { a.innerHTML = '<div class="panel"><div class="vacio"><span class="grande">No hay inspecciones en este período</span>Cuando se carguen, acá vas a ver qué ítems se marcan con X más seguido.</div></div>'; return; }
    const cnt = {}; let total = 0;
    filas.forEach(r => (r.codes || []).forEach(c => { if (ITEM[c]) { cnt[c] = (cnt[c] || 0) + 1; total++; } }));
    const conX = filas.filter(r => r.n_nc).length;
    const ord = Object.entries(cnt).sort((x, y) => y[1] - x[1] || ORDEN.indexOf(x[0]) - ORDEN.indexOf(y[0]));
    let acc = 0, vital = 0;
    const pr = ord.map(([c, v]) => { const antes = acc; acc += v; const esV = antes / total < 0.8; if (esV) vital++; return { c, v, cum: acc / total, esV }; });
    const max = ord.length ? ord[0][1] : 1;
    const titular = total ? `${vital} de ${ord.length} ítem${ord.length > 1 ? 's' : ''} concentra${vital > 1 ? 'n' : ''} el ${pct(pr[vital - 1].cum)} de las no conformidades` : 'Sin no conformidades en el período';
    const porCat = CATS.map(c => ({ n: c.n, v: c.items.reduce((s, [k]) => s + (cnt[k] || 0), 0) }));
    const cmax = Math.max(1, ...porCat.map(c => c.v));
    const sem = {};
    filas.forEach(r => { const w = inicioSemana(r.fecha); (sem[w] = sem[w] || { i: 0, x: 0 }).i++; sem[w].x += r.n_nc; });
    const ws = Object.keys(sem).sort().slice(-12).map(w => ({ w, r: sem[w].x / sem[w].i, i: sem[w].i }));
    const wmax = Math.max(0.01, ...ws.map(x => x.r));
    a.innerHTML = `<h2 class="titular">${esc(titular)}</h2>
      ${hayMas ? '<p class="txt-warn small">Hay más de 2.000 inspecciones en el período: se analizan las 2.000 más recientes.</p>' : ''}
      <div class="kpis">
        ${kpi('Inspecciones', n, F.momento ? MOM[F.momento] : 'Pre-operacionales y operacionales', { clase: 'pista' })}
        ${kpi('No conformidades', total, `${ord.length} ítems distintos`, { clase: total ? 'alerta' : 'ok' })}
        ${kpi('Con al menos una X', pct(conX / n), `${conX} de ${n}`)}
        ${kpi('X por inspección', dec1(total / n), 'Promedio del período')}
      </div>
      <div class="dos">
        <div class="panel"><div class="panel-titulo"><h2>Ranking de no conformidades (Pareto)</h2></div>
          ${pr.length ? `<div class="panel-pad"><div class="pr prh"><span>#</span><span>Ítem</span><span>Veces</span><span class="num">Acum.</span></div>
          ${pr.map((p, i) => `<div class="pr ${p.esV ? 'vital' : ''}"><span class="rk">${i + 1}</span><span class="it-p"><b>${p.c}</b> ${esc(ITEM[p.c].name)} <small>· ${esc(ITEM[p.c].cat)}</small></span><span class="n">${p.v}</span><span class="ac">${pct(p.cum)}</span><span class="track"><i style="width:${p.v / max * 100}%"></i></span></div>`).join('')}
          <p class="leyenda"><i></i>Los ítems en rojo suman el 80% de las X: atacando esos se resuelve la mayor parte.</p></div>` : '<div class="vacio">Ninguna X en el período.</div>'}
        </div>
        <div style="display:grid;gap:16px;align-content:start">
          <div class="panel"><div class="panel-titulo"><h2>Por categoría</h2></div><div class="panel-pad">
            ${porCat.map(c => `<div class="cat-b"><div class="tx-t"><span>${esc(c.n)}</span><b>${c.v}</b></div><div class="track"><i style="width:${c.v / cmax * 100}%"></i></div></div>`).join('')}
          </div></div>
          <div class="panel"><div class="panel-titulo"><h2>X por inspección, por semana</h2></div><div class="panel-pad">
            <div class="tend">${ws.map(x => `<div title="Semana del ${fmtFC(x.w)}: ${x.i} inspecciones"><span>${dec1(x.r)}</span><i style="height:${Math.max(2, x.r / wmax * 100)}%"></i></div>`).join('')}</div>
            <div class="tend-l">${ws.map(x => `<span>${fmtFC(x.w)}</span>`).join('')}</div>
            <p class="leyenda">Si las acciones funcionan, las barras bajan.</p>
          </div></div>
        </div>
      </div>`;
  };
  $('#presets').onclick = (e) => {
    const b = e.target.closest('[data-p]'); if (!b) return;
    F.preset = b.dataset.p;
    if (F.preset === '0') { F.desde = ''; F.hasta = ''; } else { F.desde = diaAR(-Number(F.preset)); F.hasta = hoy(); }
    $('#a-d').value = F.desde; $('#a-h').value = F.hasta;
    $$('#presets button').forEach(x => x.classList.toggle('on', x === b));
    cargar().catch(err => toast(err.message, true));
  };
  ['#a-d', '#a-h', '#a-m'].forEach(s => $(s).onchange = () => {
    F.desde = $('#a-d').value; F.hasta = $('#a-h').value; F.momento = $('#a-m').value; F.preset = '';
    $$('#presets button').forEach(x => x.classList.remove('on'));
    cargar().catch(err => toast(err.message, true));
  });
  $('#b-csv').onclick = () => exportarCSV(filas);
  await cargar();
}

// ---------------------------------------------------------------------------
//  HISTORIAL
// ---------------------------------------------------------------------------
function filtrosHistorial() { return { desde: diaAR(-90), hasta: '', momento: '', q: '', soloSinVerif: false }; }
async function vistaHistorial(el) {
  const F = S.fh || (S.fh = filtrosHistorial());
  el.innerHTML = `<div class="encabezado"><div><h1>Historial</h1><p>Todas las inspecciones, con sus no conformidades, acciones y fotos. Tocá una para ver el detalle.</p></div>
      <div class="acciones"><button class="btn" id="b-csv">${ICO.download}Bajar a Excel</button></div></div>
    <div class="panel"><div class="filtros">
      <div class="campo ancho"><label for="h-q">Buscar</label><div class="campo-buscar">${ICO.search}<input id="h-q" value="${esc(F.q)}" placeholder="Defecto, acción o persona"></div></div>
      <div class="campo"><label for="h-d">Desde</label><input type="date" id="h-d" value="${esc(F.desde)}"></div>
      <div class="campo"><label for="h-h">Hasta</label><input type="date" id="h-h" value="${esc(F.hasta)}"></div>
      <div class="campo"><label for="h-m">Momento</label><select id="h-m"><option value="">Todos</option><option value="Pre-O" ${F.momento === 'Pre-O' ? 'selected' : ''}>Pre-operacional</option><option value="Op" ${F.momento === 'Op' ? 'selected' : ''}>Operacional</option></select></div>
      ${esAdmin() ? `<label class="check" style="align-self:center;margin:18px 0 0"><input type="checkbox" id="h-sv" ${F.soloSinVerif ? 'checked' : ''}>Solo sin verificar</label>` : ''}
    </div><div id="h-res"><div class="vacio"><span class="cargando"></span></div></div></div>`;
  let filas = [], t = null;
  const pintar = (hayMas) => {
    const lista = F.soloSinVerif ? filas.filter(i => !i.verificado_por) : filas;
    const x = lista.reduce((s, i) => s + i.n_nc, 0);
    $('#h-res').innerHTML = lista.length ? `<div class="h-res-cab muted small">${lista.length}${hayMas ? '+' : ''} inspecciones · ${x} no conformidades</div>
      <div class="tabla-wrap"><table><thead><tr><th>Fecha</th><th>Momento</th><th>Monitoreó</th><th>No conformidades</th><th>Verificación</th></tr></thead><tbody>
        ${lista.map(i => `<tr class="click" data-ir="${i.id}"><td class="mono-f"><b>${esc(fmtF(i.fecha))}</b> <span class="muted">${esc(i.hora || '')}</span></td><td>${esc(MOM[i.momento] || i.momento)}</td><td>${esc(i.monitoreo)}</td>
          <td>${badgeX(i.n_nc)}${i.n_nc ? ` <span class="muted small">${esc(i.codes.join(', '))}</span>` : ''}</td><td class="small">${verificadoTxt(i) || '<span class="muted">—</span>'}</td></tr>`).join('')}
      </tbody></table></div>` : '<div class="vacio"><span class="grande">No hay inspecciones con esos filtros</span>Probá con otras fechas o borrá la búsqueda.</div>';
    $$('[data-ir]', $('#h-res')).forEach(tr => tr.onclick = () => { location.hash = '#/inspeccion/' + tr.dataset.ir; });
  };
  const cargar = async () => {
    const r = await api(urlLista(F, { q: F.q || '', limite: 500 }));
    filas = r.inspecciones; recordar(filas); pintar(r.hay_mas);
  };
  const cambio = () => {
    F.q = $('#h-q').value.trim(); F.desde = $('#h-d').value; F.hasta = $('#h-h').value; F.momento = $('#h-m').value;
    if ($('#h-sv')) F.soloSinVerif = $('#h-sv').checked;
    const g = $('#buscar-global'); if (g) g.value = F.q;
    cargar().catch(err => toast(err.message, true));
  };
  $('#h-q').oninput = () => { clearTimeout(t); t = setTimeout(cambio, 350); };
  $('#h-q').onkeydown = (e) => { if (e.key === 'Escape' && e.target.value) { e.preventDefault(); e.target.value = ''; cambio(); } };
  ['#h-d', '#h-h', '#h-m', '#h-sv'].forEach(s => { const x = $(s); if (x) x.onchange = cambio; });
  $('#b-csv').onclick = () => exportarCSV(F.soloSinVerif ? filas.filter(i => !i.verificado_por) : filas);
  await cargar();
}

// ---------------------------------------------------------------------------
//  DETALLE de una inspección
// ---------------------------------------------------------------------------
async function vistaDetalle(el, id) {
  const pintar = (i) => {
    const sec = secDe(i.sector), ITEM = sec.item, ORDEN = sec.orden;
    el.innerHTML = `<div class="encabezado"><div><a class="btn-link small volver" href="#/historial">${ICO.back}Historial</a>
        <h1>Inspección del ${esc(fmtF(i.fecha))}</h1><p>${SECTORES.length > 1 ? esc(sec.nombre) + ' · ' : ''}${esc(diaSemana(i.fecha))}${i.hora ? ' · ' + esc(i.hora) : ''} · ${esc(MOM[i.momento] || i.momento)} · monitoreó ${esc(i.monitoreo)}</p></div>
        <div class="acciones">
          <button class="btn" id="b-wpp">${ICO.copy}Copiar para WhatsApp</button>
          ${esAdmin() && !S.ro ? `<button class="btn ${i.verificado_por ? '' : 'btn-negro'}" id="b-verif">${ICO.shield}${i.verificado_por ? 'Quitar verificación' : 'Marcar verificada'}</button>
          <button class="btn btn-rojo" id="b-borrar">${ICO.trash}Borrar</button>` : ''}
        </div></div>
      <div class="kpis">
        ${kpi('Resultado', i.n_nc ? `${i.n_nc} X` : 'Todo OK', i.n_nc ? `de ${ORDEN.length} ítems` : `Los ${ORDEN.length} ítems aceptables`, { clase: i.n_nc ? 'alerta' : 'ok' })}
        ${kpi('Verificación', i.verificado_por || i.verifico ? 'Verificada' : 'Pendiente', i.verificado_por ? `${esc(i.verificado_por)} · ${fmtFH(i.verificado_at)}` : i.verifico ? esc(i.verifico) : 'La marca la Líder de Calidad')}
        ${kpi('Cargada', fmtFC(i.creado_at), i.creado_por_nombre ? 'por ' + esc(i.creado_por_nombre) + (i.origen !== 'app' ? ' (app anterior)' : '') : '')}
      </div>
      ${i.n_nc ? `<div class="panel"><div class="panel-titulo"><h2>No conformidades</h2></div>
        ${i.nc.map(x => `<div class="nc-d"><div class="nc-t"><span class="it-c">${esc(x.code)}</span><div><b>${esc(ITEM[x.code]?.name || x.code)}</b><small>${esc(ITEM[x.code]?.cat || '')}</small></div></div>
          <div class="nc-c"><div><span class="lab">Defecto</span>${x.obs ? esc(x.obs) : '<span class="muted">Sin observación</span>'}</div><div><span class="lab">Acción correctiva</span>${x.acc ? esc(x.acc) : '<span class="muted">Sin acción cargada</span>'}</div></div>
          ${x.fotos.length ? `<div class="fotos">${miniFotos(x.fotos)}</div>` : ''}</div>`).join('')}
      </div>` : `<div class="panel panel-pad ok-caja">${ICO.check}<div><b>Todos los ítems aceptables (√).</b><br><span class="muted">No se marcó ninguna no conformidad en esta inspección.</span></div></div>`}
      <p class="ayuda" style="margin:14px 4px"><button class="btn-link" id="b-movs">Ver movimientos</button></p><div id="movs"></div>`;
    cargarFotos(el);
    $('#b-wpp').onclick = () => copiarWhatsApp(i);
    $('#b-movs').onclick = async (e) => {
      e.currentTarget.remove();
      try {
        const m = (await api(`/api/inspecciones/${i.id}/movimientos`)).movimientos || [];
        $('#movs').innerHTML = m.length ? `<ul class="movs">${m.map(x => `<li><span class="mono-f">${fmtFH(x.ts)}</span> <b>${esc(x.usuario || '')}</b> ${esc(x.accion)}${x.detalle ? ': ' + esc(x.detalle) : ''}</li>`).join('')}</ul>` : '<p class="muted small">Sin movimientos registrados.</p>';
      } catch (err) { toast(err.message, true); }
    };
    const bv = $('#b-verif');
    // 2026-12-16: se ve verificada al instante; se guarda por detrás y vuelve atrás si falla
    if (bv) bv.onclick = () => {
      const quitar = !!i.verificado_por, antes = { ...i };
      const opt = { ...i, verificado_por: quitar ? null : (S.user?.email || 'vos'), verificado_at: quitar ? null : new Date().toISOString() };
      const delta = (v) => { if (ultimoTablero) { ultimoTablero.sin_verificar = Math.max(0, (ultimoTablero.sin_verificar || 0) + v); pintarContadores(); } };
      pintar(opt); delta(quitar ? 1 : -1); toast(quitar ? 'Verificación quitada' : 'Inspección verificada');
      api(`/api/inspecciones/${i.id}/verificar`, { method: 'POST', body: { quitar } })
        .then(r => { recordar([r.inspeccion]); if ($('#b-verif')) pintar(r.inspeccion); })
        .catch(e => { delta(quitar ? -1 : 1); if ($('#b-verif')) pintar(antes); toast('No se guardó: ' + e.message, true); });
    };
    const bb = $('#b-borrar');
    if (bb) bb.onclick = async () => {
      if (!(await confirmar(`Se borra la inspección del ${fmtF(i.fecha)} de ${i.monitoreo}${i.n_nc ? ` con sus ${i.n_nc} no conformidades` : ''}. Las fotos van a la papelera de Drive. No se puede deshacer.`, { boton: 'Borrar', peligro: true }))) return;
      S.vistos.delete(Number(i.id)); toast('Inspección borrada'); location.hash = '#/historial';
      api('/api/inspecciones/' + i.id, { method: 'DELETE' }).catch(err => toast('No se borró la inspección: ' + err.message, true));
    };
  };
  const visto = S.vistos.get(Number(id));
  if (visto) {
    pintar(visto);
    api('/api/inspecciones/' + id, { raw: true }).then(r => {
      if (location.hash !== '#/inspeccion/' + id) return;
      if (JSON.stringify(r.inspeccion) !== JSON.stringify(visto)) { recordar([r.inspeccion]); redibujoSuave(() => pintar(r.inspeccion)); }
    }).catch(() => null);
    return;
  }
  const { inspeccion } = await api('/api/inspecciones/' + id);
  recordar([inspeccion]);
  pintar(inspeccion);
}

async function copiarWhatsApp(i) {
  const ITEM = secDe(i.sector).item;
  const l = [`*MONITOREO BPM / POES · ${secDe(i.sector).nombre.toUpperCase()}*`, `${fmtF(i.fecha)} ${i.hora || ''} · ${MOM[i.momento] || i.momento} · ${i.monitoreo}`, ''];
  if (!i.n_nc) l.push('✅ Todos los ítems aceptables');
  i.nc.forEach(x => {
    l.push(`❌ *${x.code} ${ITEM[x.code]?.name || ''}* (${ITEM[x.code]?.cat || ''})`);
    if (x.obs) l.push(`   Defecto: ${x.obs}`);
    if (x.acc) l.push(`   Acción: ${x.acc}`);
  });
  const texto = l.join('\n');
  try { await navigator.clipboard.writeText(texto); }
  catch { const ta = document.createElement('textarea'); ta.value = texto; document.body.appendChild(ta); ta.select(); document.execCommand('copy'); ta.remove(); }
  toast('Copiado: pegalo en WhatsApp');
}

// ---------------------------------------------------------------------------
//  Exportar (CSV que abre directo en Excel)
// ---------------------------------------------------------------------------
function exportarCSV(lista) {
  if (!lista.length) return toast('No hay inspecciones para bajar', true);
  const q = (v) => '"' + String(v ?? '').replace(/"/g, '""') + '"';
  const filas = [['Sector', 'Fecha', 'Hora', 'Momento', 'Monitoreó', 'Verificó', 'Categoría', 'Código', 'Ítem', 'Observación', 'Acción correctiva', 'Fotos'].map(q).join(';')];
  lista.forEach(r => {
    const ITEM = secDe(r.sector).item;
    const base = [secDe(r.sector).nombre, fmtF(r.fecha), r.hora, MOM[r.momento] || r.momento, r.monitoreo, r.verificado_por || r.verifico];
    if (!r.nc.length) filas.push([...base, '', '', 'Sin no conformidades', '', '', 0].map(q).join(';'));
    r.nc.forEach(x => { const it = ITEM[x.code] || { cat: '', name: x.code }; filas.push([...base, it.cat, x.code, it.name, x.obs, x.acc, x.fotos.length].map(q).join(';')); });
  });
  const blob = new Blob(['﻿' + filas.join('\r\n')], { type: 'text/csv;charset=utf-8' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob); a.download = `monitoreo-bpm-${hoy()}.csv`; a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 2000);
  toast('Archivo descargado');
}

// ---------------------------------------------------------------------------
//  CONFIGURACIÓN → Salud (solo admin)
// ---------------------------------------------------------------------------
async function vistaConfig(el) {
  el.innerHTML = `<div class="encabezado"><div><h1>Configuración</h1><p>Que todo esté conectado: la base de las inspecciones y la carpeta de Google Drive donde se guardan las fotos.</p></div></div>
    <div class="panel"><div class="tabs"><button class="activo">Salud</button></div><div class="panel-pad" id="salud"><div class="vacio"><span class="cargando"></span></div></div></div>`;
  const pintar = (s) => {
    $('#salud').innerHTML = saludHtml([
      { titulo: 'Conexiones', filas: [
        { ok: true, t: 'Base de datos', det: `Inspecciones y fotos de la app (versión ${cfgEsc(s.version)}).` },
        { ok: s.drive.ok, t: 'Google Drive (fotos)', det: s.drive.ok ? `Las fotos se guardan en la carpeta “Monitoreo BPM - Fotos”${s.drive.carpeta ? ` · <a href="${cfgEsc(s.drive.carpeta)}" target="_blank" rel="noopener">abrir</a>` : ''}.` : 'Sin esto se pueden cargar inspecciones, pero no fotos.', err: s.drive.ok ? '' : cfgEsc(s.drive.error), accion: `<button class="btn btn-chico" data-probar>Probar</button>` },
      ] },
      { titulo: 'Datos', filas: [
        { ok: s.inspecciones > 0, txtNo: 'Vacía', t: `${s.inspecciones} inspecci${s.inspecciones === 1 ? 'ón' : 'ones'}`, det: s.ultima ? `La última es del ${fmtF(s.ultima)}.` : 'Todavía no se cargó ninguna.' },
        { ok: true, t: `${s.fotos} foto${s.fotos === 1 ? '' : 's'}`, det: 'Guardadas en Google Drive.' },
      ] },
    ]);
    $('[data-probar]', el).onclick = (e) => conBoton(e.currentTarget, async () => { const r = await api('/api/salud', { raw: true }); pintar(r); toast(r.drive.ok ? 'Google Drive responde bien' : 'Google Drive no responde', !r.drive.ok); });
  };
  pintar(await api('/api/salud'));
}

// ---------------------------------------------------------------------------
//  Guía de uso y Mi cuenta (igual que en el resto de las Herramientas)
// ---------------------------------------------------------------------------
async function vistaGuia(el) {
  el.innerHTML = `<div class="encabezado"><div><h1>Guía de uso</h1><p>Cómo se carga el registro ${esc(SEC().registro)} y cómo se lee el análisis.</p></div></div>
    <div class="dos"><div class="panel panel-pad guia-txt">
      <h2 style="margin-bottom:10px">Cargar una inspección</h2>
      <p><b>1. Datos.</b> Fecha, hora, quién monitoreó y el momento: <b>pre-operacional</b> (antes de comenzar) u <b>operacional</b> (durante la jornada).</p>
      <p><b>Sector.</b> Arriba a la derecha elegís el sector (hoy, Planta Helados). Cada sector tiene su checklist, su análisis y su historial.</p>
      <p><b>2. Recorrida.</b> Pasás por las categorías del registro (en la planta de helados: Personal, Equipos, Elementos laborales, Instalaciones y Orden general). Todo arranca en √; tocás el botón de lo que no cumple y pasa a <b>X</b>.</p>
      <p><b>3. Cada X</b> lleva el defecto, la acción correctiva y, si querés, fotos (se sacan con la cámara del celular y se guardan en Google Drive).</p>
      <p><b>4. Cierre.</b> Revisás el resumen y tocás “Guardar inspección”. Mientras no la guardes, queda en el celular: podés cerrar la app y seguir después.</p>
    </div><div class="panel panel-pad guia-txt">
      <h2 style="margin-bottom:10px">Análisis e historial</h2>
      <p><b>Análisis:</b> el ranking (Pareto) muestra qué ítems se marcan con X más seguido. Los que están en rojo suman el 80% de las X: atacando esos se resuelve la mayor parte. También se ve por categoría y la evolución semana a semana (si las acciones funcionan, las barras bajan).</p>
      <p><b>Historial:</b> todas las inspecciones con sus defectos, acciones y fotos. Se puede buscar, bajar a Excel y copiar una inspección para WhatsApp.</p>
      <p><b>Verificación (Líder de Calidad):</b> desde el detalle de cada inspección se marca como verificada. Borrar, también lo hace solo la Líder.</p>
    </div></div>
    <div class="panel panel-pad guia-txt" style="margin-top:16px"><p><b>Buscar:</b> <kbd>Ctrl</kbd> <kbd>K</kbd> desde cualquier pantalla (defecto, acción o persona). <b>¿Dudas?</b> Escribile a la Líder de Calidad.</p></div>`;
}

// ---------------------------------------------------------------------------
//  Calendario propio para los campos de fecha (el del navegador no respeta la letra ni los colores del sistema).
//  En la compu reemplaza al nativo; en el celular se deja el del teléfono, que es más cómodo.
// ---------------------------------------------------------------------------
const CAL_MESES = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];
function cerrarCalendario() { $('#cal-pop')?.remove(); document.removeEventListener('mousedown', calFuera, true); window.removeEventListener('scroll', cerrarCalendario, true); window.removeEventListener('resize', cerrarCalendario); }
function calFuera(e) { if (!e.target.closest('#cal-pop') && !e.target.closest('input[type="date"]')) cerrarCalendario(); }
function abrirCalendario(inp) {
  cerrarCalendario();
  const hoy = new Date().toLocaleDateString('sv-SE');
  const sel = /^\d{4}-\d{2}-\d{2}$/.test(inp.value) ? inp.value : '';
  let ver = new Date((sel || hoy).slice(0, 7) + '-01T12:00:00');
  const pop = document.createElement('div');
  pop.id = 'cal-pop'; pop.className = 'cal-pop'; pop.setAttribute('role', 'dialog'); pop.setAttribute('aria-label', 'Elegir fecha');
  document.body.appendChild(pop);
  const fuera = (iso) => (inp.min && iso < inp.min) || (inp.max && iso > inp.max);
  const elegir = (iso) => { inp.value = iso; inp.dispatchEvent(new Event('input', { bubbles: true })); inp.dispatchEvent(new Event('change', { bubbles: true })); cerrarCalendario(); inp.focus(); };
  const pintar = () => {
    const y = ver.getFullYear(), m = ver.getMonth();
    const ini = new Date(y, m, 1, 12), corr = (ini.getDay() + 6) % 7;   // la semana empieza el lunes
    const dias = [];
    for (let i = 0; i < 42; i++) { const d = new Date(y, m, 1 - corr + i, 12); dias.push(d); }
    pop.innerHTML = `<div class="cal-cab"><button type="button" class="cal-nav" data-n="-1" aria-label="Mes anterior">‹</button><b>${CAL_MESES[m]} ${y}</b><button type="button" class="cal-nav" data-n="1" aria-label="Mes siguiente">›</button></div>
      <div class="cal-sem">${['lu', 'ma', 'mi', 'ju', 'vi', 'sá', 'do'].map(d => `<span>${d}</span>`).join('')}</div>
      <div class="cal-dias">${dias.map(d => { const iso = d.toLocaleDateString('sv-SE'); return `<button type="button" data-d="${iso}" class="${d.getMonth() !== m ? 'otro' : ''} ${iso === hoy ? 'hoy' : ''} ${iso === sel ? 'sel' : ''}" ${fuera(iso) ? 'disabled' : ''}>${d.getDate()}</button>`; }).join('')}</div>
      <div class="cal-pie"><button type="button" class="btn-link" data-hoy ${fuera(hoy) ? 'disabled' : ''}>Hoy</button>${inp.required ? '' : '<button type="button" class="btn-link muted" data-borrar>Borrar</button>'}</div>`;
    $$('.cal-nav', pop).forEach(b => b.onclick = () => { ver = new Date(ver.getFullYear(), ver.getMonth() + Number(b.dataset.n), 1, 12); pintar(); });
    $$('[data-d]', pop).forEach(b => b.onclick = () => elegir(b.dataset.d));
    const bh = $('[data-hoy]', pop); if (bh) bh.onclick = () => elegir(hoy);
    const bb = $('[data-borrar]', pop); if (bb) bb.onclick = () => elegir('');
  };
  pintar();
  const r = inp.getBoundingClientRect(), alto = pop.offsetHeight, ancho = pop.offsetWidth;
  const arriba = r.bottom + alto + 8 > window.innerHeight && r.top - alto - 8 > 0;
  pop.style.top = `${arriba ? r.top - alto - 6 : r.bottom + 6}px`;
  pop.style.left = `${Math.max(8, Math.min(r.left, window.innerWidth - ancho - 8))}px`;
  setTimeout(() => { document.addEventListener('mousedown', calFuera, true); window.addEventListener('scroll', cerrarCalendario, true); window.addEventListener('resize', cerrarCalendario); }, 0);
}
const CAL_PROPIO = window.matchMedia?.('(pointer: fine)').matches;
document.addEventListener('click', (e) => {
  if (!CAL_PROPIO) return;
  const inp = e.target.closest?.('input[type="date"]');
  if (!inp || inp.disabled || inp.readOnly) return;
  e.preventDefault();
  if ($('#cal-pop')) cerrarCalendario(); else abrirCalendario(inp);
});
document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape' && $('#cal-pop')) { cerrarCalendario(); return; }
  if (CAL_PROPIO && e.target.matches?.('input[type="date"]') && (e.key === 'F4' || (e.altKey && e.key === 'ArrowDown'))) { e.preventDefault(); abrirCalendario(e.target); }
}, true);

// ---- App instalable (celular) ----
const esStandalone = () => matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
const esIOS = () => /iphone|ipad|ipod/i.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
window.addEventListener('beforeinstallprompt', (e) => { e.preventDefault(); S.instalar = e; $$('[data-instalar]').forEach(x => pintarInstalar(x)); });
window.addEventListener('appinstalled', () => { S.instalar = null; toast('Listo: la app quedó en tu pantalla de inicio'); });
function pintarInstalar(el) {
  if (esStandalone()) { el.innerHTML = `<p class="muted">${ICO.check} Ya la estás usando como app instalada.</p>`; return; }
  if (S.instalar) {
    el.innerHTML = `<p class="muted">Queda con el logo de Lucciano's en tu pantalla de inicio y abre directo, sin el navegador.</p><button class="btn btn-acento" data-btn-instalar>${ICO.phone}Instalar la app</button>`;
    $('[data-btn-instalar]', el).onclick = async () => { const p = S.instalar; S.instalar = null; p.prompt(); await p.userChoice.catch(() => null); pintarInstalar(el); };
    return;
  }
  el.innerHTML = esIOS()
    ? `<p class="muted">En el iPhone, abrí la app en <b>Safari</b>, tocá el botón <b>Compartir</b> (el cuadrado con la flecha para arriba) y elegí <b>“Agregar a inicio”</b>.</p>`
    : `<p class="muted">Abrí la app en <b>Chrome</b> desde el celular, tocá el menú <b>⋮</b> y elegí <b>“Instalar app”</b> o <b>“Agregar a la pantalla principal”</b>.</p>`;
}
async function vistaMiCuenta(el) {
  const u = S.user || {};
  el.innerHTML = `<div class="encabezado"><div><h1>Mi cuenta</h1><p>${u.nombre && !String(u.nombre).includes('@') ? esc(u.nombre) + ' · ' : ''}${esc(u.email || '')} · ${esc(nombreRol())}</p></div></div>
    <div class="panel panel-pad" style="max-width:560px;margin-bottom:16px"><h2 style="margin-bottom:8px">Instalar en el celular</h2><div data-instalar></div></div>
    <div class="panel panel-pad" style="max-width:560px"><h2 style="margin-bottom:12px">Usuario y contraseña</h2>
      <p class="muted">Usás el mismo usuario en todas las herramientas de Lucciano's. La contraseña y los permisos se manejan desde el portal.</p>
      <a class="btn btn-negro" href="${PORTAL}" style="text-decoration:none">Ir al portal</a></div>`;
  $$('[data-instalar]', el).forEach(x => pintarInstalar(x));
}

// ===========================================================================
//  Configuración → Salud — BLOQUE COMÚN (igual en todas las apps; copiado de Asientos)
// ===========================================================================
function cfgEstilos() {
  if (document.getElementById('cfg-comun')) return;
  document.head.insertAdjacentHTML('beforeend', `<style id="cfg-comun">
  .cfg { --c-line: var(--line, #e5e3de); --c-mut: var(--muted, var(--mute, var(--ink-soft, #6c6a62))); --c-txt: var(--text, var(--ink, #1c1b16));
    --c-ok: var(--pos, #1f7a45); --c-okbg: var(--pos-bg, #e6f2ea); --c-neg: var(--neg, #b42318);
    --c-warn: var(--warn, #a15c07); --c-warnbg: var(--warn-bg, #fdf1dc); --c-s2: var(--surface-2, var(--paper-2, #f0efeb)); --c-s: var(--surface, var(--white, #fff));
    color: var(--c-txt); }
  .cfg-t { font-size: 11.5px; font-weight: 700; letter-spacing: .6px; text-transform: uppercase; color: var(--c-mut); margin: 22px 0 6px; }
  .cfg-t:first-child { margin-top: 2px; }
  .cfg-f { display: grid; grid-template-columns: 88px minmax(0, 1fr) auto; gap: 14px; align-items: center; padding: 11px 4px; border-top: 1px solid var(--c-line); }
  .cfg-f:first-of-type { border-top: 0; }
  .cfg-f b { font-weight: 600; }
  .cfg-d { font-size: 12.5px; color: var(--c-mut); margin-top: 1px; }
  .cfg-e { font-size: 12.5px; color: var(--c-neg); margin-top: 3px; }
  .cfg-a { display: flex; gap: 6px; justify-content: flex-end; flex-wrap: wrap; }
  .cfg-b { display: inline-flex; align-items: center; gap: 5px; padding: 2px 9px; border-radius: 999px; font-size: 12px; font-weight: 600; justify-self: start; white-space: nowrap; }
  .cfg-b::before { content: ''; width: 6px; height: 6px; border-radius: 50%; background: currentColor; }
  .cfg-b.ok { color: var(--c-ok); background: var(--c-okbg); }
  .cfg-b.no { color: var(--c-warn); background: var(--c-warnbg); }
  .cfg-pie { font-size: 12px; color: var(--c-mut); margin-top: 14px; }
  .cfg-k { display: grid; grid-template-columns: repeat(auto-fit, minmax(170px, 1fr)); gap: 10px; }
  .cfg-k > div { border: 1px solid var(--c-line); border-radius: 12px; padding: 12px 14px; background: var(--c-s); }
  .cfg-k small { display: block; font-size: 11px; font-weight: 700; letter-spacing: .5px; text-transform: uppercase; color: var(--c-mut); }
  .cfg-k strong { display: block; font-size: 22px; font-weight: 700; margin: 4px 0 2px; font-variant-numeric: tabular-nums; }
  .cfg-k span { font-size: 12px; color: var(--c-mut); }
  .cfg-tw { overflow-x: auto; border: 1px solid var(--c-line); border-radius: 12px; }
  .cfg-tb { width: 100%; border-collapse: collapse; font-size: 13px; }
  .cfg-tb th { text-align: left; font-size: 11px; font-weight: 700; letter-spacing: .4px; text-transform: uppercase; color: var(--c-mut); background: var(--c-s2); padding: 8px 10px; white-space: nowrap; }
  .cfg-tb td { padding: 9px 10px; border-top: 1px solid var(--c-line); vertical-align: top; }
  .cfg-tb .n { text-align: right; font-variant-numeric: tabular-nums; white-space: nowrap; }
  .cfg-tb tr.esta td { background: color-mix(in srgb, var(--c-okbg) 55%, transparent); }
  .cfg-tb tr.tot td { font-weight: 700; }
  .cfg-tb small { display: block; color: var(--c-mut); font-size: 11.5px; }
  .cfg-mono { font-family: ui-monospace, SFMono-Regular, Menlo, monospace; font-size: 12.5px; }
  .cfg-tabs { display: flex; gap: 4px; border-bottom: 1px solid var(--line, #e5e3de); margin: 0 0 16px; }
  .cfg-tabs button { border: 0; background: none; padding: 9px 12px; font: inherit; font-weight: 600; font-size: 14px; color: var(--muted, var(--ink-soft, #6c6a62)); cursor: pointer; border-bottom: 2px solid transparent; margin-bottom: -1px; }
  .cfg-tabs button.on { color: var(--text, var(--ink, #1c1b16)); border-bottom-color: var(--accent, #4f7a28); }
  @media (max-width: 640px) { .cfg-f { grid-template-columns: 80px minmax(0, 1fr); } .cfg-a { grid-column: 2; justify-content: flex-start; } }
  </style>`);
}
const cfgEsc = (v) => String(v ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
// Salud: bloques cortos, una línea por conexión o dato. det/err pueden traer HTML armado por la app (ya escapado).
function saludHtml(bloques, pie = '') {
  cfgEstilos();
  return `<div class="cfg">${bloques.filter(b => b && b.filas.some(Boolean)).map(b => `<div class="cfg-t">${cfgEsc(b.titulo)}</div>
    ${b.filas.filter(Boolean).map(f => `<div class="cfg-f"><span class="cfg-b ${f.ok ? 'ok' : 'no'}">${f.ok ? 'OK' : (f.txtNo || 'Falta')}</span>
      <div><b>${cfgEsc(f.t)}</b>${f.det ? `<div class="cfg-d">${f.det}</div>` : ''}${f.err ? `<div class="cfg-e">${f.err}</div>` : ''}</div><div class="cfg-a">${f.accion || ''}</div></div>`).join('')}`).join('')}
    ${pie ? `<div class="cfg-pie">${pie}</div>` : ''}</div>`;
}

if ('serviceWorker' in navigator) window.addEventListener('load', () => navigator.serviceWorker.register('sw.js').catch(() => null));

/* Marco común de Herramientas: botón negro "‹ Herramientas" arriba de la barra lateral y la ruta
   "Herramientas / Monitoreo BPM / POES / …" en la barra de arriba. No aparece para quien usa una sola app (operativos). */
(function marcoHerramientas() {
  try { if (localStorage.getItem('herr_portal') === '0') return; } catch (e) { /* sin storage */ }
  document.head.insertAdjacentHTML('beforeend', `<style id="herr-marco">
    .herr-volver { display: flex !important; align-items: center; gap: 9px; margin: 0 0 14px; padding: 10px 12px !important; border-radius: 12px !important; background: #15140f !important; color: #fff !important; text-decoration: none !important; font: 600 14px/1.1 'Instrument Sans', system-ui, sans-serif !important; box-shadow: none !important; }
    .herr-volver:hover { background: #2c2a22 !important; }
    .herr-volver svg { width: 16px !important; height: 16px !important; flex: none; color: #fff !important; }
    .herr-volver b { flex: 1; font-weight: 600; }
    .herr-ruta { display: inline-flex; align-items: center; gap: 8px; font-weight: 500; }
    .herr-ruta a { color: inherit; opacity: .6; text-decoration: none; }
    .herr-ruta a:hover { opacity: 1; text-decoration: underline; }
    .herr-ruta i { font-style: normal; opacity: .45; }
  </style>`);
  const FLECHA = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M15 18l-6-6 6-6"/></svg>';
  const GRILLA = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="3" width="7" height="7" rx="1.5"/><rect x="14" y="3" width="7" height="7" rx="1.5"/><rect x="3" y="14" width="7" height="7" rx="1.5"/><rect x="14" y="14" width="7" height="7" rx="1.5"/></svg>';
  const poner = () => {
    document.querySelectorAll('aside.side').forEach(s => {
      if (s.querySelector('.herr-volver')) return;
      const br = s.querySelector(':scope > .brand');
      (br || s).insertAdjacentHTML(br ? 'afterend' : 'afterbegin', `<a class="herr-volver" href="https://herramientas.luccianos.com.ar" title="Volver a Herramientas">${FLECHA}<b>Herramientas</b>${GRILLA}</a>`);
    });
    document.querySelectorAll('header.top .crumbs').forEach(c => {
      if (!c.querySelector('.herr-ruta')) c.insertAdjacentHTML('afterbegin', `<span class="herr-ruta"><a href="https://herramientas.luccianos.com.ar">Herramientas</a><i>/</i><span>Monitoreo BPM / POES</span><i>/</i></span> `);
    });
  };
  new MutationObserver(poner).observe(document.documentElement, { childList: true, subtree: true });
  poner();
})();

/* ---- Aviso de versión nueva (igual en todas las herramientas): si mientras la app está abierta se publica una
   versión nueva, aparece abajo "Hay una versión nueva" con el botón Actualizar. Se revisa cada 3 minutos y al volver a la pestaña (pidiendo index.html con una marca, para saltear la copia guardada de GitHub Pages). ---- */
(function avisoVersionNueva() {
  const APP = 'Monitoreo BPM / POES', MODO = 'v', BUILD = '';   // BUILD = nombre de la versión de esta copia (el mismo que CACHE en sw.js)
  let mostrado = false, base = null;
  // 2026-12-17: se saca la marca "act" de la dirección después de actualizar (queda prolija)
  try { const u = new URL(location.href); if (u.searchParams.has('act')) { u.searchParams.delete('act'); history.replaceState(history.state, '', u.pathname + u.search + u.hash); } } catch (e) { /* nada */ }
  async function hayNueva() {
    if (MODO === 'v') {
      const s = document.querySelector('script[src*="app.js"]');
      const actual = s && (s.getAttribute('src').match(/[?&]v=([^&]+)/) || [])[1];
      if (!actual) return false;
      const html = await (await fetch('index.html?_v=' + Date.now(), { cache: 'no-store' })).text();
      const nueva = (html.match(/app\.js\?v=([^"'&]+)/) || [])[1];
      return !!nueva && nueva !== actual;
    }
    if (MODO === 'sw') {
      const txt = await (await fetch('sw.js?_v=' + Date.now(), { cache: 'no-store' })).text();
      const nombre = (txt.match(/CACHE\s*=\s*["']([^"']+)["']/) || [])[1];
      // si ya se intentó actualizar a esa versión en esta pestaña, no se insiste (evita avisos repetidos)
      let ya = null; try { ya = sessionStorage.getItem('herr_v_intento'); } catch (e) { /* sin storage */ }
      return !!nombre && nombre !== BUILD && nombre !== ya;
    }
    const html = await (await fetch(location.pathname + '?_v=' + Date.now(), { cache: 'no-store' })).text();
    if (base === null) { base = html; return false; }
    return html !== base;
  }
  async function actualizar(b) {
    b.disabled = true; b.textContent = 'Actualizando…';
    if (MODO === 'sw') { try { const t = await (await fetch('sw.js?_v=' + Date.now(), { cache: 'no-store' })).text(); sessionStorage.setItem('herr_v_intento', (t.match(/CACHE\s*=\s*["']([^"']+)["']/) || [])[1] || ''); } catch (e) { /* nada */ } }
    try {
      if (navigator.serviceWorker) for (const r of await navigator.serviceWorker.getRegistrations()) await r.unregister();
      if ('caches' in window) for (const k of await caches.keys()) await caches.delete(k);
    } catch (e) { /* igual se recarga */ }
    // 2026-12-17: se recarga con una marca en la dirección para que GitHub Pages no devuelva la copia vieja que guarda hasta 10 min
    try { const u = new URL(location.href); u.searchParams.set('act', Date.now()); location.replace(u.toString()); } catch (e) { location.reload(); }
  }
  function mostrar() {
    if (mostrado) return; mostrado = true;
    document.head.insertAdjacentHTML('beforeend', `<style id="herr-version">
      .herr-version { position: fixed; left: 50%; bottom: calc(18px + env(safe-area-inset-bottom, 0px)); transform: translateX(-50%); z-index: 9999;
        display: flex; align-items: center; gap: 14px; padding: 10px 10px 10px 18px; border-radius: 999px; background: #15140f; color: #fff;
        font: 500 14px/1.2 'Instrument Sans', system-ui, sans-serif; box-shadow: 0 14px 34px rgba(21,20,15,.25); animation: herr-v-in .35s cubic-bezier(.16,1,.3,1); max-width: calc(100vw - 24px); }
      .herr-version b { font-weight: 600; }
      .herr-version button { border: 0; border-radius: 999px; padding: 9px 16px; background: #A8C686; color: #1d2f0d; font: 700 13.5px 'Instrument Sans', system-ui, sans-serif; cursor: pointer; white-space: nowrap; }
      .herr-version button:hover { background: #b9d59a; }
      @keyframes herr-v-in { from { opacity: 0; transform: translate(-50%, 12px); } }
      @media (max-width: 860px) { .herr-version { bottom: calc(86px + env(safe-area-inset-bottom, 0px)); } }
    </style>`);
    const d = document.createElement('div');
    d.className = 'herr-version'; d.setAttribute('role', 'status');
    d.innerHTML = `<span><b>Hay una versión nueva</b> de ${APP}</span><button type="button">Actualizar</button>`;
    d.querySelector('button').onclick = (e) => actualizar(e.currentTarget);
    document.body.appendChild(d);
  }
  // El botón de actualizar de arriba también trae la versión nueva si la hay (nadie tiene que saber Ctrl+F5)
  document.addEventListener('click', (e) => {
    const b = e.target && e.target.closest && e.target.closest('#b-actualizar, #v-refrescar');
    if (b) hayNueva().then(n => { if (n) actualizar(document.createElement('button')); }).catch(() => null);
  }, true);
  const revisar = () => { if (!mostrado && navigator.onLine !== false) hayNueva().then(n => { if (n) mostrar(); }).catch(() => null); };
  setTimeout(revisar, 4000);
  setInterval(revisar, 3 * 60e3);
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') revisar(); });
})();

/* ==== Celular (2026-12-09, igual en todas las apps): en el celu cada tabla pasa a tarjetas. Esto le pone a cada
   celda el nombre de su columna (data-l) para que se lea "Columna ... valor". En la compu no cambia nada. ==== */
(function () {
  const celu = window.matchMedia('(max-width: 700px)');
  function etiquetar() {
    if (!celu.matches) return;
    document.querySelectorAll('table:not(.no-tarjeta):not(.tcelu)').forEach(t => {
      if (t.closest('.no-tarjeta, svg')) return;
      if (!t.tBodies.length || !t.offsetWidth) return;
      // Solo las que no entran: una tabla angosta que ya cabe en el celu queda como tabla
      const caja = t.parentElement;
      if (t.offsetWidth <= Math.min(caja ? caja.clientWidth : innerWidth, document.documentElement.clientWidth) + 2) return;
      t.classList.add('tcelu');
    });
    document.querySelectorAll('table.tcelu').forEach(t => {
      const cab = t.tHead && t.tHead.rows.length ? t.tHead.rows[t.tHead.rows.length - 1] : null;
      if (!cab) { t.querySelectorAll('td:not([data-l])').forEach(td => td.setAttribute('data-l', '')); return; }   // sin encabezado: cada celda en su renglón, sin nombre
      const nombres = [];
      for (const th of cab.cells) { const n = (th.textContent || '').replace(/[↑↓↕▲▼]/g, '').trim(); for (let i = 0; i < (th.colSpan || 1); i++) nombres.push(n); }
      for (const tb of [...t.tBodies, ...(t.tFoot ? [t.tFoot] : [])]) for (const tr of tb.rows) {
        let i = 0;
        for (const td of tr.cells) { if (!td.hasAttribute('data-l')) td.setAttribute('data-l', td.colSpan > 1 ? '' : (nombres[i] || '')); i += td.colSpan || 1; }
      }
    });
  }
  let pend = 0;
  const mo = new MutationObserver(() => { if (!pend) pend = requestAnimationFrame(() => { pend = 0; etiquetar(); }); });
  const arrancar = () => { etiquetar(); mo.observe(document.body, { childList: true, subtree: true }); };
  if (document.body) arrancar(); else document.addEventListener('DOMContentLoaded', arrancar);
  celu.addEventListener?.('change', etiquetar);
})();
