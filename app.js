'use strict';
/*
 * Mis cuentas: registro de gastos y cierre mensual.
 * Los datos se guardan solo en este dispositivo (localStorage). No hay servidor.
 */
const VERSION = '1.0.0';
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
  localStorage.setItem(KEY, JSON.stringify(S));
  if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(() => {});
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

function itemsDelMes(p) {
  const hoy = hoyISO();
  const actual = mesDe(hoy);
  return S.plan.filter(it => activo(it, p)).map(it => {
    const fecha = fechaItem(p, it.dia);
    const monto = Number(it.monto) || 0;
    const hecho = suma(S.movs.filter(m => m.plan === it.id && m.periodo === p), m => m.monto);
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
  const movs = S.movs.filter(m => mesDe(m.fecha) === p);
  const sinPlan = movs.filter(m => !m.plan);
  const ingPlan = suma(items.filter(x => x.it.tipo === 'ingreso'), x => x.valor);
  const pagPlan = suma(items.filter(x => x.it.tipo === 'pago'), x => x.valor);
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
  const cats = S.categorias.filter(c => c.tipo === 'gasto').map(c => ({
    c,
    gastado: suma(gastos.filter(m => m.categoria === c.id), m => m.monto),
    presupuesto: r2((Number(c.presupuesto) || 0) * factor),
  }));
  const presupuesto = suma(cats, x => x.presupuesto);
  const maximo = r2(ingPlan + ingExtra - pagPlan - pagExtra - apartado);
  const queda = r2(maximo - gastado);
  const gastoProy = p < actual ? gastado : r2(gastado + suma(cats, x => Math.max(0, x.presupuesto - x.gastado)));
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
    p, items, ingPlan, pagPlan, ingExtra, pagExtra, apartado, gastado, cats, presupuesto,
    maximo, queda, gastoProy, final, diasRest, porDia, ritmo,
    pasado: p < actual, futuro: p > actual,
    pagos: items.filter(x => x.it.tipo === 'pago'),
  };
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

const pagadoDeuda = d => suma(S.movs.filter(m => m.deuda === d.id && m.fecha.slice(0, 10) > d.fecha), m => m.monto);

function progresoMeta(mt) {
  if (mt.tipo === 'deuda') {
    const c = porId(S.cuentas, mt.ref);
    const d = porId(S.deudas, mt.ref);
    const actual = c ? Math.max(0, saldoCuenta(c)) : d ? Math.max(0, r2(d.saldo - pagadoDeuda(d))) : 0;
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

function toast(t) {
  const e = document.getElementById('toast');
  e.textContent = t;
  e.classList.add('ver');
  clearTimeout(toast.t);
  toast.t = setTimeout(() => e.classList.remove('ver'), 2200);
}
const aviso = t => { alert(t); return false; };

function render() {
  document.querySelectorAll('.tabs button').forEach(b => b.classList.toggle('activa', b.dataset.tab === tab));
  const vistas = { inicio: vInicio, movs: vMovs, plan: vPlan, respaldo: vRespaldo };
  vista.replaceChildren(...vistas[tab]());
  document.getElementById('btn-nuevo').hidden = tab === 'respaldo';
}

function irA(t) { tab = t; render(); window.scrollTo(0, 0); }

function selectorMes() {
  return el('div', { class: 'mes' },
    el('button', { class: 'icono', type: 'button', 'aria-label': 'Mes anterior', onclick: () => { mesVista = sumarMes(mesVista, -1); render(); } }, '‹'),
    el('strong', null, nombreMes(mesVista)),
    el('button', { class: 'icono', type: 'button', 'aria-label': 'Mes siguiente', onclick: () => { mesVista = sumarMes(mesVista, 1); render(); } }, '›'));
}

const seccion = (titulo, ...hijos) => el('section', { class: 'tarjeta' }, titulo && el('h2', null, titulo), ...hijos);
const kv = (k, v, cls) => el('div', { class: 'kv' + (cls ? ' ' + cls : '') }, el('span', null, k), el('span', null, v));
const barra = (pct, exceso, fino) => el('div', { class: 'progreso' + (exceso ? ' exceso' : '') + (fino ? ' fino' : '') }, el('span', { style: `width:${Math.round(Math.min(1, Math.max(0, pct)) * 100)}%` }));
const signo = n => (n >= 0 ? 'positivo' : 'negativo');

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
  if (x.estado === 'listo' && ligados.length) return abrirMov(ligados[ligados.length - 1]);
  abrirMov(null, { planItem: x.it, periodo: x.p });
}

function filaItem(x) {
  const [, , d] = x.fecha.split('-').map(Number);
  const sub = x.estado === 'parcial' ? `${x.it.tipo === 'ingreso' ? 'Llegó' : 'Pagado'} ${dinero(x.hecho)} · falta ${dinero(x.falta)}` : (x.it.nota || '');
  return el('button', { class: 'fila', type: 'button', onclick: () => abrirItem(x) },
    el('span', { class: 'fecha-fila' }, el('b', null, d), MESES[Number(x.fecha.slice(5, 7)) - 1].slice(0, 3)),
    el('span', { class: 'fila-txt' }, el('span', null, x.it.nombre), sub && el('small', null, sub)),
    el('span', { class: 'fila-der' },
      el('span', { class: 'monto' + (x.it.tipo === 'ingreso' ? ' ingreso' : '') }, (x.it.tipo === 'ingreso' ? '+' : '−') + dinero(x.monto)),
      chipEstado(x)));
}

function filaMov(m) {
  const cat = nombreDe(S.categorias, m.categoria);
  const titulo = m.razon || cat || ETIQUETA_TIPO[m.tipo];
  const cuentas = m.tipo === 'transferencia' || (m.tipo === 'pago' && m.destino)
    ? `${nombreDe(S.cuentas, m.cuenta)} → ${nombreDe(S.cuentas, m.destino)}`
    : nombreDe(S.cuentas, m.cuenta);
  const sub = [m.razon && cat, cuentas, m.fecha.slice(11, 16)].filter(Boolean).join(' · ');
  const sg = m.tipo === 'ingreso' ? '+' : m.tipo === 'transferencia' ? '' : '−';
  return el('button', { class: 'fila', type: 'button', onclick: () => abrirMov(m) },
    el('span', { class: 'fila-txt' }, el('span', null, titulo), el('small', null, sub)),
    el('span', { class: 'fila-der' },
      el('span', { class: 'monto' + (m.tipo === 'ingreso' ? ' ingreso' : '') }, sg + dinero(m.monto)),
      m.ok ? el('small', { class: 'ok', title: 'Cuadrado con el banco' }, '✓ cuadrado') : null));
}

// ---------- Inicio ----------
function vInicio() {
  const c = cierre(mesVista);
  const out = [selectorMes()];
  const esActual = mesVista === mesDe(hoyISO());

  if (!S.plan.length && !S.movs.length) {
    out.push(el('section', { class: 'aviso info' },
      el('strong', null, 'Para empezar'),
      el('p', null, 'Importa tu plan desde Respaldo, o agrega tus cuentas, ingresos y pagos en Plan.'),
      el('button', { class: 'boton', type: 'button', onclick: () => irA('respaldo') }, 'Ir a Respaldo')));
  }

  if (esActual) {
    const at = atrasados();
    if (at.length) {
      out.push(el('section', { class: 'aviso malo' },
        el('strong', null, at.length === 1 ? 'Tienes un pago atrasado' : `Tienes ${at.length} pagos atrasados`),
        el('ul', null, at.map(x => el('li', null, `${x.it.nombre}: ${dinero(x.falta)} (venció el ${fechaCorta(x.fecha)})`)))));
    }
    const ult = S.ultimoRespaldo ? Date.parse(S.ultimoRespaldo) : 0;
    if (S.movs.length && Date.now() - ult > 14 * 864e5) {
      out.push(el('section', { class: 'aviso alerta' },
        el('strong', null, ult ? 'Hace más de dos semanas que no haces una copia' : 'Todavía no has hecho una copia'),
        el('p', null, 'Tus datos solo están en este teléfono.'),
        el('button', { class: 'boton', type: 'button', onclick: () => irA('respaldo') }, 'Hacer copia')));
    }
  }

  // Máximo para gastar
  const verbo = c.pasado ? 'Pudiste gastar' : c.futuro ? 'Podrás gastar' : 'Puedes gastar';
  const tarjeta = seccion(null,
    el('div', { class: 'etiqueta' }, `${verbo} en ${MESES[Number(mesVista.slice(5)) - 1]}`),
    el('div', { class: 'grande ' + (c.maximo < 0 ? 'negativo' : '') }, dinero(c.maximo)),
    c.maximo < 0 ? el('p', { class: 'nota' }, 'Los pagos fijos superan lo que entra, antes de gastar en comida o transporte.') : null,
    el('div', { class: 'par' },
      el('div', null, el('div', { class: 'etiqueta' }, 'Gastado'), el('div', { class: 'mediano' }, dinero(c.gastado))),
      el('div', null, el('div', { class: 'etiqueta' }, 'Te queda'), el('div', { class: 'mediano ' + signo(c.queda) }, dinero(c.queda)))),
    barra(c.maximo > 0 ? c.gastado / c.maximo : 1, c.gastado > c.maximo),
    esActual && c.queda > 0 ? el('p', { class: 'nota' }, `Para no pasarte: hasta ${dinero(c.porDia)} por día en los ${c.diasRest} días que quedan.`) : null,
    esActual && c.queda <= 0 ? el('p', { class: 'nota negativo' }, 'Ya gastaste todo lo que el mes permitía.') : null,
    el('details', null, el('summary', null, 'Cómo se calcula'),
      kv('Ingresos del plan', dinero(c.ingPlan)),
      c.ingExtra ? kv('Otros ingresos', dinero(c.ingExtra)) : null,
      kv('Pagos fijos del plan', '−' + dinero(c.pagPlan)),
      c.pagExtra ? kv('Otros pagos', '−' + dinero(c.pagExtra)) : null,
      c.apartado ? kv('Apartado para ahorro', '−' + dinero(c.apartado)) : null,
      kv('Máximo para gastar', dinero(c.maximo), 'total')));
  out.push(tarjeta);

  // Cierre del mes
  const hechos = c.pagos.filter(x => x.estado === 'listo').length;
  const vencidos = c.pagos.filter(x => x.vencido).length;
  out.push(seccion(c.pasado ? 'Cómo cerró el mes' : 'Cómo vas a cerrar el mes',
    el('div', { class: 'mediano ' + signo(c.final) }, c.final >= 0 ? `${dinero(c.final)} a favor` : `Faltan ${dinero(-c.final)}`),
    el('p', { class: 'nota' }, c.pasado
      ? 'Con lo que entró y salió de verdad.'
      : c.final >= 0
        ? 'Si gastas lo que queda de tu presupuesto en cada categoría.'
        : 'Aunque gastes solo tu presupuesto, no alcanza. Para cubrirlo necesitas un ingreso extra o gastar menos.'),
    c.ritmo != null ? kv('A tu ritmo actual gastarías', `${dinero(c.ritmo)} (presupuesto: ${dinero(c.presupuesto)})`) : null,
    c.pagos.length ? kv('Pagos fijos hechos', `${hechos} de ${c.pagos.length}${vencidos ? ` · ${vencidos} atrasado${vencidos > 1 ? 's' : ''}` : ''}`) : null));

  // Calendario
  if (c.items.length) {
    out.push(seccion('Pagos e ingresos del mes',
      el('p', { class: 'nota' }, 'Toca uno para registrarlo.'),
      el('div', { class: 'lista' }, c.items.map(filaItem))));
  }

  // Categorías
  const cats = c.cats.filter(x => x.presupuesto > 0 || x.gastado > 0);
  if (cats.length) {
    out.push(seccion('Gasto por categoría',
      cats.map(x => el('div', { class: 'cat' },
        kv(x.c.nombre, `${dinero(x.gastado)} de ${dinero(x.presupuesto)}`),
        barra(x.presupuesto > 0 ? x.gastado / x.presupuesto : 1, x.gastado > x.presupuesto, true))),
      kv('Total', `${dinero(c.gastado)} de ${dinero(c.presupuesto)}`, 'total')));
  }

  // Saldos
  const disponibles = S.cuentas.filter(x => x.tipo === 'banco' || x.tipo === 'efectivo');
  const tarjetas = S.cuentas.filter(x => x.tipo === 'tarjeta');
  const ahorros = S.cuentas.filter(x => x.tipo === 'ahorro');
  if (S.cuentas.length) {
    out.push(seccion('Saldos hoy',
      disponibles.map(x => kv(x.nombre, dinero(saldoCuenta(x)))),
      disponibles.length > 1 ? kv('Disponible', dinero(suma(disponibles, saldoCuenta)), 'total') : null,
      ahorros.map(x => kv(x.nombre, dinero(saldoCuenta(x))))));
  }
  if (tarjetas.length || S.deudas.length) {
    const deudaTotal = r2(suma(tarjetas, saldoCuenta) + suma(S.deudas, d => d.saldo - pagadoDeuda(d)));
    out.push(seccion('Lo que debes',
      tarjetas.map(x => kv(x.nombre, dinero(saldoCuenta(x)))),
      S.deudas.map(d => {
        const pagado = pagadoDeuda(d);
        return el('div', { class: 'cat' }, kv(d.nombre, dinero(d.saldo)),
          el('small', null, `Saldo al ${fechaCorta(d.fecha)}${pagado ? ` · pagado desde entonces: ${dinero(pagado)}` : ''}`));
      }),
      kv('Total aproximado', dinero(deudaTotal), 'total'),
      el('p', { class: 'nota' }, 'Las tarjetas no incluyen los intereses nuevos. Actualiza los saldos cuando cuadres con el banco.')));
  }

  // Metas
  if (S.metas.length) {
    out.push(seccion('Metas', S.metas.map(mt => {
      const pr = progresoMeta(mt);
      return el('div', { class: 'cat' }, kv(mt.nombre, `${Math.round(pr.pct * 100)} %`), barra(pr.pct, false, true), el('small', null, pr.texto));
    })));
  }

  // Últimos movimientos
  const ultimos = [...S.movs].sort((a, b) => b.fecha.localeCompare(a.fecha)).slice(0, 5);
  if (ultimos.length) {
    out.push(seccion('Últimos movimientos', el('div', { class: 'lista' }, ultimos.map(filaMov)),
      el('button', { class: 'enlace', type: 'button', onclick: () => irA('movs') }, 'Ver todos')));
  }
  return out;
}

// ---------- Movimientos ----------
let filtro = '';
function vMovs() {
  const movs = S.movs.filter(m => mesDe(m.fecha) === mesVista).sort((a, b) => b.fecha.localeCompare(a.fecha));
  const f = filtro.trim().toLowerCase();
  const vistos = f ? movs.filter(m => [m.razon, nombreDe(S.categorias, m.categoria), nombreDe(S.cuentas, m.cuenta), String(m.monto)].join(' ').toLowerCase().includes(f)) : movs;
  const sinCuadrar = movs.filter(m => !m.ok).length;
  const buscar = el('input', { type: 'search', placeholder: 'Buscar', 'aria-label': 'Buscar movimientos' });
  buscar.value = filtro;
  buscar.addEventListener('input', e => {
    filtro = e.target.value;
    const pos = e.target.selectionStart;
    render();
    const nuevo = vista.querySelector('input[type=search]');
    nuevo.focus();
    nuevo.setSelectionRange(pos, pos);
  });
  const grupos = [];
  let dia = '';
  for (const m of vistos) {
    const d = m.fecha.slice(0, 10);
    if (d !== dia) { dia = d; grupos.push(el('div', { class: 'dia' }, fechaCorta(d))); }
    grupos.push(filaMov(m));
  }
  return [selectorMes(), seccion(null,
    el('p', { class: 'nota' }, `${movs.length} movimientos · ${sinCuadrar} sin cuadrar con el banco`),
    buscar,
    vistos.length ? el('div', { class: 'lista' }, grupos) : el('p', { class: 'vacio' }, f ? 'Nada coincide.' : 'Sin movimientos en este mes.'))];
}

// ---------- formularios ----------
function abrirDialogo(titulo, cuerpo, acciones) {
  const form = el('form', { class: 'form', novalidate: true }, el('h2', null, titulo), cuerpo, el('div', { class: 'acciones' }, acciones));
  dlg.replaceChildren(form);
  if (!dlg.open) dlg.showModal();
  dlg.scrollTop = 0;
  return form;
}

const campo = (l, control, ayuda) => el('div', { class: 'campo' }, el('span', null, l), control, ayuda ? el('small', null, ayuda) : null);
const chips = (name, ops, val) => el('div', { class: 'chips', role: 'radiogroup' },
  ops.map(([v, t]) => el('label', null, el('input', { type: 'radio', name, value: v, checked: v === val }), el('span', null, t))));
const sel = (name, ops, val) => el('select', { name }, ops.map(([v, t]) => el('option', { value: v, selected: String(v) === String(val ?? '') }, t)));
const cerrar = () => dlg.close();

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
      if (x.it.tipo !== d.tipo) continue;
      const elegido = x.it.id === d.plan && p === d.periodo;
      if (x.estado === 'listo' && !elegido) continue;
      ops.push([`${x.it.id}|${p}`, `${x.it.nombre} · ${fechaCorta(x.fecha)} · ${x.estado === 'listo' ? 'listo' : 'falta ' + dinero(x.falta)}`]);
    }
  }
  return ops;
}

