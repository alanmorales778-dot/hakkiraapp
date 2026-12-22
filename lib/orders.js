import { todayAR, addDays, weekdayOf } from './format';
import { decrypt } from './crypto';
import { createPreference } from './mp';
import { resolveSelection } from './options';
import { upsertCustomer, normPhone } from './customers';
import { openSlots, slotLoad, coveredSlots, slotStart, depositDeadline } from './slots';
import { rubroOf } from './rubros';
import { mergeRows, mergeGroups, splitAmount } from './groups';
import { randomUUID } from 'node:crypto';

export const MAX_PENDING_PER_PHONE = 3;

function nowMinutesAR() {
  const [h, m] = new Intl.DateTimeFormat('en-GB', { hour: '2-digit', minute: '2-digit', hour12: false, timeZone: 'America/Argentina/Buenos_Aires' }).format(new Date()).split(':').map(Number);
  return (h % 24) * 60 + m;
}

export function isHolding(o, now = new Date()) {
  if (o.status === 'confirmado') return true;
  if (o.status === 'pendiente_sena') return !o.expires_at || new Date(o.expires_at) > now;
  return false;
}

// Unidades reservadas de stock: pedidos confirmados o con seña pendiente vigente (todavía no entregados)
export async function reservedByProduct(admin, bakeryId) {
  const { data } = await admin
    .from('orders')
    .select('product_id,quantity,status,expires_at')
    .eq('bakery_id', bakeryId)
    .in('status', ['pendiente_sena', 'confirmado']);
  const map = new Map();
  const now = new Date();
  (data || []).forEach((o) => {
    if (!o.product_id || !isHolding(o, now)) return;
    map.set(o.product_id, (map.get(o.product_id) || 0) + o.quantity);
  });
  return map;
}

// Uso de cupos por fecha para una categoría (incluye entregados: ya ocuparon el horno ese día)
export async function capacityMap(admin, bakery, category, from, to) {
  const [{ data: rules }, { data: blocked }, { data: orders }] = await Promise.all([
    admin.from('capacity_rules').select('*').eq('bakery_id', bakery.id),
    admin.from('blocked_dates').select('date').eq('bakery_id', bakery.id).gte('date', from).lte('date', to),
    admin
      .from('orders')
      .select('id,created_at,date,quantity,status,expires_at,category,slot,duration_minutes')
      .eq('bakery_id', bakery.id)
      .gte('date', from)
      .lte('date', to)
      .in('status', ['pendiente_sena', 'confirmado', 'entregado']),
  ]);
  const blockedSet = new Set((blocked || []).map((b) => b.date));
  const now = new Date();
  const result = new Map();
  for (let d = from; d <= to; d = addDays(d, 1)) {
    const wd = weekdayOf(d);
    const rule =
      (rules || []).find((r) => r.category === category && r.weekday === wd) ||
      (rules || []).find((r) => r.category === '*' && r.weekday === wd);
    let used = 0;
    if (rule) {
      (orders || []).forEach((o) => {
        if (o.date !== d) return;
        if (o.status === 'pendiente_sena' && !isHolding(o, now)) return;
        if (rule.category === '*' || o.category === rule.category) used += o.quantity;
      });
    }
    const dayOrders = (orders || []).filter((o) => o.date === d && (o.status === 'entregado' || isHolding(o, now)));
    result.set(d, { blocked: blockedSet.has(d), max: rule ? rule.max_units : null, ruleCategory: rule ? rule.category : null, used, dayOrders });
  }
  return result;
}

// Días de anticipación de un producto: la del negocio o la propia, la que sea mayor.
export function minDaysFor(bakery, product) {
  return Math.max(Number(bakery.min_days_ahead ?? 1), Number(product?.min_days_ahead) || 0);
}

