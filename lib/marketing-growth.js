// Marketing IA v3: lo que conecta el marketing con los números del negocio.
// - Link rastreable por publicación (/m/<código>) y atribución hasta la ganancia.
// - Fechas comerciales que le sirven a cada rubro.
// - Piloto automático: qué conviene publicar hoy según el cupo libre y el margen.
// - Semáforo de la publicación antes de aprobarla.
// - «Volver a vender»: ocasiones que se repiten y clientes que no vuelven.
import { mergeGroups } from './groups';
import crypto from 'node:crypto';
import { appUrl } from './env';
import { todayAR, addDays, weekdayOf, WEEKDAYS } from './format';
import { capacityMap } from './orders';
import { openSlots } from './slots';
import { upcomingDates } from './marketing';

// ---------- Link rastreable ----------

export const ATTR_COOKIE = 'hk_m';
export const ATTR_DAYS = 30;

const newCode = () => crypto.randomBytes(6).toString('base64url').toLowerCase().replace(/[^a-z0-9]/g, '').padEnd(8, 'x').slice(0, 8);

export const trackedUrl = (code) => (code ? `${appUrl()}/m/${code}` : null);

// Le da un código corto a la publicación si todavía no tiene (reintenta si choca).
export async function ensureShortCode(supabase, item) {
  if (item.short_code) return item.short_code;
  for (let i = 0; i < 4; i += 1) {
    const code = newCode();
    const { data } = await supabase.from('marketing_items').update({ short_code: code })
      .eq('id', item.id).is('short_code', null).select('short_code').maybeSingle();
    if (data?.short_code) return data.short_code;
    const { data: again } = await supabase.from('marketing_items').select('short_code').eq('id', item.id).maybeSingle();
    if (again?.short_code) return again.short_code;
  }
  return null;
}

// Valor de la cookie: «<id de la publicación>.<id del negocio>». El pedido solo se atribuye si es del mismo negocio.
export function attributionFromCookie(value, bakeryId) {
  const [itemId, bId] = String(value || '').split('.');
  const uuid = /^[0-9a-f-]{36}$/i;
  return uuid.test(itemId || '') && bId === bakeryId ? itemId : null;
}

// Ganancia estimada de un pedido: total menos el costo (materiales del trabajo o costo del producto × cantidad).
export function orderProfit(o, costById = {}) {
  const total = Number(o.total) || 0;
  if (o.material_cost !== null && o.material_cost !== undefined) return total - Number(o.material_cost);
  const unit = costById[o.product_id];
  if (unit === null || unit === undefined || !Number(unit)) return null;
  return total - Number(unit) * (Number(o.quantity) || 1);
}

const SOLD = ['pendiente_sena', 'confirmado', 'entregado'];

// Resultados de las publicaciones: pedidos, ventas y ganancia por publicación desde una fecha.
export async function attribution(supabase, bakeryId, { since = null, itemId = null } = {}) {
  let q = supabase.from('orders').select('id,marketing_item_id,product_id,quantity,total,material_cost,status,created_at')
    .eq('bakery_id', bakeryId).not('marketing_item_id', 'is', null).in('status', SOLD).limit(3000);
  if (since) q = q.gte('created_at', since);
  if (itemId) q = q.eq('marketing_item_id', itemId);
  const { data: orders } = await q;
  const list = orders || [];
  const ids = [...new Set(list.map((o) => o.product_id).filter(Boolean))];
  const { data: prods } = ids.length ? await supabase.from('products').select('id,cost').in('id', ids) : { data: [] };
  const costById = Object.fromEntries((prods || []).map((p) => [p.id, p.cost]));
  const byItem = {};
  const total = { orders: 0, sales: 0, profit: 0, profitKnown: true };
  for (const o of list) {
    const r = (byItem[o.marketing_item_id] ||= { orders: 0, sales: 0, profit: 0, profitKnown: true });
    const p = orderProfit(o, costById);
    for (const t of [r, total]) {
      t.orders += 1;
      t.sales += Number(o.total) || 0;
      if (p === null) t.profitKnown = false; else t.profit += p;
    }
  }
  return { byItem, total };
}

// ---------- Fechas comerciales por rubro ----------

