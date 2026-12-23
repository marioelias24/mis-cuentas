'use strict';
/*
 * Mis cuentas: registro de gastos y cierre mensual.
 * Los datos se guardan solo en este dispositivo (localStorage). No hay servidor.
 */
const VERSION = '1.5.0';
const KEY = 'mis-cuentas:v1';
let hoyFijo = null; // solo para pruebas

// ---------- utilidades ----------
const pad = n => String(n).padStart(2, '0');
const r2 = n => Math.round((Number(n) + Number.EPSILON) * 100) / 100;
const dinero = n => (n < -0.004 ? '−' : '') + '$' + Math.abs(n).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const hoyISO = () => { if (hoyFijo) return hoyFijo; const d = new Date(); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`; };
const ahora = () => { const d = new Date(); return `${hoyISO()}T${pad(d.getHours())}:${pad(d.getMinutes())}`; };
const mesDe = f => String(f).slice(0, 7);
const diasDelMes = p => { const [y, m] = p.split('-').map(Number); return new Date(y, m, 0).getDate(); };
const fechaItem = (p, dia) => `${p}-${pad(Math.min(Math.max(1, Number(dia) || 1), diasDelMes(p)))}`;
const sumarMes = (p, n) => {
  let [y, m] = p.split('-').map(Number);
  m += n;
  while (m > 12) { m -= 12; y++; }
  while (m < 1) { m += 12; y--; }
  return `${y}-${pad(m)}`;
};
const MESES = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];
const nombreMes = p => { const [y, m] = p.split('-').map(Number); return `${MESES[m - 1][0].toUpperCase()}${MESES[m - 1].slice(1)} ${y}`; };
const fechaCorta = f => { const [, m, d] = f.slice(0, 10).split('-').map(Number); return `${d} ${MESES[m - 1].slice(0, 3)}`; };
const uid = () => Math.random().toString(36).slice(2, 9);
const suma = (lista, f) => r2(lista.reduce((a, x) => a + (f ? f(x) : x), 0));

function parseMonto(s) {
  s = String(s ?? '').trim().replace(/[$\s]/g, '');
  if (s === '') return NaN;
  if (/^-?\d+,\d{1,2}$/.test(s)) s = s.replace(',', '.');
  else s = s.replace(/,/g, '');
  const n = Number(s);
  return Number.isFinite(n) ? r2(n) : NaN;
}

function el(tag, props, ...hijos) {
  const e = document.createElement(tag);
  if (props) {
    for (const [k, v] of Object.entries(props)) {
      if (v == null || v === false) continue;
      if (k === 'class') e.className = v;
      else if (k.startsWith('on') && typeof v === 'function') e.addEventListener(k.slice(2), v);
      else e.setAttribute(k, v === true ? '' : v);
    }
  }
  for (const h of hijos.flat(Infinity)) {
    if (h == null || h === false) continue;
    e.append(h.nodeType ? h : String(h));
  }
  return e;
}

// ---------- estado ----------
const CATS_BASE = [
  ['Supermercado', 'gasto'], ['Comida fuera', 'gasto'], ['Transporte', 'gasto'], ['Servicios', 'gasto'],
  ['Salud', 'gasto'], ['Personal', 'gasto'], ['Otros', 'gasto'],
  ['Alquiler', 'fijo'], ['Préstamos', 'fijo'], ['Tarjetas', 'fijo'],
  ['Salario', 'ingreso'], ['Otros ingresos', 'ingreso'],
];

function estadoNuevo() {
  const hoy = hoyISO();
  return {
    schema: 1, inicio: hoy, ultimoRespaldo: '',
    cuentas: [{ id: 'efectivo', nombre: 'Efectivo', tipo: 'efectivo', saldo: 0, fecha: hoy }],
    categorias: CATS_BASE.map(([nombre, tipo]) => ({ id: uid(), nombre, tipo, presupuesto: 0 })),
    plan: [], deudas: [], metas: [], movs: [],
  };
}

function normalizar(s) {
  for (const k of ['cuentas', 'categorias', 'plan', 'deudas', 'metas', 'movs']) if (!Array.isArray(s[k])) s[k] = [];
  if (!s.meta || typeof s.meta !== 'object' || !Array.isArray(s.meta.series)) s.meta = null;
  if (!s.inicio) s.inicio = hoyISO();
  return s;
}

function cargar() {
  try {
    if (typeof localStorage !== 'undefined') {
      const s = JSON.parse(localStorage.getItem(KEY));
      if (s && s.schema === 1) return normalizar(s);
    }
  } catch (e) { /* datos dañados: se empieza de cero */ }
  return estadoNuevo();
}

let S = cargar();

function guardar() {
  S.guardado = Date.now();
  const txt = JSON.stringify(S);
  try { localStorage.setItem(KEY, txt); } catch (e) { /* sin espacio: queda la copia de IndexedDB */ }
  FOTOS.guardar(COPIA, txt).catch(() => {});
  if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(() => {});
}

// Copia de los datos y borrador del registro sin terminar: van en IndexedDB, junto a las fotos.
// El navegador puede tardar en escribir localStorage al disco; si el teléfono cierra la app antes, la copia lo recupera.
const COPIA = '_copia';
const BORRADOR = '_borrador';
const BORRADOR_FOTO = '_borrador_foto';
const PREVIA = '_antes'; // lo que había antes de importar o de borrar todo
let previa = null;
let borrador = null;
function guardarBorrador(b) {
  borrador = b;
  FOTOS.guardar(BORRADOR, JSON.stringify(b)).catch(() => {});
}
function quitarBorrador() {
  borrador = null;
  FOTOS.borrar(BORRADOR).catch(() => {});
  FOTOS.borrar(BORRADOR_FOTO).catch(() => {});
}
async function recuperar() {
  try {
    const copia = await FOTOS.leer(COPIA);
    const c = copia && JSON.parse(copia);
    if (c && c.schema === 1 && (c.guardado || 0) > (S.guardado || 0)) { S = normalizar(c); guardar(); }
    const b = JSON.parse(await FOTOS.leer(BORRADOR) || 'null');
    if (b && !borrador) { if (porId(S.movs, b.id)) quitarBorrador(); else borrador = b; }
    previa = JSON.parse(await FOTOS.leer(PREVIA) || 'null');
    // Fotos de movimientos que ya no existen
    const vivos = new Set([...S.movs, ...((previa && previa.datos.movs) || [])].map(m => m.id));
    for (const k of await FOTOS.claves()) if (k[0] !== '_' && !vivos.has(k)) await FOTOS.borrar(k);
  } catch (e) { /* sin copia ni borrador */ }
}
async function guardarPrevia(motivo) {
  previa = { cuando: Date.now(), motivo, datos: S };
  await FOTOS.guardar(PREVIA, JSON.stringify(previa));
}
function volverAPrevia() {
  if (!previa || !confirm('¿Volver a los datos de antes? Se conserva lo que registraste después.')) return;
  const ids = new Set(previa.datos.movs.map(m => m.id));
  const nuevos = S.movs.filter(m => !ids.has(m.id) && (m.creado || 0) > previa.cuando);
  S = normalizar(previa.datos);
  S.movs.push(...nuevos);
  previa = null;
  FOTOS.borrar(PREVIA).catch(() => {});
  guardar();
  render();
  toast('Listo, volvieron tus datos');
}

const porId = (lista, id) => lista.find(x => x.id === id);
const nombreDe = (lista, id) => (porId(lista, id) || {}).nombre || '';
const tipoCuenta = id => (porId(S.cuentas, id) || {}).tipo;

// ---------- cálculos ----------
function activo(it, p) {
  if (it.desde && p < it.desde) return false;
  if (it.hasta && p > it.hasta) return false;
  if (Array.isArray(it.meses) && it.meses.length && !it.meses.includes(Number(p.slice(5)))) return false;
  return fechaItem(p, it.dia) >= S.inicio;
}

// Cambiar un monto no toca los meses pasados: `antes` guarda los valores que valían hasta el mes `al`.
function versionEn(o, p) {
  const h = (o.antes || []).filter(x => p <= x.al).sort((a, b) => a.al.localeCompare(b.al))[0];
  if (!h) return o;
  const { al, ...valores } = h;
  return { ...o, ...valores };
}
const CON_HISTORIA = { plan: ['monto', 'dia'], categorias: ['presupuesto'] };
// Devuelve el mes desde el que vale el cambio, o '' si no había meses que conservar.
function conservarAnterior(col, obj, datos) {
  const ks = CON_HISTORIA[col];
  if (!ks || !ks.some(k => Number(obj[k] || 0) !== Number(datos[k] || 0))) return '';
  const actual = mesDe(hoyISO());
  const yaPagado = col === 'plan' && itemsDelMes(actual).some(x => x.it.id === obj.id && x.estado === 'listo');
  const al = yaPagado ? actual : sumarMes(actual, -1);
  if (al < mesDe(S.inicio) || (obj.desde && al < obj.desde)) return '';
  if (!(obj.antes || []).some(h => h.al >= al)) datos.antes = [...(obj.antes || []), { al, ...Object.fromEntries(ks.map(k => [k, obj[k]])) }];
  return sumarMes(al, 1);
}

function itemsDelMes(p) {
  const hoy = hoyISO();
  const actual = mesDe(hoy);
  return S.plan.map(it => versionEn(it, p)).filter(it => activo(it, p)).map(it => {
    const fecha = fechaItem(p, it.dia);
    const monto = Number(it.monto) || 0;
    if (it.planilla) {
      // Se descuenta del salario: ya viene restado de las quincenas y se da por hecho en su fecha.
      const listo = fecha <= hoy;
      return { it, p, fecha, monto, hecho: listo ? monto : 0, estado: listo ? 'listo' : 'pendiente', vencido: false, valor: monto, falta: listo ? 0 : monto };
    }
    const ligados = S.movs.filter(m => m.plan === it.id && m.periodo === p);
    const hecho = suma(ligados, m => m.monto);
    // Dado por completo: llegó o se pagó menos de lo planeado y no falta nada.
    if (ligados.some(m => m.completo)) return { it, p, fecha, monto, hecho, estado: 'listo', vencido: false, valor: hecho, falta: 0 };
    let estado;
    if (hecho >= monto - 0.005) estado = 'listo';
    else if (hecho > 0) estado = 'parcial';
    else estado = 'pendiente';
    const vencido = estado !== 'listo' && fecha < hoy;
    let valor;
    if (it.tipo === 'ingreso') valor = p < actual ? hecho : Math.max(hecho, monto);
    else valor = Math.max(hecho, monto);
    return { it, p, fecha, monto, hecho, estado, vencido, valor: r2(valor), falta: r2(Math.max(0, monto - hecho)) };
  }).sort((a, b) => a.fecha.localeCompare(b.fecha) || a.it.nombre.localeCompare(b.it.nombre));
}

function factorPresupuesto(p) {
  if (mesDe(S.inicio) !== p) return 1;
  const dias = diasDelMes(p);
  return (dias - Number(S.inicio.slice(8)) + 1) / dias;
}

function cierre(p) {
  const hoy = hoyISO();
  const actual = mesDe(hoy);
  const items = itemsDelMes(p);
  const pagos = items.filter(x => x.it.tipo === 'pago' && !x.it.planilla);
  const movs = S.movs.filter(m => mesDe(m.fecha) === p && m.fecha.slice(0, 10) >= S.inicio);
  const sinPlan = movs.filter(m => !m.plan);
  const ingPlan = suma(items.filter(x => x.it.tipo === 'ingreso'), x => x.valor);
  const pagPlan = suma(pagos, x => x.valor);
  const ingExtra = suma(sinPlan.filter(m => m.tipo === 'ingreso'), m => m.monto);
  const pagExtra = suma(sinPlan.filter(m => m.tipo === 'pago'), m => m.monto);
  const apartado = suma(movs.filter(m => m.tipo === 'transferencia'), m => {
    const o = tipoCuenta(m.cuenta) === 'ahorro';
    const d = tipoCuenta(m.destino) === 'ahorro';
    return d && !o ? m.monto : o && !d ? -m.monto : 0;
  });
  const gastos = movs.filter(m => m.tipo === 'gasto');
  const gastado = suma(gastos, m => m.monto);
  const factor = factorPresupuesto(p);
  const cats = S.categorias.filter(c => c.tipo === 'gasto').map(c => versionEn(c, p)).map(c => ({
    c,
    gastado: suma(gastos.filter(m => m.categoria === c.id), m => m.monto),
    presupuesto: r2((Number(c.presupuesto) || 0) * factor),
  }));
  const presupuesto = suma(cats, x => x.presupuesto);
  const presupuestoMes = suma(cats, x => Number(x.c.presupuesto) || 0);
  const restante = p < actual ? 0 : suma(cats, x => Math.max(0, x.presupuesto - x.gastado));
  const gastoProy = r2(gastado + restante);
  // Lo ganado por fuera primero cierra el mes; lo que sobre se aparta para el abono a las tarjetas de la meta.
  const sinApartar = r2(ingPlan + ingExtra - pagPlan - pagExtra - apartado);
  const paraMeta = r2(Math.min(apartadoMeta(p, pagos, sinPlan), Math.max(0, sinApartar - gastoProy)));
  const maximo = r2(sinApartar - paraMeta);
  const queda = r2(maximo - gastado);
  const final = r2(maximo - gastoProy);
  let diasRest = null, porDia = null, ritmo = null;
  if (p === actual) {
    const d = Number(hoy.slice(8));
    diasRest = diasDelMes(p) - d + 1;
    porDia = r2(queda / diasRest);
    const desde = mesDe(S.inicio) === p ? Number(S.inicio.slice(8)) : 1;
    const transcurridos = d - desde + 1;
    if (transcurridos >= 7) ritmo = r2(gastado / transcurridos * (diasDelMes(p) - desde + 1));
  }
  return {
    p, items, ingPlan, pagPlan, ingExtra, pagExtra, apartado, paraMeta, gastado, cats, presupuesto, presupuestoMes, factor,
    maximo, queda, restante, gastoProy, final, diasRest, porDia, ritmo,
    pasado: p < actual, futuro: p > actual,
    pagos,
  };
}

// Lo ganado por fuera que pueda ir al abono extra a las tarjetas que pide la meta del mes, hasta que ese abono se haga.
// (cierre() solo aparta lo que sobre después de cerrar el mes.)
function apartadoMeta(p, pagos, sinPlan) {
  const M = S.meta;
  const metaPagos = M && M.pagos && M.pagos[p];
  if (!metaPagos || !M.categoriaExtra) return 0;
  const tj = M.tarjetas || S.cuentas.filter(c => c.tipo === 'tarjeta').map(c => c.id);
  const deTarjeta = pagos.filter(x => tj.includes(x.it.destino));
  const base = suma(deTarjeta, x => x.monto);
  const abono = Math.max(0, suma(Object.values(metaPagos), v => Number(v) || 0) - base);
  const yaAbonado = suma(sinPlan.filter(m => m.tipo === 'pago' && tj.includes(m.destino)), m => m.monto)
    + suma(deTarjeta, x => Math.max(0, x.hecho - x.monto));
  const ganado = suma(sinPlan.filter(m => m.tipo === 'ingreso' && m.categoria === M.categoriaExtra), m => m.monto);
  return r2(Math.max(0, Math.min(ganado, abono - yaAbonado)));
}

function atrasados() {
  const hoy = hoyISO();
  const res = [];
  for (let p = mesDe(S.inicio); p <= mesDe(hoy); p = sumarMes(p, 1)) {
    for (const x of itemsDelMes(p)) if (x.it.tipo === 'pago' && x.vencido) res.push(x);
  }
  return res;
}

function saldoCuenta(c) {
  const tarjeta = c.tipo === 'tarjeta';
  let s = Number(c.saldo) || 0;
  for (const m of S.movs) {
    if (m.fecha.slice(0, 10) <= c.fecha) continue;
    if (m.cuenta === c.id) s += (m.tipo === 'ingreso' ? 1 : -1) * (tarjeta ? -1 : 1) * m.monto;
    if (m.destino === c.id) s += (tarjeta ? -1 : 1) * m.monto;
  }
  return r2(s);
}

const sumarDias = (f, n) => { const [y, m, d] = f.split('-').map(Number); const x = new Date(y, m - 1, d + n); return `${x.getFullYear()}-${pad(x.getMonth() + 1)}-${pad(x.getDate())}`; };

// El dinero día a día: lo que hay hoy, lo que vence antes del próximo ingreso y el día más bajo de los que vienen.
function flujo(dias = 40) {
  const hoy = hoyISO();
  const fin = sumarDias(hoy, dias);
  const tienes = suma(S.cuentas.filter(c => c.tipo === 'banco' || c.tipo === 'efectivo'), saldoCuenta);
  const ev = atrasados().map(x => ({ x, fecha: hoy, monto: -x.falta, atrasado: true }));
  for (let p = mesDe(hoy); p <= mesDe(fin); p = sumarMes(p, 1)) {
    for (const x of itemsDelMes(p)) {
      // Un ingreso que ya debió llegar no se cuenta hasta que se registre.
      if (x.it.planilla || !x.falta || x.vencido || x.fecha > fin || tipoCuenta(x.it.cuenta) === 'ahorro') continue;
      ev.push({ x, fecha: x.fecha, monto: x.it.tipo === 'ingreso' ? x.falta : -x.falta });
    }
  }
  ev.sort((a, b) => a.fecha.localeCompare(b.fecha) || b.monto - a.monto);
  const prox = ev.find(e => e.monto > 0 && e.fecha > hoy) || null;
  const antes = prox ? ev.filter(e => e.monto < 0 && e.fecha < prox.fecha) : [];
  const libre = r2(tienes + suma(antes, e => e.monto));
  let hasta = 0;
  let saldo = tienes, bajo = null;
  const gastoDia = {};
  for (let f = hoy, i = 0; f <= fin; f = sumarDias(f, 1), i++) {
    if (prox && f === prox.fecha) hasta = i;
    const p = mesDe(f);
    if (!(p in gastoDia)) { const c = cierre(p); gastoDia[p] = p === mesDe(hoy) ? c.restante / c.diasRest : c.presupuesto / diasDelMes(p); }
    for (const e of ev) if (e.fecha === f) { saldo += e.monto; e.saldo = r2(saldo); }
    saldo -= gastoDia[p];
    if (!bajo || saldo < bajo.saldo) bajo = { fecha: f, saldo: r2(saldo) };
  }
  return { tienes, ev, prox, antes, libre, hasta, bajo, dias };
}

const planillaDe = d => S.plan.find(it => it.planilla && it.deuda === d.id);

// Pagos a un préstamo después de la fecha de su saldo: los registrados y los descuentos por planilla ya cumplidos.
function abonosDeuda(d) {
  const hoy = hoyISO();
  const lista = S.movs.filter(m => m.deuda === d.id && m.fecha.slice(0, 10) > d.fecha)
    .map(m => ({ fecha: m.fecha.slice(0, 10), monto: Number(m.monto) || 0 }));
  if (d.fecha && planillaDe(d)) {
    for (let p = mesDe(d.fecha); p <= mesDe(hoy); p = sumarMes(p, 1)) {
      for (const it of S.plan.map(x => versionEn(x, p))) {
        if (!it.planilla || it.deuda !== d.id || !activo(it, p)) continue;
        const f = fechaItem(p, it.dia);
        if (f > d.fecha && f <= hoy) lista.push({ fecha: f, monto: Number(it.monto) || 0 });
      }
    }
  }
  return lista.sort((a, b) => a.fecha.localeCompare(b.fecha));
}

// Saldo estimado: a cada pago se le resta primero el interés de un mes (una vez por mes) y el resto baja el capital.
function saldoDeuda(d) {
  const tasa = Number(d.tasa) || 0;
  let s = Number(d.saldo) || 0;
  let pagado = 0, mes = '';
  for (const a of abonosDeuda(d)) {
    const interes = tasa && mesDe(a.fecha) !== mes ? s * tasa / 1200 : 0;
    mes = mesDe(a.fecha);
    s = Math.max(0, s - Math.max(0, a.monto - interes));
    pagado += a.monto;
  }
  return { saldo: r2(s), pagado: r2(pagado) };
}

function progresoMeta(mt) {
  if (mt.tipo === 'deuda') {
    const c = porId(S.cuentas, mt.ref);
    const d = porId(S.deudas, mt.ref);
    const actual = c ? Math.max(0, saldoCuenta(c)) : d ? saldoDeuda(d).saldo : 0;
    const ini = Number(mt.inicial) || actual;
    return { pct: ini > 0 ? Math.min(1, Math.max(0, (ini - actual) / ini)) : 0, texto: `Debes ${dinero(actual)} de ${dinero(ini)}` };
  }
  const c = porId(S.cuentas, mt.ref);
  const actual = c ? saldoCuenta(c) : Number(mt.acumulado) || 0;
  const obj = Number(mt.objetivo) || 0;
  return {
    pct: obj > 0 ? Math.min(1, Math.max(0, actual / obj)) : 0,
    texto: obj > 0 ? `${dinero(actual)} de ${dinero(obj)}` : `${dinero(actual)} · monto por definir`,
  };
}

// ---------- interfaz ----------
let tab = 'inicio';
let mesVista = mesDe(hoyISO());
let vista, dlg;

const ETIQUETA_TIPO = { gasto: 'Gasto', ingreso: 'Ingreso', pago: 'Pago', transferencia: 'Transferencia' };
const ESTADO = { listo: 'Listo', parcial: 'Parcial', pendiente: 'Pendiente', atrasado: 'Atrasado' };

// Diseños: se guardan en el teléfono, aparte de los datos, para que importar una copia no los cambie.
const TEMAS = [
  { id: 'fresco', nombre: 'Fresco', desc: 'Claro, en azul.', barra: '#f2f4f8' },
  { id: 'noche', nombre: 'Noche', desc: 'Oscuro, en verde lima.', barra: '#0f1115' },
  { id: 'coral', nombre: 'Coral', desc: 'Cálido, en crema y coral.', barra: '#fff6ee' },
];
const preferencia = k => (typeof localStorage !== 'undefined' ? localStorage.getItem(`${KEY}:${k}`) || '' : '');
function ponerTema(id) {
  const t = TEMAS.find(x => x.id === id) || TEMAS[0];
  document.documentElement.dataset.tema = t.id;
  const meta = document.querySelector('meta[name=theme-color]');
  if (meta) meta.setAttribute('content', t.barra);
}
function elegirTema(id) {
  localStorage.setItem(KEY + ':tema', id);
  ponerTema(id);
  render();
}

function icono(n, cls) {
  const s = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  for (const [k, v] of Object.entries({ viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', 'stroke-width': 2, 'stroke-linecap': 'round', 'stroke-linejoin': 'round', 'aria-hidden': 'true', class: 'ico' + (cls ? ' ' + cls : '') })) s.setAttribute(k, v);
  s.innerHTML = ICONOS[n] || ICONOS.shapes; // marcado fijo del archivo de íconos, nunca datos
  return s;
}

// Ícono y color de cada categoría: se deducen del nombre, o se eligen al editarla.
const ICONO_CAT = [
  [/super|mercado|compras/i, 'shopping-cart'], [/comida|restaur|almuerzo|caf[eé]/i, 'utensils'], [/combust|gasolina/i, 'fuel'],
  [/transporte|taxi|bus|metro/i, 'bus'], [/carro|auto|veh[ií]c/i, 'car'], [/luz|electric/i, 'zap'], [/agua/i, 'droplets'],
  [/internet|celular|tel[eé]f/i, 'wifi'], [/mascota|perr|gat/i, 'paw-print'], [/salud|m[eé]dic|farmac/i, 'heart-pulse'],
  [/ropa|personal/i, 'shirt'], [/salida|diversi|ocio|fiesta/i, 'party-popper'], [/familia/i, 'users'], [/alquiler|casa|hogar/i, 'house'],
  [/pr[eé]stamo/i, 'landmark'], [/tarjeta/i, 'credit-card'], [/salario|sueldo|quincena/i, 'briefcase'], [/d[eé]cimo|bono|regalo/i, 'gift'],
  [/aporte/i, 'hand-coins'], [/extra|freelance/i, 'laptop'], [/educa|estudio|curso/i, 'graduation-cap'], [/viaje/i, 'plane'],
  [/suscrip|stream|tv/i, 'tv'], [/juego/i, 'gamepad-2'], [/beb[eé]|hijo/i, 'baby'], [/servicio/i, 'receipt'], [/ingreso/i, 'coins'],
];
const TONO_ICONO = {
  'shopping-cart': 2, utensils: 1, fuel: 8, bus: 3, car: 3, zap: 5, droplets: 7, wifi: 7, smartphone: 7, 'paw-print': 6,
  'heart-pulse': 4, shirt: 3, 'party-popper': 6, users: 1, house: 1, landmark: 3, 'credit-card': 6, briefcase: 2, gift: 4,
  'hand-coins': 2, laptop: 7, 'graduation-cap': 3, plane: 7, tv: 6, 'gamepad-2': 6, baby: 4, receipt: 5, coins: 5,
  wallet: 2, banknote: 2, 'piggy-bank': 4, target: 3, flag: 1, 'arrow-right-left': 0, shapes: 0,
};
const ICONOS_ELEGIBLES = ['shopping-cart', 'utensils', 'fuel', 'car', 'bus', 'zap', 'droplets', 'wifi', 'smartphone', 'paw-print', 'heart-pulse', 'shirt',
  'party-popper', 'users', 'house', 'landmark', 'credit-card', 'briefcase', 'gift', 'hand-coins', 'laptop', 'coins', 'graduation-cap', 'plane',
  'tv', 'gamepad-2', 'baby', 'receipt', 'piggy-bank', 'shapes'];
const iconoCat = c => (c && c.icono) || (c && (ICONO_CAT.find(([re]) => re.test(c.nombre)) || [])[1]) || 'shapes';
const ICONO_CUENTA = { banco: 'landmark', efectivo: 'banknote', tarjeta: 'credit-card', ahorro: 'piggy-bank' };
const burbuja = (n, cls) => el('span', { class: `burbuja t${TONO_ICONO[n] ?? 0}${cls ? ' ' + cls : ''}` }, icono(n));

function toast(t, accion) {
  const e = document.getElementById('toast');
  e.replaceChildren(el('span', null, t), ...(accion ? [el('button', { type: 'button', onclick: () => { e.classList.remove('ver'); accion.hacer(); } }, accion.texto)] : []));
  e.classList.add('ver');
  clearTimeout(toast.t);
  toast.t = setTimeout(() => e.classList.remove('ver'), accion ? 7000 : 2200);
}
// Borra con opción de deshacer.
function conDeshacer(texto, cambio) {
  const antes = JSON.stringify(S);
  cambio();
  guardar();
  cerrar();
  render();
  toast(texto, { texto: 'Deshacer', hacer: () => { S = normalizar(JSON.parse(antes)); guardar(); render(); toast('Recuperado'); } });
}
const aviso = t => { alert(t); return false; };

function render() {
  document.querySelectorAll('.tabs .tab').forEach(b => {
    const activa = b.dataset.tab === tab;
    b.classList.toggle('activa', activa);
    if (activa) b.setAttribute('aria-current', 'page'); else b.removeAttribute('aria-current');
  });
  const vistas = { inicio: vInicio, movs: vMovs, plan: vPlan, ajustes: vAjustes };
  document.body.dataset.tab = tab;
  vista.replaceChildren(...vistas[tab]());
}

// El botón Atrás del teléfono vuelve a Inicio; desde Inicio, sale de la app.
function irA(t) {
  const antes = tab;
  tab = t;
  render();
  window.scrollTo(0, 0);
  if (t === antes) return;
  if (t === 'inicio') history.back();
  else if (antes === 'inicio') history.pushState({ tab: t }, '');
  else history.replaceState({ tab: t }, '');
}

// Cabecera grande de cada pantalla; en Inicio y Movimientos lleva el cambio de mes.
function cabecera(titulo, sub, conMes) {
  const hoyMes = mesDe(hoyISO());
  const nav = conMes ? el('div', { class: 'mes-nav' },
    mesVista !== hoyMes ? el('button', { class: 'pill-hoy', type: 'button', onclick: () => { mesVista = hoyMes; render(); } }, 'Hoy') : null,
    el('button', { class: 'redondo', type: 'button', 'aria-label': 'Mes anterior', onclick: () => { mesVista = sumarMes(mesVista, -1); render(); } }, icono('chevron-left')),
    el('button', { class: 'redondo', type: 'button', 'aria-label': 'Mes siguiente', onclick: () => { mesVista = sumarMes(mesVista, 1); render(); } }, icono('chevron-right'))) : null;
  return el('header', { class: 'cab' }, el('div', null, sub ? el('small', null, sub) : null, el('h1', null, titulo)), nav);
}

const seccion = (titulo, ...hijos) => el('section', { class: 'tarjeta' }, titulo && el('h2', null, titulo), ...hijos);
const kv = (k, v, cls, vcls) => el('div', { class: 'kv' + (cls ? ' ' + cls : '') }, el('span', null, k), el('span', { class: vcls || null }, v));
const pct = x => Math.round(Math.min(1, Math.max(0, x)) * 100);
const barrita = (x, exceso) => el('div', { class: 'barrita' + (exceso ? ' exceso' : '') }, el('span', { style: `width:${pct(x)}%` }));
const signo = n => (n >= 0 ? 'positivo' : 'negativo');

function fila(o) {
  return el(o.onclick ? 'button' : 'div', { class: 'fila', type: o.onclick ? 'button' : null, onclick: o.onclick || null },
    o.ico ? burbuja(o.ico) : null,
    el('span', { class: 'fila-txt' }, el('span', { class: 'fila-tit' }, o.titulo), o.sub ? el('small', null, o.sub) : null),
    el('span', { class: 'fila-der' },
      o.monto != null ? el('span', { class: 'monto' + (o.montoCls ? ' ' + o.montoCls : '') }, o.monto) : null,
      o.extra || null));
}

function chipEstado(x) {
  const e = x.vencido ? 'atrasado' : x.estado;
  let t = ESTADO[e];
  if (x.it.tipo === 'ingreso') {
    if (e === 'listo') t = 'Llegó';
    else if (e === 'atrasado') t = x.estado === 'parcial' ? 'Llegó una parte' : 'No ha llegado';
  } else if (e === 'listo') t = 'Pagado';
  else if (e === 'atrasado' && x.estado === 'parcial') t = 'Parcial, atrasado';
  return el('span', { class: 'chip ' + (x.it.tipo === 'ingreso' && e === 'atrasado' ? 'parcial' : e) }, t);
}

function abrirItem(x) {
  const ligados = S.movs.filter(m => m.plan === x.it.id && m.periodo === x.p);
  if (x.estado === 'listo' && ligados.length) return verMov(ligados[ligados.length - 1]);
  abrirMov(null, { planItem: x.it, periodo: x.p });
}

function filaItem(x) {
  const ico = iconoCat(porId(S.categorias, x.it.categoria)) ;
  const ingreso = x.it.tipo === 'ingreso';
  if (x.it.planilla) {
    return fila({
      ico, titulo: x.it.nombre, sub: `${fechaCorta(x.fecha)} · se descuenta de tu salario`,
      monto: '−' + dinero(x.monto), montoCls: 'suave',
      extra: el('span', { class: 'chip ' + (x.estado === 'listo' ? 'listo' : 'pendiente') }, x.estado === 'listo' ? 'Descontado' : 'Por planilla'),
    });
  }
  const sub = x.estado === 'parcial' ? `${fechaCorta(x.fecha)} · ${ingreso ? 'llegó' : 'pagado'} ${dinero(x.hecho)}, falta ${dinero(x.falta)}` : fechaCorta(x.fecha);
  return fila({
    ico, titulo: x.it.nombre, sub, onclick: () => abrirItem(x),
    monto: (ingreso ? '+' : '−') + dinero(x.monto), montoCls: ingreso ? 'ingreso' : '',
    extra: chipEstado(x),
  });
}

function iconoMov(m) {
  if (m.tipo === 'transferencia') return 'arrow-right-left';
  const c = porId(S.categorias, m.categoria);
  if (c) return iconoCat(c);
  return m.tipo === 'ingreso' ? 'coins' : m.tipo === 'pago' ? 'receipt' : 'shapes';
}

function filaMov(m) {
  const cat = nombreDe(S.categorias, m.categoria);
  const nItems = (m.items || []).length;
  const titulo = m.razon || cat || ETIQUETA_TIPO[m.tipo];
  const cuentas = m.tipo === 'transferencia' || (m.tipo === 'pago' && m.destino)
    ? `${nombreDe(S.cuentas, m.cuenta)} → ${nombreDe(S.cuentas, m.destino)}`
    : nombreDe(S.cuentas, m.cuenta);
  const sub = [m.razon && cat, nItems && `${nItems} ítem${nItems > 1 ? 's' : ''}`, cuentas, m.fecha.slice(11, 16)].filter(Boolean).join(' · ');
  const sg = m.tipo === 'ingreso' ? '+' : m.tipo === 'transferencia' ? '' : '−';
  return fila({
    ico: iconoMov(m), titulo, sub, onclick: () => verMov(m),
    monto: sg + dinero(m.monto), montoCls: m.tipo === 'ingreso' ? 'ingreso' : '',
    extra: m.ok || m.foto ? el('span', { class: 'fila-marcas' },
      m.foto ? el('span', { class: 'con-foto', title: 'Tiene foto' }, icono('camera')) : null,
      m.ok ? el('span', { class: 'ok' }, '✓ cuadrado') : null) : null,
  });
}

// ---------- meta y gráfico del año ----------
function ticksY(lo, hi, n) {
  const bruto = (hi - lo) / n || 1;
  const pot = Math.pow(10, Math.floor(Math.log10(bruto)));
  const paso = [1, 2, 2.5, 5, 10].map(f => f * pot).find(s => s >= bruto);
  const t = [];
  for (let v = Math.ceil(lo / paso) * paso; v <= hi + 1e-9; v += paso) t.push(r2(v));
  return { lo, hi, t };
}
const dineroEje = v => (v < 0 ? '−' : '') + '$' + Math.abs(Math.round(v)).toLocaleString('en-US');
const dinero0 = v => (v < -0.5 ? '−' : '') + '$' + Math.abs(Math.round(v)).toLocaleString('en-US');

function sv(tag, attrs, ...hijos) {
  const e = document.createElementNS('http://www.w3.org/2000/svg', tag);
  for (const [k, v] of Object.entries(attrs || {})) if (v != null && v !== false) e.setAttribute(k, v);
  for (const h of hijos.flat()) if (h != null && h !== false) e.append(h.nodeType ? h : String(h));
  return e;
}

const mesCorto = k => { const t = MESES[Number(k.slice(5)) - 1].slice(0, 3); return t[0].toUpperCase() + t.slice(1); };

// Avance de la meta en un mes: lo pagado a las tarjetas y lo ganado por fuera.
function avanceMeta(p) {
  const M = S.meta;
  if (!M) return null;
  const tj = M.tarjetas || S.cuentas.filter(c => c.tipo === 'tarjeta').map(c => c.id);
  const pagos = S.movs.filter(m => m.tipo === 'pago' && tj.includes(m.destino) && mesDe(m.fecha) === p);
  const porTarjeta = Object.fromEntries(tj.map(id => [id, suma(pagos.filter(m => m.destino === id), m => m.monto)]));
  const metaPagos = (M.pagos && M.pagos[p]) || {};
  const metaExtra = Number((M.extra && M.extra[p]) || 0);
  const ganado = suma(S.movs.filter(m => m.tipo === 'ingreso' && m.categoria === M.categoriaExtra && mesDe(m.fecha) === p), m => m.monto);
  const dias = diasDelMes(p);
  const hoy = hoyISO();
  const diaHoy = mesDe(hoy) === p ? Number(hoy.slice(8)) : p < mesDe(hoy) ? dias : 0;
  return {
    p, tj, porTarjeta, metaPagos,
    pagado: suma(pagos, m => m.monto), metaTotal: suma(Object.values(metaPagos), v => Number(v) || 0),
    metaExtra, ganado, diario: r2(metaExtra / dias), aHoy: r2(metaExtra * diaHoy / dias),
  };
}


// Gráfico del mes que se está viendo: lo que llevas gastado día a día, hasta dónde llegarías y tu tope.
function datosDelMes(c) {
  const p = c.p;
  const n = diasDelMes(p);
  const d0 = mesDe(S.inicio) === p ? Number(S.inicio.slice(8)) : 1;
  const dHoy = c.pasado ? n : c.futuro ? d0 - 1 : Math.max(d0 - 1, Number(hoyISO().slice(8)));
  const porDia = Array(n + 1).fill(0);
  for (const m of S.movs) {
    if (m.tipo !== 'gasto' || mesDe(m.fecha) !== p || m.fecha.slice(0, 10) < S.inicio) continue;
    porDia[Math.max(d0, Number(m.fecha.slice(8, 10)))] += m.monto;
  }
  const real = [[d0 - 1, 0]];
  let acum = 0;
  for (let d = d0; d <= dHoy; d++) { acum += porDia[d]; real.push([d, r2(acum)]); }
  // La proyección es tu presupuesto repartido en el mes. No se mueve con lo que gastas: tu gasto debe ir por debajo.
  const proyEn = d => r2(c.presupuesto * (d - d0 + 1) / (n - d0 + 1));
  const proy = c.presupuesto > 0 ? [[d0 - 1, 0], [n, c.presupuesto]] : [];
  return { d0, n, dHoy, real, proy, proyEn, tope: c.maximo, llevas: r2(acum), margen: r2(proyEn(dHoy) - acum), fin: c.pasado ? c.gastado : c.gastoProy };
}

function graficoDelMes(c) {
  const G = datosDelMes(c);
  const W = Math.round(Math.max(280, Math.min(560, (vista.clientWidth || 360) - 32)));
  const H = 190, T = 12, B = 166;
  const valores = [G.tope, ...G.proy.map(v => v[1]), ...G.real.map(v => v[1])];
  const esc = ticksY(Math.min(0, G.tope) * 1.1, Math.max(10, ...valores) * 1.12, 3);
  const ML = 8 + Math.max(...esc.t.map(v => dineroEje(v).length)) * 6.4;
  const x0 = ML, x1 = W - 10;
  const x = d => x0 + (d - (G.d0 - 1)) / (G.n - (G.d0 - 1)) * (x1 - x0);
  const y = v => B - (v - esc.lo) / (esc.hi - esc.lo) * (B - T);
  const camino = pts => pts.map(([d, v], i) => `${i ? 'L' : 'M'}${x(d)},${y(v)}`).join('');
  const hijos = [];

  for (const v of esc.t) {
    hijos.push(sv('line', { x1: x0, x2: x1, y1: y(v), y2: y(v), class: v === 0 ? 'g-base' : 'g-grid' }));
    hijos.push(sv('text', { x: x0 - 6, y: y(v) + 4, class: 'g-eje', 'text-anchor': 'end' }, dineroEje(v)));
  }
  // Días del eje: el primero, cada semana y el último.
  const dias = [G.d0];
  for (let d = G.d0 + 7; d < G.n - 3; d += 7) dias.push(d);
  dias.push(G.n);
  for (const d of dias) hijos.push(sv('text', { x: x(d), y: H - 4, class: 'g-eje', 'text-anchor': 'middle' }, String(d)));

  // Lo que pasa del tope: lo que tienes que conseguir.
  const area = G.proy.length ? `${camino(G.proy)}L${x(G.n)},${y(G.tope)}L${x(G.d0 - 1)},${y(G.tope)}Z` : '';
  const idClip = 'sobre-tope-' + c.p;
  hijos.push(sv('clipPath', { id: idClip }, sv('rect', { x: x0, y: 0, width: x1 - x0, height: Math.max(0, y(G.tope)) })));
  if (area && !c.pasado) hijos.push(sv('path', { d: area, class: 'g-exceso', 'clip-path': `url(#${idClip})` }));

  // Tope
  hijos.push(sv('line', { x1: x0, x2: x1, y1: y(G.tope), y2: y(G.tope), class: 'g-tope-linea' }));
  hijos.push(sv('text', { x: x0 + 4, y: y(G.tope) - 6, class: 'g-tope-txt' }, `Tope ${dinero0(G.tope)}`));

  // Hoy
  if (!c.pasado && !c.futuro) hijos.push(sv('line', { x1: x(G.dHoy), x2: x(G.dHoy), y1: T, y2: B, class: 'g-hoy' }));

  // La proyección, fija, y lo que llevas: en rojo cuando la pasa.
  const mal = G.proy.length > 0 && G.margen < -0.5;
  if (G.proy.length) hijos.push(sv('path', { d: camino(G.proy), class: 'g-linea proy' }));
  if (G.real.length > 1) {
    hijos.push(sv('path', { d: camino(G.real), class: 'g-linea' + (mal ? ' malo' : '') }));
    const fin = G.real[G.real.length - 1];
    hijos.push(sv('circle', { cx: x(fin[0]), cy: y(fin[1]), r: 4.5, class: 'g-punto' + (mal ? ' malo' : '') }));
  }

  const cruz = sv('line', { x1: 0, x2: 0, y1: T, y2: B, class: 'g-cruz', visibility: 'hidden' });
  const zona = sv('rect', { x: x0, y: T, width: x1 - x0, height: B - T, class: 'g-zona' });
  hijos.push(cruz, zona);
  const svg = sv('svg', { viewBox: `0 0 ${W} ${H}`, width: W, height: H, 'aria-hidden': 'true' }, hijos);

  // Lectura: tres números fijos; al tocar un día, cuánto llevas ese día.
  const mesTxt = MESES[Number(c.p.slice(5)) - 1].slice(0, 3);
  const dia = el('div', { class: 'g-dia' });
  const lectura = el('div', { class: 'g-lectura' }, dia);
  const mesLargo = MESES[Number(c.p.slice(5)) - 1];
  const contra = (v, tope) => (v > tope + 0.5 ? `${dinero0(v - tope)} por encima de la proyección` : `${dinero0(tope - v)} por debajo de la proyección`);
  const resumen = c.futuro || !G.proy.length
    ? (c.futuro ? `Proyección de ${mesLargo}: ${dinero0(c.presupuesto)}` : `Llevas ${dinero0(G.llevas)}`)
    : `${c.pasado ? 'Gastaste' : 'Hoy llevas'} ${dinero0(G.llevas)} · ${contra(G.llevas, G.proyEn(G.dHoy))}`;
  const poner = (t, malo) => { dia.textContent = t; dia.classList.toggle('negativo', !!malo); };
  poner(resumen, mal);
  const mostrar = d => {
    d = Math.max(G.d0, Math.min(G.n, d));
    cruz.setAttribute('x1', x(d)); cruz.setAttribute('x2', x(d)); cruz.setAttribute('visibility', 'visible');
    const p = G.proyEn(d);
    if (d > G.dHoy) return poner(`${d} ${mesTxt}: no pases de ${dinero0(p)}`);
    const v = (G.real.find(q => q[0] === d) || [0, 0])[1];
    poner(G.proy.length ? `${d} ${mesTxt}: ${dinero0(v)} · ${contra(v, p)}` : `${d} ${mesTxt}: ${dinero0(v)}`, G.proy.length && v > p + 0.5);
  };
  const ocultar = () => { cruz.setAttribute('visibility', 'hidden'); poner(resumen, mal); };
  const diaDe = e => {
    const r = svg.getBoundingClientRect();
    const px = (e.clientX - r.left) * W / r.width;
    return Math.round((G.d0 - 1) + (px - x0) / (x1 - x0) * (G.n - (G.d0 - 1)));
  };
  let actual = G.dHoy >= G.d0 ? G.dHoy : G.d0;
  zona.addEventListener('pointermove', e => mostrar(actual = diaDe(e)));
  zona.addEventListener('pointerdown', e => mostrar(actual = diaDe(e)));
  zona.addEventListener('pointerleave', ocultar);
  const caja = el('div', {
    class: 'graf', tabindex: '0', role: 'group',
    'aria-label': `Gasto de ${MESES[Number(c.p.slice(5)) - 1]}: puedes gastar ${dinero0(G.tope)}, ${c.pasado ? 'gastaste' : 'gastarás'} ${dinero0(G.fin)}. Usa las flechas para ver cada día.`,
  }, svg, lectura);
  caja.addEventListener('keydown', e => {
    if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') { e.preventDefault(); actual = Math.max(G.d0, Math.min(G.n, actual + (e.key === 'ArrowLeft' ? -1 : 1))); mostrar(actual); }
    if (e.key === 'Escape') ocultar();
  });
  caja.addEventListener('blur', ocultar);

  const clave = (cls, t) => el('span', null, el('i', { class: 'g-key ' + cls }), t);
  return [
    el('div', { class: 'g-leyenda' }, clave('linea', 'Tu gasto'), clave('proy', 'Proyección'), clave('tope', 'Tope'), c.final < 0 && !c.pasado ? clave('exceso', 'A conseguir') : null),
    caja,
  ];
}

// ---------- Inicio ----------
function selectorTemas() {
  const actual = preferencia('tema') || TEMAS[0].id;
  return el('div', { class: 'temas', role: 'radiogroup', 'aria-label': 'Diseño de la app' }, TEMAS.map(t => el('button', {
    class: 'tema-op' + (t.id === actual ? ' activo' : ''), type: 'button', role: 'radio', 'aria-checked': String(t.id === actual),
    onclick: () => { elegirTema(t.id); toast(`Diseño ${t.nombre}`); },
  },
  el('div', { class: 'mini', 'data-tema': t.id }, el('div', { class: 'mini-hero' }, el('i'), el('b'), el('s')), el('div', { class: 'mini-fila' }), el('div', { class: 'mini-fila' })),
  el('b', null, t.nombre, t.id === actual ? icono('circle-check') : null),
  el('small', null, t.desc))));
}

// Hoja que sube desde abajo con el detalle de algo que se tocó.
function abrirHoja(titulo, ...hijos) {
  const caja = el('div', { class: 'form hoja-info' }, el('div', { class: 'agarre' }), el('h2', null, titulo), ...hijos,
    el('div', { class: 'acciones' }, el('button', { class: 'boton primario', type: 'button', onclick: cerrar }, 'Listo')));
  dlg.replaceChildren(caja);
  if (!dlg.open) dlg.showModal();
  dlg.scrollTop = 0;
  dlg.focus();
}

// La meta del mes (o la próxima, si todavía no empieza).
function metaDelMes(p) {
  const M = S.meta;
  if (!M) return null;
  const conMeta = Object.keys({ ...(M.pagos || {}), ...(M.extra || {}) }).sort();
  if (!conMeta.length || p > conMeta[conMeta.length - 1]) return null;
  const q = conMeta.includes(p) ? p : conMeta.find(k => k > p);
  return { q, a: avanceMeta(q), esActual: q === mesDe(hoyISO()), nombreQ: MESES[Number(q.slice(5)) - 1] };
}

function hojaMeta(m) {
  const { a, esActual, nombreQ, q } = m;
  const bloque = (ico, titulo, hecho, meta, detalle, extra) => el('div', { class: 'meta-bloque' },
    burbuja(ico),
    el('div', { class: 'fila-txt' },
      el('div', { class: 'cat-cab' }, el('span', null, titulo), el('span', null, `${dinero0(hecho)} de ${dinero0(meta)}`)),
      barrita(meta > 0 ? hecho / meta : 0),
      detalle ? el('small', null, detalle) : null,
      extra || null));
  const partes = [];
  if (a.metaTotal > 0) {
    const detalle = a.tj.filter(id => a.metaPagos[id]).map(id => `${nombreDe(S.cuentas, id).split(' ')[0]}: ${dinero0(a.porTarjeta[id] || 0)} de ${dinero0(a.metaPagos[id])}`).join(' · ');
    partes.push(bloque('credit-card', 'Pagar a tus tarjetas', a.pagado, a.metaTotal, detalle));
  } else if (a.metaExtra > 0) {
    partes.push(el('p', { class: 'nota' }, 'Tus tarjetas ya deberían estar en $0. Lo que ganes por fuera va a tu fondo.'));
  }
  if (a.metaExtra > 0) {
    let estado = null;
    if (esActual) {
      const dif = r2(a.ganado - a.aHoy);
      estado = el('span', { class: 'etq ' + (dif >= 0 ? 'bien' : 'malo'), style: 'margin-top:6px;align-self:flex-start' },
        icono(dif >= 0 ? 'circle-check' : 'clock'), dif >= 0 ? 'Vas al día' : `Te faltan ${dinero(-dif)} para ir al día`);
    }
    partes.push(bloque('laptop', 'Ganar por fuera', a.ganado, a.metaExtra, `${dinero(a.diario)} al día`, estado));
  }
  abrirHoja(`Tu meta de ${nombreQ}`,
    q !== mesVista ? el('p', { class: 'nota' }, `Empieza en ${nombreQ}.`) : null,
    partes,
    el('p', { class: 'nota' }, `Lo que ganes por fuera se registra como ingreso de «${nombreDe(S.categorias, S.meta.categoriaExtra) || 'Negocios por fuera'}».`));
}

function hojaTope(c) {
  abrirHoja('¿De dónde sale este número?',
    el('div', { class: 'recibo' },
      kv('Lo que entra en el mes', dinero(r2(c.ingPlan + c.ingExtra))),
      kv('Pagos fijos', '−' + dinero(r2(c.pagPlan + c.pagExtra))),
      c.apartado ? kv('Apartado para ahorro', '−' + dinero(c.apartado)) : null,
      c.paraMeta ? kv('Apartado para tus tarjetas', '−' + dinero(c.paraMeta)) : null,
      kv('Puedes gastar', dinero(c.maximo), 'total')),
    el('p', { class: 'nota' }, 'Es lo que te queda para el día a día: comida, combustible, salidas.'),
    S.meta ? el('p', { class: 'nota' }, 'Lo que ganas por fuera primero cubre lo que le falta al mes; lo que sobre se aparta para tus tarjetas.') : null);
}

function hojaFlujo(F, c) {
  const nombreEv = e => `${e.x.it.nombre}${e.atrasado ? ' (atrasado)' : ''}`;
  abrirHoja('Tu dinero, día a día',
    F.prox ? el('div', { class: 'recibo' },
      kv('Tienes hoy', dinero(F.tienes)),
      F.antes.map(e => kv(nombreEv(e), dinero(e.monto))),
      kv(F.libre >= 0 ? `Libre hasta el ${fechaCorta(F.prox.fecha)}` : `Te falta antes del ${fechaCorta(F.prox.fecha)}`, dinero(Math.abs(F.libre)), 'total', signo(F.libre))) : null,
    el('h3', null, 'Lo que viene'),
    el('div', { class: 'lista' }, F.ev.map(e => fila({
      ico: iconoCat(porId(S.categorias, e.x.it.categoria)), titulo: nombreEv(e), sub: fechaCorta(e.fecha),
      monto: (e.monto > 0 ? '+' : '') + dinero(e.monto), montoCls: e.monto > 0 ? 'ingreso' : '',
      extra: el('span', { class: 'saldo-tras' + (e.saldo < 0 ? ' negativo' : '') }, `quedan ${dinero0(e.saldo)}`),
    }))),
    F.bajo ? el('p', { class: 'nota' }, `Día más bajo: ${fechaCorta(F.bajo.fecha)}, con ${dinero(F.bajo.saldo)}. Cuenta los próximos ${F.dias} días y tu presupuesto del día a día.`) : null,
    el('button', { class: 'enlace', type: 'button', onclick: () => hojaTope(c) }, `Ver el tope del mes: ${dinero(c.maximo)}`));
}

function hojaCierre(c, mesTxt) {
  let consejo = null;
  if (!c.pasado && c.final < 0) {
    consejo = c.queda > 0
      ? `Gasta como máximo ${dinero(c.queda)} o consigue ${dinero(-c.final)} extra.`
      : `Para cubrir el mes necesitas ${dinero(-c.final)} extra.`;
  }
  let prorrateo = null;
  if (c.factor < 1 && !c.pasado) {
    const d0 = Number(S.inicio.slice(8));
    const nd = diasDelMes(c.p);
    prorrateo = `Tu presupuesto es de ${dinero(c.presupuestoMes)} al mes; este mes cuenta del ${d0} al ${nd}.`;
  }
  abrirHoja(c.pasado ? `Cómo cerró ${mesTxt}` : `Cómo cierras ${mesTxt}`,
    el('div', { class: 'recibo' },
      kv(c.pasado ? 'Tu tope era' : 'Puedes gastar', dinero(c.maximo)),
      c.gastado || c.pasado ? kv(c.pasado ? 'Gastaste' : 'Ya gastaste', '−' + dinero(c.gastado)) : null,
      c.pasado ? null : kv(c.gastado ? 'Lo que queda de tu presupuesto' : 'Tu presupuesto', '−' + dinero(c.restante)),
      kv(c.final >= 0 ? 'Te sobra' : 'Te falta', dinero(Math.abs(c.final)), 'total', signo(c.final))),
    consejo && el('p', { class: 'nota' }, consejo),
    prorrateo && el('p', { class: 'nota' }, prorrateo),
    c.ritmo != null ? el('div', { class: 'etiquetas' }, el('span', { class: 'etq' + (c.ritmo > c.presupuesto ? ' malo' : '') }, icono('flame'), `A tu ritmo: ${dinero(c.ritmo)}`)) : null);
}

// Recuadro del mosaico: un número grande; el detalle, al tocarlo.
const mos = (ico, titulo, valor, sub, onclick, subCls) => el('button', { class: 'mos', type: 'button', onclick },
  el('span', { class: 'mos-cab' }, burbuja(ico, 'chica'), el('small', null, titulo)),
  el('b', null, valor), sub ? el('span', { class: 'mos-sub' + (subCls ? ' ' + subCls : '') }, sub) : null);

function vInicio() {
  const c = cierre(mesVista);
  const hoyMes = mesDe(hoyISO());
  const esActual = mesVista === hoyMes;
  const mesTxt = MESES[Number(mesVista.slice(5)) - 1];
  const nombre = preferencia('nombre');

  // Franja de color: el mes y lo que puedes gastar
  const verbo = c.pasado ? 'Pudiste gastar' : c.futuro ? 'Podrás gastar' : 'Puedes gastar';
  const ir = d => () => { mesVista = d ? sumarMes(mesVista, d) : hoyMes; render(); };
  // Este mes manda lo que hay hasta el próximo ingreso; en los demás, el tope del mes.
  const F = esActual ? flujo() : null;
  const conFlujo = F && F.prox;
  const grande = conFlujo
    ? { txt: F.libre >= 0 ? `Hasta el ${fechaCorta(F.prox.fecha)} tienes` : `Antes del ${fechaCorta(F.prox.fecha)} te faltan`, n: Math.abs(F.libre), abrir: () => hojaFlujo(F, c) }
    : { txt: verbo, n: c.maximo, abrir: () => hojaTope(c) };
  const porDia = conFlujo ? r2(Math.min(F.libre / F.hasta, c.porDia)) : c.porDia;
  const hero = el('section', { class: 'hero franja' },
    el('div', { class: 'hero-cab' },
      el('div', null, el('small', null, nombre ? `Hola, ${nombre}` : 'Hola'), el('h1', null, nombreMes(mesVista))),
      el('div', { class: 'mes-nav' },
        esActual ? null : el('button', { class: 'pill-hoy claro', type: 'button', onclick: ir(0) }, 'Hoy'),
        el('button', { class: 'redondo claro', type: 'button', 'aria-label': 'Mes anterior', onclick: ir(-1) }, icono('chevron-left')),
        el('button', { class: 'redondo claro', type: 'button', 'aria-label': 'Mes siguiente', onclick: ir(1) }, icono('chevron-right')))),
    el('button', { class: 'hero-btn', type: 'button', onclick: grande.abrir, 'aria-label': `${grande.txt}: ${dinero(grande.n)}. Ver de dónde sale.` },
      el('small', null, grande.txt, icono('info')),
      el('span', { class: 'hero-num' }, dinero(grande.n))),
    el('div', { class: 'medidor', role: 'img', 'aria-label': `Gastado ${dinero(c.gastado)} de ${dinero(c.maximo)}` },
      el('span', { style: `width:${c.maximo > 0 ? pct(c.gastado / c.maximo) : 100}%` })),
    el('div', { class: 'hero-pie' },
      el('span', null, c.queda >= 0 ? `Del mes te quedan ${dinero(c.queda)}` : `Pasaste el tope por ${dinero(-c.queda)}`),
      esActual ? (porDia > 0 ? el('span', null, `${dinero(porDia)} al día`) : null) : el('span', null, `Gastado ${dinero(c.gastado)}`)));

  const hoja = [];

  if (!S.plan.length && !S.movs.length) {
    hoja.push(el('button', { class: 'alerta-fila info', type: 'button', onclick: () => irA('ajustes') },
      icono('sparkles'), el('span', null, el('b', null, 'Para empezar'), el('small', null, 'Importa tu plan en Ajustes.')),
      icono('chevron-right', 'flecha')));
  }
  if (borrador) {
    const b = borrador.d;
    const monto = parseMonto(b.monto);
    hoja.push(el('button', { class: 'alerta-fila info', type: 'button', onclick: seguirBorrador },
      icono('clock'), el('span', null, el('b', null, 'Registro sin terminar'), el('small', null, [monto > 0 && dinero(monto), b.razon].filter(Boolean).join(' · ') || 'Toca para seguir')),
      icono('chevron-right', 'flecha')));
  }
  if (!preferencia('tema')) {
    hoja.push(el('section', { class: 'bloque' }, el('h2', null, 'Elige cómo se ve tu app'), selectorTemas()));
  }
  if (esActual) {
    const at = atrasados();
    if (at.length) {
      hoja.push(el('button', { class: 'alerta-fila malo', type: 'button', onclick: () => abrirItem(at[0]) },
        icono('triangle-alert'),
        el('span', null, el('b', null, at.length === 1 ? 'Un pago atrasado' : `${at.length} pagos atrasados`), el('small', null, at.map(x => x.it.nombre).join(' · '))),
        icono('chevron-right', 'flecha')));
    }
    if (F.bajo && F.bajo.saldo < -0.5 && S.plan.length) {
      hoja.push(el('button', { class: 'alerta-fila alerta', type: 'button', onclick: () => hojaFlujo(F, c) },
        icono('calendar-days'),
        el('span', null, el('b', null, `El ${fechaCorta(F.bajo.fecha)} te faltarían ${dinero0(-F.bajo.saldo)}`), el('small', null, 'Es tu día más bajo. Toca para verlo.')),
        icono('chevron-right', 'flecha')));
    }
    const ult = S.ultimoRespaldo ? Date.parse(S.ultimoRespaldo) : 0;
    if (S.movs.length && Date.now() - ult > 14 * 864e5) {
      hoja.push(el('button', { class: 'alerta-fila alerta', type: 'button', onclick: () => irA('ajustes') },
        icono('download'), el('span', null, el('b', null, 'Haz una copia de tus datos')), icono('chevron-right', 'flecha')));
    }
  }

  // Tu mes: cómo cierras y el gráfico
  if (S.plan.length || S.movs.length) {
    hoja.push(el('section', { class: 'bloque' },
      el('button', { class: 'bloque-cab', type: 'button', onclick: () => hojaCierre(c, mesTxt) },
        el('span', null,
          el('small', null, c.pasado ? `Así cerró ${mesTxt}` : `Así cierras ${mesTxt}`),
          el('b', { class: signo(c.final) }, c.final >= 0 ? `Te sobran ${dinero(c.final)}` : `Te faltan ${dinero(-c.final)}`)),
        icono('chevron-right', 'flecha')),
      graficoDelMes(c)));
  }

  // Mosaico: un número por tema; el detalle, al tocarlo
  const tiles = [];
  if (c.pagos.length) {
    const hechos = c.pagos.filter(x => x.estado === 'listo').length;
    const vencidos = c.pagos.filter(x => x.vencido).length;
    const prox = c.pagos.find(x => x.estado !== 'listo');
    tiles.push(mos('calendar-days', 'Pagos', `${hechos} de ${c.pagos.length}`,
      vencidos ? `${vencidos} atrasado${vencidos > 1 ? 's' : ''}` : prox ? `Próximo: ${fechaCorta(prox.fecha)}` : 'Todo pagado',
      () => abrirHoja(`Pagos e ingresos de ${mesTxt}`, el('div', { class: 'lista' }, c.items.map(filaItem))), vencidos ? 'negativo' : null));
  }
  const m = metaDelMes(mesVista);
  if (m && (m.a.metaExtra > 0 || m.a.metaTotal > 0)) {
    tiles.push(mos('flag', 'Tu meta', m.a.metaExtra > 0 ? `${dinero0(m.a.ganado)} de ${dinero0(m.a.metaExtra)}` : dinero0(m.a.metaTotal),
      m.q !== mesVista ? `Empieza en ${m.nombreQ}` : m.a.metaExtra > 0 ? `${dinero0(m.a.diario)} al día` : 'a tus tarjetas', () => hojaMeta(m)));
  }
  const cats = c.cats.filter(x => x.presupuesto > 0 || x.gastado > 0);
  if (cats.length) {
    tiles.push(mos('shopping-cart', 'Gastos', dinero0(c.gastado), `de ${dinero0(c.presupuesto)}`,
      () => abrirHoja(`Gastos de ${mesTxt}`,
        cats.map(x => el('div', { class: 'cat-fila' }, burbuja(iconoCat(x.c), 'chica'),
          el('div', { class: 'fila-txt' },
            el('div', { class: 'cat-cab' }, el('span', null, x.c.nombre), el('span', null, `${dinero(x.gastado)} de ${dinero(x.presupuesto)}`)),
            barrita(x.presupuesto > 0 ? x.gastado / x.presupuesto : 1, x.gastado > x.presupuesto)))),
        c.ritmo != null ? el('div', { class: 'etiquetas' }, el('span', { class: 'etq' + (c.ritmo > c.presupuesto ? ' malo' : '') }, icono('flame'), `A tu ritmo: ${dinero(c.ritmo)}`)) : null),
      c.gastado > c.presupuesto ? 'negativo' : null));
  }
  const disponibles = S.cuentas.filter(x => x.tipo === 'banco' || x.tipo === 'efectivo');
  const ahorros = S.cuentas.filter(x => x.tipo === 'ahorro');
  if (disponibles.length || ahorros.length) {
    tiles.push(mos('wallet', 'Disponible', dinero0(suma(disponibles, saldoCuenta)), `${disponibles.length + ahorros.length} cuentas`,
      () => abrirHoja('Tus cuentas hoy', el('div', { class: 'lista' }, [...disponibles, ...ahorros].map(x => fila({ ico: ICONO_CUENTA[x.tipo], titulo: x.nombre, monto: dinero(saldoCuenta(x)) }))))));
  }
  const tarjetas = S.cuentas.filter(x => x.tipo === 'tarjeta');
  if (tarjetas.length || S.deudas.length) {
    const deudaTotal = r2(suma(tarjetas, saldoCuenta) + suma(S.deudas, d => saldoDeuda(d).saldo));
    tiles.push(mos('landmark', 'Lo que debes', dinero0(deudaTotal), 'tarjetas y préstamos',
      () => abrirHoja('Lo que debes',
        el('div', { class: 'lista' },
          tarjetas.map(x => fila({ ico: 'credit-card', titulo: x.nombre, sub: 'Tarjeta de crédito', monto: dinero(saldoCuenta(x)) })),
          S.deudas.map(d => {
            const sd = saldoDeuda(d);
            const pl = planillaDe(d);
            const sub = pl ? `Por planilla: ${dinero(pl.monto)} al mes` : sd.pagado ? `Pagaste ${dinero(sd.pagado)}` : `Saldo al ${fechaCorta(d.fecha)}`;
            return fila({ ico: 'landmark', titulo: d.nombre, sub, monto: dinero(sd.saldo) });
          })),
        el('p', { class: 'nota' }, 'Los préstamos son un estimado. Actualiza los saldos cuando cuadres con el banco.'))));
  }
  if (S.metas.length) {
    const pr = progresoMeta(S.metas[0]);
    tiles.push(mos('piggy-bank', 'Metas', `${pct(pr.pct)} %`, S.metas[0].nombre,
      () => abrirHoja('Metas', S.metas.map(mt => {
        const p2 = progresoMeta(mt);
        return el('div', { class: 'cat-fila' }, burbuja(mt.tipo === 'deuda' ? 'target' : 'piggy-bank', 'chica'),
          el('div', { class: 'fila-txt' },
            el('div', { class: 'cat-cab' }, el('span', null, mt.nombre), el('span', null, `${pct(p2.pct)} %`)),
            barrita(p2.pct), el('small', null, p2.texto)));
      }))));
  }
  if (tiles.length) hoja.push(el('div', { class: 'mosaico' }, tiles));

  // Últimos movimientos
  const ultimos = [...S.movs].sort((a, b) => b.fecha.localeCompare(a.fecha)).slice(0, 3);
  if (ultimos.length) {
    hoja.push(el('section', { class: 'bloque' },
      el('div', { class: 'sec-tit' }, el('h2', null, 'Últimos movimientos'), el('button', { class: 'enlace', type: 'button', onclick: () => irA('movs') }, 'Ver todos')),
      el('div', { class: 'lista' }, ultimos.map(filaMov))));
  }

  return [hero, el('div', { class: 'hoja-inicio' }, hoja)];
}

// ---------- Movimientos ----------
let filtro = '';
function vMovs() {
  const f = filtro.trim().toLowerCase();
  const orden = (a, b) => b.fecha.localeCompare(a.fecha);
  const movs = S.movs.filter(m => mesDe(m.fecha) === mesVista).sort(orden);
  // Al buscar se miran todos los meses.
  const vistos = f ? S.movs.filter(m => [m.razon, nombreDe(S.categorias, m.categoria), nombreDe(S.cuentas, m.cuenta), String(m.monto), ...(m.items || []).map(i => i.nombre)].join(' ').toLowerCase().includes(f)).sort(orden) : movs;
  const sinCuadrar = movs.filter(m => !m.ok).length;
  const buscar = el('input', { type: 'search', placeholder: 'Buscar en todos los meses', 'aria-label': 'Buscar movimientos' });
  buscar.value = filtro;
  buscar.addEventListener('input', e => {
    filtro = e.target.value;
    const pos = e.target.selectionStart;
    render();
    const nuevo = vista.querySelector('input[type=search]');
    nuevo.focus();
    nuevo.setSelectionRange(pos, pos);
  });
  // Agrupados por día, con lo gastado ese día a la derecha.
  const grupos = [];
  let dia = '';
  for (const m of vistos) {
    const d = m.fecha.slice(0, 10);
    if (d !== dia) {
      dia = d;
      const delDia = vistos.filter(x => x.fecha.slice(0, 10) === d);
      const gastado = suma(delDia.filter(x => x.tipo === 'gasto'), x => x.monto);
      const entro = suma(delDia.filter(x => x.tipo === 'ingreso'), x => x.monto);
      grupos.push(el('div', { class: 'dia' }, el('span', null, fechaCorta(d) + (d.slice(0, 4) !== hoyISO().slice(0, 4) ? ` ${d.slice(0, 4)}` : '')),
        el('span', { class: 'dia-total' },
          entro ? el('span', { class: 'ingreso' }, '+' + dinero(entro)) : null,
          gastado ? el('span', null, '−' + dinero(gastado)) : null)));
    }
    grupos.push(filaMov(m));
  }
  return [
    cabecera('Movimientos', f ? 'En todos los meses' : nombreMes(mesVista), !f),
    buscar,
    el('div', { class: 'etiquetas', style: 'margin-top:0' },
      f ? [el('span', { class: 'etq' }, icono('list-checks'), `${vistos.length} encontrados`),
        el('span', { class: 'etq' }, icono('receipt'), `Gasto: ${dinero(suma(vistos.filter(m => m.tipo === 'gasto'), m => m.monto))}`)]
        : [el('span', { class: 'etq' }, icono('list-checks'), `${movs.length} movimientos`),
          el('span', { class: 'etq' + (sinCuadrar ? '' : ' bien') }, icono('circle-check'), `${sinCuadrar} sin cuadrar`)]),
    seccion(null, vistos.length ? el('div', { class: 'lista' }, grupos) : el('p', { class: 'vacio' }, f ? 'Nada coincide.' : 'Sin movimientos en este mes. Toca + para registrar uno.')),
  ];
}

// ---------- Fotos de los movimientos ----------
// Se guardan en el teléfono (IndexedDB), aparte de los datos: pesan más de lo que cabe en localStorage.
const FOTOS = (() => {
  let db = null;
  const abrir = () => db || (db = new Promise((ok, mal) => {
    const r = indexedDB.open(KEY + ':fotos', 1);
    r.onupgradeneeded = () => r.result.createObjectStore('fotos');
    r.onsuccess = () => ok(r.result);
    r.onerror = () => { db = null; mal(r.error); };
  }));
  const con = async (modo, fn) => {
    const d = await abrir();
    return new Promise((ok, mal) => {
      const t = d.transaction('fotos', modo);
      const res = fn(t.objectStore('fotos'));
      t.oncomplete = () => ok(typeof res === 'function' ? res() : res && res.result);
      t.onerror = () => mal(t.error);
    });
  };
  return {
    leer: id => con('readonly', st => st.get(id)),
    guardar: (id, blob) => con('readwrite', st => st.put(blob, id)),
    claves: () => con('readonly', st => st.getAllKeys()),
    borrar: id => con('readwrite', st => st.delete(id)),
    todas: () => con('readonly', st => { const k = st.getAllKeys(), v = st.getAll(); return () => k.result.map((id, i) => [id, v.result[i]]); }),
  };
})();

// Achica la foto (lado mayor de 1600 px, JPEG) para que no llene el teléfono.
async function comprimirFoto(file) {
  let img = await createImageBitmap(file, { imageOrientation: 'from-image' }).catch(() => null);
  if (!img) {
    img = await new Promise((ok, mal) => { const i = new Image(); i.onload = () => ok(i); i.onerror = mal; i.src = URL.createObjectURL(file); });
  }
  const k = Math.min(1, 1600 / Math.max(img.width, img.height));
  const c = document.createElement('canvas');
  c.width = Math.round(img.width * k);
  c.height = Math.round(img.height * k);
  c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
  return new Promise(ok => c.toBlob(ok, 'image/jpeg', 0.72));
}

// La foto a pantalla completa, en su propia capa encima del formulario.
function verFoto(url) {
  const v = el('dialog', { class: 'visor' },
    el('img', { src: url, alt: 'Foto del movimiento' }),
    el('button', { class: 'redondo visor-x', type: 'button', 'aria-label': 'Cerrar foto', onclick: () => v.close() }, icono('x')));
  v.addEventListener('click', e => { if (e.target === v || e.target.tagName === 'IMG') v.close(); });
  v.addEventListener('close', () => v.remove());
  document.body.append(v);
  v.showModal();
}

// Cámara dentro de la app: así el teléfono no la cierra por abrir otra. Si no se puede, `otra` abre la del teléfono.
async function tomarFoto(alTomar, otra) {
  if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) return otra();
  let flujo;
  try {
    flujo = await navigator.mediaDevices.getUserMedia({ audio: false, video: { facingMode: { ideal: 'environment' }, width: { ideal: 1920 }, height: { ideal: 1080 } } });
  } catch (e) {
    toast(e.name === 'NotAllowedError' ? 'Falta el permiso de la cámara' : 'No se pudo abrir la cámara');
    return otra();
  }
  const video = el('video', { autoplay: true, playsinline: true });
  video.muted = true;
  video.srcObject = flujo;
  const disparar = el('button', { class: 'disparador', type: 'button', 'aria-label': 'Tomar foto', onclick: async () => {
    if (!video.videoWidth) return;
    disparar.disabled = true;
    const c = document.createElement('canvas');
    c.width = video.videoWidth;
    c.height = video.videoHeight;
    c.getContext('2d').drawImage(video, 0, 0);
    try { alTomar(await comprimirFoto(await new Promise(ok => c.toBlob(ok, 'image/jpeg', 0.92)))); } catch (e) { toast('No se pudo tomar la foto'); }
    v.close();
  } });
  const v = el('dialog', { class: 'visor camara' }, video, disparar,
    el('button', { class: 'redondo visor-x', type: 'button', 'aria-label': 'Cerrar cámara', onclick: () => v.close() }, icono('x')));
  const alSalir = () => { if (document.hidden) v.close(); };
  document.addEventListener('visibilitychange', alSalir);
  v.addEventListener('close', () => {
    flujo.getTracks().forEach(t => t.stop());
    document.removeEventListener('visibilitychange', alSalir);
    v.remove();
  });
  document.body.append(v);
  v.showModal();
}

