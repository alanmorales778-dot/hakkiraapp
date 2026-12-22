// Bot de WhatsApp con el mismo cerebro que el Asistente IA del catálogo: conversa, entiende audios,
// recomienda, arma el pedido y lo confirma con un botón. Las charlas quedan en /app/asistente (canal WhatsApp)
// y el dueño puede responder desde ahí: el mensaje le llega al cliente por WhatsApp.
import { aiReply, loadSettings, monthUsage, newToken, transcribe, saveMemory, clip } from './assistant';
import { addMessage, confirmDraftOrder, alertOwner } from './assistant-chat';
import { waSendLine, waText, waButtons, waList, waDownloadMedia, waMarkRead, shareCode, lineOf, insideWindow } from './whatsapp';
import { notify } from './notifications';
import { ASSISTANT_LIMITS } from './modules';
import { money } from './format';
import { appUrl } from './env';

const CONV_TTL_MS = 24 * 3600e3; // después de 24 h sin mensajes, la próxima charla arranca de cero (la memoria queda)

// Quita el código del negocio (#slug) que trae el mensaje del link del número compartido.
export const stripCode = (text, bakery) => String(text || '').replace(new RegExp(`\\(?\\s*${shareCode(bakery).replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\s*\\)?`, 'ig'), '').replace(/\s+/g, ' ').trim();

async function findConversation(admin, bakery, phone, contactName, access) {
  const { data: last } = await admin.from('assistant_conversations').select('*')
    .eq('bakery_id', bakery.id).eq('channel', 'whatsapp').eq('customer_phone', phone)
    .order('last_message_at', { ascending: false }).limit(1).maybeSingle();
  if (last && (Date.now() - new Date(last.last_message_at).getTime() < CONV_TTL_MS || last.order_draft)) return { conv: last };
  const u = await monthUsage(admin, bakery.id, access, 'whatsapp');
  if (u.left <= 0) return { limit: true };
  const { data: created, error } = await admin.from('assistant_conversations')
    .insert({ bakery_id: bakery.id, token: newToken(), channel: 'whatsapp', customer_phone: phone, customer_name: clip(contactName, 80) || null, visitor_id: null })
    .select().single();
  if (error) throw error;
  return { conv: created };
}

// Lo que mandó el cliente, pasado a texto. Devuelve { text, audio, action } o { reply } si hay que contestar algo fijo.
async function readInput(admin, bakery, line, msg, conv, lastIa) {
  if (msg.type === 'text') return { text: clip(stripCode(msg.text?.body, bakery), 600) || 'Hola' };
  if (msg.type === 'button') return { text: clip(msg.button?.text, 200) };
  if (msg.type === 'interactive') {
    const r = msg.interactive?.button_reply || msg.interactive?.list_reply || {};
    const id = String(r.id || '');
    if (id === 'ok:order') return { action: 'confirm' };
    if (id === 'edit:order') return { text: 'Quiero cambiar algo del pedido' };
    if (id === 'go:order') return { text: 'Sí, sigamos con el pedido' };
    if (id === 'no:order') return { text: 'Ya no quiero hacer el pedido, gracias' };
    if (id.startsWith('c:')) {
      const chip = (lastIa?.meta?.suggestions || [])[Number(id.slice(2))];
      return { text: clip(chip || r.title, 200) };
    }
    return { text: clip(r.title || r.description, 200) };
  }
  if (msg.type === 'audio') {
    const media = await waDownloadMedia(line, msg.audio?.id, 2_000_000);
    if (!media || media.tooBig) return { reply: media?.tooBig ? 'El audio es muy largo para mí 🙈 ¿Me lo mandás más corto o por escrito?' : 'No pude escuchar el audio. ¿Me lo escribís?' };
    const tr = await transcribe(admin, bakery, { type: media.type === 'audio/opus' ? 'audio/ogg' : media.type, data: media.data });
    if (tr.error) return { reply: 'No pude escuchar el audio. ¿Me lo escribís?' };
    return { text: tr.text, audio: true };
  }
  if (msg.type === 'image' || msg.type === 'document' || msg.type === 'video') {
    const cap = clip(msg[msg.type]?.caption, 300);
    return { text: `[El cliente mandó ${msg.type === 'image' ? 'una foto' : msg.type === 'video' ? 'un video' : 'un archivo'}${cap ? `: «${cap}»` : ' sin texto'}. Vos no la podés ver: si hace falta, el negocio la revisa.]`, media: true };
  }
  if (msg.type === 'location') return { text: `[El cliente mandó su ubicación: ${clip(msg.location?.address || msg.location?.name || `${msg.location?.latitude}, ${msg.location?.longitude}`, 200)}]` };
  if (msg.type === 'reaction' || msg.type === 'sticker') return { skip: true };
  return { reply: 'Por ahora entiendo mensajes escritos y audios 🙂 ¿Me contás qué necesitás?' };
}

