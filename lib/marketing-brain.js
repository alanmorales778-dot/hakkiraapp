// Memoria de Marketing IA: aprende todos los días de tres fuentes y lo usa al crear cada publicación.
// 1) Resultados reales: visitas y pedidos del link de cada publicación, ganancia y la calificación del dueño.
// 2) Gusto del dueño: lo que aprueba sin tocar, lo que rechaza, lo que corrige y los diseños que cambia.
// 3) Su rubro: promedios anónimos de negocios del mismo rubro (solo con 3 o más), para arrancar sin datos.
// Además explora: cada tanto prueba un ángulo con pocos datos para no quedarse siempre con lo mismo.
import { askAI, hasAI } from './ai';
import { todayAR, addDays, weekdayOf, WEEKDAYS } from './format';
import { rubroOf } from './rubros';

// ---------- Vocabulario (la IA clasifica cada publicación con esto) ----------

export const ANGLES = {
  producto: 'mostrar el producto',
  proceso: 'proceso o detrás de escena',
  ocasion: 'ocasión o fecha',
  testimonio: 'cliente o reseña',
  educativo: 'consejo útil',
  precio: 'precio u oferta',
  urgencia: 'últimos lugares',
  historia: 'historia del negocio',
  opciones: 'opciones para elegir',
  humor: 'humor o identificación',
};
export const HOOKS = {
  pregunta: 'una pregunta',
  dato: 'un dato concreto',
  beneficio: 'un beneficio',
  emocion: 'una emoción',
  urgencia: 'urgencia',
  curiosidad: 'curiosidad',
  historia: 'una mini historia',
};
const KIND_LABEL = { post: 'posteos', reel: 'reels', historia: 'historias', carrusel: 'carruseles' };
const TEMPLATE_LABEL = { foto: 'Foto', marco: 'Marco', dividido: 'Dividido', afiche: 'Afiche', lista: 'Lista', fecha: 'Fecha', oferta: 'Oferta', frase: 'Frase', consejo: 'Consejo' };
const DIM_LABEL = { kind: 'formato', plantilla: 'diseño', angulo: 'ángulo', gancho: 'primer renglón', dia: 'día' };

export const RATINGS = { 3: { label: 'Muy bien', emoji: '🔥' }, 2: { label: 'Normal', emoji: '👍' }, 1: { label: 'Mal', emoji: '👎' } };

const valueLabel = (dim, v) => (dim === 'kind' ? `los ${KIND_LABEL[v] || v}` : dim === 'plantilla' ? `el diseño «${TEMPLATE_LABEL[v] || v}»` : dim === 'angulo' ? `el ángulo «${ANGLES[v] || v}»` : dim === 'gancho' ? `arrancar con ${HOOKS[v] || v}` : dim === 'dia' ? `publicar los ${v}` : v);

// ---------- Lectura de la memoria ----------

export async function loadBrain(supabase, bakery) {
  try {
    const { data } = await supabase.from('marketing_brain').select('rules,insights,stats,computed_on').eq('bakery_id', bakery.id).maybeSingle();
    return data || null;
  } catch {
    return null;
  }
}