function abrirMov(mov, preset) {
  const nuevo = !mov;
  const { planItem, periodo, ...resto } = preset || {};
  const cuentaUsual = localStorage.getItem(KEY + ':cuenta');
  const d = mov ? { ...mov } : {
    tipo: 'gasto', monto: '', fecha: ahora(), razon: '', categoria: '', destino: '', deuda: '', plan: '', periodo: '', ok: false,
    cuenta: porId(S.cuentas, cuentaUsual) ? cuentaUsual : (S.cuentas.find(c => c.tipo === 'banco') || S.cuentas[0] || {}).id || '',
    ...resto,
  };
  if (planItem) aplicarPlan(d, planItem, periodo);

  function leer(form) {
    const fd = new FormData(form);
    for (const k of ['monto', 'fecha', 'razon', 'categoria', 'cuenta', 'destino', 'deuda']) if (fd.has(k)) d[k] = fd.get(k);
    if (form.querySelector('[name=ok]')) d.ok = fd.get('ok') === 'on';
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
    const monto = el('input', { name: 'monto', class: 'monto-input', type: 'text', inputmode: 'decimal', placeholder: '0.00', autocomplete: 'off', 'aria-label': 'Monto' });
    monto.value = d.monto === '' || d.monto == null ? '' : String(d.monto);
    const partes = [seg, monto];

    if (d.tipo === 'ingreso' || d.tipo === 'pago') {
      const ops = opcionesPlan(d);
      if (ops.length) {
        const s = sel('plan', [['', '— No es del plan —'], ...ops], d.plan ? `${d.plan}|${d.periodo}` : '');
        s.addEventListener('change', e => {
          leer(form);
          const [id, p] = e.target.value.split('|');
          if (id) aplicarPlan(d, porId(S.plan, id), p);
          else { d.plan = ''; d.periodo = ''; }
          construir();
        });
        partes.push(campo('¿Es uno del plan?', s));
      }
    }
    const tipoCat = { gasto: 'gasto', pago: 'fijo', ingreso: 'ingreso' }[d.tipo];
    const cats = S.categorias.filter(c => c.tipo === tipoCat);
    if (cats.length) partes.push(campo('Categoría', chips('categoria', cats.map(c => [c.id, c.nombre]), d.categoria)));
    const ctas = S.cuentas.filter(c => (d.tipo === 'gasto' ? true : c.tipo !== 'tarjeta'));
    const lCuenta = { gasto: 'Con qué pagaste', ingreso: 'A dónde entró', pago: 'De dónde salió', transferencia: 'Desde' }[d.tipo];
    partes.push(campo(lCuenta, chips('cuenta', ctas.map(c => [c.id, c.nombre]), d.cuenta)));
    if (d.tipo === 'transferencia') {
      partes.push(campo('Hacia', chips('destino', S.cuentas.filter(c => c.tipo !== 'tarjeta').map(c => [c.id, c.nombre]), d.destino),
        'Por ejemplo, un retiro del cajero es mover de tu cuenta al efectivo.'));
    }
    if (d.tipo === 'pago') {
      const tj = S.cuentas.filter(c => c.tipo === 'tarjeta');
      if (tj.length) partes.push(campo('¿Pagas una tarjeta?', sel('destino', [['', 'No'], ...tj.map(c => [c.id, c.nombre])], d.destino)));
      if (S.deudas.length) partes.push(campo('¿Abona a un préstamo?', sel('deuda', [['', 'No'], ...S.deudas.map(x => [x.id, x.nombre])], d.deuda)));
    }
    const razon = el('input', { name: 'razon', type: 'text', placeholder: '¿Para qué fue?', autocomplete: 'off' });
    razon.value = d.razon || '';
    partes.push(campo('Razón', razon));
    const fecha = el('input', { name: 'fecha', type: 'datetime-local' });
    fecha.value = d.fecha;
    partes.push(campo('Fecha y hora', fecha));
    if (!nuevo) partes.push(el('label', { class: 'check' }, el('input', { type: 'checkbox', name: 'ok', checked: !!d.ok }), 'Ya lo cuadré con el banco'));

    const form = abrirDialogo(nuevo ? 'Registrar' : 'Editar movimiento', partes, [
      !nuevo && el('button', { class: 'boton peligro', type: 'button', onclick: borrarMov }, 'Borrar'),
      el('button', { class: 'boton', type: 'button', onclick: cerrar }, 'Cancelar'),
      el('button', { class: 'boton primario', type: 'submit' }, 'Guardar')]);
    form.addEventListener('submit', e => { e.preventDefault(); guardarMov(form); });
    if (nuevo && monto.value === '') setTimeout(() => monto.focus(), 60);
  }

  function guardarMov(form) {
    leer(form);
    const monto = parseMonto(d.monto);
    if (!(monto > 0)) return aviso('Escribe un monto mayor que cero.');
    if (!d.cuenta || !porId(S.cuentas, d.cuenta)) return aviso('Elige la cuenta.');
    if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/.test(d.fecha || '')) return aviso('Revisa la fecha.');
    if (d.tipo === 'transferencia' && (!d.destino || d.destino === d.cuenta)) return aviso('Elige a qué cuenta va.');
    if (d.tipo === 'gasto' && !d.categoria && S.categorias.some(c => c.tipo === 'gasto')) return aviso('Elige una categoría.');
    const conPlan = (d.tipo === 'pago' || d.tipo === 'ingreso') && d.plan && porId(S.plan, d.plan);
    const m = {
      id: mov ? mov.id : uid(),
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
      razon: String(d.razon || '').trim(),
      ok: !!d.ok,
    };
    if (mov) Object.assign(mov, m); else S.movs.push(m);
    localStorage.setItem(KEY + ':cuenta', m.cuenta);
    guardar();
    cerrar();
    render();
    toast('Guardado');
    return true;
  }

  function borrarMov() {
    if (!confirm('¿Borrar este movimiento?')) return;
    S.movs = S.movs.filter(x => x !== mov);
    guardar();
    cerrar();
    render();
    toast('Borrado');
  }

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
  plan: () => ({ tipo: 'pago', nombre: '', monto: '', dia: 15, cuenta: (S.cuentas.find(c => c.tipo === 'banco') || S.cuentas[0] || {}).id || '', destino: '', deuda: '', categoria: '', desde: mesDe(hoyISO()), hasta: '', meses: [], nota: '' }),
  cuentas: () => ({ nombre: '', tipo: 'banco', saldo: 0, fecha: hoyISO() }),
  categorias: () => ({ nombre: '', tipo: 'gasto', presupuesto: 0 }),
  deudas: () => ({ nombre: '', saldo: '', fecha: hoyISO(), cuota: '', tasa: '', nota: '' }),
  metas: () => ({ nombre: '', tipo: 'ahorro', ref: '', inicial: '', objetivo: '', acumulado: '', fecha: '', nota: '' }),
};

