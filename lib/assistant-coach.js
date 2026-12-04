// Entrenador diario del Asistente IA y del bot de WhatsApp (los dos usan el mismo cerebro).
// Una vez por día, por negocio, relee las charlas nuevas y aprende de cuatro fuentes:
// 1) Cómo terminó cada charla: pedido hecho, pedido armado sin confirmar, cliente que dejó de responder,
//    charla que necesitó al dueño. De ahí saca «lecciones» de estilo (cómo llevar la charla) que se aplican solas.
// 2) Lo que respondió el dueño cuando tomó una charla → propuestas de pregunta y respuesta para aprobar.
// 3) Las correcciones del dueño («Así no: debió decir…») → lección + respuesta guardada.
// 4) Las preguntas de los clientes → preguntas frecuentes del rubro (anónimas), que se muestran a todos los
//    negocios del rubro en «Entrenar» para que las respondan antes de que se las hagan.
// Las lecciones nunca traen datos (precios, plazos, políticas): eso solo lo carga o aprueba el dueño.
import { askAI, hasAI, useAI } from './ai';
import { rubroOf } from './rubros';
import { todayAR } from './format';

const MAX_LESSONS = 15;
const clip = (s, n) => {
  const t = String(s || '').replace(/\s+/g, ' ').trim();
  return t.length > n ? `${t.slice(0, n - 1)}…` : t;
};
export const normQ = (s) => String(s || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9 ]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 200);
const scrub = (s) => String(s || '').replace(/\+?\d[\d\s().-]{7,}\d/g, '[tel]').replace(/[\w.+-]+@[\w-]+\.[\w.]+/g, '[mail]');

// ---------- Para el prompt ----------
export async function loadLessons(admin, bakery) {
  const { data } = await admin.from('assistant_lessons').select('text,kind').eq('bakery_id', bakery.id).eq('active', true).order('created_at', { ascending: false }).limit(MAX_LESSONS);
  if (!data?.length) return '';
  const fix = data.filter((l) => l.kind === 'correccion');
  const style = data.filter((l) => l.kind !== 'correccion');
  return [
    'LO QUE APRENDISTE DE TUS CHARLAS ANTERIORES CON CLIENTES DE ESTE NEGOCIO (aplicalo siempre; son formas de atender, no datos):',
    ...fix.map((l) => `- (te corrigió el dueño) ${l.text}`),
    ...style.map((l) => `- ${l.text}`),
  ].join('\n');
}

// ---------- Charlas a revisar ----------
async function conversationsToReview(admin, bakery, since) {
  const { data: convs } = await admin.from('assistant_conversations')
    .select('id,channel,status,order_id,order_draft,messages_count,last_message_at')
    .eq('bakery_id', bakery.id).in('channel', ['catalogo', 'whatsapp', 'prueba'])
    .gte('last_message_at', since).lt('last_message_at', new Date(Date.now() - 30 * 60000).toISOString())
    .is('reviewed_at', null)
    .order('last_message_at', { ascending: false }).limit(30);
  if (!convs?.length) return [];
  const { data: msgs } = await admin.from('assistant_messages').select('id,conversation_id,role,text,meta,created_at')
    .in('conversation_id', convs.map((c) => c.id)).order('created_at').limit(900);
  const by = new Map(convs.map((c) => [c.id, { ...c, msgs: [] }]));
  for (const m of msgs || []) by.get(m.conversation_id)?.msgs.push(m);
  return [...by.values()].filter((c) => c.msgs.some((m) => m.role === 'cliente'));
}

function outcome(c) {
  const last = c.msgs[c.msgs.length - 1];
  if (c.order_id) return 'TERMINÓ EN PEDIDO';
  if (c.order_draft) return 'ARMÓ UN PEDIDO PERO NO LO CONFIRMÓ';
  if (c.msgs.some((m) => m.role === 'dueno')) return 'LA TOMÓ EL DUEÑO';
  if (c.status === 'necesita') return 'NECESITÓ AL DUEÑO';
  if (last?.role === 'ia' && !/gracias|chau|listo|genial/i.test(c.msgs.filter((m) => m.role === 'cliente').slice(-1)[0]?.text || '')) return 'EL CLIENTE DEJÓ DE RESPONDER DESPUÉS DEL ÚLTIMO MENSAJE DEL ASISTENTE';
  return 'TERMINÓ SIN PEDIDO';
}