const aDataURL = blob => new Promise((ok, mal) => { const r = new FileReader(); r.onload = () => ok(r.result); r.onerror = mal; r.readAsDataURL(blob); });

// ---------- formularios ----------
function abrirDialogo(titulo, cuerpo, acciones) {
  const form = el('form', { class: 'form', novalidate: true }, el('div', { class: 'agarre' }), el('h2', null, titulo), cuerpo, el('div', { class: 'acciones' }, acciones));
  dlg.replaceChildren(form);
  if (!dlg.open) dlg.showModal();
  dlg.scrollTop = 0;
  dlg.focus(); // que no quede marcado el primer botón
  return form;
}

const campo = (l, control, ayuda) => el('div', { class: 'campo' }, el('span', null, l), control, ayuda ? el('small', null, ayuda) : null);
const chips = (name, ops, val) => el('div', { class: 'chips', role: 'radiogroup' },
  ops.map(([v, t, ico]) => el('label', null, el('input', { type: 'radio', name, value: v, checked: v === val }), el('span', null, ico ? icono(ico) : null, t))));
// Cuadrícula de opciones con ícono (categorías)
const rejilla = (name, ops, val) => el('div', { class: 'rejilla', role: 'radiogroup' },
  ops.map(([v, t, ico]) => el('label', null, el('input', { type: 'radio', name, value: v, checked: v === val, 'aria-label': t }),
    el('span', { class: 'opcion' }, burbuja(ico), el('small', null, t)))));