function control(f, v) {
  let c;
  if (f.t === 'select') c = sel(f.k, f.op, v);
  else if (f.t === 'textarea') { c = el('textarea', { name: f.k, rows: 2 }); c.value = v || ''; }
  else if (f.t === 'money') { c = el('input', { name: f.k, type: 'text', inputmode: 'decimal', autocomplete: 'off' }); c.value = v === '' || v == null ? '' : String(v); }
  else if (f.t === 'int') { c = el('input', { name: f.k, type: 'number', min: f.min, max: f.max, step: 1, inputmode: 'numeric' }); c.value = v ?? ''; }
  else if (f.t === 'num') { c = el('input', { name: f.k, type: 'text', inputmode: 'decimal' }); c.value = v ?? ''; }
  else if (f.t === 'meses') { c = el('input', { name: f.k, type: 'text', inputmode: 'numeric', placeholder: '4,8,12' }); c.value = (v || []).join(','); }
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

function editar(col, obj) {
  const nuevo = !obj;
  const datos = obj ? { ...obj } : DEFECTOS[col]();
  const campos = CAMPOS[col]();
  const form = abrirDialogo((nuevo ? 'Agregar ' : 'Editar ') + NOMBRES[col], campos.map(f => control(f, datos[f.k])), [
    !nuevo && el('button', { class: 'boton peligro', type: 'button', onclick: () => borrar(col, obj) }, 'Borrar'),
    el('button', { class: 'boton', type: 'button', onclick: cerrar }, 'Cancelar'),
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
      } else {
        v = v == null ? '' : String(v).trim();
        if (f.req && !v) return aviso(`Falta «${f.l}».`);
      }
      datos[f.k] = v;
    }
    if (nuevo) { datos.id = uid(); S[col].push(datos); } else Object.assign(obj, datos);
    guardar();
    cerrar();
    render();
    toast('Guardado');
  });
}