function transcriptOf(c, bakery) {
  const lines = c.msgs.slice(-24).map((m) => {
    const who = m.role === 'cliente' ? 'Cliente' : m.role === 'dueno' ? `Dueño (${bakery.name})` : 'Asistente';
    const tags = m.role === 'ia' ? [m.meta?.unknown ? 'no supo' : null, m.meta?.handoff ? 'derivó' : null, m.meta?.price_blocked ? 'precio bloqueado' : null].filter(Boolean) : [];
    return `${who}${tags.length ? ` [${tags.join(', ')}]` : ''}: ${clip(scrub(m.text), 400)}`;
  });
  return `--- Charla ${c.channel === 'whatsapp' ? 'por WhatsApp' : c.channel === 'prueba' ? 'de prueba del dueño' : 'del catálogo'} · ${outcome(c)} ---\n${lines.join('\n')}`;
}

const SCHEMA = {
  type: 'object',
  properties: {
    score: { type: 'integer', description: 'Qué tan fluidas y vendedoras fueron las charlas, de 1 a 5.' },
    summary: { type: 'string', description: 'Resumen para el dueño en 1 o 2 oraciones: qué salió bien y qué se mejora.' },
    lessons: {
      type: 'array',
      description: 'Hasta 4 lecciones NUEVAS de cómo atender mejor (estilo y forma de llevar la charla). Una oración imperativa cada una, concreta y general (sin nombres de clientes). Nunca datos del negocio.',
      items: { type: 'object', properties: { text: { type: 'string' }, evidence: { type: 'string', description: 'Qué pasó en las charlas que lo muestra (corto).' } }, required: ['text'] },
    },
    retire: { type: 'array', items: { type: 'integer' }, description: 'Números de lecciones actuales que ya no sirven o contradicen lo que pasó.' },
    owner_answers: {
      type: 'array',
      description: 'Preguntas de clientes que respondió el DUEÑO en estas charlas, generalizadas, con su respuesta (solo si la respuesta sirve para otros clientes; sin precios de productos ni datos personales).',
      items: { type: 'object', properties: { question: { type: 'string' }, answer: { type: 'string' } }, required: ['question', 'answer'] },
    },
    customer_questions: {
      type: 'array',
      description: 'Preguntas que hicieron los clientes, escritas en forma general y corta como pregunta típica de un cliente de este rubro (sin nombres del negocio, productos propios ni datos). Máximo 8.',
      items: { type: 'string' },
    },
    correction_lessons: {
      type: 'array',
      description: 'Por cada corrección del dueño: la lección general de estilo que se desprende (si la hay).',
      items: { type: 'object', properties: { text: { type: 'string' } }, required: ['text'] },
    },
  },
  required: ['score', 'summary', 'lessons', 'owner_answers', 'customer_questions'],
};