const sel = (name, ops, val) => el('select', { name }, ops.map(([v, t]) => el('option', { value: v, selected: String(v) === String(val ?? '') }, t)));
const cerrar = () => dlg.close();

// Cambios sin guardar en la hoja abierta. Un registro nuevo no los pierde: queda en borrador.
let cambios = false;
const puedeSalir = () => !cambios || !!borrador || confirm('¿Salir sin guardar el cambio?');

// Bajar la hoja con el dedo para cerrarla. Si su contenido está desplazado, primero se desplaza.
function deslizarParaCerrar() {
  let ini = null, dy = 0, arrastro = false;
  const empezar = (x, y, t) => {
    arrastro = false;
    dy = 0;
    ini = dlg.scrollTop > 0 || t === dlg || t.closest('input, textarea, select') ? null : { x, y, t: Date.now() };
  };
  const mover = (x, y, e) => {
    if (!ini) return;
    dy = y - ini.y;
    if (!arrastro) {
      if (Math.abs(dy) < 8 && Math.abs(x - ini.x) < 8) return;
      if (dy <= Math.abs(x - ini.x)) { ini = null; return; }
      arrastro = true;
      dlg.style.transition = 'none';
    }
    if (e.cancelable) e.preventDefault();
    dlg.style.transform = `translateY(${Math.max(0, dy)}px)`;
  };
  const soltar = cancelado => {
    if (!ini || !arrastro) { ini = null; return; }
    const rapido = dy > 40 && dy / (Date.now() - ini.t) > 0.6;
    ini = null;
    dlg.style.transition = 'transform .18s ease-out';
    if (!cancelado && (dy > 110 || rapido) && puedeSalir()) {
      dlg.style.transform = 'translateY(100%)';
      setTimeout(cerrar, 180);
    } else dlg.style.transform = '';
    setTimeout(() => { arrastro = false; }, 0);
  };
  dlg.addEventListener('touchstart', e => { if (e.touches.length === 1) empezar(e.touches[0].clientX, e.touches[0].clientY, e.target); else soltar(true); }, { passive: true });
  dlg.addEventListener('touchmove', e => mover(e.touches[0].clientX, e.touches[0].clientY, e), { passive: false });
  dlg.addEventListener('touchend', () => soltar(false));
  dlg.addEventListener('touchcancel', () => soltar(true));
  // Con el ratón, para usarla en la computadora
  dlg.addEventListener('mousedown', e => { if (e.button === 0) empezar(e.clientX, e.clientY, e.target); });
  window.addEventListener('mousemove', e => mover(e.clientX, e.clientY, e));
  window.addEventListener('mouseup', () => soltar(false));
  // Soltar después de arrastrar no cuenta como toque.
  dlg.addEventListener('click', e => { if (arrastro) { e.stopImmediatePropagation(); e.preventDefault(); } }, true);
  dlg.addEventListener('close', () => { cambios = false; dlg.style.transition = ''; dlg.style.transform = ''; });
  dlg.addEventListener('input', () => { cambios = true; });
}