function borrar(col, obj) {
  const n = enUso(col, obj.id);
  if (n && col !== 'plan') return aviso(`No se puede borrar: se usa en ${n} registros. Cámbialos primero.`);
  if (!confirm(n ? `Hay ${n} movimientos ligados a esto. Se quedan, pero ya no cuentan como parte del plan. ¿Borrar?` : '¿Borrar?')) return;
  if (col === 'plan') S.movs.forEach(m => { if (m.plan === obj.id) { m.plan = ''; m.periodo = ''; } });
  S[col] = S[col].filter(x => x !== obj);
  guardar();
  cerrar();
  render();
  toast('Borrado');
}

function vPlan() {
  const bloque = (titulo, col, filas, nota) => el('section', { class: 'tarjeta' },
    el('div', { class: 'sec-tit' }, el('h2', null, titulo), el('button', { class: 'enlace', type: 'button', onclick: () => editar(col) }, '+ Agregar')),
    nota && el('p', { class: 'nota' }, nota),
    filas.length ? el('div', { class: 'lista' }, filas) : el('p', { class: 'vacio' }, 'Nada todavía.'));
  const fila = (col, obj, titulo, sub, der) => el('button', { class: 'fila', type: 'button', onclick: () => editar(col, obj) },
    el('span', { class: 'fila-txt' }, el('span', null, titulo), sub && el('small', null, sub)),
    der != null && el('span', { class: 'monto' }, der));
  const vigencia = it => [
    `día ${it.dia}`,
    it.desde && `desde ${nombreMes(it.desde).toLowerCase()}`,
    it.hasta && `hasta ${nombreMes(it.hasta).toLowerCase()}`,
    it.meses && it.meses.length && `solo en ${it.meses.map(n => MESES[n - 1].slice(0, 3)).join(', ')}`,
  ].filter(Boolean).join(' · ');
  const orden = (a, b) => (a.desde || '').localeCompare(b.desde || '') || a.dia - b.dia;
  const ingresos = S.plan.filter(i => i.tipo === 'ingreso').sort(orden);
  const pagos = S.plan.filter(i => i.tipo === 'pago').sort(orden);
  const gastoCats = S.categorias.filter(c => c.tipo === 'gasto');
  const otrasCats = S.categorias.filter(c => c.tipo !== 'gasto');
  const totalPres = suma(gastoCats, c => Number(c.presupuesto) || 0);
  const maxMes = cierre(mesDe(hoyISO())).maximo;

  const inicio = el('input', { type: 'date', 'aria-label': 'Inicio del plan' });
  inicio.value = S.inicio;
  inicio.addEventListener('change', e => { if (e.target.value) { S.inicio = e.target.value; guardar(); render(); toast('Guardado'); } });

  return [
    seccion('Inicio del plan', el('p', { class: 'nota' }, 'Los ingresos y pagos anteriores a esta fecha no se cuentan.'), inicio),
    bloque('Ingresos', 'plan', ingresos.map(i => fila('plan', i, i.nombre, vigencia(i), dinero(i.monto)))),
    bloque('Pagos fijos', 'plan', pagos.map(i => fila('plan', i, i.nombre, vigencia(i), dinero(i.monto)))),
    bloque('Presupuesto del día a día', 'categorias', [
      ...gastoCats.map(c => fila('categorias', c, c.nombre, null, dinero(Number(c.presupuesto) || 0))),
      kv('Total al mes', dinero(totalPres), 'total')],
      `Este mes puedes gastar como máximo ${dinero(maxMes)}.`),
    bloque('Categorías de pagos e ingresos', 'categorias', otrasCats.map(c => fila('categorias', c, c.nombre, c.tipo === 'fijo' ? 'Pago fijo' : 'Ingreso'))),
    bloque('Cuentas', 'cuentas', S.cuentas.map(c => fila('cuentas', c, c.nombre, `${TIPOS_CUENTA.find(t => t[0] === c.tipo)?.[1] || ''} · saldo al ${fechaCorta(c.fecha)}`, dinero(Number(c.saldo) || 0)))),
    bloque('Préstamos', 'deudas', S.deudas.map(d => fila('deudas', d, d.nombre, [d.cuota && `cuota ${dinero(d.cuota)}`, d.tasa !== '' && d.tasa != null && `${d.tasa} %`, `al ${fechaCorta(d.fecha)}`].filter(Boolean).join(' · '), dinero(d.saldo)))),
    bloque('Metas', 'metas', S.metas.map(mt => fila('metas', mt, mt.nombre, progresoMeta(mt).texto))),
  ];
}