export async function availableDates(admin, bakery, product, qty) {
  const from = addDays(todayAR(), minDaysFor(bakery, product));
  const to = addDays(todayAR(), bakery.max_days_ahead ?? 21);
  if (to < from) return [];
  const cap = await capacityMap(admin, bakery, product.category, from, to);
  const out = [];
  for (const [date, c] of cap) {
    if (c.blocked) continue;
    if (c.max !== null && c.used + qty > c.max) continue;
    let slots = slotsFor(bakery, product, c.dayOrders, qty);
    // Para hoy no se ofrecen horarios que ya empezaron (o empiezan en menos de 30 minutos).
    if (date === todayAR() && (bakery.slots || []).length) {
      const now = nowMinutesAR() + 30;
      slots = (slots || bakery.slots.map((x) => ({ slot: x, left: null }))).filter((x) => {
        const st = slotStart(x.slot);
        return st === null || st > now;
      });
      if (!slots.length) continue;
    }
    if (slots && !slots.some((x) => x.left === null || x.left > 0)) continue;
    out.push({ date, left: c.max === null ? null : c.max - c.used, slots });
  }
  return out;
}

// Con cupo por horario (bakeries.slot_capacity) devuelve cada horario con sus lugares libres; sin cupo, null.
// Cuenta todos los pedidos del día que ocupan horario, de cualquier categoría: es la misma gente atendiendo.
export function slotsFor(bakery, product, dayOrders, qty = 1) {
  const list = bakery.slots || [];
  if (!bakery.slot_capacity || !list.length) return null;
  return openSlots(list, dayOrders || [], Number(bakery.slot_capacity), product.duration_minutes, qty);
}

export async function stockLeft(admin, bakery, product) {
  if (product.stock_loaded === null || product.stock_loaded === undefined) return null;
  const reserved = await reservedByProduct(admin, bakery.id);
  return Math.max(0, product.stock_loaded - (reserved.get(product.id) || 0));
}

// Dos clientes pueden pedir el último lugar al mismo tiempo: los dos pasan el control y se guardan.
// Después de guardar se revisa de nuevo contando solo los pedidos que llegaron antes; el que llegó
// tarde se borra y recibe «ya no hay lugar». Así nunca se vende más de lo que entra.
async function lostTheRace(admin, bakery, product, order) {
  const cap = await capacityMap(admin, bakery, product.category, order.date, order.date);
  const day = cap.get(order.date);
  if (!day) return false;
  const before = (o) => o.id !== order.id && (o.created_at < order.created_at || (o.created_at === order.created_at && o.id < order.id));
  const earlier = day.dayOrders.filter(before);
  if (day.max !== null) {
    const inRule = (o) => day.ruleCategory === '*' || o.category === day.ruleCategory;
    const usedBefore = earlier.filter(inRule).reduce((n, o) => n + (Number(o.quantity) || 0), 0);
    if (usedBefore + order.quantity > day.max) return true;
  }
  const list = bakery.slots || [];
  if (bakery.slot_capacity && list.length && order.slot) {
    const load = slotLoad(list, [...earlier, order]);
    if (coveredSlots(list, order.slot, order.duration_minutes).some((s) => load[s] > Number(bakery.slot_capacity))) return true;
  }
  return false;
}