// Bloque para el prompt: reglas del dueño, qué funciona, qué no, mejores primeros renglones y lo que toca probar.
export function memoryBlock(brain, { explore = null, plan = false } = {}) {
  const rules = (brain?.rules || []).slice(0, 12);
  const st = brain?.stats || {};
  const lines = [];
  if (rules.length) lines.push(`Reglas que aprendiste del dueño (respetalas siempre):\n${rules.map((r) => `- ${r.texto}`).join('\n')}`);
  const good = (brain?.insights || []).filter((i) => i.kind === 'perf' && i.dir === 'up').slice(0, 4);
  const bad = (brain?.insights || []).filter((i) => i.kind === 'perf' && i.dir === 'down').slice(0, 3);
  if (good.length) lines.push(`Lo que mejor le funciona a este negocio (resultados reales):\n${good.map((i) => `- ${i.prompt}`).join('\n')}`);
  if (bad.length) lines.push(`Lo que peor le funciona (evitalo salvo que te lo pidan):\n${bad.map((i) => `- ${i.prompt}`).join('\n')}`);
  if (!plan && st.bestHooks?.length) lines.push(`Primeros renglones de sus publicaciones que más vendieron (inspirate en el tono, no los copies):\n${st.bestHooks.slice(0, 3).map((h) => `- «${h}»`).join('\n')}`);
  const rubro = (brain?.insights || []).filter((i) => i.kind === 'rubro').slice(0, 3);
  if (rubro.length && !good.length) lines.push(`En negocios del mismo rubro funciona mejor (todavía hay pocos datos propios):\n${rubro.map((i) => `- ${i.prompt}`).join('\n')}`);
  if (plan && st.bestDay) lines.push(`Su mejor día para publicar: ${st.bestDay}. Su mejor formato: ${KIND_LABEL[st.bestKind] || 'sin datos'}.`);
  if (explore) lines.push(`EXPERIMENTO: esta vez usá a propósito el ángulo «${ANGLES[explore]}» (tipo_angulo = ${explore}). Todavía hay pocos datos de cómo le va a este negocio y queremos aprender. Hacelo bien, no a medias.`);
  if (!lines.length) return null;
  return `MEMORIA DE MARKETING DE ESTE NEGOCIO (se actualiza todos los días con resultados y decisiones del dueño):\n${lines.join('\n\n')}`;
}

// Exploración: 1 de cada 5 publicaciones prueba el ángulo con menos datos.
export function pickExploration(brain, rand = Math.random) {
  if (rand() >= 0.2) return null;
  const counts = brain?.stats?.dims?.angulo || {};
  const keys = Object.keys(ANGLES).filter((k) => k !== 'precio');
  const under = keys.filter((k) => (counts[k]?.n || 0) < 3);
  const pool = under.length ? under : keys;
  pool.sort((a, b) => (counts[a]?.n || 0) - (counts[b]?.n || 0));
  const top = pool.slice(0, 3);
  return top[Math.floor(rand() * top.length)] || null;
}

// ---------- Puntajes ----------

const median = (xs) => { const a = [...xs].sort((x, y) => x - y); return a.length ? a[Math.floor(a.length / 2)] : 0; };
const words = (t) => new Set(String(t || '').toLowerCase().replace(/[^\p{L}\p{N}\s]/gu, ' ').split(/\s+/).filter((w) => w.length > 2));
export function editRatio(a, b) {
  const A = words(a); const B = words(b);
  if (!A.size && !B.size) return 0;
  const inter = [...A].filter((w) => B.has(w)).length;
  return 1 - inter / (A.size + B.size - inter);
}

// Rendimiento de una publicación publicada, 0 a 1 (relativo al propio negocio). null si todavía no hay señal.
export function perfScore(it, res, medClicks) {
  const orders = res?.orders || 0;
  const clicks = it.clicks || 0;
  const ratingPart = it.rating ? { 3: 1, 2: 0.5, 1: 0 }[it.rating] : null;
  const hasLink = clicks > 0 || orders > 0;
  if (!hasLink && ratingPart === null) return null;
  const o = Math.min(orders, 3) / 3;
  const c = clicks / (clicks + medClicks + 1);
  if (ratingPart === null) return 0.6 * o + 0.4 * c;
  if (!hasLink) return ratingPart;
  return 0.45 * o + 0.25 * c + 0.3 * ratingPart;
}

// Gusto del dueño, 0 a 1: rechazada 0; aprobada sin tocar 1; baja con cada pedido de cambio, edición o cambio de diseño.
export function tasteScore(it) {
  if (it.status === 'rechazada') return 0;
  if (!['aprobada', 'publicada'].includes(it.status)) return null;
  const c = it.content || {};
  let s = 1 - 0.15 * (it.revisions || 0);
  if (c.original?.texto) s -= 0.4 * Math.min(1, editRatio(c.original.texto, c.texto));
  if (c.original?.plantilla && c.diseno?.plantilla && c.original.plantilla !== c.diseno.plantilla) s -= 0.1;
  return Math.max(0.1, Math.min(1, s));
}