// ---------- Respaldo ----------
async function exportar(compartir) {
  S.ultimoRespaldo = new Date().toISOString();
  guardar();
  const nombre = `mis-cuentas-${hoyISO()}.json`;
  const archivo = new File([JSON.stringify({ ...S, exportado: S.ultimoRespaldo, app: VERSION }, null, 1)], nombre, { type: 'application/json' });
  if (compartir && navigator.canShare && navigator.canShare({ files: [archivo] })) {
    try {
      await navigator.share({ files: [archivo], title: nombre });
      toast('Copia lista');
      render();
      return;
    } catch (e) {
      if (e.name === 'AbortError') return;
    }
  }
  const url = URL.createObjectURL(archivo);
  const a = el('a', { href: url, download: nombre });
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 5000);
  toast('Copia descargada');
  render();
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
  delete d.exportado;
  delete d.app;
  S = normalizar(d);
  S.movs.push(...nuevos);
  guardar();
  mesVista = mesDe(hoyISO());
  render();
  toast(nuevos.length ? `Copia importada; se conservaron ${nuevos.length} movimientos nuevos` : 'Copia importada');
}

function vRespaldo() {
  const archivo = el('input', { type: 'file', accept: 'application/json,.json', hidden: true });
  archivo.addEventListener('change', e => { const f = e.target.files[0]; if (f) importar(f); e.target.value = ''; });
  const persist = el('p', { class: 'nota' }, '');
  if (navigator.storage && navigator.storage.persisted) {
    navigator.storage.persisted().then(ok => {
      persist.textContent = ok
        ? 'El navegador marcó estos datos como permanentes: no los borra solo para liberar espacio.'
        : 'El navegador todavía no marcó estos datos como permanentes. Instalar la app en la pantalla de inicio ayuda.';
    });
  }
  const sinCuadrar = S.movs.filter(m => !m.ok).length;
  return [
    seccion('Tus datos',
      el('p', null, 'Todo lo que registras se guarda solo en este teléfono. No se envía a ningún servidor.'),
      el('p', { class: 'nota' }, 'Si borras los datos del navegador o pierdes el teléfono sin una copia, se pierden.'),
      persist,
      kv('Movimientos', String(S.movs.length)),
      kv('Sin cuadrar con el banco', String(sinCuadrar)),
      kv('Última copia', S.ultimoRespaldo ? new Date(S.ultimoRespaldo).toLocaleString('es') : 'nunca')),
    seccion('Copia de respaldo',
      el('p', { class: 'nota' }, 'Guarda un archivo con todo. Sirve también para cuadrar en la computadora y volver a importarlo.'),
      el('div', { class: 'botones' },
        el('button', { class: 'boton primario', type: 'button', onclick: () => exportar(false) }, 'Descargar copia'),
        navigator.canShare ? el('button', { class: 'boton', type: 'button', onclick: () => exportar(true) }, 'Compartir copia') : null)),
    seccion('Importar',
      el('p', { class: 'nota' }, 'Reemplaza los datos por los de un archivo. Lo que registraste después de exportar ese archivo se conserva.'),
      el('div', { class: 'botones' }, el('button', { class: 'boton', type: 'button', onclick: () => archivo.click() }, 'Elegir archivo')),
      archivo),
    seccion('Empezar de cero',
      el('p', { class: 'nota' }, 'Borra todo lo que hay en la app. Haz una copia antes.'),
      el('button', {
        class: 'boton peligro', type: 'button',
        onclick: () => {
          if (!confirm('¿Borrar todos los datos de la app?')) return;
          if (!confirm('Esto no se puede deshacer. ¿Seguro?')) return;
          S = estadoNuevo();
          guardar();
          render();
          toast('Datos borrados');
        },
      }, 'Borrar todo')),
    el('p', { class: 'nota' }, `Mis cuentas ${VERSION}`),
  ];
}

// ---------- arranque ----------
function iniciar() {
  vista = document.getElementById('vista');
  dlg = document.getElementById('dlg');
  document.querySelectorAll('.tabs button').forEach(b => b.addEventListener('click', () => irA(b.dataset.tab)));
  document.getElementById('btn-nuevo').addEventListener('click', () => abrirMov(null));
  dlg.addEventListener('click', e => { if (e.target === dlg) cerrar(); });
  document.addEventListener('visibilitychange', () => { if (!document.hidden && !dlg.open) render(); });
  render();
  if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => {});
}

if (typeof document !== 'undefined') iniciar();
if (typeof module !== 'undefined') {
  module.exports = {
    cierre, itemsDelMes, atrasados, saldoCuenta, parseMonto, progresoMeta, sumarMes,
    usar(estado, hoy) { S = normalizar(estado); hoyFijo = hoy || null; },
  };
}
