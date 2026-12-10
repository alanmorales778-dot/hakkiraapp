// Radar de oportunidades: servicio del Asistente IA que investiga el mercado para el DUEÑO del negocio.
// Una vez por semana (y cuando el dueño toca «Buscar ahora») junta cuatro fuentes:
// 1) Búsqueda web con IA (Gemini con Google Search; si no hay Gemini, Claude con búsqueda web):
//    tendencias, lo que se habla en redes, fechas que vienen, ofertas de mayoristas y proveedores.
// 2) Mercado Libre (si están MELI_CLIENT_ID y MELI_CLIENT_SECRET): lo más buscado de la semana en Argentina
//    y los precios más bajos de los insumos que el negocio compra.
// 3) Los datos del negocio: rubro, productos con precio y costo, lo que más vende, insumos y lista de compras.
// 4) Lo que el dueño hizo con recomendaciones anteriores (guardó, hizo o descartó).
// Devuelve recomendaciones para vender, para comprar más barato, ideas de redes y fechas.
// Nunca compra ni publica solo: solo recomienda, con el link de donde lo vio.
import { hasAI } from './ai';
import { rubroOf } from './rubros';
import { todayAR, addDays, money } from './format';
import { moduleAccess } from './modules';
import { getCatalog } from './plan-catalog';
import { reportError } from './alerts';

export const RADAR_LIMITS = { manualPerWeek: 2, chatPerDay: 10, chatPerMonth: 120 };
export const RADAR_EVERY_DAYS = 7;
export const SECTIONS = {
  vender: 'Para vender',
  comprar: 'Para comprar más barato',
  redes: 'Lo que se habla en redes',
  fechas: 'Fechas que vienen',
};

const clip = (s, n) => {
  const t = String(s ?? '').replace(/\s+/g, ' ').trim();
  return t.length > n ? `${t.slice(0, n - 1)}…` : t;
};
const numOrNull = (v) => {
  if (v === null || v === undefined || v === '') return null;
  const n = Number(String(v).replace(/[^\d.,-]/g, '').replace(/\.(?=\d{3}(\D|$))/g, '').replace(',', '.'));
  return Number.isFinite(n) && n > 0 ? Math.round(n) : null;
};
const hostOf = (u) => {
  try {
    return new URL(u).hostname.replace(/^www\./, '').toLowerCase();
  } catch {
    return '';
  }
};
const googleLink = (q) => `https://www.google.com/search?q=${encodeURIComponent(q)}`;
// Id estable por recomendación (para guardar lo que el dueño hizo con ella).
const itemId = (section, i, title) => {
  let h = 0;
  for (const ch of `${section}:${title}`) h = (h * 31 + ch.charCodeAt(0)) | 0;
  return `${section.slice(0, 2)}${i}-${(h >>> 0).toString(36)}`;
};

// ---------- Ajustes ----------
export async function loadRadarSettings(db, bakeryId) {
  const { data } = await db.from('radar_settings').select('*').eq('bakery_id', bakeryId).maybeSingle();
  return data || { bakery_id: bakeryId, enabled: false, focus: '', zone: '', suppliers: '', avoid: '', last_run_at: null, fresh: true };
}

export function zoneOf(bakery, settings) {
  if (settings?.zone) return settings.zone;
  // De la dirección de retiro solo se usa barrio/ciudad (las últimas partes), nunca la calle.
  const parts = String(bakery.pickup_address || '').split(',').map((s) => s.trim()).filter(Boolean);
  return parts.length > 1 ? parts.slice(-2).join(', ') : 'Argentina';
}

// ---------- Mercado Libre (opcional) ----------
let meliCache = { token: null, exp: 0 };
export const hasMeli = () => !!(process.env.MELI_CLIENT_ID && process.env.MELI_CLIENT_SECRET);