// Cuida un campo de dinero: al tocarlo se selecciona todo (lo que escribes reemplaza lo anterior),
// solo acepta un número con dos decimales y, si cambia, muestra cuánto era antes.
function cuidarDinero(c, antes) {
  c.addEventListener('focus', () => {
    c.select();
    const v = c.value;
    // El toque puede quitar la selección: se repite, salvo que ya hayas empezado a escribir.
    setTimeout(() => { if (c.value === v && document.activeElement === c) c.select(); }, 0);
  });
  const nota = el('small', { class: 'antes', hidden: true });
  c.addEventListener('input', () => {
    let v = c.value.replace(/[^\d.,-]/g, '');
    v = v.includes(',') && v.includes('.') ? v.replace(/,/g, '') : v.replace(/,/g, '.');
    const m = v.match(/^-?\d*(\.\d{0,2})?/);
    v = m ? m[0] : '';
    if (v !== c.value) c.value = v;
    const n = parseMonto(v);
    nota.hidden = !(Number(antes) > 0) || n === Number(antes);
    nota.textContent = nota.hidden ? '' : `Antes: ${dinero(Number(antes))}`;
  });
  return nota;
}

// Detalle de solo lectura: cada renglón abre únicamente ese dato para cambiarlo.
const renglon = (k, v, onclick) => el('button', { class: 'renglon', type: 'button', onclick },
  el('span', null, k), el('b', null, v || '—'), icono('chevron-right', 'flecha'));
