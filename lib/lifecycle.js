import { pushStockToSheet, writeCells } from './sheets';
import { waSend, waText } from './whatsapp';
import { money, dateLabel } from './format';
import { appUrl } from './env';
import { notifyOwner } from './notify';
import { sendCustomerOrderEmail } from './emails';
import { notify } from './notifications';
import { groupRows, mergeRows, mergeGroups, linesOf, idsOf } from './groups';

async function notifyCustomer(bakery, order, text) {
  if (order.channel !== 'whatsapp' || !order.customer_phone) return;
  try {
    await waSend(bakery, waText(order.customer_phone, text));
  } catch {
    // fuera de la ventana de 24 h WhatsApp puede rechazar mensajes libres; no es crítico
  }
}

export async function confirmPaidOrder(admin, orderId, paymentId, paidAmount = null) {
  const { data: own } = await admin.from('orders').select('*').eq('id', orderId).single();
  if (!own) return null;
  // Un pedido con varios productos tiene una sola seña: se confirma entero.
  const rows = await groupRows(admin, own);
  const waiting = rows.filter((r) => ['pendiente_sena', 'vencido'].includes(r.status));
  const order = mergeRows(waiting.length ? waiting : rows.filter((r) => r.status === own.status));
  if (order.status === 'cancelado' && !order.paid_at) {
    // El cliente pagó la seña de un pedido que el negocio ya había cancelado: hay que avisar para devolverla.
    const { data: bakery } = await admin.from('bakeries').select('*').eq('id', order.bakery_id).single();
    if (bakery) {
      await admin.from('orders').update({ mp_payment_id: paymentId ? String(paymentId) : null, notes: `${order.notes ? order.notes + ' | ' : ''}Pagó la seña después de cancelado: devolver o reactivar` }).eq('id', order.id);
      await notify(admin, bakery, {
        kind: 'pagado',
        title: `${order.customer_name} pagó la seña de un pedido cancelado`,
        body: `${order.quantity} × ${order.product_name} · ${dateLabel(order.date)} · ${money(order.deposit_amount)}. Devolvésela desde Mercado Pago o cargá el pedido de nuevo.`,
        url: '/app/pedidos?f=cancelado%2Cvencido',
      });
    }
    return order;
  }
  if (!['pendiente_sena', 'vencido'].includes(order.status)) return order;
  // Mercado Pago informó un pago menor a la seña (por ejemplo un link viejo con otro importe):
  // no se confirma solo, queda para que el negocio lo revise.
  if (paidAmount !== null && paidAmount !== undefined && Number(paidAmount) + 1 < Number(order.deposit_amount)) {
    const { data: bakery } = await admin.from('bakeries').select('*').eq('id', order.bakery_id).single();
    const note = `Pagó ${money(paidAmount)} de una seña de ${money(order.deposit_amount)}: revisar`;
    if (!String(order.notes || '').includes(note)) {
      await admin.from('orders').update({ mp_payment_id: paymentId ? String(paymentId) : null, notes: `${order.notes ? order.notes + ' | ' : ''}${note}` }).eq('id', order.id);
      if (bakery) await notify(admin, bakery, { kind: 'pagado', title: `${order.customer_name} pagó menos que la seña`, body: `${note}. ${order.quantity} × ${order.product_name} · ${dateLabel(order.date)}.`, url: '/app/pedidos?f=pendiente_sena' });
    }
    return order;
  }
  const late = order.status === 'vencido';
  const { data: changed } = await admin
    .from('orders')
    .update({
      status: 'confirmado',
      paid_at: new Date().toISOString(),
      mp_payment_id: paymentId ? String(paymentId) : null,
      notes: late ? `${order.notes ? order.notes + ' | ' : ''}Pagó la seña después del vencimiento: revisar cupo` : order.notes,
    })
    .in('id', idsOf(order))
    .in('status', ['pendiente_sena', 'vencido'])
    .select();
  if (!changed?.length) return order;
  const updated = mergeRows(changed);
  const { data: bakery } = await admin.from('bakeries').select('*').eq('id', order.bakery_id).single();
  if (bakery) {
    await pushStockToSheet(admin, bakery, linesOf(updated).map((r) => r.product_id).filter(Boolean));
    await notifyOwner(admin, bakery, updated, 'pagado');
    await sendCustomerOrderEmail(admin, bakery, updated, 'pagado');
    await notifyCustomer(
      bakery,
      updated,
      `✅ ¡Listo! Recibimos tu seña de ${money(updated.deposit_amount)}.\n\nTu pedido: ${updated.quantity} × ${updated.product_name}\nFecha: ${dateLabel(updated.date)}${updated.slot ? ` (${updated.slot})` : ''}\n${updated.fulfillment === 'envio' ? `Envío a: ${updated.address}` : `Retiro en: ${bakery.pickup_address || 'a coordinar'}`}\nSaldo a pagar: ${money(updated.total - updated.deposit_amount)}\n\n¡Gracias! — ${bakery.name}`,
    );
  }
  return updated;
}