function features(it) {
  const c = it.content || {};
  const day = it.published_at ? weekdayOf(new Date(new Date(it.published_at).getTime() - 3 * 3600000).toISOString().slice(0, 10)) : it.scheduled_for ? weekdayOf(it.scheduled_for) : null;
  return {
    kind: it.kind,
    plantilla: c.diseno?.plantilla || null,
    angulo: c.tipo_angulo || null,
    gancho: c.tipo_gancho || null,
    dia: day === null ? null : WEEKDAYS[day].toLowerCase(),
  };
}

// Promedio por dimensión con suavizado hacia el promedio general (evita conclusiones con 1 o 2 casos).
function aggregate(rows, key, prior, k = 3) {
  const dims = {};
  for (const r of rows) {
    for (const [dim, v] of Object.entries(r.f)) {
      if (!v) continue;
      const d = (dims[dim] ||= {});
      const x = (d[v] ||= { n: 0, sum: 0 });
      x.n += 1;
      x.sum += r[key];
    }
  }
  for (const d of Object.values(dims)) for (const x of Object.values(d)) x.mean = (x.sum + k * prior) / (x.n + k);
  return dims;
}

const fmtLift = (l) => `${l.toFixed(1).replace('.', ',')}×`;

// ---------- Cálculo diario por negocio ----------

const SOLD = ['pendiente_sena', 'confirmado', 'entregado'];