async function meliToken() {
  if (!hasMeli()) return null;
  if (meliCache.token && Date.now() < meliCache.exp) return meliCache.token;
  const res = await fetch('https://api.mercadolibre.com/oauth/token', {
    method: 'POST',
    headers: { 'content-type': 'application/x-www-form-urlencoded', accept: 'application/json' },
    body: new URLSearchParams({ grant_type: 'client_credentials', client_id: process.env.MELI_CLIENT_ID, client_secret: process.env.MELI_CLIENT_SECRET }),
    signal: AbortSignal.timeout(8000),
  });
  const body = await res.json().catch(() => null);
  if (!res.ok || !body?.access_token) {
    console.error('radar meli token', res.status, body?.message);
    return null;
  }
  meliCache = { token: body.access_token, exp: Date.now() + Math.max(60, (Number(body.expires_in) || 21600) - 300) * 1000 };
  return meliCache.token;
}

async function meliGet(token, path) {
  const res = await fetch(`https://api.mercadolibre.com${path}`, { headers: { authorization: `Bearer ${token}` }, signal: AbortSignal.timeout(8000) });
  if (!res.ok) {
    console.error('radar meli', path.split('?')[0], res.status);
    return null;
  }
  return res.json().catch(() => null);
}

// Lo más buscado de la semana en Mercado Libre Argentina y los precios más bajos de algunos insumos.
export async function meliData(queries = []) {
  const token = await meliToken().catch(() => null);
  if (!token) return null;
  const trends = await meliGet(token, '/trends/MLA').catch(() => null);
  const offers = [];
  for (const q of queries.slice(0, 6)) {
    const r = await meliGet(token, `/sites/MLA/search?q=${encodeURIComponent(q)}&limit=12`).catch(() => null);
    const items = (r?.results || [])
      .filter((x) => x?.price > 0 && x?.permalink)
      .sort((a, b) => a.price - b.price)
      .slice(0, 3)
      .map((x) => ({ query: q, title: clip(x.title, 90), price: Math.round(x.price), url: x.permalink, freeShipping: !!x.shipping?.free_shipping, condition: x.condition }));
    offers.push(...items);
  }
  return {
    trends: (Array.isArray(trends) ? trends : []).slice(0, 30).map((t) => t.keyword).filter(Boolean),
    offers,
  };
}

// ---------- IA con búsqueda web ----------
async function geminiSearch(prompt, { maxTokens = 4000, timeoutMs = 80000 } = {}) {
  const model = process.env.RADAR_AI_MODEL || 'gemini-3.5-flash';
  const call = (m) => fetch(`https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(m)}:generateContent`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-goog-api-key': process.env.GEMINI_API_KEY },
    body: JSON.stringify({
      contents: [{ role: 'user', parts: [{ text: prompt }] }],
      tools: [{ google_search: {} }],
      generationConfig: { maxOutputTokens: maxTokens, temperature: 0.4 },
    }),
    signal: AbortSignal.timeout(timeoutMs),
  });
  let res = await call(model);
  if (!res.ok && [429, 500, 503, 404].includes(res.status)) {
    const backup = process.env.GEMINI_BACKUP_MODEL || (model === 'gemini-3.5-flash' ? 'gemini-3.5-flash-lite' : 'gemini-3.5-flash');
    console.error(`radar gemini ${model} ${res.status}: uso ${backup}`);
    res = await call(backup);
  }
  const body = await res.json().catch(() => null);
  if (!res.ok) {
    console.error('radar gemini', res.status, body?.error?.message);
    throw new Error('ai_failed');
  }
  const cand = body?.candidates?.[0];
  const text = (cand?.content?.parts || []).filter((p) => !p.thought).map((p) => p.text || '').join('');
  const sources = (cand?.groundingMetadata?.groundingChunks || [])
    .map((c) => c.web)
    .filter((w) => w?.uri)
    .map((w) => ({ title: clip(w.title || hostOf(w.uri), 80), url: w.uri, host: String(w.title || '').toLowerCase().replace(/^www\./, '') || hostOf(w.uri) }));
  return { text, sources };
}