// Con varios productos cambia el pedido entero. Devuelve el pedido como estaba antes.
export async function setOrderStatus(admin, bakery, orderId, status) {
  const { data: own } = await admin.from('orders').select('*').eq('id', orderId).eq('bakery_id', bakery.id).single();
  if (!own) throw new Error('Pedido no encontrado');
  const rows = (await groupRows(admin, own)).filter((r) => r.status === own.status);
  const order = mergeRows(rows);
  // Cambios de estado permitidos. Un pedido entregado o cancelado no vuelve atrás desde un botón viejo
  // (por ejemplo una pestaña abierta hace rato), así no se descuenta stock dos veces ni se reactiva sin querer.
  const FROM = { confirmado: ['pendiente_sena', 'vencido'], entregado: ['confirmado'], cancelado: ['pendiente_sena', 'confirmado', 'vencido'] };
  if (order.status === status) return order;
  if (!(FROM[status] || []).includes(order.status)) throw new Error(`Ese pedido ya está ${order.status === 'entregado' ? 'entregado' : order.status === 'cancelado' ? 'cancelado' : order.status}: actualizá la página.`);
  const patch = { status, status_prev: order.status, status_changed_at: new Date().toISOString() };
  if (status === 'confirmado' && !order.paid_at) patch.paid_at = new Date().toISOString();
  await admin.from('orders').update(patch).in('id', rows.map((r) => r.id));
  // El negocio marcó «Seña cobrada» a mano: si el cliente dejó su email, le llega la confirmación.
  if (status === 'confirmado' && order.status === 'pendiente_sena' && Number(order.deposit_amount) > 0) {
    await sendCustomerOrderEmail(admin, bakery, { ...order, ...patch }, 'pagado');
  }

  if (status === 'entregado') {
    // descontar del stock cargado
    for (const r of rows) if (r.product_id) await moveStock(admin, bakery, r.product_id, -r.quantity);
  }
  await pushStockToSheet(admin, bakery, rows.map((r) => r.product_id).filter(Boolean));
  return order;
}

async function moveStock(admin, bakery, productId, delta) {
  const { data: product } = await admin.from('products').select('id,stock_loaded,sheet_row').eq('id', productId).single();
  if (!product || product.stock_loaded === null) return;
  const newStock = Math.max(0, product.stock_loaded + delta);
  await admin.from('products').update({ stock_loaded: newStock }).eq('id', product.id);
  if (product.sheet_row && bakery.google_refresh_token_enc) {
    try { await writeCells(bakery, [{ range: `Productos!E${product.sheet_row}`, values: [[newStock]] }]); } catch {}
  }
}

// Sacar UN producto de un pedido con varios. El envío pasa a otro renglón y, si la seña ya se cobró,
// también lo que le correspondía a este (el cliente no pierde lo que pagó).
export async function removeOrderLine(admin, bakery, orderId) {
  const { data: own } = await admin.from('orders').select('*').eq('id', orderId).eq('bakery_id', bakery.id).single();
  if (!own) throw new Error('Pedido no encontrado');
  if (!['pendiente_sena', 'confirmado'].includes(own.status)) throw new Error('Ese pedido ya no se puede cambiar.');
  const rows = (await groupRows(admin, own)).filter((r) => r.status === own.status);
  const rest = rows.filter((r) => r.id !== own.id);
  if (!rest.length) throw new Error('Es el único producto del pedido: cancelá el pedido.');
  if (!own.paid_at && rows.some((r) => r.payment_url)) throw new Error('Este pedido ya tiene un link de pago de la seña con el importe anterior. Cancelalo y cargalo de nuevo.');
  const fee = Number(own.delivery_fee) || 0;
  let credit = own.paid_at ? Number(own.deposit_amount) || 0 : 0;
  for (const [i, r] of rest.entries()) {
    const patch = {};
    let total = Number(r.total);
    let deposit = Number(r.deposit_amount);
    if (i === 0 && fee) {
      total += fee;
      patch.total = total;
      patch.delivery_fee = (Number(r.delivery_fee) || 0) + fee;
      if (!own.paid_at) patch.deposit_amount = deposit = deposit + Math.round((fee * Number(bakery.deposit_percent)) / 100);
    }
    const take = Math.min(credit, Math.max(0, total - deposit));
    if (take > 0) { patch.deposit_amount = deposit + take; credit -= take; }
    if (Object.keys(patch).length) await admin.from('orders').update(patch).eq('id', r.id);
  }
  await admin.from('orders').update({
    status: 'cancelado', status_prev: null, status_changed_at: new Date().toISOString(),
    total: Math.max(0, Number(own.total) - fee), delivery_fee: 0,
    ...(own.paid_at ? { deposit_amount: credit } : {}),
    notes: `${own.notes ? own.notes + ' | ' : ''}Se sacó de un pedido con varios productos`.slice(0, 500),
  }).eq('id', own.id);
  if (own.product_id) await pushStockToSheet(admin, bakery, [own.product_id]);
  // Lo que pagó de más si lo que queda ya está cubierto (hay que devolverlo o dejarlo a favor).
  return { extra: credit };
}