function abrirDetalle(titulo, grande, renglones, alBorrar) {
  cambios = false;
  abrirDialogo(titulo, [grande, el('div', { class: 'renglones' }, renglones)], [
    el('button', { class: 'boton peligro', type: 'button', onclick: alBorrar }, 'Borrar'),
    el('button', { class: 'boton primario', type: 'button', onclick: cerrar }, 'Listo')]);
}

function verMov(m) {
  const ed = k => () => abrirMov(m, null, k);
  const it = porId(S.plan, m.plan);
  const items = m.items || [];
  const destino = nombreDe(S.cuentas, m.destino) || nombreDe(S.deudas, m.deuda);
  abrirDetalle(m.razon || nombreDe(S.categorias, m.categoria) || ETIQUETA_TIPO[m.tipo],
    el('button', { class: 'monto-ver', type: 'button', onclick: ed('monto'), 'aria-label': `Monto ${dinero(m.monto)}. Cambiar.` },
      el('b', null, dinero(m.monto)),
      items.length ? el('span', { class: 'items-ver' }, items.map(i => el('span', null, el('span', null, i.nombre || 'Sin nombre'), el('span', null, dinero(i.monto))))) : null,
      el('small', null, items.length ? 'Toca para cambiar los ítems' : 'Toca para cambiar el monto')),
    [
      renglon('Tipo', ETIQUETA_TIPO[m.tipo], ed('tipo')),
      m.tipo === 'transferencia' ? null : renglon('Categoría', nombreDe(S.categorias, m.categoria), ed('categoria')),
      renglon('Cuenta', nombreDe(S.cuentas, m.cuenta) + (destino ? ` → ${destino}` : ''), ed('cuenta')),
      m.tipo === 'pago' || m.tipo === 'ingreso' ? renglon('Del plan', it ? `${it.nombre}, ${nombreMes(m.periodo).toLowerCase()}` : 'No', ed('plan')) : null,
      it && (m.completo || (itemsDelMes(m.periodo).find(x => x.it.id === it.id) || {}).falta > 0) ? renglon('Dado por completo', m.completo ? 'Sí' : 'No', ed('completo')) : null,
      renglon('Descripción', m.razon, ed('razon')),
      renglon('Fecha', `${fechaCorta(m.fecha)}, ${m.fecha.slice(11, 16)}`, ed('fecha')),
      renglon('Foto', m.foto ? 'Ver o cambiar' : 'Agregar', ed('foto')),
      renglon('Cuadrado con el banco', m.ok ? 'Sí' : 'No', ed('ok')),
    ],
    () => {
      if (!confirm(`¿Borrar este movimiento de ${dinero(m.monto)}?`)) return;
      conDeshacer('Borrado', () => { S.movs = S.movs.filter(x => x !== m); });
    });
}

const seguirBorrador = () => abrirMov(null, { borrador });

function aplicarPlan(d, it, p) {
  const x = itemsDelMes(p).find(y => y.it.id === it.id);
  d.plan = it.id;
  d.periodo = p;
  d.tipo = it.tipo;
  d.monto = x && x.falta > 0 ? x.falta : it.monto;
  d.categoria = it.categoria || d.categoria;
  d.cuenta = it.cuenta || d.cuenta;
  d.destino = it.destino || '';
  d.deuda = it.deuda || '';
  if (!d.razon) d.razon = it.nombre;
}

function opcionesPlan(d) {
  const base = d.periodo || mesDe(d.fecha || ahora());
  const ops = [];
  for (const p of [sumarMes(base, -1), base, sumarMes(base, 1)]) {
    for (const x of itemsDelMes(p)) {
      if (x.it.tipo !== d.tipo || x.it.planilla) continue;
      const elegido = x.it.id === d.plan && p === d.periodo;
      if (x.estado === 'listo' && !elegido) continue;
      ops.push([`${x.it.id}|${p}`, `${x.it.nombre} · ${fechaCorta(x.fecha)} · ${x.estado === 'listo' ? 'listo' : 'falta ' + dinero(x.falta)}`]);
    }
  }
  return ops;
}