// ---------- Revisión de un negocio ----------
export async function reviewBakery(admin, bakery, { force = false, notify = null } = {}) {
  const today = todayAR();
  const { data: state } = await admin.from('assistant_reviews').select('*').eq('bakery_id', bakery.id).maybeSingle();
  if (!force && state?.reviewed_on === today) return { skipped: 'hoy' };
  const since = new Date(Date.now() - 8 * 86400e3).toISOString();
  const convs = await conversationsToReview(admin, bakery, since);
  const { data: fb } = await admin.from('assistant_feedback').select('*').eq('bakery_id', bakery.id).eq('processed', false).limit(10);
  if (!convs.length && !fb?.length) {
    await admin.from('assistant_reviews').upsert({ bakery_id: bakery.id, reviewed_on: today, stats: state?.stats || {}, history: state?.history || [], updated_at: new Date().toISOString() });
    return { skipped: 'sin_charlas' };
  }
  if (!hasAI() || !(await useAI(admin, bakery.id, 'asistente_entrenador', 3, { perKind: true }))) return { skipped: 'sin_ia' };

  const { data: current } = await admin.from('assistant_lessons').select('id,text,kind').eq('bakery_id', bakery.id).eq('active', true).order('created_at');
  const { data: know } = await admin.from('assistant_knowledge').select('question').eq('bakery_id', bakery.id).not('question', 'is', null).limit(150);
  const { data: props } = await admin.from('assistant_proposals').select('question').eq('bakery_id', bakery.id).limit(100);
  const t = rubroOf(bakery);

  const prompt = `Sos el entrenador del asistente virtual de ${bakery.name}, un negocio de ${t.label} en Argentina. El asistente atiende a los clientes por el chat del catálogo y por WhatsApp. Leé las charlas de los últimos días (cada una dice cómo terminó) y ayudalo a vender mejor y a conversar más fluido, como el mejor vendedor del negocio.
Mirá sobre todo:
- Dónde el cliente dejó de responder o no confirmó el pedido: ¿qué mensaje del asistente lo frenó? (muy largo, preguntó demasiado junto, no propuso nada concreto, repitió, no entendió, no ofreció alternativa ante un «no», pidió datos que ya tenía).
- Qué hizo bien en las charlas que terminaron en pedido, para repetirlo.
- Preguntas que el asistente no supo y respondió el dueño.
Reglas para las lecciones:
- Son formas de atender, no datos: nunca escribas precios, plazos, zonas, políticas ni productos concretos (eso lo carga el dueño).
- Escribilas en español rioplatense, tratando de vos (ej: «Preguntá», «Ofrecé»), en una oración imperativa, concreta y general (ej: «Cuando el cliente pregunta el precio, decilo y proponé enseguida el primer día con lugar»).
- No repitas ni reformules las lecciones actuales ni las reglas básicas (ser breve, no inventar precios, derivar reclamos).
- Si no hay nada claro para aprender, devolvé lessons vacío. Mejor pocas y buenas.
Lecciones actuales (numeradas): ${(current || []).map((l, i) => `${i + 1}. ${l.text}`).join(' ') || 'ninguna'}.
Preguntas que ya sabe responder: ${[...(know || []), ...(props || [])].map((k) => `«${clip(k.question, 70)}»`).slice(0, 80).join(', ') || 'ninguna'}.`;

  const fbText = (fb || []).map((f, i) => `Corrección ${i + 1}: el cliente dijo «${clip(scrub(f.customer_text), 200)}», el asistente respondió «${clip(f.bad_text, 300)}» y el dueño dice que debió responder: «${clip(f.better_text, 400)}».`).join('\n');
  const input = [convs.map((c) => transcriptOf(c, bakery)).join('\n\n'), fbText ? `\n\nCORRECCIONES DEL DUEÑO:\n${fbText}` : ''].join('').slice(-60000);
  const out = await askAI({ text: input }, prompt, SCHEMA, 'asistente_entrenador', { maxTokens: 2500, timeoutMs: 50000 });
  if (!out) return { skipped: 'ia_fallo' };

  // Lecciones nuevas (estilo + correcciones), con tope: se apagan las más viejas.
  const fresh = [
    ...(out.correction_lessons || []).map((l) => ({ kind: 'correccion', text: clip(l.text, 300), evidence: 'Corrección del dueño' })),
    ...(out.lessons || []).slice(0, 4).map((l) => ({ kind: 'estilo', text: clip(l.text, 300), evidence: clip(l.evidence, 400) || null })),
  ].filter((l) => l.text.length >= 12 && !/\$\s?\d/.test(l.text));
  const known = new Set((current || []).map((l) => normQ(l.text)));
  const toAdd = fresh.filter((l) => !known.has(normQ(l.text)));
  if (toAdd.length) await admin.from('assistant_lessons').insert(toAdd.map((l) => ({ ...l, bakery_id: bakery.id })));
  const retireIds = (out.retire || []).map((n) => current?.[n - 1]?.id).filter(Boolean);
  if (retireIds.length) await admin.from('assistant_lessons').update({ active: false }).in('id', retireIds).eq('kind', 'estilo');
  const { data: active } = await admin.from('assistant_lessons').select('id').eq('bakery_id', bakery.id).eq('active', true).order('created_at', { ascending: false });
  if ((active || []).length > MAX_LESSONS) await admin.from('assistant_lessons').update({ active: false }).in('id', active.slice(MAX_LESSONS).map((l) => l.id));

  // Respuestas del dueño → propuestas para aprobar (son datos: las aprueba él).
  const have = new Set([...(know || []), ...(props || [])].map((k) => normQ(k.question)));
  const proposals = (out.owner_answers || []).map((a) => ({ question: clip(a.question, 300), answer: clip(a.answer, 1000) }))
    .filter((a) => a.question && a.answer && !have.has(normQ(a.question))).slice(0, 8);
  if (proposals.length) await admin.from('assistant_proposals').insert(proposals.map((p) => ({ ...p, bakery_id: bakery.id, source: 'revision' })));

  // Correcciones: la respuesta ya quedó guardada cuando el dueño la escribió; acá solo se marcan como usadas.
  if (fb?.length) await admin.from('assistant_feedback').update({ processed: true }).in('id', fb.map((f) => f.id));

  // Preguntas del rubro (solo de charlas reales, no de pruebas del dueño ni de cuentas de prueba).
  if (!bakery.is_test && convs.some((c) => c.channel !== 'prueba')) await addRubroQuestions(admin, t.key, out.customer_questions || []);

  if (convs.length) await admin.from('assistant_conversations').update({ reviewed_at: new Date().toISOString() }).in('id', convs.map((c) => c.id));

  const stats = {
    score: Math.max(1, Math.min(5, Number(out.score) || 3)),
    summary: clip(out.summary, 400),
    convs: convs.length,
    orders: convs.filter((c) => c.order_id).length,
    abandoned: convs.filter((c) => c.order_draft && !c.order_id).length,
    lessons: toAdd.length,
    proposals: proposals.length,
    corrections: (fb || []).length,
    at: new Date().toISOString(),
  };
  const history = [...(state?.history || []), { on: today, score: stats.score, convs: stats.convs, orders: stats.orders }].slice(-30);
  await admin.from('assistant_reviews').upsert({ bakery_id: bakery.id, reviewed_on: today, stats, history, updated_at: new Date().toISOString() });

  if (notify && (toAdd.length || proposals.length)) {
    await notify(admin, bakery, {
      kind: 'asistente',
      title: 'Tu asistente aprendió de las charlas de ayer',
      body: [toAdd.length ? `${toAdd.length} ${toAdd.length === 1 ? 'mejora' : 'mejoras'} en cómo atiende` : null, proposals.length ? `${proposals.length} ${proposals.length === 1 ? 'respuesta tuya' : 'respuestas tuyas'} para aprobar` : null].filter(Boolean).join(' · '),
      url: proposals.length ? '/app/asistente/aprender' : '/app/asistente/entrenar#aprendio',
    });
  }
  return { ok: true, ...stats };
}