export const UNDO_MINUTES = 10;

export function canUndo(o, now = Date.now()) {
  return ['entregado', 'cancelado'].includes(o.status) && !!o.status_prev && !!o.status_changed_at
    && now - new Date(o.status_changed_at).getTime() < UNDO_MINUTES * 60000;
}

// Vuelve atrás un «Entregado» o «Cancelado» tocado por error (hasta 10 minutos después).
export async function undoOrderStatus(admin, bakery, orderId) {
  const { data: order } = await admin.from('orders').select('*').eq('id', orderId).eq('bakery_id', bakery.id).single();
  if (!order) throw new Error('Pedido no encontrado');
  if (!canUndo(order)) throw new Error(`Solo se puede deshacer en los ${UNDO_MINUTES} minutos siguientes.`);
  const rows = (await groupRows(admin, order)).filter((r) => r.status === order.status && canUndo(r));
  const { data: updated } = await admin.from('orders')
    .update({ status: order.status_prev, status_prev: null, status_changed_at: null, ...(order.status === 'cancelado' ? { deposit_refunded_at: null, no_show: false } : {}) })
    .in('id', rows.map((r) => r.id)).eq('status', order.status).select();
  if (!updated?.length) throw new Error('El pedido cambió mientras tanto: actualizá la página.');
  if (order.status === 'entregado') {
    // devolver al stock lo que se descontó al entregarlo
    for (const r of updated) if (r.product_id) await moveStock(admin, bakery, r.product_id, r.quantity);
  }
  await pushStockToSheet(admin, bakery, updated.map((r) => r.product_id).filter(Boolean));
  return mergeRows(updated);
}

export async function expireDueOrders(admin) {
  const { data: due } = await admin
    .from('orders')
    .select('*')
    .eq('status', 'pendiente_sena')
    .not('expires_at', 'is', null)
    .lt('expires_at', new Date().toISOString())
    .limit(200);
  if (!due || !due.length) return 0;
  await admin.from('orders').update({ status: 'vencido' }).in('id', due.map((o) => o.id)).eq('status', 'pendiente_sena');
  const byBakery = new Map();
  due.forEach((o) => {
    if (!byBakery.has(o.bakery_id)) byBakery.set(o.bakery_id, []);
    byBakery.get(o.bakery_id).push(o);
  });
  for (const [bakeryId, rows] of byBakery) {
    const orders = mergeGroups(rows);
    const { data: bakery } = await admin.from('bakeries').select('*').eq('id', bakeryId).single();
    if (!bakery) continue;
    await pushStockToSheet(admin, bakery, [...new Set(rows.map((o) => o.product_id).filter(Boolean))]);
    await notify(admin, bakery, {
      kind: 'vencido',
      title: orders.length === 1 ? `Se venció la seña de ${orders[0].customer_name}` : `Se vencieron ${orders.length} señas`,
      body: orders.length === 1 ? `${orders[0].quantity} × ${orders[0].product_name} · ${dateLabel(orders[0].date)}. Liberamos el lugar.` : `${orders.map((o) => o.customer_name).slice(0, 3).join(', ')}. Liberamos los lugares.`,
      url: '/app/pedidos?f=cancelado%2Cvencido',
    });
    for (const o of orders) {
      await notifyCustomer(
        bakery,
        o,
        `⏰ Se venció el tiempo para pagar la seña de tu pedido (${o.quantity} × ${o.product_name} para el ${dateLabel(o.date)}), así que liberamos el cupo.\n\nSi todavía lo querés, escribí *hola* y lo armamos de nuevo. También podés pedir desde ${appUrl()}/c/${bakery.slug}`,
      );
    }
  }
  return due.length;
}