async function claudeSearch(prompt, { maxTokens = 4000, timeoutMs = 90000 } = {}) {
  const res = await fetch('https://api.anthropic.com/v1/messages', {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-api-key': process.env.ANTHROPIC_API_KEY, 'anthropic-version': '2023-06-01' },
    body: JSON.stringify({
      model: process.env.RADAR_CLAUDE_MODEL || process.env.RECIPE_AI_MODEL || 'claude-haiku-5-5',
      max_tokens: maxTokens,
      tools: [{ type: 'web_search_20250305', name: 'web_search', max_uses: 6, user_location: { type: 'approximate', country: 'AR', timezone: 'America/Argentina/Buenos_Aires' } }],
      messages: [{ role: 'user', content: prompt }],
    }),
    signal: AbortSignal.timeout(timeoutMs),
  });
  const body = await res.json().catch(() => null);
  if (!res.ok) {
    console.error('radar claude', res.status, body?.error?.message);
    throw new Error('ai_failed');
  }
  const blocks = body?.content || [];
  const text = blocks.filter((b) => b.type === 'text').map((b) => b.text).join('');
  const sources = [];
  for (const b of blocks) {
    if (b.type === 'web_search_tool_result' && Array.isArray(b.content)) {
      for (const r of b.content) if (r?.url) sources.push({ title: clip(r.title || hostOf(r.url), 80), url: r.url, host: hostOf(r.url) });
    }
  }
  return { text, sources };
}

// Pregunta con búsqueda web. Devuelve { text, sources } o null si no hay IA o falló.
export async function searchAI(prompt, opts = {}) {
  if (!hasAI()) return null;
  try {
    return process.env.GEMINI_API_KEY ? await geminiSearch(prompt, opts) : await claudeSearch(prompt, opts);
  } catch (e) {
    console.error('radar', String(e?.message || e));
    if (process.env.GEMINI_API_KEY && process.env.ANTHROPIC_API_KEY) {
      try {
        return await claudeSearch(prompt, opts);
      } catch (e2) {
        console.error('radar claude de respaldo', String(e2?.message || e2));
      }
    }
    return null;
  }
}