// Días en los que entra TODO el carrito junto: la anticipación más larga y el cupo sumado.
// El control definitivo lo hace createOrder renglón por renglón.
export async function cartDates(admin, bakery, lines) {
  if (!lines.length) return [];
  if (lines.length === 1) return availableDates(admin, bakery, lines[0].product, lines[0].quantity);
  const cats = [...new Set(lines.map((l) => l.product.category))];
  const all = lines.reduce((n, l) => n + l.quantity, 0);
  const longest = lines.reduce((a, l) => ((l.product.duration_minutes || 0) > (a.duration_minutes || 0) ? l.product : a), lines[0].product);
  const slowest = lines.reduce((a, l) => (minDaysFor(bakery, l.product) > minDaysFor(bakery, a) ? l.product : a), lines[0].product);
  const from = addDays(todayAR(), minDaysFor(bakery, slowest));
  const to = addDays(todayAR(), bakery.max_days_ahead ?? 21);
  if (to < from) return [];
  const caps = await Promise.all(cats.map((c) => capacityMap(admin, bakery, c, from, to)));
  // Los horarios ya empezados de hoy los resuelve availableDates con el producto más lento.
  const base = await availableDates(admin, bakery, { ...slowest, duration_minutes: longest.duration_minutes }, 1);
  const out = [];
  for (const d of base) {
    let left = null;
    const fits = cats.every((c, i) => {
      const day = caps[i].get(d.date);
      if (!day || day.blocked) return false;
      if (day.max === null) return true;
      const need = day.ruleCategory === '*' ? all : lines.filter((l) => l.product.category === c).reduce((n, l) => n + l.quantity, 0);
      const free = day.max - day.used;
      left = left === null ? free : Math.min(left, free);
      return need <= free;
    });
    if (!fits) continue;
    const full = slotsFor(bakery, longest, caps[0].get(d.date).dayOrders, all);
    const slots = d.slots && full ? d.slots.map((s) => ({ slot: s.slot, left: full.find((x) => x.slot === s.slot)?.left ?? 0 })) : d.slots;
    if (slots && !slots.some((x) => x.left === null || x.left > 0)) continue;
    out.push({ date: d.date, left, slots });
  }
  return out;
}

// Pedido con uno o varios productos. lines: [{ product, quantity, selectedOptions }].
// Se guarda todo o nada: si un renglón no entra, se borran los anteriores.
export async function createCartOrder(admin, bakery, lines, input) {
  if (!lines?.length) throw new Error('Elegí al menos un producto.');
  if (lines.length === 1) return createOrder(admin, bakery, lines[0].product, { ...input, quantity: lines[0].quantity, selectedOptions: lines[0].selectedOptions });
  if (rubroOf(bakery).link.qty === false) throw new Error('Se reserva de a uno por vez.');
  const items = lines.map((l) => {
    const quantity = Math.max(1, Math.min(999, Math.floor(Number(l.quantity) || 1)));
    const extra = resolveSelection(l.product.options, l.selectedOptions || {}).reduce((s, o) => s + (Number(o.delta) || 0), 0);
    return { ...l, quantity, amount: (Number(l.product.price) + extra) * quantity };
  });
  const itemsTotal = items.reduce((t, l) => t + l.amount, 0);
  const isDelivery = bakery.delivery_enabled && input.fulfillment === 'envio';
  const deliveryFee = isDelivery && Number(bakery.delivery_fee) > 0 && !(Number(bakery.free_delivery_from) > 0 && itemsTotal >= Number(bakery.free_delivery_from)) ? Number(bakery.delivery_fee) : 0;
  const coupon = await takeCoupon(admin, bakery, input.coupon_code, itemsTotal);
  const discounts = splitAmount(coupon?.discount || 0, items.map((l) => l.amount));
  const id = randomUUID();
  // Si el pedido lleva seña, ningún renglón (ni uno gratis) queda confirmado antes que el resto.
  const hold = Math.max(0, itemsTotal - (coupon?.discount || 0)) + deliveryFee > 0 && Number(bakery.deposit_percent) > 0;
  const rows = [];
  try {
    for (const [i, l] of items.entries()) {
      try {
        rows.push(await createOrder(admin, bakery, l.product, {
          ...input,
          coupon_code: '',
          quantity: l.quantity,
          selectedOptions: l.selectedOptions || {},
          _group: { id, first: i === 0, deliveryFee: i === 0 ? deliveryFee : 0, discount: discounts[i], couponCode: coupon?.code || null, hold },
        }));
      } catch (e) {
        throw new Error(String(e.message || e).includes(l.product.name) ? e.message : `${l.product.name}: ${e.message}`);
      }
    }
  } catch (e) {
    if (rows.length) await admin.from('orders').delete().in('id', rows.map((r) => r.id));
    if (coupon) await returnCoupon(admin, coupon);
    throw e;
  }
  const order = mergeRows(rows);
  await attachPayment(admin, bakery, order, `Seña de tu pedido (${rows.length} productos) – ${bakery.name}`);
  return order;
}