export async function computeBrain(admin, bakery, { rubroStats = null } = {}) {
  const since = new Date(Date.now() - 180 * 86400000).toISOString();
  const { data: items } = await admin.from('marketing_items')
    .select('id,kind,status,content,revisions,clicks,rating,metrics,product_id,scheduled_for,published_at,created_at,updated_at,source')
    .eq('bakery_id', bakery.id).gte('created_at', since).order('created_at', { ascending: false }).limit(400);
  const list = items || [];
  const ids = list.map((i) => i.id);
  const { data: orders } = ids.length ? await admin.from('orders').select('marketing_item_id,total,quantity,product_id,material_cost,status')
    .eq('bakery_id', bakery.id).in('marketing_item_id', ids).in('status', SOLD) : { data: [] };
  const res = {};
  for (const o of orders || []) {
    const r = (res[o.marketing_item_id] ||= { orders: 0, sales: 0 });
    r.orders += 1;
    r.sales += Number(o.total) || 0;
  }
  const done = list.filter((i) => i.status === 'publicada' || (i.status === 'aprobada' && i.scheduled_for && i.scheduled_for < addDays(todayAR(), -1)));
  const medClicks = median(done.map((i) => i.clicks || 0));
  const perfRows = [];
  const tasteRows = [];
  for (const it of list) {
    const f = features(it);
    const t = tasteScore(it);
    if (t !== null) tasteRows.push({ f, taste: t, it });
    // Se mide el rendimiento a partir de los 2 días de publicada (antes no hubo tiempo).
    const old = it.published_at ? Date.parse(it.published_at) < Date.now() - 2 * 86400000 : it.scheduled_for && it.scheduled_for < addDays(todayAR(), -2);
    if (done.includes(it) && old) {
      const p = perfScore(it, res[it.id], medClicks);
      if (p !== null) perfRows.push({ f, perf: p, it });
    }
  }
  const avgPerf = perfRows.length ? perfRows.reduce((n, r) => n + r.perf, 0) / perfRows.length : 0;
  const avgTaste = tasteRows.length ? tasteRows.reduce((n, r) => n + r.taste, 0) / tasteRows.length : 0;
  const perfDims = aggregate(perfRows, 'perf', avgPerf);
  const tasteDims = aggregate(tasteRows, 'taste', avgTaste);

  // Hallazgos: dimensiones con 3+ casos que se despegan del promedio.
  const insights = [];
  if (perfRows.length >= 5) {
    for (const [dim, vals] of Object.entries(perfDims)) {
      for (const [v, x] of Object.entries(vals)) {
        if (x.n < 3 || !avgPerf) continue;
        const lift = x.mean / avgPerf;
        if (lift >= 1.25) insights.push({ kind: 'perf', dir: 'up', dim, value: v, n: x.n, lift, text: `${cap(valueLabel(dim, v))}: ${fmtLift(lift)} más resultado que tu promedio (${x.n} publicaciones).`, prompt: `${cap(valueLabel(dim, v))}: ${fmtLift(lift)} más resultado que el promedio (${x.n} casos).` });
        else if (lift <= 0.75) insights.push({ kind: 'perf', dir: 'down', dim, value: v, n: x.n, lift, text: `${cap(valueLabel(dim, v))}: ${Math.round((1 - lift) * 100)} % menos resultado que tu promedio (${x.n} publicaciones).`, prompt: `${cap(valueLabel(dim, v))}: ${Math.round((1 - lift) * 100)} % por debajo del promedio (${x.n} casos).` });
      }
    }
  }
  if (tasteRows.length >= 5) {
    for (const [dim, vals] of Object.entries(tasteDims)) {
      if (dim === 'dia') continue;
      for (const [v, x] of Object.entries(vals)) {
        if (x.n < 3 || !avgTaste) continue;
        const lift = x.mean / avgTaste;
        if (lift <= 0.7) insights.push({ kind: 'taste', dir: 'down', dim, value: v, n: x.n, lift, text: `${cap(valueLabel(dim, v))}: lo corregís o rechazás más que el resto, así que lo usa menos.`, prompt: `El dueño suele rechazar o corregir ${valueLabel(dim, v)}.` });
      }
    }
  }
  insights.sort((a, b) => Math.abs(Math.log(b.lift)) - Math.abs(Math.log(a.lift)));

  // Arranque en frío: lo que funciona en el rubro, mientras hay pocos datos propios.
  if (rubroStats && perfRows.length < 8) {
    const mine = rubroStats.filter((r) => r.rubro === (bakery.business_type || 'otro'));
    const byDim = {};
    for (const r of mine) (byDim[r.dim] ||= []).push(r);
    for (const [dim, rows] of Object.entries(byDim)) {
      const avg = rows.reduce((n, r) => n + Number(r.score) * r.n, 0) / Math.max(1, rows.reduce((n, r) => n + r.n, 0));
      const best = rows.filter((r) => r.n >= 5).sort((a, b) => b.score - a.score)[0];
      if (best && avg && best.score / avg >= 1.2) {
        const lift = best.score / avg;
        insights.push({ kind: 'rubro', dir: 'up', dim, value: best.value, n: best.n, lift, text: `En negocios de ${rubroOf(bakery).label.toLowerCase()}, ${valueLabel(dim, best.value)}: ${fmtLift(lift)} más resultado (${best.businesses} negocios).`, prompt: `${cap(valueLabel(dim, best.value))}: ${fmtLift(lift)} más resultado en el rubro.` });
      }
    }
  }

  // Mejores primeros renglones, mejor día y mejor formato.
  const ranked = [...perfRows].sort((a, b) => b.perf - a.perf);
  const bestHooks = ranked.filter((r) => r.perf >= Math.max(0.35, avgPerf)).map((r) => String(r.it.content?.texto || '').split('\n')[0].trim()).filter((t) => t.length >= 15).slice(0, 3);
  const best = (dim) => Object.entries(perfDims[dim] || {}).filter(([, x]) => x.n >= 2).sort((a, b) => b[1].mean - a[1].mean)[0]?.[0] || null;

  // Tendencia: publicaciones de los últimos 30 días contra los 30 anteriores.
  const day = 86400000;
  const win = (from, to) => {
    const xs = done.filter((i) => { const t = Date.parse(i.published_at || `${i.scheduled_for}T15:00:00Z`); return t >= Date.now() - from * day && t < Date.now() - to * day; });
    const o = xs.reduce((n, i) => n + (res[i.id]?.orders || 0), 0);
    const s = xs.reduce((n, i) => n + (res[i.id]?.sales || 0), 0);
    const c = xs.reduce((n, i) => n + (i.clicks || 0), 0);
    return { pieces: xs.length, orders: o, sales: s, clicks: c, ordersPer: xs.length ? o / xs.length : 0, clicksPer: xs.length ? c / xs.length : 0 };
  };
  const trend = { now: win(30, 0), before: win(60, 30) };
  const approvedClean = tasteRows.filter((r) => r.taste >= 0.9).length;

  const stats = {
    dims: Object.fromEntries(Object.entries(perfDims).map(([d, vals]) => [d, Object.fromEntries(Object.entries(vals).map(([v, x]) => [v, { n: x.n, mean: Math.round(x.mean * 1000) / 1000 }]))])),
    taste: Object.fromEntries(Object.entries(tasteDims).map(([d, vals]) => [d, Object.fromEntries(Object.entries(vals).map(([v, x]) => [v, { n: x.n, mean: Math.round(x.mean * 1000) / 1000 }]))])),
    measured: perfRows.length,
    judged: tasteRows.length,
    avgPerf: Math.round(avgPerf * 1000) / 1000,
    acceptance: tasteRows.length ? Math.round((approvedClean / tasteRows.length) * 100) : null,
    bestHooks,
    bestDay: best('dia'),
    bestKind: best('kind'),
    trend,
    unrated: done.filter((i) => i.status === 'publicada' && !i.rating && i.published_at && Date.parse(i.published_at) < Date.now() - 2 * day && Date.parse(i.published_at) > Date.now() - 30 * day).length,
  };
  return { insights: insights.slice(0, 12), stats, perfRows };
}

