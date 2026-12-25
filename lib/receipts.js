// Seña por transferencia: el cliente sube el comprobante y la IA lo lee (monto, fecha reciente,
// destinatario, número de operación). Una captura se puede armar o editar en un minuto, así que
// el pedido NUNCA se confirma solo con la imagen: el negocio recibe un aviso con lo que leyó la IA,
// mira que la plata haya entrado en su cuenta y toca «Seña cobrada». Mientras tanto el pedido no
// vence (el lugar queda guardado). Las señas que se confirman solas son las de Mercado Pago, que
// se verifican contra la API. El archivo va a un depósito privado.
import crypto from 'node:crypto';
import { askAI, useAI } from './ai';
import { normName, money, dateLabel } from './format';
import { notify } from './notifications';
import { idsOf } from './groups';

const SCHEMA = {
  type: 'object',
  properties: {
    es_comprobante: { type: 'boolean', description: 'true si es un comprobante de transferencia o pago bancario/billetera legible' },
    monto: { type: 'number', description: 'Importe transferido en pesos, sin separadores de miles' },
    fecha: { type: 'string', description: 'Fecha de la operación en formato AAAA-MM-DD' },
    destinatario: { type: 'string', description: 'Nombre de quien recibe la plata' },
    alias_o_cbu: { type: 'string', description: 'Alias, CBU o CVU de destino tal como figura' },
    operacion: { type: 'string', description: 'Número o código de operación/transacción' },
  },
  required: ['es_comprobante'],
};

const PROMPT = 'Sos el asistente de HakkiraApp en Argentina. Leé este comprobante de transferencia (banco, Mercado Pago, Ualá, Brubank, etc.) y devolvé sus datos. Si no es un comprobante o no se lee, es_comprobante = false. No inventes datos: dejá vacío lo que no figure.';

const norm = (s) => normName(String(s || '')).replace(/[^a-z0-9]/g, '');

export function transferEnabled(bakery) {
  return !!(bakery?.transfer_alias && String(bakery.transfer_alias).trim());
}

// Revisa lo leído contra el pedido y el negocio. Devuelve { ok, reason }.
export function checkReceipt(read, order, bakery, today = new Date()) {
  if (!read || read.es_comprobante === false) return { ok: false, reason: 'No pudimos leer el comprobante automáticamente.' };
  const amount = Number(read.monto);
  if (!Number.isFinite(amount) || amount <= 0) return { ok: false, reason: 'No se ve el monto en el comprobante.' };
  if (amount + 1 < Number(order.deposit_amount)) return { ok: false, reason: `El comprobante es por ${money(amount)} y la seña es de ${money(order.deposit_amount)}.` };
  if (read.fecha && /^\d{4}-\d{2}-\d{2}$/.test(read.fecha)) {
    const days = (today.getTime() - new Date(`${read.fecha}T12:00:00-03:00`).getTime()) / 86400000;
    if (days > 4 || days < -1) return { ok: false, reason: `La fecha del comprobante (${dateLabel(read.fecha)}) no es de estos días.` };
  }
  const dest = norm(`${read.destinatario} ${read.alias_o_cbu}`);
  const alias = norm(bakery.transfer_alias);
  const holderWords = normName(bakery.transfer_holder || '').split(/\s+/).filter((w) => w.length >= 3);
  const aliasOk = alias && dest.includes(alias);
  const holderOk = holderWords.length && holderWords.filter((w) => dest.includes(norm(w))).length >= Math.min(2, holderWords.length);
  if (!aliasOk && !holderOk) return { ok: false, reason: 'El destinatario del comprobante no coincide con tu alias o tu nombre.' };
  return { ok: true, reason: null };
}

// Tipo real según los primeros bytes: el celular a veces manda el archivo sin tipo o con otro
// (image/jpg, octet-stream). null = formato que no aceptamos.
export function sniffType(buf) {
  const ascii = (a, b) => buf.subarray(a, b).toString('latin1');
  if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return 'image/jpeg';
  if (ascii(1, 4) === 'PNG') return 'image/png';
  if (ascii(0, 4) === 'RIFF' && ascii(8, 12) === 'WEBP') return 'image/webp';
  if (/^GIF8[79]a/.test(ascii(0, 6))) return 'image/gif';
  if (ascii(0, 1024).includes('%PDF-')) return 'application/pdf';
  if (ascii(4, 8) === 'ftyp') {
    const brand = ascii(8, 12);
    if (/^avi[fs]$/.test(brand)) return 'image/avif';
    if (/^(hei[cxms]|hev[cxms])$/.test(brand)) return 'image/heic';
    if (/^(mif1|msf1)$/.test(brand)) return 'image/heif';
  }
  return null;
}