function productLines(products) {
  return (products || []).map((p) => `• *${p.name}* — ${money(p.price)}${p.left === 0 ? ' (agotado)' : ''}`).join('\n');
}

function orderSummary(s) {
  return [
    '🧾 *Tu pedido*',
    ...(s.lines || [s]).map((l) => `${l.quantity} × ${l.product}${l.options?.length ? ` (${l.options.join(', ')})` : ''}${s.lines?.length > 1 ? ` · ${money(l.amount)}` : ''}`),
    `📅 ${s.dateLabel}${s.slot ? ` · ${s.slot}` : ''}`,
    s.fulfillment === 'envio' ? `🚚 ${s.fulfillmentLabel} a ${s.address}` : `🛍️ ${s.fulfillmentLabel}`,
    s.notes ? `📝 ${s.notes}` : null,
    `A nombre de: ${s.name}`,
    s.deliveryFee ? `Envío: ${money(s.deliveryFee)}` : null,
    `*Total: ${money(s.total)}*`,
    s.deposit > 0 ? `Seña para reservar: ${money(s.deposit)}${s.payOnline ? ' (te paso el link de Mercado Pago al confirmar)' : ''}` : null,
  ].filter(Boolean).join('\n');
}

// Arma el mensaje de WhatsApp: texto + productos + botones (sugerencias o confirmar pedido).
export function buildWaReply(to, reply) {
  const meta = reply.meta || {};
  const prods = productLines(meta.products);
  const body = [reply.text, prods].filter(Boolean).join('\n\n');
  if (meta.orderCard) {
    return [waButtons(to, `${body}\n\n${orderSummary(meta.orderCard)}`, [{ id: 'ok:order', title: 'Confirmar pedido' }, { id: 'edit:order', title: 'Cambiar algo' }])];
  }
  const chips = (meta.suggestions || []).slice(0, 3);
  if (!chips.length) return [waText(to, body)];
  if (chips.every((c) => c.length <= 20)) return [waButtons(to, body, chips.map((c, i) => ({ id: `c:${i}`, title: c })))];
  return [waList(to, body, 'Opciones', 'Para seguir', chips.map((c, i) => ({ id: `c:${i}`, title: clip(c, 24), description: c.length > 24 ? c : '' })))];
}

async function send(line, payloads) {
  for (const p of payloads) await waSendLine(line, p);
}