const cap = (t) => (t ? t[0].toUpperCase() + t.slice(1) : t);

// ---------- Reglas aprendidas (la IA resume correcciones del dueño) ----------

const RULES_SCHEMA = {
  type: 'object',
  properties: {
    reglas: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          texto: { type: 'string', description: 'Regla corta e imperativa para el redactor, en español rioplatense' },
          tipo: { type: 'string', enum: ['evitar', 'preferir', 'estilo'] },
          evidencia: { type: 'integer', description: 'Cuántas correcciones la respaldan' },
        },
        required: ['texto', 'tipo', 'evidencia'],
      },
    },
  },
  required: ['reglas'],
};

// Señales nuevas desde la última vez: rechazos con motivo, pedidos de cambio, ediciones fuertes y cambios de diseño.
async function newSignals(admin, bakeryId, since) {
  let q = admin.from('marketing_items').select('id,status,reject_reason,feedback,content,updated_at,rating,metrics')
    .eq('bakery_id', bakeryId).order('updated_at', { ascending: false }).limit(60);
  if (since) q = q.gt('updated_at', since);
  const { data } = await q;
  const out = [];
  for (const it of data || []) {
    const c = it.content || {};
    if (it.status === 'rechazada') out.push(`Rechazó «${String(c.titulo || '').slice(0, 80)}»${it.reject_reason ? ` porque: ${it.reject_reason}` : ' sin decir por qué'}.`);
    if (it.feedback) out.push(`Pidió este cambio: ${it.feedback}`);
    if (c.original?.texto && editRatio(c.original.texto, c.texto) > 0.2) out.push(`Corrigió el texto.\nANTES: ${c.original.texto.slice(0, 400)}\nDESPUÉS: ${String(c.texto || '').slice(0, 400)}`);
    if (c.original?.titular && c.diseno?.titular && c.original.titular !== c.diseno.titular) out.push(`Cambió el titular de la imagen de «${c.original.titular}» a «${c.diseno.titular}».`);
    if (c.original?.plantilla && c.diseno?.plantilla && c.original.plantilla !== c.diseno.plantilla) out.push(`Cambió el diseño «${c.original.plantilla}» por «${c.diseno.plantilla}».`);
    if (it.metrics?.nota) out.push(`Sobre cómo le fue a «${String(c.titulo || '').slice(0, 60)}»: ${it.metrics.nota}`);
  }
  return out.slice(0, 30);
}

const ruleId = () => Math.random().toString(36).slice(2, 10);

