// Piezas que comparten el chat del catálogo y el bot de WhatsApp: guardar mensajes, confirmar el pedido
// armado en la charla y avisarle al dueño cuando lo necesitan.
import { buildContext, evaluateDraft, saveMemory } from './assistant';
import { createCartOrder } from './orders';
import { pushStockToSheet } from './sheets';
import { notify } from './notifications';
import { notifyOwner } from './notify';
import { money } from './format';
import { rubroOf } from './rubros';

export async function addMessage(admin, conv, bakery, role, text, meta = {}) {
  const { data } = await admin.from('assistant_messages').insert({ conversation_id: conv.id, bakery_id: bakery.id, role, text: String(text).slice(0, 2000), meta }).select().single();
  return data;
}

// El cliente confirmó: se valida todo de nuevo y se crea el pedido real.
// Devuelve { message, order, statusUrl, payUrl } (message ya guardado en la charla).
export async function confirmDraftOrder(admin, bakery, access, conv, { attr = null, channelLabel = 'asistente del catálogo' } = {}) {
  const draft = conv.order_draft;
  const ctx = await buildContext(admin, bakery, access);
  const ev = draft ? await evaluateDraft(admin, bakery, ctx, draft) : null;
  if (!ev?.summary) {
    const message = await addMessage(admin, conv, bakery, 'ia', `Todavía falta: ${ev?.missing?.join(', ') || 'elegir el producto'}${ev?.problems?.length ? ` (${ev.problems.join('; ')})` : ''}. Contame y lo completamos.`, {});
    return { message };
  }
  const d = ev.draft;
  if (conv.channel === 'prueba') {
    const message = await addMessage(admin, conv, bakery, 'ia', `Así quedaría: con un cliente real acá se crea el pedido${ev.summary.payOnline ? ` y le mando el link de Mercado Pago para pagar la seña de ${money(ev.summary.deposit)}` : ''}. Es una prueba: no se creó nada.`, {});
    await admin.from('assistant_conversations').update({ order_draft: null }).eq('id', conv.id);
    return { message };
  }
  // Se «toma» el pedido armado de forma atómica: si el cliente toca «Confirmar» dos veces (o llegan dos
  // pedidos a la vez), solo el primero lo crea.
  const { data: claimed } = await admin.from('assistant_conversations').update({ order_draft: null })
    .eq('id', conv.id).not('order_draft', 'is', null).select('id');
  if (!claimed?.length) {
    const message = await addMessage(admin, conv, bakery, 'ia', 'Ese pedido ya quedó hecho ✅ Si querés otro, contame qué necesitás.', {});
    return { message };
  }
  let order;
  try {
    order = await createCartOrder(admin, bakery, d.items.map((x) => ({ product: ctx.byId.get(x.product_id), quantity: x.quantity, selectedOptions: x.options || {} })), {
      date: d.date,
      slot: d.slot || '',
      fulfillment: d.fulfillment || 'retiro',
      address: d.address || '',
      customer_name: d.name,
      customer_phone: d.phone,
      notes: d.notes ? `${d.notes} (pedido por el ${channelLabel})` : `Pedido por el ${channelLabel}`,
      channel: conv.channel === 'whatsapp' ? 'whatsapp' : 'asistente',
      marketing_item_id: attr,
    });
  } catch (e) {
    const message = await addMessage(admin, conv, bakery, 'ia', `No pude hacer el pedido: ${e.message} ¿Probamos con otra fecha u opción?`, {});
    await admin.from('assistant_conversations').update({ order_draft: { ...d, date: undefined, slot: undefined } }).eq('id', conv.id);
    return { message };
  }
  await pushStockToSheet(admin, bakery, [...new Set(d.items.map((x) => x.product_id))]).catch(() => {});
  if (!order.payment_url) await notifyOwner(admin, bakery, order, 'nuevo');
  const statusUrl = `/c/${bakery.slug}/pedido/${order.id}?t=${order.public_token}`;
  const pay = order.payment_url && order.status === 'pendiente_sena';
  const first = String(d.name || '').split(' ')[0];
  const T = rubroOf(bakery);
  const o = T.order === 'reserva' ? 'a' : 'o';
  const text = pay
    ? `¡Listo, ${first}! Tu ${T.order} quedó reservad${o}. Para confirmarl${o} pagá la seña de ${money(order.deposit_amount)} con Mercado Pago.`
    : order.status === 'pendiente_sena' && order.deposit_amount > 0
      ? bakery.transfer_alias
        ? `¡Listo, ${first}! Tu ${T.order} quedó anotad${o}. Para confirmarl${o} transferí la seña de ${money(order.deposit_amount)} al alias ${bakery.transfer_alias}${bakery.transfer_holder ? ` (a nombre de ${bakery.transfer_holder})` : ''} y subí el comprobante en el detalle.`
        : `¡Listo, ${first}! Tu ${T.order} quedó anotad${o}. ${bakery.name} te va a escribir para coordinar la seña de ${money(order.deposit_amount)}.`
      : `¡Listo, ${first}! Tu ${T.order} quedó confirmad${o}. Podés ver el detalle cuando quieras.`;
  const message = await addMessage(admin, conv, bakery, 'ia', text, { orderDone: { statusUrl, payUrl: pay ? order.payment_url : null, deposit: order.deposit_amount, total: order.total } });
  await admin.from('assistant_conversations').update({
    order_id: order.id, order_draft: null, customer_name: d.name, customer_phone: d.phone, status: 'resuelta', last_message_at: new Date().toISOString(),
  }).eq('id', conv.id);
  await saveMemory(admin, bakery, { ...conv, customer_phone: d.phone }, d, [], d.name).catch(() => {});
  return { message, order, statusUrl, payUrl: pay ? order.payment_url : null };
}

const CH = { catalogo: 'del chat', whatsapp: 'de WhatsApp' };

// Aviso al dueño (campanita + celular) la primera vez que la charla lo necesita o que la IA no supo algo.
export async function alertOwner(admin, bakery, conv, reply, customerText) {
  if (!['catalogo', 'whatsapp'].includes(conv.channel)) return;
  const needs = !!reply.meta?.handoff;
  if (conv.status === 'necesita' || !(needs || reply.meta?.unknown)) return;
  const who = conv.customer_name ? conv.customer_name.split(' ')[0] : 'Un cliente';
  await notify(admin, bakery, {
    kind: 'asistente',
    title: needs ? `${who} ${CH[conv.channel]} te necesita` : `El asistente no supo responder algo ${CH[conv.channel]}`,
    body: String(reply.meta?.question || customerText || '').slice(0, 200),
    url: `/app/asistente/${conv.id}`,
  });
}