// Fechas que no le sirven a un rubro (se ocultan) y fechas propias de cada rubro.
const SKIP = {
  oficios: ['Vuelta a clases', 'Hot Sale (semana aproximada)', 'Black Friday', 'San Valentín', 'Día de la Mujer', 'Día del Amigo', 'Día de las Infancias', 'Día del Maestro', 'Halloween', 'Armado del arbolito', 'Día de la Primavera y del Estudiante'],
  optica: ['Halloween', 'Armado del arbolito', 'Día del Amigo'],
  servicios: ['Armado del arbolito'],
  eventos: ['Vuelta a clases', 'Día del Maestro'],
};
const OWN = {
  oficios: (y) => [[`${y}-04-20`, 'Antes del frío: revisión de gas y calefacción'], [`${y}-10-25`, 'Antes del calor: service de aire acondicionado'], [`${y}-12-15`, 'Antes de las vacaciones: chequeo de la casa']],
  optica: (y) => [[`${y}-02-15`, 'Vuelta a clases: control visual de los chicos'], [`${y}-11-20`, 'Lentes de sol para el verano']],
  belleza: (y) => [[`${y}-12-15`, 'Turnos para las fiestas'], [`${y}-09-15`, 'Temporada de casamientos y egresos']],
  eventos: (y) => [[`${y}-03-15`, 'Reservas para el invierno'], [`${y}-08-01`, 'Reservas de fin de año']],
  servicios: (y) => [[`${y}-02-20`, 'Inscripciones del año'], [`${y}-07-01`, 'Talleres de vacaciones de invierno']],
  cocina: (y) => [[`${y}-12-10`, 'Pedidos para las fiestas (último aviso)']],
  regalos: (y) => [[`${y}-12-10`, 'Regalos de fin de año para equipos y clientes']],
};

export function rubroDates(rubro = 'otro', from = todayAR(), days = 45) {
  const y = Number(from.slice(0, 4));
  const until = addDays(from, days);
  const own = OWN[rubro] ? [...OWN[rubro](y), ...OWN[rubro](y + 1)].filter(([d]) => d >= from && d <= until) : [];
  const skip = new Set(SKIP[rubro] || []);
  return [...upcomingDates(from, days).filter(([, n]) => !skip.has(n)), ...own].sort((a, b) => a[0].localeCompare(b[0]));
}

// La campaña de una fecha se prepara con tiempo: primero la fecha más cercana que esté entre 7 y 25 días;
// si no hay, una que esté entre 4 y 6 días (todavía se llega con una historia y un posteo).
export function nextCampaignDate(rubro, from = todayAR()) {
  return rubroDates(rubro, addDays(from, 7), 18)[0] || rubroDates(rubro, addDays(from, 4), 2)[0] || null;
}

// Días de publicación de las 3 piezas de una campaña (carrusel, posteo, historia), repartidos sin repetir día.
export function campaignSchedule(date, from = todayAR()) {
  const tomorrow = addDays(from, 1);
  const days = Math.max(1, Math.round((Date.parse(date) - Date.parse(tomorrow)) / 86400000));
  const offsets = days >= 14 ? [14, 7, 3] : [Math.round(days * 0.9), Math.round(days * 0.5), Math.min(2, Math.floor(days * 0.2))];
  const out = [];
  for (const n of offsets) {
    let d = addDays(date, -n);
    if (d < tomorrow) d = tomorrow;
    while (out.includes(d) && d < date) d = addDays(d, 1);
    out.push(d);
  }
  return out;
}

// ---------- Piloto automático ----------

// Lugares libres de los próximos días según el cupo diario y el cupo por horario. null si no cargó cupos.
export async function freeCapacity(admin, bakery, days = 7) {
  const from = addDays(todayAR(), Math.max(1, bakery.min_days_ahead ?? 1));
  const to = addDays(todayAR(), Math.max(days, bakery.min_days_ahead ?? 1));
  const { data: rules } = await admin.from('capacity_rules').select('category').eq('bakery_id', bakery.id);
  const slots = bakery.slots || [];
  const slotCap = Number(bakery.slot_capacity) || 0;
  if (!(rules || []).length && !(slotCap && slots.length)) return null;
  const category = (rules || []).some((r) => r.category === '*') ? '*' : rules?.[0]?.category || '*';
  const cap = await capacityMap(admin, bakery, category, from, to);
  const out = [];
  for (const [date, c] of cap) {
    if (c.blocked) continue;
    let free = c.max === null ? null : Math.max(0, c.max - c.used);
    if (slotCap && slots.length) {
      const bySlot = openSlots(slots, c.dayOrders, slotCap, null).reduce((n, s) => n + Math.max(0, s.left || 0), 0);
      free = free === null ? bySlot : Math.min(free, bySlot);
    }
    if (free === null) continue;
    out.push({ date, free, max: c.max });
  }
  return out;
}