export async function handleWhatsAppAI(admin, bakery, access, line, msg, contactName) {
  const to = msg.from;
  const phone = `+${String(to).replace(/\D/g, '')}`;
  const found = await findConversation(admin, bakery, phone, contactName, access);
  if (found.limit) {
    await send(line, [waText(to, `¡Hola! Ahora no puedo responderte automáticamente. ${bakery.name} te contesta por acá en cuanto pueda 🙌`)]);
    return;
  }
  let conv = found.conv;
  await waMarkRead(line, msg.id);

  const { data: lastIa } = await admin.from('assistant_messages').select('meta').eq('conversation_id', conv.id).eq('role', 'ia').order('created_at', { ascending: false }).limit(1).maybeSingle();
  const input = await readInput(admin, bakery, line, msg, conv, lastIa);
  if (input.skip) return;
  await admin.from('assistant_conversations').update({ wa_last_in_at: new Date().toISOString() }).eq('id', conv.id);
  if (input.reply) {
    await send(line, [waText(to, input.reply)]);
    return;
  }

  // Confirmar el pedido armado en la charla.
  if (input.action === 'confirm') {
    if (!conv.order_draft && conv.order_id) {
      await send(line, [waText(to, 'Ese pedido ya quedó hecho ✅ Si querés otro, contame qué necesitás.')]);
      return;
    }
    if (!access.base) {
      await send(line, [waText(to, `Le paso tu pedido a ${bakery.name} para que te lo confirme por acá 🙌`)]);
      return;
    }
    const r = await confirmDraftOrder(admin, bakery, access, conv, { channelLabel: 'bot de WhatsApp' });
    const extra = r.order ? [
      r.payUrl ? `Pagá la seña acá 👉 ${r.payUrl}${bakery.hold_minutes ? `\nTenés ${bakery.hold_minutes} minutos; si no, el lugar se libera.` : ''}` : null,
      `Detalle y estado de tu pedido: ${appUrl()}${r.statusUrl}`,
    ].filter(Boolean).join('\n\n') : '';
    await send(line, [waText(to, [r.message.text, extra].filter(Boolean).join('\n\n'))]);
    return;
  }

  const text = input.text;
  if (!text) return;
  if (conv.messages_count >= ASSISTANT_LIMITS.perConversation * 2) {
    await addMessage(admin, conv, bakery, 'cliente', text, input.audio ? { audio: true } : {});
    await admin.from('assistant_conversations').update({ last_message_at: new Date().toISOString(), unread_owner: true, status: 'necesita' }).eq('id', conv.id);
    if (conv.status !== 'necesita') await send(line, [waText(to, `Le aviso a ${bakery.name} para que siga la charla con vos 🙌`)]);
    await alertOwner(admin, bakery, conv, { meta: { handoff: true } }, text);
    return;
  }

  const prevClientAt = conv.last_message_at;
  const mine = await addMessage(admin, conv, bakery, 'cliente', text, { ...(input.audio ? { audio: true } : {}), wa_id: msg.id });
  await admin.from('assistant_conversations').update({ last_message_at: new Date().toISOString(), messages_count: conv.messages_count + 1, unread_owner: true, ...(conv.status === 'resuelta' ? { status: 'ia' } : {}) }).eq('id', conv.id);

  // En WhatsApp la gente manda varios mensajes cortos seguidos: se espera un momento y, si llegó otro,
  // contesta ese (que ya ve todo lo anterior) en vez de responder cada pedacito.
  if (input.text && !input.audio) {
    await new Promise((r) => setTimeout(r, 2500));
    const { data: newest } = await admin.from('assistant_messages').select('id').eq('conversation_id', conv.id).eq('role', 'cliente').order('created_at', { ascending: false }).limit(1).maybeSingle();
    if (newest && newest.id !== mine.id) return mine;
    const { data: fresh } = await admin.from('assistant_conversations').select('*').eq('id', conv.id).single();
    if (fresh) conv = { ...fresh, messages_count: fresh.messages_count - 1 };
  }

  // El dueño tomó la charla: la IA no contesta; se le avisa (como mucho cada 10 min).
  if (conv.paused_until && new Date(conv.paused_until) > new Date()) {
    if (Date.now() - new Date(prevClientAt).getTime() > 10 * 60000) {
      await notify(admin, bakery, { kind: 'asistente', title: `${conv.customer_name || 'Un cliente'} te escribió por WhatsApp`, body: text.slice(0, 200), url: `/app/asistente/${conv.id}` });
    }
    return mine;
  }

  const settings = await loadSettings(admin, bakery.id);
  const { data: history } = await admin.from('assistant_messages').select('role,text,meta').eq('conversation_id', conv.id).order('created_at', { ascending: false }).limit(16);
  const hist = (history || []).reverse().map((m) => ({ role: m.role, text: m.meta?.audio ? `[Audio] ${m.text}` : m.text, shown: (m.meta?.products || []).map((x) => x.name).filter(Boolean), chips: m.meta?.suggestions || [], handoff: !!m.meta?.handoff && !m.meta?.fallback }));
  let reply = await aiReply(admin, bakery, access, settings, hist, conv);
  // Si la IA estaba saturada, un segundo intento unos segundos después antes de pasarle la charla al dueño.
  if (reply.meta?.fallback === 'ia_fallo') {
    await new Promise((r) => setTimeout(r, 4000));
    reply = await aiReply(admin, bakery, access, settings, hist, conv);
  }

  await addMessage(admin, conv, bakery, 'ia', reply.text, reply.meta);
  const needs = reply.meta.handoff || input.media;
  await admin.from('assistant_conversations').update({
    last_message_at: new Date().toISOString(),
    messages_count: conv.messages_count + 2,
    order_draft: reply.draft ?? null,
    nudged_at: null,
    ...(reply.name && !conv.customer_name ? { customer_name: String(reply.name).slice(0, 80) } : {}),
    ...(needs ? { status: 'necesita' } : {}),
  }).eq('id', conv.id);
  await saveMemory(admin, bakery, conv, reply.draft, reply.remember, reply.name).catch(() => {});
  await alertOwner(admin, bakery, conv, needs ? { ...reply, meta: { ...reply.meta, handoff: true } } : reply, text);

  await send(line, buildWaReply(to, reply));
  return mine;
}

// Primer mensaje cuando alguien escribe al número compartido sin decir de qué negocio es.
export const WHO_ARE_YOU = '¡Hola! 👋 Este es el WhatsApp de pedidos de HakkiraApp, que atiende a varios negocios. Para saber con quién hablás, abrí el link de WhatsApp que está en el catálogo del negocio (o escribí su código, por ejemplo #nombre-del-negocio).';


// El dueño escribe desde el panel en una charla de WhatsApp: le llega al cliente por el bot.
// WhatsApp solo deja mandar texto libre hasta 24 h después del último mensaje del cliente.
export async function sendOwnerMessage(bakery, conv, text) {
  if (conv.channel !== 'whatsapp' || !conv.customer_phone) return { ok: false, reason: 'no_wa' };
  const line = lineOf(bakery);
  if (!line) return { ok: false, reason: 'sin_linea' };
  if (!insideWindow(conv.wa_last_in_at || conv.last_message_at)) return { ok: false, reason: 'ventana' };
  try {
    await waSendLine(line, waText(conv.customer_phone.replace(/\D/g, ''), text));
    return { ok: true };
  } catch (e) {
    return { ok: false, reason: 'error', message: e.message };
  }
}
