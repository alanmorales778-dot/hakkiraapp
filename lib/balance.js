import { rubroOf, mapsUrl } from './rubros';
import { decrypt } from './crypto';
import { createPreference } from './mp';
import { appUrl } from './env';
import { money, dateLabel } from './format';
import { waMeLink } from './customers';
import { groupRows, mergeRows } from './groups';

export function balanceDue(order) {
  if (order.balance_paid_at) return 0;
  const paidDeposit = order.paid_at ? Number(order.deposit_amount) : 0;
  return Math.max(0, Number(order.total) - paidDeposit);
}

export function orderStatusUrl(bakery, order) {
  return `${appUrl()}/c/${bakery.slug}/pedido/${order.id}?t=${order.public_token}`;
}

// Link de Mercado Pago para el saldo (sin vencimiento). Se reutiliza si ya existe.
export async function ensureBalanceLink(admin, bakery, order) {
  if (order.balance_payment_url) return order.balance_payment_url;
  const due = balanceDue(order);
  if (!due || !bakery.mp_access_token_enc) return null;
  const pref = await createPreference(decrypt(bakery.mp_access_token_enc), {
    order: { ...order, id: order.id },
    bakery,
    title: `Saldo ${order.product_name} x${order.quantity} – ${bakery.name}`,
    amount: due,
    expiresAt: null,
    reference: `${order.id}:saldo`,
  });
  await admin.from('orders').update({ balance_payment_url: pref.init_point }).eq('id', order.id);
  return pref.init_point;
}

export async function markBalancePaid(admin, orderId) {
  const { data: own } = await admin.from('orders').select('*').eq('id', orderId).maybeSingle();
  if (!own) return null;
  const rows = (await groupRows(admin, own)).filter((r) => r.status === own.status);
  const { data } = await admin
    .from('orders')
    .update({ balance_paid_at: new Date().toISOString() })
    .in('id', rows.map((r) => r.id))
    .is('balance_paid_at', null)
    .select();
  return data?.length ? mergeRows(data) : null;
}

// Mensaje de recordatorio para mandar desde el WhatsApp del negocio, con las palabras de cada rubro
export function reminderLink(bakery, order) {
  return waMeLink(order.customer_phone, reminderText(bakery, order));
}

// Texto del recordatorio (lo usan el botón «Recordar» y el recordatorio automático del bot).
export function reminderText(bakery, order) {
  const T = rubroOf(bakery);
  const due = balanceDue(order);
  const first = String(order.customer_name).split(' ')[0];
  const when = `el ${dateLabel(order.date)}${order.slot ? ` (${order.slot})` : ''}`;
  const what = `${order.quantity > 1 ? `${order.quantity} × ` : ''}${order.product_name}`;
  const maps = mapsUrl(bakery.pickup_address);
  let body;
  if (T.link.mode === 'turno') {
    body = `Te recordamos tu turno en ${bakery.name}: ${what} ${when}.` +
      (order.fulfillment === 'envio' ? ` Vamos a ${order.address}.` : ` Te esperamos en ${bakery.pickup_address || 'el local'}${maps ? ` (cómo llegar: ${maps})` : ''}.`) +
      '\nSi no podés venir, avisanos así le damos el lugar a otra persona.';
  } else if (T.link.mode === 'visita') {
    body = `Te recordamos la visita de ${bakery.name} ${when}` +
      (order.fulfillment === 'envio' ? ` en ${order.address}.` : ` en ${bakery.pickup_address || 'el taller'}.`) +
      '\nSi no va a haber nadie, avisanos y la pasamos a otro día.';
  } else if (T.key === 'optica') {
    body = `Te recordamos que ${what} te espera ${when} en ${bakery.name}.` +
      (order.fulfillment === 'envio' ? ` Te lo llevamos a ${order.address}.` : ` Pasá por ${bakery.pickup_address || 'la óptica'}${maps ? ` (cómo llegar: ${maps})` : ''}. Si tenés la receta, traela.`);
  } else if (T.link.mode === 'reserva') {
    body = `Te recordamos tu reserva en ${bakery.name}: ${what} para ${when}.` +
      (order.fulfillment === 'envio' ? ` Lo llevamos a ${order.address}.` : ` Lo retirás en ${bakery.pickup_address || 'nuestro depósito'}.`);
  } else {
    body = `Te recordamos tu ${T.order} de ${bakery.name}: ${what} para ${when}.` +
      (order.fulfillment === 'envio' ? ` Te lo llevamos a ${order.address}.` : ` Lo retirás en ${bakery.pickup_address || 'nuestro local'}.`);
  }
  const text = `¡Hola ${first}! ${body}` +
    (due > 0 ? `\nSaldo a pagar: ${money(due)}.` : '\n¡Ya está todo pago!') +
    `\nConfirmá con un toque si ${T.link.mode === 'visita' ? 'va a haber alguien' : 'venís'}${due > 0 ? ' o pagá el saldo' : ''}: ${orderStatusUrl(bakery, order)}` +
    '\n¡Gracias!';
  return text;
}