const marginOf = (p) => (p.cost && Number(p.price) > 0 ? Math.round((1 - Number(p.cost) / Number(p.price)) * 100) : null);
const shortDay = (d) => `${WEEKDAYS[weekdayOf(d)].slice(0, 3).toLowerCase()} ${Number(d.slice(8, 10))}`;

// Qué publicar hoy: el producto que más deja y que no se promocionó hace 3 semanas,
// empujado hacia los días con lugares libres. Devuelve null si no hay nada que sugerir.
export async function pilotSuggestion(admin, bakery) {
  const since = addDays(todayAR(), -21);
  const [{ data: products }, { data: recent }, free] = await Promise.all([
    admin.from('products').select('id,name,price,cost,photo_url,visible').eq('bakery_id', bakery.id).not('sheet_row', 'is', null).or('visible.is.null,visible.eq.true'),
    admin.from('marketing_items').select('product_id,status').eq('bakery_id', bakery.id).gte('created_at', `${since}T03:00:00Z`).neq('status', 'rechazada'),
    freeCapacity(admin, bakery, 7),
  ]);
  const promoted = new Set((recent || []).map((r) => r.product_id).filter(Boolean));
  // Si ya hay una sugerencia del piloto sin aprobar, no se insiste con otra.
  const candidates = (products || []).filter((p) => Number(p.price) > 0 && !promoted.has(p.id));
  if (!candidates.length) return null;
  candidates.sort((a, b) => (marginOf(b) ?? -1) - (marginOf(a) ?? -1) || (b.photo_url ? 1 : 0) - (a.photo_url ? 1 : 0) || Number(b.price) - Number(a.price));
  const product = candidates[0];
  const openDays = (free || []).filter((d) => d.free > 0);
  const freeTotal = openDays.reduce((n, d) => n + d.free, 0);
  const full = free && free.length && !openDays.length;
  if (full) return { full: true, product: null, days: [], freeTotal: 0, margin: null, occasion: '' };
  const margin = marginOf(product);
  const daysText = openDays.slice(0, 4).map((d) => `${shortDay(d.date)} (${d.free})`).join(', ');
  const reason = [
    openDays.length ? `Tenés ${freeTotal} ${freeTotal === 1 ? 'lugar libre' : 'lugares libres'} en los próximos 7 días: ${daysText}.` : null,
    margin !== null ? `«${product.name}» te deja ${margin} % de margen` : `«${product.name}» es de lo que más vale de tu catálogo`,
    'y no lo publicaste en las últimas 3 semanas.',
  ].filter(Boolean).join(' ');
  const occasion = openDays.length ? `Llenar los lugares libres de esta semana: ${daysText}. Urgencia real, sin inventar descuentos.` : '';
  return { full: false, product, days: openDays, freeTotal, margin, reason, occasion, capacityKnown: !!free };
}

// ---------- Semáforo de la publicación ----------

export function pieceScore(item, { product = null } = {}) {
  const c = item.content || {};
  const first = String(c.texto || '').split('\n')[0].trim();
  const m = product ? marginOf(product) : null;
  const checks = [
    { ok: first.length >= 15 && first.length <= 125, label: 'Gancho', tip: first.length > 125 ? 'El primer renglón es largo: se corta antes del «más».' : first.length < 15 ? 'El primer renglón es muy corto: contá algo concreto.' : 'El primer renglón se lee entero.' },
    { ok: !product || !!product.photo_url, warn: !!product && !product.photo_url, label: 'Foto', tip: product && !product.photo_url ? 'Sin foto real del producto: con una buena foto vende mucho más.' : 'Tiene imagen lista.' },
    { ok: !!String(c.llamado || c.diseno?.llamado || '').trim(), label: 'Llamado a la acción', tip: 'Dice qué hacer para comprar.' },
    { ok: (c.hashtags || []).length >= 3 && (c.hashtags || []).length <= 5, warn: true, label: 'Hashtags', tip: 'Entre 3 y 5 específicos.' },
    { ok: !(c.alertas || []).length, label: 'Datos correctos', tip: (c.alertas || []).length ? 'Hay avisos para revisar arriba.' : 'Precios y palabras revisados.' },
    m === null ? null : { ok: m >= 30, warn: true, label: 'Margen', tip: m >= 30 ? `Este producto te deja ${m} %.` : `Este producto te deja solo ${m} %: conviene empujar otro.` },
  ].filter(Boolean);
  const bad = checks.filter((x) => !x.ok && !x.warn).length;
  const warn = checks.filter((x) => !x.ok && x.warn).length;
  const level = bad ? 'rojo' : warn ? 'amarillo' : 'verde';
  return { level, checks, label: level === 'verde' ? 'Lista para salir' : level === 'amarillo' ? 'Se puede mejorar' : 'Revisala antes de publicar' };
}