// Cupón de descuento: se valida y se cuenta el uso en la base, de forma atómica.
async function takeCoupon(admin, bakery, raw, itemsTotal) {
  const code = String(raw || '').trim().toUpperCase().replace(/[^A-Z0-9-]/g, '');
  if (!code) return null;
  const { data: c } = await admin.rpc('use_coupon', { p_bakery: bakery.id, p_code: code });
  if (!c || !c.id) throw new Error(`El cupón «${code}» no existe, venció o ya se usó todas las veces.`);
  return { id: c.id, code: c.code, discount: c.kind === 'percent' ? Math.round((itemsTotal * Math.min(100, Number(c.value))) / 100) : Math.min(itemsTotal, Number(c.value)) };
}

// El pedido no se guardó: el cupón vuelve a quedar disponible.
async function returnCoupon(admin, coupon) {
  const { data } = await admin.from('coupons').select('uses').eq('id', coupon.id).maybeSingle();
  if (data?.uses > 0) await admin.from('coupons').update({ uses: data.uses - 1 }).eq('id', coupon.id).eq('uses', data.uses);
}

const manualExpiryFor = (bakery, channel, date, slot) => (['web', 'whatsapp', 'asistente'].includes(channel || 'web') && Number(bakery.manual_hold_hours) > 0 ? depositDeadline(bakery.manual_hold_hours, date, slot) : null);

// Link de Mercado Pago de la seña (una sola para todo el pedido). Si falla, queda para coordinar a mano.
async function attachPayment(admin, bakery, order, title) {
  const token = bakery.mp_access_token_enc ? decrypt(bakery.mp_access_token_enc) : null;
  if (!token || order.status !== 'pendiente_sena' || !(Number(order.deposit_amount) > 0)) return;
  const ids = (order._lines || [order]).map((r) => r.id);
  try {
    const pref = await createPreference(token, { order, bakery, title, amount: Number(order.deposit_amount), expiresAt: order.expires_at });
    await admin.from('orders').update({ payment_url: pref.init_point }).eq('id', order.id);
    order.payment_url = pref.init_point;
  } catch (e) {
    // sin link: el pedido queda pendiente para coordinar la seña a mano, con el vencimiento manual
    const exp = order.subscription_id ? null : manualExpiryFor(bakery, order.channel, order.date, order.slot);
    await admin.from('orders').update({ expires_at: exp, notes: `${order.notes ? order.notes + ' | ' : ''}No se pudo generar el link de Mercado Pago` }).in('id', ids);
    order.expires_at = exp;
    order.payment_error = String(e.message || e);
  }
}

