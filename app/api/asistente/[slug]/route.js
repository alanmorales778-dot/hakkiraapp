// Chat público del Asistente IA en el catálogo (/c/[slug]).
// GET  ?c=<conversación>&t=<token>&after=<fecha ISO>  → mensajes nuevos (para ver lo que respondió el dueño).
// POST { c?, t?, v?, text?, audio?: { data, type }, confirm?, contact?: { name, phone }, test? }
//   text/audio → guarda el mensaje del cliente y responde con la IA (audio: se pasa a texto, no se guarda).
//   confirm    → crea el pedido armado en la charla, con la misma lógica que el catálogo.
//   contact    → el cliente deja nombre y WhatsApp para que el negocio le escriba.
// El navegador del cliente guarda c y t; sin el token nadie puede leer una charla ajena.
// v: identificador del navegador, para recordar al cliente cuando vuelve.
import { NextResponse } from 'next/server';
import { createAdmin, createClient } from '@/lib/supabase';
import { moduleAccess, ASSISTANT_LIMITS } from '@/lib/modules';
import { loadSettings, monthUsage, aiReply, publicMessages, newToken, transcribe, saveMemory, buildContext, evaluateDraft } from '@/lib/assistant';
import { createOrder } from '@/lib/orders';
import { pushStockToSheet } from '@/lib/sheets';
import { notify } from '@/lib/notifications';
import { notifyOwner } from '@/lib/notify';
import { reportError } from '@/lib/alerts';
import { hasAI } from '@/lib/ai';
import { money } from '@/lib/format';
import { ATTR_COOKIE, attributionFromCookie } from '@/lib/marketing-growth';
import { clientIp, allow, allowOrder, LIMITS, TOO_MANY } from '@/lib/antispam';

export const dynamic = 'force-dynamic';
export const maxDuration = 60;

const json = (body, status = 200) => NextResponse.json(body, { status, headers: { 'cache-control': 'no-store' } });
const isUuid = (v) => /^[0-9a-f-]{36}$/i.test(String(v || ''));
const clean = (s, n) => String(s ?? '').replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, '').trim().slice(0, n);
const cleanVisitor = (v) => (/^[A-Za-z0-9_-]{16,64}$/.test(String(v || '')) ? String(v) : null);

async function loadBakery(admin, slug) {
  const { data: bakery } = await admin.from('bakeries').select('*').eq('slug', String(slug).slice(0, 80)).maybeSingle();
  if (!bakery) return null;
  const { data: sub } = await admin.from('subscriptions').select('*').eq('bakery_id', bakery.id).maybeSingle();
  return { bakery, access: moduleAccess(sub, bakery) };
}

async function loadConversation(admin, bakeryId, c, t) {
  if (!isUuid(c) || !t) return null;
  const { data } = await admin.from('assistant_conversations').select('*').eq('id', c).eq('bakery_id', bakeryId).maybeSingle();
  return data && data.token === String(t) ? data : null;
}

async function isOwner(bakery) {
  try {
    const supabase = await createClient();
    const { data: { user } } = await supabase.auth.getUser();
    return !!user && user.id === bakery.owner_id;
  } catch {
    return false;
  }
}

export async function GET(req, { params }) {
  const { slug } = await params;
  const url = new URL(req.url);
  const admin = createAdmin();
  const found = await loadBakery(admin, slug);
  if (!found) return json({ error: 'not_found' }, 404);
  const conv = await loadConversation(admin, found.bakery.id, url.searchParams.get('c'), url.searchParams.get('t'));
  if (!conv) return json({ error: 'not_found' }, 404);
  let q = admin.from('assistant_messages').select('id,role,text,meta,created_at').eq('conversation_id', conv.id).order('created_at').limit(80);
  const after = url.searchParams.get('after');
  if (after && !Number.isNaN(Date.parse(after))) q = q.gt('created_at', after);
  const { data } = await q;
  return json({ messages: publicMessages(data), status: conv.status, contact: !!(conv.customer_phone || conv.customer_name) });
}

async function addMessage(admin, conv, bakery, role, text, meta = {}) {
  const { data } = await admin.from('assistant_messages').insert({ conversation_id: conv.id, bakery_id: bakery.id, role, text, meta }).select().single();
  return data;
}