// Gastos que se repiten (dos veces o más en 60 días), con su último monto.
function frecuentes() {
  const desde = sumarDias(hoyISO(), -60);
  const g = new Map();
  for (const m of S.movs) {
    if (m.tipo !== 'gasto' || m.fecha.slice(0, 10) < desde || (m.items || []).length) continue;
    const k = `${m.categoria}|${(m.razon || '').toLowerCase()}`;
    const x = g.get(k) || { n: 0, m };
    x.n++;
    if (m.fecha >= x.m.fecha) x.m = m;
    g.set(k, x);
  }
  return [...g.values()].filter(x => x.n > 1).sort((a, b) => b.n - a.n).slice(0, 4).map(x => x.m);
}
// Las categorías más usadas en 60 días van primero.
function porUso(cats) {
  const desde = sumarDias(hoyISO(), -60);
  const n = {};
  for (const m of S.movs) if (m.fecha.slice(0, 10) >= desde) n[m.categoria] = (n[m.categoria] || 0) + 1;
  return [...cats].sort((a, b) => (n[b.id] || 0) - (n[a.id] || 0));
}

// Registrar uno nuevo, o cambiar un solo dato (`solo`) de uno que ya existe. Con solo = 'tipo' sale el formulario completo.
function abrirMov(mov, preset, solo) {
  const nuevo = !mov;
  const { planItem, periodo, borrador: previo, ...resto } = preset || {};
  if (nuevo && !previo && borrador) {
    if (!confirm('Tienes un registro sin terminar. ¿Descartarlo y empezar otro?')) return seguirBorrador();
    quitarBorrador();
  }
  const id = mov ? mov.id : previo ? previo.id : uid();
  const con = k => !solo || solo === 'tipo' || solo === k;
  const cuentaUsual = localStorage.getItem(KEY + ':cuenta');
  const d = mov ? { ...mov } : previo ? { ...previo.d } : {
    tipo: 'gasto', monto: '', fecha: ahora(), razon: '', categoria: '', destino: '', deuda: '', plan: '', periodo: '', ok: false,
    cuenta: porId(S.cuentas, cuentaUsual) ? cuentaUsual : (S.cuentas.find(c => c.tipo === 'banco') || S.cuentas[0] || {}).id || '',
    ...resto,
  };
  d.items = (d.items || []).map(i => ({ ...i }));
  if (planItem) aplicarPlan(d, planItem, periodo);
  let todasCats = false;
  // Borrador: se guarda con cada cambio mientras registras, y se quita al guardar o descartar.
  let sucio = !!previo;
  const anotar = () => { cambios = true; if (nuevo) { sucio = true; guardarBorrador({ id, d: { ...d } }); } };
  // Foto: undefined = sin cambios; null = se quitó; Blob = nueva.
  let fotoNueva;
  let urlFoto = null;
  let fotoFalta = false;
  if (mov && mov.foto) {
    FOTOS.leer(mov.id).then(b => {
      if (fotoNueva !== undefined) return;
      if (b) urlFoto = URL.createObjectURL(b); else fotoFalta = true;
      pintarFoto();
    }).catch(() => { fotoFalta = true; pintarFoto(); });
  }
  if (previo && d.conFoto) {
    FOTOS.leer(BORRADOR_FOTO).then(b => { if (b && fotoNueva === undefined) { fotoNueva = b; urlFoto = URL.createObjectURL(b); pintarFoto(); } }).catch(() => {});
  }
  function ponerFoto(blob) {
    fotoNueva = blob;
    if (urlFoto) URL.revokeObjectURL(urlFoto);
    urlFoto = blob ? URL.createObjectURL(blob) : null;
    if (nuevo) {
      d.conFoto = !!blob;
      (blob ? FOTOS.guardar(BORRADOR_FOTO, blob) : FOTOS.borrar(BORRADOR_FOTO)).catch(() => {});
      anotar();
    }
    pintarFoto();
  }
  let cajaFoto = null;
  function pintarFoto() {
    if (!cajaFoto) return;
    const entrada = camara => {
      const e = el('input', { type: 'file', accept: 'image/*', capture: camara ? 'environment' : null, hidden: true });
      e.addEventListener('change', async () => {
        const f = e.files[0];
        if (!f) return;
        try { ponerFoto(await comprimirFoto(f)); } catch (err) { toast('No se pudo leer esa foto'); }
      });
      return e;
    };
    const elegir = entrada(false), captura = entrada(true);
    const botones = [
      el('button', { class: 'foto-agregar', type: 'button', onclick: () => tomarFoto(ponerFoto, () => captura.click()) }, icono('camera'), 'Tomar foto'),
      el('button', { class: 'foto-agregar', type: 'button', onclick: () => elegir.click() }, 'Elegir de la galería'), elegir, captura];
    const hayFoto = urlFoto && fotoNueva !== null;
    const tieneSinCargar = !hayFoto && mov && mov.foto && fotoNueva === undefined && !fotoFalta;
    cajaFoto.replaceChildren(hayFoto
      ? el('div', { class: 'foto-fila' },
        el('button', { class: 'foto-mini', type: 'button', onclick: () => verFoto(urlFoto), 'aria-label': 'Ver foto' }, el('img', { src: urlFoto, alt: '' })),
        el('button', { class: 'boton peligro', type: 'button', onclick: () => ponerFoto(null) }, 'Quitar foto'))
      : tieneSinCargar
        ? el('p', { class: 'nota' }, 'Cargando foto…')
        : el('div', { class: 'foto-botones' }, botones));
  }

  function leer(form) {
    const fd = new FormData(form);
    for (const k of ['monto', 'fecha', 'razon', 'categoria', 'cuenta', 'destino', 'deuda']) if (fd.has(k)) d[k] = fd.get(k);
    if (form.querySelector('[name=completo]')) d.completo = fd.get('completo') === 'on';
    if (form.querySelector('[name=ok]')) d.ok = fd.get('ok') === 'on';
  }

  // Compra por líneas: cada ítem con su monto; el total se suma solo.
  function editorItems() {
    const total = el('b', null);
    const caja = el('div', { class: 'items' });
    const sumar = () => {
      d.monto = suma(d.items, i => parseMonto(i.monto) || 0);
      total.textContent = dinero(d.monto);
    };
    const pintar = foco => {
      caja.replaceChildren(...d.items.map((it, i) => {
        const n = el('input', { type: 'text', placeholder: 'Ítem', autocomplete: 'off', 'aria-label': `Ítem ${i + 1}`, maxlength: 80 });
        n.value = it.nombre;
        n.addEventListener('input', () => { it.nombre = n.value; });
        const v = el('input', { type: 'text', inputmode: 'decimal', placeholder: '0.00', autocomplete: 'off', 'aria-label': `Monto del ítem ${i + 1}` });
        v.value = typeof it.monto === 'number' ? it.monto.toFixed(2) : it.monto;
        cuidarDinero(v);
        v.addEventListener('input', () => { it.monto = v.value; sumar(); });
        n.addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); v.focus(); } });
        v.addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); agregar(); } });
        return el('div', { class: 'item' }, n, v, el('button', { class: 'item-x', type: 'button', 'aria-label': `Quitar ítem ${i + 1}`, onclick: () => {
          d.items.splice(i, 1);
          sumar();
          anotar();
          if (d.items.length) pintar(); else { d.monto = ''; construir(); }
        } }, icono('x')));
      }));
      if (foco) caja.lastChild.querySelector('input').focus();
    };
    const agregar = () => { d.items.push({ nombre: '', monto: '' }); anotar(); pintar(true); };
    sumar();
    pintar();
    return el('div', { class: 'items-zona' }, caja,
      el('button', { class: 'foto-agregar', type: 'button', onclick: agregar }, icono('plus'), 'Agregar ítem'),
      el('div', { class: 'items-total' }, el('span', null, 'Total'), total),
      mov ? el('small', { class: 'antes' }, `Antes: ${dinero(mov.monto)}`) : null);
  }

  function construir() {
    const tipos = [['gasto', 'Gasto'], ['ingreso', 'Ingreso'], ['pago', 'Pago'], ['transferencia', 'Mover']];
    const seg = el('div', { class: 'segmento', role: 'radiogroup', 'aria-label': 'Tipo' }, tipos.map(([v, t]) => el('label', null,
      el('input', {
        type: 'radio', name: 'tipo', value: v, checked: d.tipo === v,
        onchange: () => {
          leer(form);
          d.tipo = v;
          const it = porId(S.plan, d.plan);
          if (it && it.tipo !== v) { d.plan = ''; d.periodo = ''; }
          construir();
        },
      }),
      el('span', null, t))));
    const porItems = d.tipo === 'gasto' && d.items.length > 0;
    let monto = null;
    const partes = con('tipo') ? [seg] : [];
    const repetir = nuevo && d.tipo === 'gasto' && !porItems && !d.monto ? frecuentes() : [];
    if (repetir.length) {
      partes.push(el('div', { class: 'repetir', role: 'group', 'aria-label': 'Repetir un gasto' }, repetir.map(m => el('button', { type: 'button', onclick: () => {
        Object.assign(d, { monto: m.monto, categoria: m.categoria, cuenta: m.cuenta, razon: m.razon });
        anotar();
        construir();
      } }, icono(iconoMov(m)), el('span', null, m.razon || nombreDe(S.categorias, m.categoria)), el('b', null, dinero(m.monto))))));
    }
    if (con('monto') && porItems) partes.push(editorItems());
    else if (con('monto')) {
      monto = el('input', { name: 'monto', class: 'monto-input', type: 'text', inputmode: 'decimal', placeholder: '0.00', autocomplete: 'off', 'aria-label': 'Monto' });
      monto.value = d.monto === '' || d.monto == null ? '' : typeof d.monto === 'number' ? d.monto.toFixed(2) : String(d.monto);
      const antes = cuidarDinero(monto, mov && mov.monto);
      // El campo mide lo que su texto: así el número queda centrado y el cursor no cae encima del 0.00.
      const medir = () => { monto.style.width = `${Math.max(4, (monto.value || '0.00').length) + 0.5}ch`; };
      monto.addEventListener('input', medir);
      medir();
      partes.push(el('div', { class: 'monto-zona' },
        el('div', { class: 'monto-caja', onclick: e => { if (e.target !== monto) monto.focus(); } }, el('span', null, '$'), monto), antes,
        d.tipo === 'gasto' ? el('button', { class: 'enlace', type: 'button', onclick: () => {
          leer(form);
          d.items = [{ nombre: '', monto: d.monto }];
          anotar();
          construir();
          dlg.querySelector('.item input').focus();
        } }, 'Separar por ítems') : null));
    }

    if (con('plan') && (d.tipo === 'ingreso' || d.tipo === 'pago')) {
      const ops = opcionesPlan(d);
      if (ops.length) {
        const s = sel('plan', [['', '— No es del plan —'], ...ops], d.plan ? `${d.plan}|${d.periodo}` : '');
        s.addEventListener('change', e => {
          leer(form);
          const [id, p] = e.target.value.split('|');
          const it = porId(S.plan, id);
          if (!it) { d.plan = ''; d.periodo = ''; }
          else if (nuevo) aplicarPlan(d, it, p);
          else { d.plan = id; d.periodo = p; d.destino = it.destino || ''; d.deuda = it.deuda || ''; } // uno ya registrado conserva su monto
          anotar();
          construir();
        });
        partes.push(campo('¿Es uno del plan?', s));
      } else if (solo === 'plan') partes.push(el('p', { class: 'nota' }, 'No hay nada del plan pendiente en estas fechas.'));
    }
    const tipoCat = { gasto: 'gasto', pago: 'fijo', ingreso: 'ingreso' }[d.tipo];
    const cats = S.categorias.filter(c => c.tipo === tipoCat);
    if (con('categoria') && cats.length) {
      const orden = nuevo ? porUso(cats) : cats;
      const cortas = nuevo && !todasCats && cats.length > 7 ? orden.slice(0, 6) : orden;
      const elegida = porId(cats, d.categoria);
      if (elegida && !cortas.includes(elegida)) cortas[cortas.length - 1] = elegida;
      partes.push(campo('Categoría', el('div', null, rejilla('categoria', cortas.map(c => [c.id, c.nombre, iconoCat(c)]), d.categoria),
        cortas.length < cats.length ? el('button', { class: 'enlace', type: 'button', onclick: () => { leer(form); todasCats = true; construir(); } }, `Ver las ${cats.length} categorías`) : null)));
    }
    const ctas = S.cuentas.filter(c => (d.tipo === 'gasto' ? true : c.tipo !== 'tarjeta'));
    const lCuenta = { gasto: 'Con qué pagaste', ingreso: 'A dónde entró', pago: 'De dónde salió', transferencia: 'Desde' }[d.tipo];
    if (con('cuenta')) partes.push(campo(lCuenta, chips('cuenta', ctas.map(c => [c.id, c.nombre, ICONO_CUENTA[c.tipo]]), d.cuenta)));
    if (con('cuenta') && d.tipo === 'transferencia') {
      partes.push(campo('Hacia', chips('destino', S.cuentas.filter(c => c.tipo !== 'tarjeta').map(c => [c.id, c.nombre, ICONO_CUENTA[c.tipo]]), d.destino),
        'Por ejemplo, un retiro del cajero es mover de tu cuenta al efectivo.'));
    }
    if (con('cuenta') && d.tipo === 'pago') {
      const tj = S.cuentas.filter(c => c.tipo === 'tarjeta');
      if (tj.length) partes.push(campo('¿Pagas una tarjeta?', sel('destino', [['', 'No'], ...tj.map(c => [c.id, c.nombre])], d.destino)));
      if (S.deudas.length) partes.push(campo('¿Abona a un préstamo?', sel('deuda', [['', 'No'], ...S.deudas.map(x => [x.id, x.nombre])], d.deuda)));
    }
    if (con('completo') && d.plan && (d.tipo === 'pago' || d.tipo === 'ingreso')) {
      partes.push(el('div', { class: 'campo' },
        el('label', { class: 'check' }, el('input', { type: 'checkbox', name: 'completo', checked: !!d.completo }), d.tipo === 'ingreso' ? 'Llegó completo' : 'Quedó pagado completo'),
        el('small', null, 'Márcalo si fue menos de lo planeado y ya no falta nada.')));
    }
    const razon = el('textarea', { name: 'razon', rows: 2, placeholder: '¿Para qué fue?', class: 'crece', maxlength: 500 });
    razon.value = d.razon || '';
    const ajustar = () => { razon.style.height = 'auto'; razon.style.height = Math.min(razon.scrollHeight + 2, 180) + 'px'; };
    razon.addEventListener('input', ajustar);
    requestAnimationFrame(ajustar);
    if (con('razon')) partes.push(campo('Descripción', razon));
    cajaFoto = el('div', { class: 'foto-caja' });
    pintarFoto();
    if (con('foto')) partes.push(campo('Foto', cajaFoto));
    const fecha = el('input', { name: 'fecha', type: 'datetime-local' });
    fecha.value = d.fecha;
    if (con('fecha')) partes.push(campo('Fecha y hora', fecha));
    if (!nuevo && con('ok')) partes.push(el('label', { class: 'check' }, el('input', { type: 'checkbox', name: 'ok', checked: !!d.ok }), 'Ya lo cuadré con el banco'));

    const TITULO = { tipo: 'Cambiar movimiento', monto: 'Cambiar monto', categoria: 'Cambiar categoría', cuenta: 'Cambiar cuenta', plan: 'Cambiar plan', razon: 'Cambiar descripción', fecha: 'Cambiar fecha', foto: 'Foto', ok: 'Cuadre', completo: 'Pago o ingreso completo' };
    const form = abrirDialogo(nuevo ? 'Nuevo movimiento' : TITULO[solo] || 'Editar movimiento', partes, [
      nuevo
        ? el('button', { class: 'boton', type: 'button', onclick: descartar }, 'Descartar')
        : el('button', { class: 'boton', type: 'button', onclick: () => verMov(mov) }, 'Cancelar'),
      el('button', { class: 'boton primario', type: 'submit' }, 'Guardar')]);
    form.addEventListener('submit', e => { e.preventDefault(); guardarMov(form); });
    form.addEventListener('input', () => { leer(form); anotar(); });
    if (monto && (solo === 'monto' || (nuevo && monto.value === ''))) setTimeout(() => monto.focus(), 60);
  }

  function descartar() {
    if (sucio && !confirm('¿Descartar este registro?')) return;
    quitarBorrador();
    cerrar();
    render();
  }

  function guardarMov(form) {
    leer(form);
    const items = d.tipo === 'gasto' ? d.items.filter(i => String(i.nombre).trim() || String(i.monto).trim()) : [];
    if (items.some(i => !parseMonto(i.monto))) return aviso('A un ítem le falta el monto.');
    const monto = parseMonto(d.monto);
    if (!(monto > 0)) return aviso('Escribe un monto mayor que cero.');
    if (!d.cuenta || !porId(S.cuentas, d.cuenta)) return aviso('Elige la cuenta.');
    if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/.test(d.fecha || '')) return aviso('Revisa la fecha.');
    if (d.tipo === 'transferencia' && (!d.destino || d.destino === d.cuenta)) return aviso('Elige a qué cuenta va.');
    if (d.tipo === 'gasto' && !d.categoria && S.categorias.some(c => c.tipo === 'gasto')) return aviso('Elige una categoría.');
    const conPlan = (d.tipo === 'pago' || d.tipo === 'ingreso') && d.plan && porId(S.plan, d.plan);
    const m = {
      id,
      creado: mov ? (mov.creado || Date.now()) : Date.now(),
      tipo: d.tipo,
      monto,
      fecha: d.fecha.slice(0, 16),
      cuenta: d.cuenta,
      destino: d.tipo === 'transferencia' || d.tipo === 'pago' ? d.destino || '' : '',
      deuda: d.tipo === 'pago' ? d.deuda || '' : '',
      categoria: d.tipo === 'transferencia' ? '' : d.categoria || '',
      plan: conPlan ? d.plan : '',
      periodo: conPlan ? (d.periodo || mesDe(d.fecha)) : '',
      completo: !!(conPlan && d.completo),
      razon: String(d.razon || '').trim(),
      ok: !!d.ok,
      foto: fotoNueva ? true : fotoNueva === null ? false : !!(mov && mov.foto),
      items: items.map(i => ({ nombre: String(i.nombre).trim(), monto: parseMonto(i.monto) })),
    };
    if (mov) Object.assign(mov, m); else S.movs.push(m);
    const destino = mov || m;
    if (fotoNueva) {
      FOTOS.guardar(m.id, fotoNueva).catch(() => { destino.foto = false; guardar(); render(); toast('No se pudo guardar la foto'); });
    } else if (fotoNueva === null) {
      FOTOS.borrar(m.id).catch(() => {});
    }
    guardar();
    if (nuevo) {
      localStorage.setItem(KEY + ':cuenta', m.cuenta);
      quitarBorrador();
      cerrar();
    } else verMov(mov);
    render();
    toast('Guardado');
    return true;
  }

  dlg.addEventListener('close', () => {
    if (urlFoto) URL.revokeObjectURL(urlFoto);
    if (nuevo && borrador && borrador.id === id) { render(); toast('Quedó en borrador'); }
  }, { once: true });
  construir();
}