// ---------- Volver a vender ----------

export const INACTIVE_DAYS = 60;

// Ocasiones que vuelven: pedidos de hace ~1 año cuya fecha se cumple en los próximos 35 días,
// clientes que no compran hace más de 60 días y pedidos entregados sin reseña.
export async function winBackLists(supabase, bakeryId) {
  const today = todayAR();
  const [{ data: yearAgo }, { data: recentOrders }, { data: nudges }, { data: delivered }] = await Promise.all([
    supabase.from('orders').select('id,customer_id,customer_name,customer_phone,product_id,product_name,occasion,date')
      .eq('bakery_id', bakeryId).in('status', ['confirmado', 'entregado']).gte('date', addDays(today, -365)).lte('date', addDays(today, -330)).order('date').limit(200),
    supabase.from('orders').select('customer_id,customer_name,customer_phone,product_name,date,status')
      .eq('bakery_id', bakeryId).in('status', SOLD).gte('date', addDays(today, -400)).order('date', { ascending: false }).limit(3000),
    supabase.from('customer_nudges').select('kind,ref,sent_at').eq('bakery_id', bakeryId).gte('sent_at', new Date(Date.now() - 400 * 86400000).toISOString()).limit(3000),
    supabase.from('orders').select('id,group_id,status,quantity,customer_name,customer_phone,product_name,date,public_token').eq('bakery_id', bakeryId).eq('status', 'entregado')
      .gte('date', addDays(today, -14)).lte('date', today).order('date', { ascending: false }).limit(60),
  ]);
  const sent = new Set((nudges || []).map((n) => `${n.kind}:${n.ref}`));
  const lastByCustomer = new Map();
  for (const o of recentOrders || []) if (o.customer_id && !lastByCustomer.has(o.customer_id)) lastByCustomer.set(o.customer_id, o);

  // Ocasión: el cliente no volvió a pedir desde entonces (si ya pidió para este año, no hace falta).
  const occasions = (yearAgo || []).filter((o) => o.customer_phone && !sent.has(`ocasion:${o.id}`)).filter((o) => {
    const last = o.customer_id ? lastByCustomer.get(o.customer_id) : null;
    return !last || last.date <= addDays(o.date, 30);
  }).map((o) => ({ ...o, next: addDays(o.date, 365), daysLeft: 365 - Math.round((Date.parse(today) - Date.parse(o.date)) / 86400000) }));

  const inactive = [...lastByCustomer.values()].filter((o) => o.customer_phone && o.date < addDays(today, -INACTIVE_DAYS) && o.date >= addDays(today, -365))
    .filter((o) => !sent.has(`inactivo:${o.customer_id}:${o.date}`))
    .map((o) => ({ ...o, days: Math.round((Date.parse(today) - Date.parse(o.date)) / 86400000) }))
    .sort((a, b) => a.days - b.days).slice(0, 40);

  const done = mergeGroups(delivered);
  const ids = done.map((o) => o.id);
  const { data: reviewed } = ids.length ? await supabase.from('reviews').select('order_id').in('order_id', ids) : { data: [] };
  const hasReview = new Set((reviewed || []).map((r) => r.order_id));
  const reviews = done.filter((o) => o.customer_phone && !hasReview.has(o.id) && !sent.has(`resena:${o.id}`));

  return { occasions, inactive, reviews };
}

export function reviewMessage(bakery, o, link) {
  const first = String(o.customer_name || '').split(' ')[0];
  return `¡Hola ${first}! Gracias por elegir ${bakery.name}. ¿Nos contás qué te pareció ${o.product_name}? Son 10 segundos y nos ayuda muchísimo: ${link}`;
}