// El cliente tocó «Confirmar pedido»: se valida todo de nuevo y se crea el pedido real.
async function confirmOrder(admin, bakery, access, conv, slug, attr = null) {
  if (!access.base) return json({ error: 'no_orders' }, 403);
  if (conv.order_id) return json({ error: 'ya_pedido' }, 409);
  const draft = conv.order_draft;
  const ctx = await buildContext(admin, bakery, access);
  const ev = draft ? await evaluateDraft(admin, bakery, ctx, draft) : null;
  if (!ev?.summary) {
    const msg = await addMessage(admin, conv, bakery, 'ia', `Todavía falta: ${ev?.missing?.join(', ') || 'elegir el producto'}${ev?.problems?.length ? ` (${ev.problems.join('; ')})` : ''}. Contame y lo completamos.`, {});
    return json({ messages: publicMessages([msg]) });
  }
  const product = ctx.byId.get(ev.draft.product_id);
  const d = ev.draft;
  // En «Probalo» (charla de prueba del dueño) no se crea un pedido real.
  if (conv.channel === 'prueba') {
    const msg = await addMessage(admin, conv, bakery, 'ia', `Así quedaría: con un cliente real acá se crea el pedido${ev.summary.payOnline ? ` y le mando el link de Mercado Pago para pagar la seña de ${money(ev.summary.deposit)}` : ''}. Es una prueba: no se creó nada.`, {});
    await admin.from('assistant_conversations').update({ order_draft: null }).eq('id', conv.id);
    return json({ messages: publicMessages([msg]) });
  }
  let order;
  try {
    order = await createOrder(admin, bakery, product, {
      quantity: d.quantity || 1,
      date: d.date,
      slot: d.slot || '',
      fulfillment: d.fulfillment || 'retiro',
      address: d.address || '',
      customer_name: d.name,
      customer_phone: d.phone,
      notes: d.notes ? `${d.notes} (pedido por el asistente)` : 'Pedido por el asistente del catálogo',
      selectedOptions: d.options || {},
      channel: 'asistente',
      marketing_item_id: attr,
    });
  } catch (e) {
    const msg = await addMessage(admin, conv, bakery, 'ia', `No pude hacer el pedido: ${e.message} ¿Probamos con otra fecha u opción?`, {});
    await admin.from('assistant_conversations').update({ order_draft: { ...d, date: undefined, slot: undefined } }).eq('id', conv.id);
    return json({ messages: publicMessages([msg]) });
  }
  await pushStockToSheet(admin, bakery, [product.id]).catch(() => {});
  if (!order.payment_url) await notifyOwner(admin, bakery, order, 'nuevo');
  const statusUrl = `/c/${slug}/pedido/${order.id}?t=${order.public_token}`;
  const pay = order.payment_url && order.status === 'pendiente_sena';
  const text = pay
    ? `¡Listo, ${d.name}! Tu pedido quedó reservado. Para confirmarlo pagá la seña de ${money(order.deposit_amount)} con Mercado Pago.`
    : order.status === 'pendiente_sena' && order.deposit_amount > 0
      ? `¡Listo, ${d.name}! Tu pedido quedó anotado. ${bakery.name} te va a escribir para coordinar la seña de ${money(order.deposit_amount)}.`
      : `¡Listo, ${d.name}! Tu pedido quedó confirmado. Podés ver el detalle cuando quieras.`;
  const msg = await addMessage(admin, conv, bakery, 'ia', text, { orderDone: { statusUrl, payUrl: pay ? order.payment_url : null, deposit: order.deposit_amount, total: order.total } });
  await admin.from('assistant_conversations').update({
    order_id: order.id, order_draft: null, customer_name: d.name, customer_phone: d.phone, status: 'resuelta', last_message_at: new Date().toISOString(),
  }).eq('id', conv.id);
  await saveMemory(admin, bakery, { ...conv, customer_phone: d.phone }, d, [], d.name).catch(() => {});
  return json({ messages: publicMessages([msg]), order: { statusUrl, payUrl: pay ? order.payment_url : null } });
}