// ---------- Plan ----------
const opCuentas = f => S.cuentas.filter(f).map(c => [c.id, c.nombre]);
const TIPOS_CUENTA = [['banco', 'Cuenta de banco'], ['efectivo', 'Efectivo'], ['tarjeta', 'Tarjeta de crédito'], ['ahorro', 'Ahorro apartado']];
const TIPOS_CAT = [['gasto', 'Gasto del día a día (con presupuesto)'], ['fijo', 'Pago fijo'], ['ingreso', 'Ingreso']];
const NOMBRES = { plan: 'ingreso o pago fijo', cuentas: 'cuenta', categorias: 'categoría', deudas: 'préstamo', metas: 'meta' };

const CAMPOS = {
  plan: () => [
    { k: 'tipo', l: 'Tipo', t: 'select', op: [['pago', 'Pago fijo'], ['ingreso', 'Ingreso']] },
    { k: 'nombre', l: 'Nombre', t: 'text', req: true },
    { k: 'monto', l: 'Monto', t: 'money', req: true },
    { k: 'dia', l: 'Día del mes', t: 'int', min: 1, max: 31, req: true },
    { k: 'cuenta', l: 'Cuenta', t: 'select', op: opCuentas(c => c.tipo !== 'tarjeta') },
    { k: 'destino', l: 'Paga la tarjeta (opcional)', t: 'select', op: [['', '—'], ...opCuentas(c => c.tipo === 'tarjeta')] },
    { k: 'deuda', l: 'Abona al préstamo (opcional)', t: 'select', op: [['', '—'], ...S.deudas.map(d => [d.id, d.nombre])] },
    { k: 'categoria', l: 'Categoría', t: 'select', op: [['', '—'], ...S.categorias.filter(c => c.tipo !== 'gasto').map(c => [c.id, c.nombre])] },
    { k: 'desde', l: 'Desde (mes)', t: 'month' },
    { k: 'hasta', l: 'Hasta (mes, opcional)', t: 'month' },
    { k: 'meses', l: 'Solo en estos meses (opcional)', t: 'meses', ayuda: 'Números de mes separados por coma. Ej.: 4,8,12' },
    { k: 'planilla', l: 'Se descuenta por planilla', t: 'check', ayuda: 'Solo para pagos que ya vienen restados de tu salario: no cuentan en el tope y se marcan como pagados en su fecha.' },
    { k: 'nota', l: 'Nota', t: 'textarea' },
  ],
  cuentas: () => [
    { k: 'nombre', l: 'Nombre', t: 'text', req: true },
    { k: 'tipo', l: 'Tipo', t: 'select', op: TIPOS_CUENTA },
    { k: 'saldo', l: 'Saldo (en tarjetas, lo que debes)', t: 'money' },
    { k: 'fecha', l: 'Saldo al cierre del día', t: 'date', req: true, ayuda: 'Los movimientos de los días siguientes se suman o restan a este saldo.' },
  ],
  categorias: () => [
    { k: 'nombre', l: 'Nombre', t: 'text', req: true },
    { k: 'tipo', l: 'Tipo', t: 'select', op: TIPOS_CAT },
    { k: 'presupuesto', l: 'Presupuesto al mes', t: 'money', ayuda: 'Solo para gastos del día a día.' },
    { k: 'icono', l: 'Ícono', t: 'icono' },
  ],
  deudas: () => [
    { k: 'nombre', l: 'Nombre', t: 'text', req: true },
    { k: 'saldo', l: 'Saldo que debes', t: 'money', req: true },
    { k: 'fecha', l: 'Saldo al día', t: 'date', req: true },
    { k: 'cuota', l: 'Cuota al mes', t: 'money' },
    { k: 'tasa', l: 'Tasa de interés anual (%)', t: 'num' },
    { k: 'nota', l: 'Nota', t: 'textarea' },
  ],
  metas: () => [
    { k: 'nombre', l: 'Nombre', t: 'text', req: true },
    { k: 'tipo', l: 'Tipo', t: 'select', op: [['deuda', 'Pagar una deuda'], ['ahorro', 'Ahorrar']] },
    { k: 'ref', l: 'Ligada a', t: 'select', op: [['', '—'], ...opCuentas(c => c.tipo === 'tarjeta' || c.tipo === 'ahorro'), ...S.deudas.map(x => [x.id, x.nombre])] },
    { k: 'inicial', l: 'Deuda al empezar (para medir el avance)', t: 'money' },
    { k: 'objetivo', l: 'Monto a juntar (si es ahorro)', t: 'money' },
    { k: 'acumulado', l: 'Ya juntado (si no está ligada a una cuenta)', t: 'money' },
    { k: 'fecha', l: 'Para cuándo (mes)', t: 'month' },
    { k: 'nota', l: 'Nota', t: 'textarea' },
  ],
};

const DEFECTOS = {
  plan: () => ({ tipo: 'pago', nombre: '', monto: '', dia: 15, cuenta: (S.cuentas.find(c => c.tipo === 'banco') || S.cuentas[0] || {}).id || '', destino: '', deuda: '', categoria: '', desde: mesDe(hoyISO()), hasta: '', meses: [], planilla: false, nota: '' }),
  cuentas: () => ({ nombre: '', tipo: 'banco', saldo: 0, fecha: hoyISO() }),
  categorias: () => ({ nombre: '', tipo: 'gasto', presupuesto: 0, icono: '' }),
  deudas: () => ({ nombre: '', saldo: '', fecha: hoyISO(), cuota: '', tasa: '', nota: '' }),
  metas: () => ({ nombre: '', tipo: 'ahorro', ref: '', inicial: '', objetivo: '', acumulado: '', fecha: '', nota: '' }),
};

function control(f, v, datos) {
  let c;
  if (f.t === 'icono') {
    const actual = v || iconoCat(datos);
    return campo(f.l, el('div', { class: 'rejilla iconos', role: 'radiogroup' }, ICONOS_ELEGIBLES.map(n => el('label', null,
      el('input', { type: 'radio', name: f.k, value: n, checked: n === actual, 'aria-label': n }),
      el('span', { class: 'opcion' }, burbuja(n, 'chica'))))));
  }
  if (f.t === 'select') c = sel(f.k, f.op, v);
  else if (f.t === 'textarea') { c = el('textarea', { name: f.k, rows: 2 }); c.value = v || ''; }
  else if (f.t === 'money') {
    c = el('input', { name: f.k, type: 'text', inputmode: 'decimal', autocomplete: 'off' });
    c.value = v === '' || v == null ? '' : Number(v).toFixed(2);
    const antes = cuidarDinero(c, v);
    return campo(f.l, el('div', { class: 'con-signo' }, el('span', null, '$'), c, antes), f.ayuda);
  }
  else if (f.t === 'int') { c = el('input', { name: f.k, type: 'number', min: f.min, max: f.max, step: 1, inputmode: 'numeric' }); c.value = v ?? ''; }
  else if (f.t === 'num') { c = el('input', { name: f.k, type: 'text', inputmode: 'decimal' }); c.value = v ?? ''; }
  else if (f.t === 'meses') { c = el('input', { name: f.k, type: 'text', inputmode: 'numeric', placeholder: '4,8,12' }); c.value = (v || []).join(','); }
  else if (f.t === 'check') {
    return el('div', { class: 'campo' },
      el('label', { class: 'check' }, el('input', { type: 'checkbox', name: f.k, checked: !!v }), f.l),
      f.ayuda ? el('small', null, f.ayuda) : null);
  }
  else { c = el('input', { name: f.k, type: f.t }); c.value = v ?? ''; }
  return campo(f.l, c, f.ayuda);
}

function enUso(col, id) {
  if (col === 'cuentas') return S.movs.filter(m => m.cuenta === id || m.destino === id).length + S.plan.filter(i => i.cuenta === id || i.destino === id).length;
  if (col === 'categorias') return S.movs.filter(m => m.categoria === id).length + S.plan.filter(i => i.categoria === id).length;
  if (col === 'deudas') return S.movs.filter(m => m.deuda === id).length + S.plan.filter(i => i.deuda === id).length;
  if (col === 'plan') return S.movs.filter(m => m.plan === id).length;
  return 0;
}

// Un saldo no dice nada sin su fecha: se cambian juntos.
const JUNTOS = { cuentas: ['saldo', 'fecha'], deudas: ['saldo', 'fecha'] };

function verDato(col, obj) {
  const valor = f => {
    const v = obj[f.k];
    if (f.t === 'icono') return icono(iconoCat(obj));
    if (f.t === 'check') return v ? 'Sí' : 'No';
    if (f.t === 'select') return (f.op.find(o => o[0] === (v ?? '')) || [])[1];
    if (v === '' || v == null) return '';
    if (f.t === 'money') return dinero(Number(v));
    if (f.t === 'meses') return v.map(n => MESES[n - 1].slice(0, 3)).join(', ');
    if (f.t === 'month') return nombreMes(v);
    if (f.t === 'date') return `${fechaCorta(v)} ${v.slice(0, 4)}`;
    return String(v);
  };
  abrirDetalle(obj.nombre, null, CAMPOS[col]().map(f => renglon(f.l.replace(/ \(.*\)$/, ''), valor(f), () => editar(col, obj, f.k))), () => borrar(col, obj));
}

function editar(col, obj, solo, preset) {
  const nuevo = !obj;
  const datos = obj ? { ...obj } : { ...DEFECTOS[col](), ...preset };
  const juntos = (JUNTOS[col] || []).includes(solo) ? JUNTOS[col] : [solo];
  const campos = CAMPOS[col]().filter(f => !solo || juntos.includes(f.k));
  const form = abrirDialogo(nuevo ? 'Agregar ' + NOMBRES[col] : obj.nombre, campos.map(f => control(f, datos[f.k], datos)), [
    el('button', { class: 'boton', type: 'button', onclick: () => (nuevo ? cerrar() : verDato(col, obj)) }, 'Cancelar'),
    el('button', { class: 'boton primario', type: 'submit' }, 'Guardar')]);
  form.addEventListener('submit', e => {
    e.preventDefault();
    const fd = new FormData(form);
    for (const f of campos) {
      let v = fd.get(f.k);
      if (f.t === 'money') {
        if (v === '' || v == null) { if (f.req) return aviso(`Falta «${f.l}».`); v = 0; }
        else { v = parseMonto(v); if (Number.isNaN(v)) return aviso(`Revisa «${f.l}».`); }
      } else if (f.t === 'int') {
        v = Number(v);
        if (!Number.isInteger(v) || v < (f.min ?? -Infinity) || v > (f.max ?? Infinity)) return aviso(`Revisa «${f.l}».`);
      } else if (f.t === 'num') {
        v = v === '' ? '' : Number(String(v).replace(',', '.'));
        if (Number.isNaN(v)) return aviso(`Revisa «${f.l}».`);
      } else if (f.t === 'meses') {
        v = String(v || '').split(/[,\s]+/).filter(Boolean).map(Number).filter(n => Number.isInteger(n) && n >= 1 && n <= 12);
      } else if (f.t === 'check') {
        v = v === 'on';
      } else {
        v = v == null ? '' : String(v).trim();
        if (f.req && !v) return aviso(`Falta «${f.l}».`);
      }
      datos[f.k] = v;
    }
    const desde = nuevo ? '' : conservarAnterior(col, obj, datos);
    if (nuevo) { datos.id = uid(); S[col].push(datos); } else Object.assign(obj, datos);
    guardar();
    if (nuevo) cerrar(); else verDato(col, obj);
    render();
    toast(desde ? `Vale desde ${nombreMes(desde).toLowerCase()}` : 'Guardado');
  });
}

function borrar(col, obj) {
  const n = enUso(col, obj.id);
  if (n && col !== 'plan') return aviso(`No se puede borrar: se usa en ${n} registros. Cámbialos primero.`);
  if (!confirm(n ? `Hay ${n} movimientos ligados a esto. Se quedan, pero ya no cuentan como parte del plan. ¿Borrar?` : '¿Borrar?')) return;
  conDeshacer('Borrado', () => {
    if (col === 'plan') S.movs.forEach(m => { if (m.plan === obj.id) { m.plan = ''; m.periodo = ''; } });
    S[col] = S[col].filter(x => x !== obj);
  });
}

