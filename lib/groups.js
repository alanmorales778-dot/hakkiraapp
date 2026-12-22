// Pedidos con varios productos (carrito). Cada producto es una fila de `orders` con el mismo group_id,
// así cupo, stock, insumos, producción y ganancia funcionan igual que siempre, por producto.
// Para el cliente, los avisos, la seña y el panel es UN pedido: mergeRows arma esa vista.

const sum = (rows, k) => rows.reduce((t, r) => t + (Number(r[k]) || 0), 0);

// Une las filas de un pedido en una sola. `quantity` × `product_name` se lee bien en cualquier texto:
// 2 × «Vela + 1 × Jabón». Las filas originales quedan en `_lines`.
export function mergeRows(rows) {
  if (!rows?.length) return null;
  if (rows.length === 1) return rows[0];
  const head = rows.find((r) => r.id === r.group_id) || rows[0];
  const lines = [head, ...rows.filter((r) => r !== head)];
  const withReceipt = lines.find((r) => r.receipt_path);
  return {
    ...head,
    _lines: lines,
    product_name: [head.product_name, ...lines.slice(1).map((r) => `${r.quantity} × ${r.product_name}`)].join(' + '),
    total: sum(lines, 'total'),
    deposit_amount: sum(lines, 'deposit_amount'),
    discount: sum(lines, 'discount'),
    delivery_fee: sum(lines, 'delivery_fee'),
    options: [],
    balance_paid_at: lines.every((r) => r.balance_paid_at) ? head.balance_paid_at : null,
    receipt_path: withReceipt?.receipt_path ?? head.receipt_path,
    receipt_check: withReceipt?.receipt_check ?? head.receipt_check,
    payment_url: lines.find((r) => r.payment_url)?.payment_url ?? null,
  };
}

// Lista de filas → lista de pedidos. Un renglón sacado del pedido (otro estado) queda aparte.
export function mergeGroups(rows) {
  const out = [];
  const at = new Map();
  for (const r of rows || []) {
    const key = r.group_id ? `${r.group_id}|${r.status}|${r.date}` : null;
    if (key && at.has(key)) at.get(key).push(r);
    else {
      const list = [r];
      if (key) at.set(key, list);
      out.push(list);
    }
  }
  return out.map(mergeRows);
}

export const linesOf = (o) => o?._lines || (o ? [o] : []);
export const idsOf = (o) => linesOf(o).map((r) => r.id);

// Todas las filas del pedido al que pertenece `order` (o solo ella).
export async function groupRows(db, order) {
  if (!order?.group_id) return order ? [order] : [];
  const { data } = await db.from('orders').select('*').eq('bakery_id', order.bakery_id).eq('group_id', order.group_id).order('created_at');
  return data?.length ? data : [order];
}

const RANK = ['pendiente_sena', 'confirmado', 'entregado', 'vencido', 'cancelado'];

// El pedido completo tal como está hoy: si le sacaron un producto, sin ese renglón.
export async function wholeOrder(db, order) {
  if (!order?.group_id) return order;
  const rows = await groupRows(db, order);
  const status = RANK.find((s) => rows.some((r) => r.status === s));
  return mergeRows(rows.filter((r) => r.status === status));
}

// Reparte un monto entre renglones según lo que vale cada uno; el último se lleva el redondeo.
export function splitAmount(amount, weights) {
  const total = weights.reduce((a, b) => a + b, 0);
  if (!(amount > 0) || !(total > 0)) return weights.map(() => 0);
  let left = amount;
  return weights.map((w, i) => {
    const part = i === weights.length - 1 ? left : Math.min(left, Math.round((amount * w) / total));
    left -= part;
    return part;
  });
}

// Pedidos por id (el de la primera fila), cada uno completo con todos sus productos.
export async function ordersByIds(db, ids, cols = '*') {
  if (!ids?.length) return [];
  const [{ data: a }, { data: b }] = await Promise.all([
    db.from('orders').select(cols).in('id', ids),
    db.from('orders').select(cols).in('group_id', ids),
  ]);
  return mergeGroups([...new Map([...(a || []), ...(b || [])].map((r) => [r.id, r])).values()]);
}