export async function createOrder(admin, bakery, product, input) {
  const grp = input._group || null; // renglón de un pedido con varios productos (createCartOrder)
  const publicChannel = ['web', 'whatsapp', 'asistente'].includes(input.channel || 'web') && !input.subscription_id;
  const L = rubroOf(bakery).link;
  let qty = Math.max(1, Math.floor(Number(input.quantity) || 1));
  if (qty > 999) throw new Error('La cantidad máxima por pedido es 999.');
  // Turnos, visitas y ópticas no tienen cantidad: un turno o una visita ocupa un lugar aunque el cliente
  // (o el chat) diga «3 tomas». Lo que pidió queda en las notas para el presupuesto.
  let qtyNote = '';
  if (publicChannel && L.qty === false && qty > 1) {
    qtyNote = `Pidió ${qty}`;
    qty = 1;
  }
  const date = String(input.date || '');
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) throw new Error('Elegí una fecha válida.');
  if (!input.customer_name || !String(input.customer_name).trim()) throw new Error('Falta el nombre.');
  // Oficios sin taller cargado: siempre es a domicilio.
  const onlyHome = L.mode === 'visita' && !bakery.pickup_address && bakery.delivery_enabled;
  const fulfillment = (input.fulfillment === 'envio' || onlyHome) && bakery.delivery_enabled ? 'envio' : 'retiro';
  if (fulfillment === 'envio' && !String(input.address || '').trim()) throw new Error(L.mode === 'visita' ? 'Falta la dirección donde hay que ir.' : 'Falta la dirección de entrega.');
  // Si el negocio trabaja con horarios, el pedido del link o del chat tiene que tener uno de esos horarios
  // (si no, entra «sin horario» y nadie sabe a qué hora retirar).
  if (publicChannel && !input.force && (bakery.slots || []).length && !(bakery.slots || []).includes(String(input.slot || ''))) {
    throw new Error('Elegí un horario.');
  }
  // Desde el link el teléfono es obligatorio y tiene que ser real: el negocio coordina por WhatsApp
  // y el límite de pedidos sin seña por teléfono depende de él.
  if (publicChannel && !normPhone(input.customer_phone)) throw new Error('Revisá tu WhatsApp: escribilo con código de área (ej. 11 5555-5555).');
  const phoneKey = String(input.customer_phone || '').replace(/\D/g, '').slice(-8);
  if (publicChannel && phoneKey.length >= 6 && (!grp || grp.first)) {
    // Antiabuso: como máximo 3 pedidos esperando seña por teléfono, para que nadie bloquee los cupos.
    const { data: pend } = await admin
      .from('orders')
      .select('id,group_id,date,customer_phone,expires_at,status')
      .eq('bakery_id', bakery.id)
      .eq('status', 'pendiente_sena')
      .limit(500);
    const mine = mergeGroups((pend || []).filter((o) => isHolding(o) && String(o.customer_phone || '').replace(/\D/g, '').slice(-8) === phoneKey));
    if (mine.length >= MAX_PENDING_PER_PHONE) throw new Error(`Ya tenés ${mine.length} pedidos esperando la seña. Pagá alguno o escribile al negocio antes de hacer otro.`);
  }

  if (!input.force) {
    const dates = await availableDates(admin, bakery, product, qty);
    const day = dates.find((d) => d.date === date);
    if (!day) {
      const min = minDaysFor(bakery, product);
      if (date < addDays(todayAR(), min)) throw new Error(`${product.name} se pide con ${min} ${min === 1 ? 'día' : 'días'} de anticipación. Elegí otra fecha.`);
      throw new Error('Esa fecha ya no tiene cupo. Elegí otra.');
    }
    if (day.slots) {
      const hit = day.slots.find((x) => x.slot === input.slot);
      if (!input.slot || !hit) throw new Error('Elegí un horario.');
      if (hit.left !== null && hit.left < qty) throw new Error(`El horario ${input.slot} ya está ocupado ese día. Elegí otro.`);
    }
    const left = await stockLeft(admin, bakery, product);
    if (left !== null && left < qty) throw new Error(left === 0 ? 'Producto agotado.' : `Solo quedan ${left} unidades.`);
  }

  const options = input.selectedOptions ? resolveSelection(product.options, input.selectedOptions) : input.options || [];
  const optionsTotal = options.reduce((s, o) => s + (Number(o.delta) || 0), 0);
  const unitPrice = input.unit_price !== undefined ? Number(input.unit_price) : Number(product.price) + optionsTotal;
  const itemsTotal = unitPrice * qty;
  // Envío con costo (gratis desde cierto monto, si el negocio lo configuró)
  const deliveryFee = grp ? grp.deliveryFee : fulfillment === 'envio' && Number(bakery.delivery_fee) > 0 && !(Number(bakery.free_delivery_from) > 0 && itemsTotal >= Number(bakery.free_delivery_from))
    ? Number(bakery.delivery_fee) : 0;
  const coupon = grp ? null : await takeCoupon(admin, bakery, input.coupon_code, itemsTotal);
  const discount = grp ? grp.discount : coupon?.discount || 0;
  const couponCode = grp ? grp.couponCode : coupon?.code || null;
  const total = Math.max(0, itemsTotal - discount) + deliveryFee;
  let deposit = Math.round((total * Number(bakery.deposit_percent)) / 100);
  if (input.prepaid_total) deposit = total; // pagado completo (ej. suscripción cobrada por Mercado Pago)
  if (input.confirm_without_payment) deposit = 0; // confirmado, se cobra todo después
  const mpToken = bakery.mp_access_token_enc ? decrypt(bakery.mp_access_token_enc) : null;
  const paidUpfront = !!input.deposit_paid || (deposit === 0 && !grp?.hold) || !!input.prepaid_total || !!input.confirm_without_payment;
  const holdWithLink = !paidUpfront && !!mpToken;
  // Sin Mercado Pago, la seña se coordina a mano: el pedido reserva el cupo durante manual_hold_hours
  // (0 = no vence). Los pedidos cargados por el dueño no vencen.
  const manualExpiry = () => (publicChannel && Number(bakery.manual_hold_hours) > 0 ? depositDeadline(bakery.manual_hold_hours, date, input.slot) : null);
  const expiresAt = paidUpfront ? null : holdWithLink ? new Date(Date.now() + bakery.hold_minutes * 60000).toISOString() : manualExpiry();

  // Email opcional del cliente: si lo escribe, tiene que ser válido (se usa para mandarle la confirmación).
  const customerEmail = String(input.customer_email || '').trim().toLowerCase().slice(0, 160) || null;
  if (customerEmail && !/^[^\s@<>"]+@[^\s@<>"]+\.[^\s@<>"]{2,}$/.test(customerEmail)) throw new Error('Revisá tu email: parece que le falta algo (ej. nombre@gmail.com). Si no querés, dejalo vacío.');

  const customerId = await upsertCustomer(admin, bakery.id, { name: input.customer_name, phone: input.customer_phone, email: customerEmail });

  const { data: order, error } = await admin
    .from('orders')
    .insert({
      ...(grp ? { group_id: grp.id, ...(grp.first ? { id: grp.id } : {}) } : {}),
      bakery_id: bakery.id,
      product_id: product.id,
      product_name: product.name,
      category: product.category,
      quantity: qty,
      unit_price: unitPrice,
      total,
      options,
      options_total: optionsTotal,
      discount,
      coupon_code: couponCode,
      delivery_fee: deliveryFee,
      dedication: input.dedication ? String(input.dedication).trim().slice(0, 200) : null,
      allergies: input.allergies ? String(input.allergies).trim().slice(0, 300) : null,
      occasion: input.occasion ? String(input.occasion).trim().slice(0, 80) : null,
      reference_photo_url: input.reference_photo_url || null,
      customer_id: customerId,
      subscription_id: input.subscription_id || null,
      deposit_amount: deposit,
      date,
      slot: input.slot || null,
      duration_minutes: product.duration_minutes || null,
      fulfillment,
      address: fulfillment === 'envio' ? String(input.address).trim() : null,
      customer_name: String(input.customer_name).trim().slice(0, 120),
      customer_phone: input.customer_phone ? String(input.customer_phone).trim().slice(0, 40) : null,
      customer_email: customerEmail,
      notes: [qtyNote, input.notes ? String(input.notes).trim() : ''].filter(Boolean).join(' · ').slice(0, 500) || null,
      status: paidUpfront ? 'confirmado' : 'pendiente_sena',
      paid_at: paidUpfront && !input.confirm_without_payment ? new Date().toISOString() : null,
      balance_paid_at: input.prepaid_total ? new Date().toISOString() : null,
      channel: input.channel || 'web',
      marketing_item_id: input.marketing_item_id || null,
      expires_at: expiresAt,
    })
    .select()
    .single();
  if (error) {
    if (coupon) await returnCoupon(admin, coupon);
    throw error;
  }

  if (!input.force) {
    let late = false;
    try { late = await lostTheRace(admin, bakery, product, order); } catch { late = false; }
    if (late) {
      await admin.from('orders').delete().eq('id', order.id);
      if (coupon) await returnCoupon(admin, coupon);
      throw new Error('Justo se ocupó el último lugar de ese día u horario. Elegí otro.');
    }
  }

  if (holdWithLink && !grp) await attachPayment(admin, bakery, order, `Seña ${product.name} x${qty} – ${bakery.name}`);
  return order;
}