export async function distillRules(admin, bakery, brain) {
  if (!hasAI()) return null;
  const signals = await newSignals(admin, bakery.id, brain?.distilled_at || null);
  if (!signals.length) return null;
  const current = (brain?.rules || []);
  const owner = current.filter((r) => r.origen === 'dueño');
  const learned = current.filter((r) => r.origen !== 'dueño');
  const prompt = [
    'Sos el jefe de redacción de una agencia. Mantenés la lista de reglas que el redactor de IA debe seguir para este negocio, aprendidas de cómo el dueño corrige, rechaza y cambia las publicaciones.',
    `Negocio: «${bakery.name}» (${rubroOf(bakery).label}).`,
    learned.length ? `Reglas aprendidas actuales:\n${learned.map((r) => `- [${r.tipo}, evidencia ${r.evidencia}] ${r.texto}`).join('\n')}` : 'Todavía no hay reglas aprendidas.',
    owner.length ? `Reglas que escribió el dueño (no las repitas ni las contradigas):\n${owner.map((r) => `- ${r.texto}`).join('\n')}` : null,
    `Señales nuevas del dueño:\n${signals.map((s) => `• ${s}`).join('\n')}`,
    'Devolvé la lista actualizada de reglas aprendidas (máximo 10): sumá lo nuevo, subí la evidencia de las que se confirman, reescribí las que se contradicen y sacá las que ya no aplican. Cada regla es concreta y accionable (ej. «No uses signos de exclamación», «Nombrá el barrio en el primer renglón», «Evitá las ofertas: no hace descuentos»). Nada genérico como «escribí bien». No inventes reglas sin señal. Si una señal es un caso aislado y poco claro, no la conviertas en regla.',
  ].filter(Boolean).join('\n\n');
  const raw = await askAI({}, prompt, RULES_SCHEMA, 'marketing-reglas', { maxTokens: 2048, timeoutMs: 25000 });
  if (!raw || !Array.isArray(raw.reglas)) return null;
  const prev = new Map(learned.map((r) => [r.texto.toLowerCase(), r]));
  const fresh = raw.reglas.slice(0, 10).map((r) => {
    const texto = String(r?.texto || '').trim().slice(0, 200);
    const old = prev.get(texto.toLowerCase());
    return texto ? { id: old?.id || ruleId(), texto, tipo: ['evitar', 'preferir', 'estilo'].includes(r.tipo) ? r.tipo : 'estilo', origen: 'aprendida', evidencia: Math.max(1, Math.min(99, Number(r.evidencia) || 1)), desde: old?.desde || todayAR() } : null;
  }).filter(Boolean);
  return [...owner, ...fresh];
}

// ---------- Promedios anónimos por rubro ----------

export async function computeRubroStats(admin) {
  const since = new Date(Date.now() - 180 * 86400000).toISOString();
  const { data: items } = await admin.from('marketing_items').select('id,bakery_id,kind,content,clicks,rating,status,scheduled_for,published_at')
    .in('status', ['publicada', 'aprobada']).gte('created_at', since).limit(20000);
  const { data: bakeries } = await admin.from('bakeries').select('id,business_type,is_test');
  const rubro = new Map((bakeries || []).filter((b) => !b.is_test).map((b) => [b.id, b.business_type || 'otro']));
  const ids = (items || []).map((i) => i.id);
  const res = {};
  for (let i = 0; i < ids.length; i += 500) {
    const { data: orders } = await admin.from('orders').select('marketing_item_id').in('marketing_item_id', ids.slice(i, i + 500)).in('status', SOLD);
    for (const o of orders || []) res[o.marketing_item_id] = { orders: (res[o.marketing_item_id]?.orders || 0) + 1 };
  }
  const byBakery = {};
  for (const it of items || []) if (rubro.has(it.bakery_id)) (byBakery[it.bakery_id] ||= []).push(it);
  const acc = {};
  for (const [bid, list] of Object.entries(byBakery)) {
    const med = median(list.map((i) => i.clicks || 0));
    for (const it of list) {
      const p = perfScore(it, res[it.id], med);
      if (p === null) continue;
      for (const [dim, v] of Object.entries(features(it))) {
        if (!v || dim === 'dia') continue;
        const key = `${rubro.get(bid)}|${dim}|${v}`;
        const x = (acc[key] ||= { n: 0, sum: 0, b: new Set() });
        x.n += 1; x.sum += p; x.b.add(bid);
      }
    }
  }
  const rows = Object.entries(acc).filter(([, x]) => x.b.size >= 3).map(([k, x]) => {
    const [r, dim, value] = k.split('|');
    return { rubro: r, dim, value, n: x.n, businesses: x.b.size, score: Math.round((x.sum / x.n) * 1000) / 1000, updated_at: new Date().toISOString() };
  });
  if (rows.length) await admin.from('marketing_rubro_stats').upsert(rows, { onConflict: 'rubro,dim,value' });
  return rows.length;
}