async function addRubroQuestions(admin, rubro, questions) {
  for (const q of questions.slice(0, 8)) {
    const question = clip(q, 200);
    const norm = normQ(question);
    if (norm.length < 6) continue;
    const { data: cur } = await admin.from('assistant_rubro_faqs').select('count').eq('rubro', rubro).eq('norm', norm).maybeSingle();
    if (cur) await admin.from('assistant_rubro_faqs').update({ count: cur.count + 1, updated_at: new Date().toISOString() }).eq('rubro', rubro).eq('norm', norm);
    else await admin.from('assistant_rubro_faqs').insert({ rubro, question, norm });
  }
}

// Preguntas frecuentes aprendidas del rubro (para «Lo que más preguntan»).
export async function learnedRubroFaqs(db, rubro, limit = 12) {
  const { data } = await db.from('assistant_rubro_faqs').select('question,count').eq('rubro', rubro).order('count', { ascending: false }).limit(limit);
  return (data || []).map((r) => r.question);
}

// ---------- Pasada del cron ----------
// Revisa algunos negocios por pasada (cada uno una vez por día) que tengan charlas nuevas o correcciones.
export async function runAssistantCoach(admin, { limit = 4, deadline = Date.now() + 20000, notify = null } = {}) {
  if (!hasAI()) return 0;
  const since = new Date(Date.now() - 8 * 86400e3).toISOString();
  const [{ data: a }, { data: b }] = await Promise.all([
    admin.from('assistant_conversations').select('bakery_id').is('reviewed_at', null).gte('last_message_at', since).lt('last_message_at', new Date(Date.now() - 30 * 60000).toISOString()).limit(300),
    admin.from('assistant_feedback').select('bakery_id').eq('processed', false).limit(100),
  ]);
  const ids = [...new Set([...(a || []), ...(b || [])].map((x) => x.bakery_id))];
  if (!ids.length) return 0;
  const today = todayAR();
  const { data: done } = await admin.from('assistant_reviews').select('bakery_id').in('bakery_id', ids).eq('reviewed_on', today);
  const pending = ids.filter((id) => !(done || []).some((d) => d.bakery_id === id)).slice(0, limit);
  let n = 0;
  for (const id of pending) {
    if (Date.now() > deadline) break;
    const { data: bakery } = await admin.from('bakeries').select('*').eq('id', id).maybeSingle();
    if (!bakery || bakery.suspended_at) continue;
    const r = await reviewBakery(admin, bakery, { notify }).catch(() => null);
    if (r?.ok) n += 1;
  }
  return n;
}