const EXT = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp', 'image/gif': 'gif', 'image/avif': 'avif', 'image/heic': 'heic', 'image/heif': 'heif', 'application/pdf': 'pdf' };
// La IA no lee GIF ni AVIF: esos quedan para que los mire el negocio.
const AI_READS = /^(image\/(jpeg|png|webp|heic|heif)|application\/pdf)$/;

export async function submitReceipt(admin, bakery, order, file) {
  if (!['pendiente_sena', 'vencido'].includes(order.status)) throw new Error('Este pedido ya no espera la seña.');
  if (!file || typeof file.arrayBuffer !== 'function' || !file.size) throw new Error('Elegí la foto o el PDF del comprobante.');
  if (file.size > 5 * 1024 * 1024) throw new Error('El archivo pesa más de 5 MB. Probá con una captura de pantalla.');
  const buf = Buffer.from(await file.arrayBuffer());
  const type = sniffType(buf);
  if (!type) throw new Error('No pudimos abrir ese archivo. Subí una captura de pantalla, una foto o el PDF del comprobante.');
  const ext = EXT[type];
  const path = `${bakery.id}/${order.id}-${crypto.randomBytes(6).toString('hex')}.${ext}`;
  const { error } = await admin.storage.from('comprobantes').upload(path, buf, { contentType: type, upsert: false });
  if (error) throw new Error('No se pudo subir el comprobante. Probá de nuevo.');
  if (order.receipt_path) await admin.storage.from('comprobantes').remove([order.receipt_path]).catch(() => {});

  let read = null;
  if (AI_READS.test(type) && await useAI(admin, bakery.id, 'comprobante', 60, { perKind: true })) read = await askAI({ media: { type, data: buf.toString('base64') } }, PROMPT, SCHEMA, 'receipt-ai');
  let check = checkReceipt(read, order, bakery);
  // El mismo comprobante no sirve para dos pedidos
  const op = String(read?.operacion || '').trim();
  if (check.ok && op) {
    const { data: dup } = await admin.from('orders').select('id').eq('bakery_id', bakery.id).neq('id', order.id).eq('receipt_check->>operacion', op).limit(1);
    if (dup?.length) check = { ok: false, reason: 'Ese comprobante ya se usó en otro pedido.' };
  }
  const receipt_check = { ok: check.ok, reason: check.reason, monto: read?.monto ?? null, fecha: read?.fecha ?? null, destinatario: read?.destinatario ?? null, operacion: op || null, at: new Date().toISOString() };
  await admin.from('orders').update({ receipt_path: path, receipt_check }).eq('id', order.id);

  // El lugar queda guardado mientras el negocio revisa (sin vencimiento).
  await admin.from('orders').update({ expires_at: null }).in('id', idsOf(order)).eq('status', 'pendiente_sena');
  if (order.status === 'vencido') await admin.from('orders').update({ notes: `${order.notes ? order.notes + ' | ' : ''}Mandó el comprobante después del vencimiento: revisar cupo` }).eq('id', order.id);
  await notify(admin, bakery, {
    kind: 'pagado',
    title: check.ok ? `${order.customer_name} mandó el comprobante de la seña` : `${order.customer_name} mandó un comprobante para revisar`,
    body: check.ok
      ? `Dice ${money(read.monto)}${read.fecha ? ` del ${dateLabel(read.fecha)}` : ''}${op ? ` (operación ${op})` : ''}. Fijate que haya entrado en tu cuenta y tocá «Seña cobrada». ${order.quantity} × ${order.product_name} · ${dateLabel(order.date)}.`
      : `${check.reason} ${order.quantity} × ${order.product_name} · ${dateLabel(order.date)}. Si la plata entró, tocá «Seña cobrada».`,
    url: '/app/pedidos?f=pendiente_sena',
  });
  return { ok: check.ok, reason: check.reason };
}