export async function POST(req, { params }) {
  const { slug } = await params;
  let body;
  try {
    body = await req.json();
  } catch {
    return json({ error: 'bad_request' }, 400);
  }
  const admin = createAdmin();
  const found = await loadBakery(admin, slug);
  if (!found) return json({ error: 'not_found' }, 404);
  const { bakery, access } = found;
  const test = body?.test === true;
  if (test && !(await isOwner(bakery))) return json({ error: 'forbidden' }, 403);
  const settings = await loadSettings(admin, bakery.id);
  if (!access.assistant || (!settings.enabled && !test)) return json({ error: 'off' }, 403);

  const ip = test ? null : await clientIp();
  try {
    let conv = await loadConversation(admin, bakery.id, body?.c, body?.t);

    // El cliente deja su nombre y WhatsApp para que el negocio le responda.
    if (body?.contact && conv) {
      const name = clean(body.contact.name, 80) || null;
      const phone = clean(body.contact.phone, 40).replace(/[^\d+\s()-]/g, '') || null;
      if (!phone) return json({ error: 'phone' }, 400);
      await admin.from('assistant_conversations').update({ customer_name: name, customer_phone: phone, unread_owner: true }).eq('id', conv.id);
      await saveMemory(admin, bakery, { ...conv, customer_phone: phone }, null, [], name).catch(() => {});
      if (conv.channel === 'catalogo') {
        await notify(admin, bakery, { kind: 'asistente', title: `${name || 'Un cliente'} dejó su WhatsApp en el chat`, body: `Escribile al ${phone}.`, url: `/app/asistente/${conv.id}` });
      }
      return json({ ok: true });
    }

    if (body?.confirm && conv) {
      if (!(await allowOrder(admin, ip, bakery.id))) return json({ error: 'busy', message: TOO_MANY }, 429);
    }
    if (body?.confirm && conv) return confirmOrder(admin, bakery, access, conv, slug, attributionFromCookie(req.cookies.get(ATTR_COOKIE)?.value, bakery.id));

    // Nota de voz: se pasa a texto y sigue como un mensaje escrito.
    let text = clean(body?.text, 600);
    let isAudio = false;
    if (!text && body?.audio) {
      const tr = await transcribe(admin, bakery, body.audio);
      if (tr.error) {
        const why = { sin_audio: 'Todavía no puedo escuchar audios.', formato: 'No pude abrir ese audio.', largo: 'El audio es muy largo: mandá uno de menos de un minuto.', vacio: 'No se escuchó nada en el audio.', limite: 'Ahora no puedo escuchar audios.', ia: 'No pude escuchar el audio.' }[tr.error] || 'No pude escuchar el audio.';
        return json({ error: 'audio', message: `${why} ¿Me lo escribís?` }, 422);
      }
      text = tr.text;
      isAudio = true;
    }
    if (!text) return json({ error: 'empty' }, 400);
    const slowDown = { error: 'busy', message: 'Recibimos muchos mensajes desde tu conexión. Esperá unos minutos o escribile al negocio por WhatsApp.' };
    if (!(await allow(admin, ip, 'chat-msg', LIMITS.chatMsg10m))) return json(slowDown, 429);

    if (!conv) {
      if (!test) {
        const u = await monthUsage(admin, bakery.id, access);
        if (u.left <= 0) {
          return json({ messages: [{ id: 'limite', role: 'ia', text: `Ahora el chat no está disponible.${bakery.whatsapp_contact ? ' Escribinos por WhatsApp y te respondemos.' : ''}`, products: [], suggestions: [], handoff: true }], limit: true });
        }
        // Freno contra abuso: muchas charlas nuevas en pocos minutos.
        const since = new Date(Date.now() - 10 * 60000).toISOString();
        const { count } = await admin.from('assistant_conversations').select('id', { count: 'exact', head: true }).eq('bakery_id', bakery.id).gte('created_at', since);
        if ((count || 0) >= 40) return json({ error: 'busy' }, 429);
        // Por conexión: charlas nuevas por hora y por día en este negocio.
        const scope = `chat-nueva:${bakery.id}`;
        if (!(await allow(admin, ip, `${scope}:h`, LIMITS.chatNewHour)) || !(await allow(admin, ip, `${scope}:d`, LIMITS.chatNewDay))) return json(slowDown, 429);
      }
      const visitor = cleanVisitor(body?.v);
      // Si el mismo navegador ya dejó su nombre o WhatsApp antes, se arranca con esos datos.
      let known = {};
      if (visitor) {
        const { data: prev } = await admin.from('assistant_conversations').select('customer_name,customer_phone').eq('bakery_id', bakery.id).eq('visitor_id', visitor).not('customer_phone', 'is', null).order('created_at', { ascending: false }).limit(1).maybeSingle();
        if (prev) known = { customer_name: prev.customer_name, customer_phone: prev.customer_phone };
      }
      const { data: created, error } = await admin.from('assistant_conversations')
        .insert({ bakery_id: bakery.id, token: newToken(), channel: test ? 'prueba' : 'catalogo', visitor_id: visitor, ...known })
        .select().single();
      if (error) throw error;
      conv = created;
    } else {
      if (conv.messages_count >= ASSISTANT_LIMITS.perConversation * 2) {
        return json({ messages: [{ id: 'tope', role: 'ia', text: `Esta charla ya es muy larga.${bakery.whatsapp_contact ? ' Seguimos por WhatsApp así te atiende una persona.' : ' Le aviso al negocio para que te responda.'}`, products: [], suggestions: [], handoff: true }] });
      }
      const { data: last } = await admin.from('assistant_messages').select('created_at').eq('conversation_id', conv.id).eq('role', 'cliente').order('created_at', { ascending: false }).limit(1).maybeSingle();
      if (last && Date.now() - new Date(last.created_at).getTime() < 1500) return json({ error: 'slow_down' }, 429);
    }

    const mine = await addMessage(admin, conv, bakery, 'cliente', text, isAudio ? { audio: true } : {});
    const now = new Date().toISOString();
    await admin.from('assistant_conversations').update({ last_message_at: now, messages_count: conv.messages_count + 1, unread_owner: true, ...(conv.status === 'resuelta' ? { status: 'ia' } : {}) }).eq('id', conv.id);

    // El dueño tomó la charla: la IA no contesta hasta que se la devuelva (o pasen 12 h).
    if (conv.paused_until && new Date(conv.paused_until) > new Date()) {
      return json({ c: conv.id, t: conv.token, messages: publicMessages([mine]), waiting: true });
    }

    const { data: history } = await admin.from('assistant_messages').select('role,text,meta').eq('conversation_id', conv.id).order('created_at', { ascending: false }).limit(16);
    const hist = (history || []).reverse().map((m) => ({ role: m.role, text: m.meta?.audio ? `[Audio] ${m.text}` : m.text, shown: (m.meta?.products || []).map((x) => x.name).filter(Boolean), chips: m.meta?.suggestions || [] }));
    const reply = hasAI()
      ? await aiReply(admin, bakery, access, settings, hist, conv)
      : { text: `El asistente todavía no está listo.${bakery.whatsapp_contact ? ' Escribinos por WhatsApp.' : ''}`, meta: { handoff: true, fallback: 'sin_ia', products: [], suggestions: [] }, draft: conv.order_draft };

    const theirs = await addMessage(admin, conv, bakery, 'ia', reply.text, reply.meta);
    const needs = reply.meta.handoff;
    await admin.from('assistant_conversations').update({
      last_message_at: new Date().toISOString(),
      messages_count: conv.messages_count + 2,
      order_draft: reply.draft ?? null,
      ...(reply.name && !conv.customer_name ? { customer_name: String(reply.name).slice(0, 80) } : {}),
      ...(needs ? { status: 'necesita' } : {}),
    }).eq('id', conv.id);
    if (!test) await saveMemory(admin, bakery, conv, reply.draft, reply.remember, reply.name).catch(() => {});

    // Aviso al dueño la primera vez que la charla lo necesita o que la IA no supo algo.
    if (conv.channel === 'catalogo' && conv.status !== 'necesita' && (needs || reply.meta.unknown)) {
      await notify(admin, bakery, {
        kind: 'asistente',
        title: needs ? 'Un cliente del chat te necesita' : 'El asistente no supo responder algo',
        body: (reply.meta.question || text).slice(0, 200),
        url: `/app/asistente/${conv.id}`,
      });
    }

    return json({ c: conv.id, t: conv.token, messages: publicMessages([mine, theirs]), askContact: needs && settings.ask_contact && !conv.customer_phone });
  } catch (e) {
    await reportError('asistente', e, { bakeryId: bakery.id });
    return json({ error: 'server' }, 500);
  }
}
