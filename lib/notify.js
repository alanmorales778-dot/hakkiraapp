// Avisos al dueño del negocio (pedido nuevo, seña cobrada): campanita + celular siempre,
// y mail si lo tiene activado. Los mails salen por Resend (lib/email.js).
import { rubroOf } from '@/lib/rubros';
import { money, dateLabel } from './format';
import { notify } from './notifications';
import { sendEmail, mailEnabled } from './email';
import { ownerEmail, sendOwnerOrderEmail } from './emails';

export { mailEnabled, ownerEmail };

// Compatibilidad con el código que ya mandaba mails sueltos.
export async function sendMail({ to, subject, html, text }) {
  return sendEmail({ to, subject, html, text });
}

// kind: 'nuevo' | 'pagado'
export async function notifyOwner(admin, bakery, order, kind = 'nuevo') {
  // Campanita + aviso al celular (siempre); el mail solo si está activado y configurado.
  if (bakery && ['web', 'whatsapp', 'asistente'].includes(order.channel) && !order.subscription_id) {
    const T = rubroOf(bakery);
    const when = `${dateLabel(order.date)}${order.slot ? ` · ${order.slot}` : ''}`;
    await notify(admin, bakery, kind === 'pagado'
      ? { kind: 'pagado', title: `Seña cobrada · ${order.customer_name}`, body: `${money(order.deposit_amount)} · ${order.quantity} × ${order.product_name} · ${when}`, url: `/app/pedidos?q=${encodeURIComponent(order.customer_name)}` }
      : { kind: 'nuevo', title: `${T.orderCap} nuevo · ${order.customer_name}`, body: `${order.quantity} × ${order.product_name} · ${when}${order.status === 'pendiente_sena' ? ' · esperando seña' : ' · confirmado'}`, url: `/app/pedidos?q=${encodeURIComponent(order.customer_name)}` });
  }
  if (!bakery?.notify_orders || !mailEnabled()) return;
  if (!['web', 'whatsapp', 'asistente'].includes(order.channel) || order.subscription_id) return;
  await sendOwnerOrderEmail(admin, bakery, order, kind);
}