// ---------- Tarea diaria (cron) ----------

// Recalcula la memoria de hasta `limit` negocios con Marketing por pasada; cada negocio una vez por día.
// La IA solo se llama si hay correcciones nuevas. Los lunes manda el aviso «Lo que aprendí esta semana».
export async function runMarketingBrain(admin, { limit = 6, notify = null, deadline = Date.now() + 25000 } = {}) {
  const today = todayAR();
  // Negocios que usaron Marketing IA en los últimos 60 días (pagos o en prueba).
  const { data: used } = await admin.from('marketing_items').select('bakery_id').gte('created_at', new Date(Date.now() - 60 * 86400000).toISOString()).limit(10000);
  const ids = [...new Set((used || []).map((s) => s.bakery_id))];
  if (!ids.length) return 0;
  const { data: brains } = await admin.from('marketing_brain').select('bakery_id,computed_on,rules,distilled_at,weekly_on,insights').in('bakery_id', ids);
  const byId = new Map((brains || []).map((b) => [b.bakery_id, b]));
  const due = ids.filter((id) => byId.get(id)?.computed_on !== today).slice(0, limit);
  if (!due.length) return 0;

  // Promedios del rubro: una vez por día, en la primera pasada.
  const { data: fresh } = await admin.from('marketing_rubro_stats').select('updated_at').order('updated_at', { ascending: false }).limit(1);
  if (!fresh?.[0] || Date.parse(fresh[0].updated_at) < Date.now() - 20 * 3600000) await computeRubroStats(admin);
  const { data: rubroStats } = await admin.from('marketing_rubro_stats').select('*').limit(5000);

  const { data: bakeries } = await admin.from('bakeries').select('*').in('id', due);
  let done = 0;
  for (const bakery of bakeries || []) {
    if (Date.now() > deadline) break;
    const prev = byId.get(bakery.id) || null;
    const { insights, stats } = await computeBrain(admin, bakery, { rubroStats });
    let rules = prev?.rules || [];
    let distilledAt = prev?.distilled_at || null;
    if (Date.now() < deadline - 8000) {
      const next = await distillRules(admin, bakery, prev).catch(() => null);
      if (next) { rules = next; distilledAt = new Date().toISOString(); }
    }
    const row = { bakery_id: bakery.id, rules, insights, stats, distilled_at: distilledAt, computed_on: today, updated_at: new Date().toISOString() };
    // Aviso semanal (lunes): qué aprendió y cómo viene el rendimiento.
    const monday = weekdayOf(today) === 1;
    if (monday && notify && prev?.weekly_on !== today && !bakery.is_test && (insights.length || rules.length)) {
      const top = insights.find((i) => i.kind === 'perf') || insights[0];
      const t = stats.trend;
      const trendText = t.before.pieces && t.now.pieces ? ` Pedidos por publicación: ${t.now.ordersPer.toFixed(1).replace('.', ',')} (antes ${t.before.ordersPer.toFixed(1).replace('.', ',')}).` : '';
      await notify(admin, bakery, { kind: 'marketing', title: 'Lo que aprendió tu marketing esta semana 🧠', body: `${top ? top.text : `Ya sigue ${rules.length} reglas aprendidas de tus correcciones.`}${trendText}`.slice(0, 300), url: '/app/marketing/aprendizaje' }).catch(() => {});
      row.weekly_on = today;
    }
    await admin.from('marketing_brain').upsert(row, { onConflict: 'bakery_id' });
    done += 1;
  }
  return done;
}

export { KIND_LABEL, TEMPLATE_LABEL, DIM_LABEL, valueLabel };