export function parseJson(text) {
  const raw = String(text || '').replace(/```(?:json)?/g, '');
  const a = raw.indexOf('{');
  const b = raw.lastIndexOf('}');
  if (a < 0 || b <= a) return null;
  try {
    return JSON.parse(raw.slice(a, b + 1));
  } catch {
    return null;
  }
}

// Un link solo se muestra si viene de algo que la búsqueda realmente vio (o de Mercado Libre).
// Si no, se cambia por una búsqueda en Google del tema: así nunca mostramos un link inventado.
export function safeUrl(url, fallbackQuery, allowedHosts) {
  const h = hostOf(url);
  if (h && /^https?:/i.test(String(url)) && [...allowedHosts].some((a) => a && (h === a || h.endsWith(`.${a}`) || a.endsWith(`.${h}`)))) return String(url);
  return googleLink(fallbackQuery);
}

// ---------- Datos del negocio ----------
export async function businessContext(admin, bakery, settings) {
  const since = addDays(todayAR(), -90);
  const [{ data: products }, { data: orders }, { data: ingredients }, { data: shopping }, { data: feedback }, { data: last }] = await Promise.all([
    admin.from('products').select('name,price,cost,category,visible').eq('bakery_id', bakery.id).not('sheet_row', 'is', null).limit(80),
    admin.from('orders').select('product_name,quantity,total,status').eq('bakery_id', bakery.id).gte('date', since).not('status', 'in', '(cancelado,vencido)').limit(2000),
    admin.from('ingredients').select('name,purchase_unit,qty,unit,price,supplier').eq('bakery_id', bakery.id).not('price', 'is', null).limit(150),
    admin.from('shopping_items').select('name,qty,unit,est_cost').eq('bakery_id', bakery.id).eq('bought', false).limit(40),
    admin.from('radar_feedback').select('section,title,action').eq('bakery_id', bakery.id).order('created_at', { ascending: false }).limit(60),
    admin.from('radar_reports').select('items').eq('bakery_id', bakery.id).eq('status', 'ok').order('created_at', { ascending: false }).limit(2),
  ]);

  const sales = new Map();
  for (const o of orders || []) {
    const k = o.product_name || 'otro';
    const s = sales.get(k) || { qty: 0, total: 0 };
    s.qty += Number(o.quantity) || 1;
    s.total += Number(o.total) || 0;
    sales.set(k, s);
  }
  const topSales = [...sales.entries()].sort((a, b) => b[1].total - a[1].total).slice(0, 8);
  const prods = (products || []).filter((p) => p.visible !== false).slice(0, 40).map((p) => {
    const margin = p.price && p.cost ? Math.round(((p.price - p.cost) / p.price) * 100) : null;
    return `${clip(p.name, 60)} — ${money(p.price)}${margin !== null ? ` (margen ${margin} %)` : ''}${p.category ? ` [${clip(p.category, 30)}]` : ''}`;
  });
  // Los insumos más caros de comprar primero: ahí está el ahorro.
  const ings = (ingredients || []).sort((a, b) => (Number(b.price) || 0) - (Number(a.price) || 0)).slice(0, 15)
    .map((i) => `${clip(i.name, 50)}: paga ${money(i.price)} por ${i.qty || 1} ${i.unit || i.purchase_unit || 'u'}${i.purchase_unit ? ` (${clip(i.purchase_unit, 30)})` : ''}${i.supplier ? ` en ${clip(i.supplier, 40)}` : ''}`);
  const toBuy = (shopping || []).map((s) => `${clip(s.name, 50)}${s.qty ? ` (${s.qty} ${s.unit || ''})` : ''}`);
  const liked = (feedback || []).filter((f) => f.action !== 'descartar').map((f) => clip(f.title, 80));
  const discarded = (feedback || []).filter((f) => f.action === 'descartar').map((f) => clip(f.title, 80));
  const recent = (last || []).flatMap((r) => Object.values(r.items || {}).flat().map((x) => clip(x?.title, 80))).filter(Boolean);

  // Para buscar precios en Mercado Libre: lo que hay que comprar ya y los insumos más caros.
  const meliQueries = [...new Set([...(shopping || []).map((s) => s.name), ...(ingredients || []).sort((a, b) => (Number(b.price) || 0) - (Number(a.price) || 0)).map((i) => i.name)].map((n) => clip(n, 50)).filter(Boolean))].slice(0, 6);

  return {
    rubro: rubroOf(bakery).label,
    name: bakery.name,
    zone: zoneOf(bakery, settings),
    prods,
    topSales: topSales.map(([n, s]) => `${clip(n, 60)}: ${s.qty} vendidos, ${money(s.total)}`),
    ings,
    toBuy,
    liked: [...new Set(liked)].slice(0, 12),
    discarded: [...new Set(discarded)].slice(0, 15),
    recent: [...new Set(recent)].slice(0, 25),
    meliQueries,
    counts: { products: (products || []).length, orders: (orders || []).length, ingredients: (ingredients || []).length },
  };
}

function contextText(ctx, settings) {
  const lines = [
    `NEGOCIO: «${ctx.name}», rubro ${ctx.rubro}. Zona: ${ctx.zone}.`,
    ctx.prods.length ? `LO QUE VENDE HOY (precio y margen):\n- ${ctx.prods.join('\n- ')}` : 'Todavía no cargó productos.',
    ctx.topSales.length ? `LO QUE MÁS VENDIÓ EN 90 DÍAS:\n- ${ctx.topSales.join('\n- ')}` : 'Sin ventas registradas en 90 días.',
    ctx.ings.length ? `INSUMOS/MERCADERÍA QUE COMPRA (precio que paga hoy):\n- ${ctx.ings.join('\n- ')}` : '',
    ctx.toBuy.length ? `TIENE QUE COMPRAR PRONTO (lista de compras):\n- ${ctx.toBuy.join('\n- ')}` : '',
    settings?.focus ? `LO QUE LE INTERESA AL DUEÑO: ${clip(settings.focus, 400)}` : '',
    settings?.suppliers ? `PROVEEDORES/MAYORISTAS QUE USA O QUIERE COMPARAR: ${clip(settings.suppliers, 300)}` : '',
    settings?.avoid ? `NO LE RECOMIENDES: ${clip(settings.avoid, 300)}` : '',
    ctx.liked.length ? `LE SIRVIERON ANTES (seguí por esa línea, sin repetir): ${ctx.liked.join('; ')}` : '',
    ctx.discarded.length ? `DESCARTÓ (no lo vuelvas a recomendar ni algo parecido): ${ctx.discarded.join('; ')}` : '',
  ];
  return lines.filter(Boolean).join('\n\n');
}

// ---------- Informe ----------
const REPORT_SHAPE = {
  resumen: 'string (2 oraciones: lo más importante de la semana para este negocio)',
  vender: [{ titulo: 'string', por_que: 'string (la tendencia o demanda que viste)', evidencia: 'string (dato concreto: búsquedas, publicaciones, nota)', precio_sugerido: 'número en ARS o null', como: 'string (cómo lanzarlo esta semana, en 1 o 2 pasos concretos)', plazo: 'esta semana | este mes | temporada', url: 'string (link de donde lo viste)' }],
  comprar: [{ producto: 'string (insumo o mercadería)', oferta: 'string (qué oferta encontraste)', donde: 'string (comercio, mayorista o vendedor)', precio: 'número en ARS o null', precio_actual: 'número en ARS que paga hoy por LA MISMA cantidad que la oferta (sacalo de sus insumos; si la cantidad no es comparable, null)', vence: 'string o null', url: 'string' }],
  redes: [{ tema: 'string', red: 'Instagram | TikTok | Facebook | YouTube | X | otra', idea: 'string (qué publicar para aprovecharlo)', url: 'string' }],
  fechas: [{ fecha: 'AAAA-MM-DD', que: 'string', idea: 'string' }],
};

function reportPrompt(ctx, settings, meli) {
  const today = todayAR();
  return [
    `Sos el «Radar de oportunidades» de HakkiraApp: un analista de mercado para pequeños negocios de Argentina. Hoy es ${today}.`,
    'Tu trabajo: investigar AHORA en la web (usá la búsqueda varias veces) y recomendarle al DUEÑO de este negocio qué vender y dónde comprar más barato. Hablale de vos, en castellano rioplatense, claro y concreto.',
    '',
    contextText(ctx, settings),
    meli?.trends?.length ? `\nLO MÁS BUSCADO ESTA SEMANA EN MERCADO LIBRE ARGENTINA: ${meli.trends.join(', ')}` : '',
    meli?.offers?.length ? `\nPRECIOS MÁS BAJOS EN MERCADO LIBRE DE SUS INSUMOS (título — precio — link):\n- ${meli.offers.map((o) => `[${o.query}] ${o.title} — ${money(o.price)}${o.freeShipping ? ' (envío gratis)' : ''} — ${o.url}`).join('\n- ')}` : '',
    ctx.recent.length ? `\nYA LE RECOMENDASTE HACE POCO (no repitas): ${ctx.recent.join('; ')}` : '',
    '',
    'QUÉ BUSCAR:',
    `1. Tendencias de consumo en Argentina para el rubro ${ctx.rubro} (y en ${ctx.zone} si hay datos): productos o servicios que se están pidiendo, virales en Instagram y TikTok, búsquedas que crecen, fechas comerciales de los próximos 45 días.`,
    '2. Ofertas reales y vigentes de la mercadería o insumos que compra: mayoristas, distribuidoras, supermercados mayoristas, Mercado Libre, ferias o proveedores de su zona. Compará con el precio que paga hoy.',
    '3. De qué se habla en redes que este negocio pueda aprovechar con una publicación.',
    '',
    'REGLAS:',
    '- Recomendá solo lo que ESTE negocio puede vender con su rubro, sus productos y su forma de trabajar. Si podés, apoyate en lo que ya vende bien o en lo que tiene mejor margen.',
    '- 3 a 5 recomendaciones para vender; 0 a 5 ofertas para comprar (solo ofertas que encontraste de verdad, con link; si no hay ninguna buena, dejá la lista vacía); 2 a 4 temas de redes; 0 a 3 fechas.',
    '- Nunca inventes precios, ofertas, datos ni links. Cada url tiene que ser una página que viste en la búsqueda (o un link de Mercado Libre de arriba). Si no estás seguro de un precio, poné null.',
    '- Precios en pesos argentinos. Nada ilegal, ni falsificaciones, ni productos que necesiten habilitación que el negocio no tiene.',
    '- precio_sugerido: si podés, uno coherente con sus precios actuales y su margen.',
    '',
    `Respondé SOLO con un JSON (sin texto antes ni después) con esta forma: ${JSON.stringify(REPORT_SHAPE)}`,
  ].filter((l) => l !== null && l !== undefined).join('\n');
}

export function normalizeReport(raw, { sources = [], meli = null } = {}) {
  const allowed = new Set(sources.map((s) => s.host).filter(Boolean));
  for (const o of meli?.offers || []) allowed.add(hostOf(o.url));
  const arr = (v, n) => (Array.isArray(v) ? v.filter((x) => x && typeof x === 'object').slice(0, n) : []);
  const vender = arr(raw?.vender, 5).filter((x) => x.titulo).map((x, i) => ({
    id: itemId('vender', i, x.titulo),
    title: clip(x.titulo, 90),
    why: clip(x.por_que, 300),
    evidence: clip(x.evidencia, 240),
    price: numOrNull(x.precio_sugerido),
    how: clip(x.como, 300),
    when: ['esta semana', 'este mes', 'temporada'].includes(String(x.plazo).toLowerCase()) ? String(x.plazo).toLowerCase() : 'este mes',
    url: safeUrl(x.url, x.titulo, allowed),
  }));
  const comprar = arr(raw?.comprar, 5).filter((x) => x.producto && x.oferta).map((x, i) => {
    const price = numOrNull(x.precio);
    const current = numOrNull(x.precio_actual);
    return {
      id: itemId('comprar', i, `${x.producto} ${x.donde}`),
      title: clip(x.producto, 80),
      offer: clip(x.oferta, 240),
      where: clip(x.donde, 80),
      price,
      current,
      saving: price && current && current > price ? current - price : null,
      until: x.vence ? clip(x.vence, 60) : null,
      url: safeUrl(x.url, `${x.producto} ${x.donde || ''} oferta`, allowed),
    };
  });
  const redes = arr(raw?.redes, 4).filter((x) => x.tema).map((x, i) => ({
    id: itemId('redes', i, x.tema),
    title: clip(x.tema, 90),
    network: clip(x.red || 'Redes', 20),
    idea: clip(x.idea, 300),
    url: safeUrl(x.url, x.tema, allowed),
  }));
  const today = todayAR();
  const fechas = arr(raw?.fechas, 3).filter((x) => /^\d{4}-\d{2}-\d{2}$/.test(String(x.fecha)) && x.fecha >= today && x.que).map((x, i) => ({
    id: itemId('fechas', i, x.que),
    title: clip(x.que, 90),
    date: x.fecha,
    idea: clip(x.idea, 300),
  }));
  return { summary: clip(raw?.resumen, 400), items: { vender, comprar, redes, fechas } };
}

// Arma el informe de un negocio y lo guarda. Devuelve { ok, report } o { ok:false, error }.
export async function runRadarFor(admin, bakery, { trigger = 'semanal', notify = null } = {}) {
  const settings = await loadRadarSettings(admin, bakery.id);
  const ctx = await businessContext(admin, bakery, settings);
  const meli = await meliData(ctx.meliQueries).catch(() => null);
  const res = await searchAI(reportPrompt(ctx, settings, meli), { maxTokens: 5000 });
  const parsed = res ? parseJson(res.text) : null;
  const now = new Date().toISOString();
  // Se marca la corrida aunque falle, para no reintentar cada hora gastando IA (reintenta en 1 día).
  const retryAt = new Date(Date.now() - (RADAR_EVERY_DAYS - 1) * 86400e3).toISOString();
  if (!parsed) {
    await admin.from('radar_settings').upsert({ bakery_id: bakery.id, last_run_at: trigger === 'semanal' ? retryAt : settings.last_run_at, updated_at: now }, { onConflict: 'bakery_id' });
    await admin.from('radar_reports').insert({ bakery_id: bakery.id, trigger, status: 'error', error: res ? 'respuesta_invalida' : 'sin_ia' });
    return { ok: false, error: res ? 'La investigación no salió bien esta vez. Probá de nuevo en un rato.' : 'La IA no está disponible en este momento.' };
  }
  const { summary, items } = normalizeReport(parsed, { sources: res.sources, meli });
  const sources = [
    ...res.sources.slice(0, 12).map((s) => ({ title: s.title, url: s.url })),
    ...(meli?.trends?.length ? [{ title: 'Mercado Libre: lo más buscado de la semana', url: 'https://tendencias.mercadolibre.com.ar/' }] : []),
  ];
  const { data: report, error } = await admin.from('radar_reports').insert({ bakery_id: bakery.id, trigger, status: 'ok', summary, items, sources }).select().single();
  if (error) throw error;
  await admin.from('radar_settings').upsert({ bakery_id: bakery.id, last_run_at: now, updated_at: now }, { onConflict: 'bakery_id' });
  if (notify) {
    const n = items.vender.length + items.comprar.length;
    const best = items.comprar.find((c) => c.saving) || items.vender[0];
    await notify(admin, bakery, {
      kind: 'radar',
      title: `Radar: ${n} ${n === 1 ? 'oportunidad nueva' : 'oportunidades nuevas'} para tu negocio`,
      body: best ? (best.saving ? `${best.title}: ahorrás ${money(best.saving)} en ${best.where}.` : `Para vender: ${best.title}.`) : summary,
      url: '/app/asistente/radar',
    });
  }
  return { ok: true, report };
}

// ---------- Charla con el radar ----------
export async function askRadar(admin, bakery, question) {
  const settings = await loadRadarSettings(admin, bakery.id);
  const ctx = await businessContext(admin, bakery, settings);
  const [{ data: history }, { data: last }] = await Promise.all([
    admin.from('radar_messages').select('role,text').eq('bakery_id', bakery.id).order('created_at', { ascending: false }).limit(8),
    admin.from('radar_reports').select('summary,items,created_at').eq('bakery_id', bakery.id).eq('status', 'ok').order('created_at', { ascending: false }).limit(1).maybeSingle(),
  ]);
  const lastText = last ? `ÚLTIMO INFORME DEL RADAR (${last.created_at.slice(0, 10)}): ${last.summary || ''} Recomendaste: ${Object.values(last.items || {}).flat().map((x) => x.title).filter(Boolean).join('; ')}` : '';
  const chat = (history || []).reverse().map((m) => `${m.role === 'dueno' ? 'Dueño' : 'Radar'}: ${clip(m.text, 500)}`).join('\n');
  const prompt = [
    `Sos el «Radar de oportunidades» de HakkiraApp, analista de mercado del dueño de este negocio en Argentina. Hoy es ${todayAR()}.`,
    contextText(ctx, settings),
    lastText,
    chat ? `CHARLA HASTA AHORA:\n${chat}` : '',
    `PREGUNTA DEL DUEÑO: ${clip(question, 600)}`,
    'Buscá en la web lo que haga falta (tendencias, precios, ofertas vigentes, proveedores, lo que se habla en redes) y respondé en castellano rioplatense, de vos.',
    'Respuesta corta y accionable (máximo 8 líneas): una recomendación clara, el dato que la respalda y el próximo paso. Si nombrás un precio u oferta, que sea algo que viste. Nunca inventes datos. Sin markdown pesado: como mucho guiones.',
  ].filter(Boolean).join('\n\n');
  const res = await searchAI(prompt, { maxTokens: 1500, timeoutMs: 60000 });
  if (!res?.text) return null;
  return { text: clip(res.text.replace(/\*\*/g, ''), 1800), sources: res.sources.slice(0, 6).map((s) => ({ title: s.title, url: s.url })) };
}

// ---------- Acceso y límites ----------
export async function radarAccess(admin, bakery) {
  const { data: sub } = await admin.from('subscriptions').select('*').eq('bakery_id', bakery.id).maybeSingle();
  return moduleAccess(sub, bakery, await getCatalog()).radar;
}

export async function manualRunsThisWeek(db, bakeryId) {
  const since = new Date(Date.now() - 7 * 86400e3).toISOString();
  const { count } = await db.from('radar_reports').select('id', { count: 'exact', head: true }).eq('bakery_id', bakeryId).eq('trigger', 'manual').eq('status', 'ok').gte('created_at', since);
  return count || 0;
}

export async function chatUsage(db, bakeryId) {
  const day = new Date(Date.now() - 86400e3).toISOString();
  const month = `${todayAR().slice(0, 7)}-01T03:00:00Z`;
  const [{ count: d }, { count: m }] = await Promise.all([
    db.from('radar_messages').select('id', { count: 'exact', head: true }).eq('bakery_id', bakeryId).eq('role', 'dueno').gte('created_at', day),
    db.from('radar_messages').select('id', { count: 'exact', head: true }).eq('bakery_id', bakeryId).eq('role', 'dueno').gte('created_at', month),
  ]);
  return { day: d || 0, month: m || 0 };
}

// ---------- Cron: informes semanales ----------
export async function runRadar(admin, { limit = 2, deadline = Date.now() + 90000, notify = null } = {}) {
  if (!hasAI()) return 0;
  const due = new Date(Date.now() - RADAR_EVERY_DAYS * 86400e3).toISOString();
  const { data: rows } = await admin.from('radar_settings').select('bakery_id,last_run_at').eq('enabled', true)
    .or(`last_run_at.is.null,last_run_at.lt.${due}`).order('last_run_at', { ascending: true, nullsFirst: true }).limit(20);
  let n = 0;
  for (const r of rows || []) {
    if (n >= limit || Date.now() > deadline) break;
    const { data: bakery } = await admin.from('bakeries').select('*').eq('id', r.bakery_id).maybeSingle();
    if (!bakery || bakery.suspended_at) continue;
    if (!(await radarAccess(admin, bakery))) {
      // Sin el módulo: se apaga para no volver a revisarlo cada hora.
      await admin.from('radar_settings').update({ enabled: false, updated_at: new Date().toISOString() }).eq('bakery_id', bakery.id);
      continue;
    }
    try {
      const out = await runRadarFor(admin, bakery, { trigger: 'semanal', notify });
      if (out.ok) n += 1;
    } catch (e) {
      await reportError('cron:radar', e, { bakeryId: bakery.id });
    }
  }
  return n;
}