let parte = 'pagos';
function vPlan() {
  const bloque = (titulo, col, filas, nota, preset) => el('section', { class: 'tarjeta' },
    el('div', { class: 'sec-tit' }, el('h2', null, titulo),
      el('button', { class: 'mas', type: 'button', 'aria-label': `Agregar ${NOMBRES[col]}`, onclick: () => editar(col, null, null, preset) }, icono('plus'))),
    nota && el('p', { class: 'nota' }, nota),
    filas.length ? el('div', { class: 'lista' }, filas) : el('p', { class: 'vacio' }, 'Nada todavía.'));
  const filaP = (col, obj, ico, titulo, sub, der) => fila({ ico, titulo, sub, monto: der, onclick: () => verDato(col, obj) });
  const vigencia = it => [
    `día ${it.dia}`,
    it.desde && `desde ${nombreMes(it.desde).toLowerCase()}`,
    it.hasta && `hasta ${nombreMes(it.hasta).toLowerCase()}`,
    it.meses && it.meses.length && `solo en ${it.meses.map(n => MESES[n - 1].slice(0, 3)).join(', ')}`,
    it.planilla && 'por planilla',
  ].filter(Boolean).join(' · ');
  const orden = (a, b) => (a.desde || '').localeCompare(b.desde || '') || a.dia - b.dia;
  const ingresos = S.plan.filter(i => i.tipo === 'ingreso').sort(orden);
  const pagos = S.plan.filter(i => i.tipo === 'pago').sort(orden);
  const gastoCats = S.categorias.filter(c => c.tipo === 'gasto');
  const otrasCats = S.categorias.filter(c => c.tipo !== 'gasto');
  const totalPres = suma(gastoCats, c => Number(c.presupuesto) || 0);
  const maxMes = cierre(mesDe(hoyISO())).maximo;
  const icoItem = it => iconoCat(porId(S.categorias, it.categoria));

  // Lo que ya terminó queda plegado al final de su lista.
  const mesHoy = mesDe(hoyISO());
  const conTerminados = lista => {
    const hacer = i => filaP('plan', i, icoItem(i), i.nombre, vigencia(i), dinero(i.monto));
    const fin = lista.filter(i => i.hasta && i.hasta < mesHoy);
    return [...lista.filter(i => !fin.includes(i)).map(hacer),
      ...(fin.length ? [el('details', null, el('summary', null, `Ya terminaron (${fin.length})`), el('div', { class: 'lista' }, fin.map(hacer)))] : [])];
  };
  const partes = {
    pagos: () => [
      bloque('Pagos fijos', 'plan', conTerminados(pagos)),
      bloque('Ingresos', 'plan', conTerminados(ingresos), null, { tipo: 'ingreso' })],
    presupuesto: () => [
      bloque('Presupuesto del día a día', 'categorias', [
        ...gastoCats.map(c => filaP('categorias', c, iconoCat(c), c.nombre, null, dinero(Number(c.presupuesto) || 0))),
        el('div', { class: 'recibo', style: 'margin-top:6px' }, kv('Total al mes', dinero(totalPres), 'total'))],
        `Este mes tu tope es ${dinero(maxMes)}.`),
      bloque('Categorías de pagos e ingresos', 'categorias', otrasCats.map(c => filaP('categorias', c, iconoCat(c), c.nombre, c.tipo === 'fijo' ? 'Pago fijo' : 'Ingreso')), null, { tipo: 'fijo' })],
    cuentas: () => [
      bloque('Cuentas', 'cuentas', S.cuentas.map(c => filaP('cuentas', c, ICONO_CUENTA[c.tipo], c.nombre, `${TIPOS_CUENTA.find(t => t[0] === c.tipo)?.[1] || ''} · saldo al ${fechaCorta(c.fecha)}`, dinero(Number(c.saldo) || 0)))),
      bloque('Préstamos', 'deudas', S.deudas.map(d => filaP('deudas', d, 'landmark', d.nombre, [d.cuota && `cuota ${dinero(d.cuota)}`, d.tasa !== '' && d.tasa != null && `${d.tasa} %`, `al ${fechaCorta(d.fecha)}`].filter(Boolean).join(' · '), dinero(d.saldo)))),
      bloque('Metas', 'metas', S.metas.map(mt => filaP('metas', mt, mt.tipo === 'deuda' ? 'target' : 'piggy-bank', mt.nombre, progresoMeta(mt).texto)))],
  };
  return [
    cabecera('Tu plan', 'Lo que entra y sale cada mes'),
    el('div', { class: 'segmento tres', role: 'radiogroup', 'aria-label': 'Parte del plan' }, [['pagos', 'Pagos'], ['presupuesto', 'Presupuesto'], ['cuentas', 'Cuentas']].map(([v, t]) => el('label', null,
      el('input', { type: 'radio', name: 'parte', value: v, checked: v === parte, onchange: () => { parte = v; render(); } }), el('span', null, t)))),
    ...partes[parte](),
  ];
}

// ---------- Respaldo ----------
async function exportar(compartir) {
  const cuando = new Date().toISOString();
  const lista = t => { S.ultimoRespaldo = cuando; guardar(); render(); toast(t); };
  const nombre = `mis-cuentas-${hoyISO()}.json`;
  // La copia lleva las fotos (de los movimientos que siguen existiendo), para no perderlas si cambias de teléfono.
  const fotos = {};
  try {
    const ids = new Set(S.movs.filter(m => m.foto).map(m => m.id));
    for (const [id, blob] of await FOTOS.todas()) if (ids.has(id)) fotos[id] = await aDataURL(blob);
  } catch (e) { /* sin fotos */ }
  const datos = { ...S, ultimoRespaldo: cuando, exportado: cuando, app: VERSION };
  if (Object.keys(fotos).length) datos.fotos = fotos;
  const archivo = new File([JSON.stringify(datos, null, 1)], nombre, { type: 'application/json' });
  if (compartir && navigator.canShare && navigator.canShare({ files: [archivo] })) {
    try {
      await navigator.share({ files: [archivo], title: nombre });
      return lista('Copia lista');
    } catch (e) {
      if (e.name === 'AbortError') return;
    }
  }
  descargar(archivo);
  lista('Copia descargada');
}
function descargar(archivo) {
  const url = URL.createObjectURL(archivo);
  const a = el('a', { href: url, download: archivo.name });
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 5000);
}

// Pagos de los próximos tres meses para el calendario del teléfono. Sin montos: el calendario suele sincronizarse con una cuenta.
function textoCalendario() {
  const hoy = hoyISO();
  const limpio = t => String(t).replace(/([\\;,])/g, '\\$1').replace(/\n/g, ' ');
  const sello = new Date().toISOString().replace(/[-:]|\.\d+/g, '');
  const l = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Mis cuentas//ES'];
  let n = 0;
  for (let i = 0; i < 3; i++) {
    for (const x of itemsDelMes(sumarMes(mesDe(hoy), i))) {
      if (x.it.tipo !== 'pago' || x.it.planilla || x.estado === 'listo' || x.fecha < hoy) continue;
      n++;
      l.push('BEGIN:VEVENT', `UID:${x.it.id}-${x.p}@mis-cuentas`, `DTSTAMP:${sello}`, `DTSTART;VALUE=DATE:${x.fecha.replace(/-/g, '')}`,
        `SUMMARY:Pagar ${limpio(x.it.nombre)}`, 'BEGIN:VALARM', 'ACTION:DISPLAY', `DESCRIPTION:Mañana vence ${limpio(x.it.nombre)}`, 'TRIGGER:-PT15H', 'END:VALARM', 'END:VEVENT');
    }
  }
  l.push('END:VCALENDAR');
  return { n, texto: l.join('\r\n') + '\r\n' };
}
function hojaCalendario() {
  const { n, texto } = textoCalendario();
  abrirHoja('Recordatorios de pago',
    el('p', { class: 'nota' }, n ? `Se descarga un archivo con ${n} pagos de los próximos tres meses. Ábrelo y elige tu calendario: te avisa el día antes, a las 9:00 a. m.` : 'No tienes pagos pendientes en los próximos tres meses.'),
    n ? el('p', { class: 'nota' }, 'Lleva el nombre y la fecha de cada pago, sin montos. Si tu calendario se sincroniza con una cuenta, esos nombres también.') : null,
    n ? el('button', { class: 'boton', type: 'button', onclick: () => { descargar(new File([texto], 'pagos.ics', { type: 'text/calendar' })); cerrar(); toast('Archivo descargado'); } }, 'Descargar para el calendario') : null);
}

async function importar(file) {
  let d;
  try {
    d = JSON.parse(await file.text());
    if (!d || d.schema !== 1 || !Array.isArray(d.movs) || !Array.isArray(d.plan)) throw new Error('formato');
  } catch (e) {
    return aviso('Ese archivo no es una copia válida de Mis cuentas.');
  }
  if (!confirm(`Esto reemplaza lo que hay en la app por la copia (${d.movs.length} movimientos). ¿Seguir?`)) return;
  // Se conservan los movimientos que registraste en el teléfono después de exportar esa copia.
  const desde = d.exportado ? Date.parse(d.exportado) : Infinity;
  const ids = new Set(d.movs.map(m => m.id));
  const nuevos = S.movs.filter(m => !ids.has(m.id) && (m.creado || 0) > desde);
  try { await guardarPrevia('importar'); } catch (e) { if (!confirm('No se pudo guardar lo que tienes ahora, así que no podrás deshacer. ¿Importar igual?')) return; }
  const fotos = d.fotos && typeof d.fotos === 'object' ? d.fotos : {};
  delete d.exportado;
  delete d.app;
  delete d.fotos;
  for (const [id, url] of Object.entries(fotos)) {
    try { await FOTOS.guardar(id, await (await fetch(url)).blob()); } catch (e) { /* esa foto no se pudo restaurar */ }
  }
  S = normalizar(d);
  S.movs.push(...nuevos);
  guardar();
  mesVista = mesDe(hoyISO());
  render();
  toast(nuevos.length ? `Copia importada; se conservaron ${nuevos.length} movimientos nuevos` : 'Copia importada');
}

function haceCuanto(iso) {
  if (!iso) return 'Nunca';
  const d = Math.floor((Date.now() - Date.parse(iso)) / 864e5);
  return d < 1 ? 'Hoy' : d === 1 ? 'Ayer' : `Hace ${d} días`;
}
function hojaTemas() {
  const s = selectorTemas();
  s.addEventListener('click', () => hojaTemas());
  abrirHoja('Diseño', s);
}
function hojaDato(titulo, input, alGuardar) {
  const form = abrirDialogo(titulo, input, [
    el('button', { class: 'boton', type: 'button', onclick: cerrar }, 'Cancelar'),
    el('button', { class: 'boton primario', type: 'submit' }, 'Guardar')]);
  form.addEventListener('submit', e => { e.preventDefault(); if (alGuardar(input.value.trim()) === false) return; cerrar(); render(); toast('Guardado'); });
}

function vAjustes() {
  const archivo = el('input', { type: 'file', accept: 'application/json,.json', hidden: true });
  archivo.addEventListener('change', e => { const f = e.target.files[0]; if (f) importar(f); e.target.value = ''; });
  const nombre = preferencia('nombre');
  const sinCuadrar = S.movs.filter(m => !m.ok).length;
  const viejo = S.movs.length > 0 && (!S.ultimoRespaldo || Date.now() - Date.parse(S.ultimoRespaldo) > 14 * 864e5);
  const op = (ico, titulo, valor, onclick, cls) => el('button', { class: 'ajuste' + (cls ? ' ' + cls : ''), type: 'button', onclick },
    burbuja(ico, 'chica'), el('span', null, titulo), valor ? el('small', null, valor) : null, icono('chevron-right', 'flecha'));
  const grupo = (titulo, ...ops) => el('section', { class: 'grupo' }, el('h2', null, titulo), el('div', { class: 'grupo-caja' }, ops));
  const editarNombre = () => {
    const i = el('input', { type: 'text', placeholder: 'Tu nombre', autocomplete: 'given-name', 'aria-label': 'Tu nombre', maxlength: 40 });
    i.value = nombre;
    hojaDato('¿Cómo te llamamos?', i, v => { localStorage.setItem(KEY + ':nombre', v); });
  };
  const editarInicio = () => {
    const i = el('input', { type: 'date', 'aria-label': 'Inicio del plan' });
    i.value = S.inicio;
    hojaDato('¿Desde cuándo cuenta tu plan?', i, v => { if (!v) return aviso('Elige una fecha.'); S.inicio = v; guardar(); });
  };
  const privacidad = async () => {
    const fijo = navigator.storage && navigator.storage.persisted ? await navigator.storage.persisted() : false;
    abrirHoja('Tus datos',
      el('p', { class: 'nota' }, 'Todo se guarda solo en este teléfono. La app no envía nada.'),
      el('p', { class: 'nota' }, 'Si borras los datos del navegador o pierdes el teléfono sin una copia, se pierden.'),
      el('p', { class: 'nota' }, fijo ? 'El teléfono los marcó como permanentes: no los borra para liberar espacio.' : 'El teléfono aún no los marca como permanentes. Instalar la app ayuda.'));
  };
  const borrarTodo = async () => {
    if (!confirm('¿Borrar todos los datos de la app?')) return;
    try { await guardarPrevia('borrar'); } catch (e) { if (!confirm('No se podrá deshacer. ¿Seguro?')) return; }
    S = estadoNuevo();
    guardar();
    render();
    toast('Datos borrados');
  };
  return [
    cabecera('Ajustes'),
    el('button', { class: 'perfil', type: 'button', onclick: editarNombre },
      el('span', { class: 'avatar' }, nombre ? nombre[0].toUpperCase() : icono('users')),
      el('span', null, el('b', null, nombre || 'Pon tu nombre'), el('small', null, `${S.movs.length} movimientos · ${sinCuadrar} sin cuadrar`)),
      icono('chevron-right', 'flecha')),
    grupo('Copia de tus datos',
      op('download', 'Descargar copia', haceCuanto(S.ultimoRespaldo), () => exportar(false), viejo ? 'pendiente' : ''),
      navigator.canShare ? op('share-2', 'Compartir copia', '', () => exportar(true)) : null,
      op('folder-open', 'Importar una copia', '', () => archivo.click()),
      previa ? op('clock', previa.motivo === 'borrar' ? 'Recuperar lo borrado' : 'Deshacer la importación', haceCuanto(new Date(previa.cuando).toISOString()), volverAPrevia) : null),
    grupo('Preferencias',
      op('palette', 'Diseño', (TEMAS.find(t => t.id === preferencia('tema')) || TEMAS[0]).nombre, hojaTemas),
      op('calendar-days', 'Inicio del plan', `${fechaCorta(S.inicio)} ${S.inicio.slice(0, 4)}`, editarInicio),
      op('clock', 'Recordatorios de pago', '', hojaCalendario)),
    grupo('Privacidad',
      op('info', 'Dónde están tus datos', '', privacidad),
      op('trash-2', 'Borrar todo', '', borrarTodo, 'riesgo')),
    archivo,
    el('p', { class: 'nota', style: 'text-align:center' }, `Mis cuentas ${VERSION}`),
  ];
}

// ---------- arranque ----------
function iniciar() {
  vista = document.getElementById('vista');
  dlg = document.getElementById('dlg');
  ponerTema(preferencia('tema'));
  const tabBtn = (id, ico, txt) => el('button', { class: 'tab', type: 'button', 'data-tab': id, onclick: () => irA(id) },
    el('span', { class: 'ico-caja' }, icono(ico)), txt);
  document.querySelector('.tabs').replaceChildren(
    tabBtn('inicio', 'house', 'Inicio'),
    tabBtn('movs', 'list-checks', 'Movimientos'),
    el('button', { class: 'fab', type: 'button', 'aria-label': 'Registrar movimiento', onclick: () => (borrador ? seguirBorrador() : abrirMov(null)) }, icono('plus')),
    tabBtn('plan', 'calendar-days', 'Plan'),
    tabBtn('ajustes', 'settings', 'Ajustes'));
  dlg.tabIndex = -1;
  deslizarParaCerrar();
  dlg.addEventListener('click', e => { if (e.target === dlg && puedeSalir()) cerrar(); });
  dlg.addEventListener('cancel', e => { if (!puedeSalir()) e.preventDefault(); });
  const pide = new URLSearchParams(location.search).get('nuevo'); // acceso directo del ícono
  history.replaceState({ tab: 'inicio' }, '', './');
  window.addEventListener('popstate', e => {
    if (dlg.open) cerrar();
    tab = (e.state && e.state.tab) || 'inicio';
    render();
  });
  // Al volver a la app otro mes, se muestra el mes nuevo.
  let mesAbierto = mesDe(hoyISO());
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) return;
    const m = mesDe(hoyISO());
    if (m !== mesAbierto) { if (mesVista === mesAbierto) mesVista = m; mesAbierto = m; }
    if (!dlg.open) render();
  });
  render();
  // Si quedó un registro a medias, se abre donde iba.
  recuperar().then(() => { if (dlg.open) return; render(); if (borrador) seguirBorrador(); else if (pide === 'gasto' || pide === 'ingreso') abrirMov(null, { tipo: pide }); });
  // Al girar el teléfono cambia el ancho: se vuelve a dibujar el gráfico.
  let ancho = vista.clientWidth, espera;
  window.addEventListener('resize', () => {
    clearTimeout(espera);
    espera = setTimeout(() => {
      if (vista.clientWidth !== ancho && tab === 'inicio' && !dlg.open) render();
      ancho = vista.clientWidth;
    }, 200);
  });
  if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => {});
}

if (typeof document !== 'undefined') iniciar();
if (typeof module !== 'undefined') {
  module.exports = {
    cierre, flujo, conservarAnterior, itemsDelMes, atrasados, saldoCuenta, saldoDeuda, avanceMeta, datosDelMes, ticksY, parseMonto, progresoMeta, sumarMes,
    usar(estado, hoy) { S = normalizar(estado); hoyFijo = hoy || null; },
  };
}
