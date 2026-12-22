// Tareas automáticas del bot (corren en el cron):
// 1) Recordatorio del día antes a cada cliente: por WhatsApp (si el negocio tiene el bot) o por mail.
// 2) Charlas con un pedido armado y sin confirmar: un recordatorio amable al cliente por WhatsApp
//    y un aviso al dueño con el detalle.
// 3) Limpieza de los mensajes ya procesados de WhatsApp.
import { draftItems } from './assistant';
import { mergeGroups, idsOf } from './groups';
import { addDays, todayAR, dateLabel } from './format';
import { reminderText } from './balance';
import { sendCustomerOrderEmail } from './emails';
import { mailEnabled } from './email';
import { notify } from './notifications';
import { moduleAccess } from './modules';
import { getCatalog } from './plan-catalog';
import { lineOf, waSendLine, waText, waButtons, waTemplate, insideWindow } from './whatsapp';
import { normPhone } from './customers';
import { rubroOf } from './rubros';

const hourAR = () => Number(new Intl.DateTimeFormat('en-GB', { hour: '2-digit', hour12: false, timeZone: 'America/Argentina/Buenos_Aires' }).format(new Date()));
const toWa = (phone) => {
  const n = normPhone(phone);
  return n ? `549${n}` : null;
};

// Charla de WhatsApp abierta (dentro de las 24 h) con este teléfono, si la hay.
async function openWaWindow(admin, bakeryId, phone) {
  const n = normPhone(phone);
  if (!n) return false;
  const { data } = await admin.from('assistant_conversations').select('customer_phone,wa_last_in_at')
    .eq('bakery_id', bakeryId).eq('channel', 'whatsapp').not('wa_last_in_at', 'is', null)
    .gte('wa_last_in_at', new Date(Date.now() - 23.5 * 3600e3).toISOString()).limit(50);
  return (data || []).some((c) => normPhone(c.customer_phone) === n && insideWindow(c.wa_last_in_at));
}

// ---------- 1) Recordatorio del día antes ----------
export async function sendDayBeforeReminders(admin, { deadline = Date.now() + 15000 } = {}) {
  const h = hourAR();
  if (h < 10 || h >= 20) return { sent: 0 };
  const tomorrow = addDays(todayAR(), 1);
  const { data: orders } = await admin.from('orders').select('*')
    .eq('date', tomorrow).eq('status', 'confirmado').is('reminder_sent_at', null).limit(150);
  if (!orders?.length) return { sent: 0 };
  const byBakery = new Map();
  for (const o of orders) {
    if (!byBakery.has(o.bakery_id)) byBakery.set(o.bakery_id, []);
    byBakery.get(o.bakery_id).push(o);
  }
  let sent = 0;
  const manual = [];
  for (const [bakeryId, list] of byBakery) {
    if (Date.now() > deadline) break;
    const { data: bakery } = await admin.from('bakeries').select('*').eq('id', bakeryId).maybeSingle();
    if (!bakery || bakery.suspended_at || bakery.auto_reminder === false) continue;
    const { data: sub } = await admin.from('subscriptions').select('*').eq('bakery_id', bakeryId).maybeSingle();
    const access = moduleAccess(sub, bakery, await getCatalog());
    if (!access.base) continue;
    const line = access.whatsapp ? lineOf(bakery) : null;
    const template = process.env.WA_TEMPLATE_REMINDER || null;
    let pendingManual = 0;
    for (const o of mergeGroups(list)) {
      // Se reserva primero para no mandarlo dos veces si el cron corre en paralelo.
      const { data: claimed } = await admin.from('orders').update({ reminder_sent_at: new Date().toISOString() }).in('id', idsOf(o)).is('reminder_sent_at', null).select('id');
      if (!claimed?.length) continue;
      let ok = false;
      const to = toWa(o.customer_phone);
      if (line && to) {
        try {
          if (await openWaWindow(admin, bakeryId, o.customer_phone)) {
            await waSendLine(line, waText(to, reminderText(bakery, o)));
            ok = true;
          } else if (template) {
            // Plantilla aprobada en Meta: {{1}} nombre, {{2}} negocio, {{3}} qué y cuándo.
            const what = `${o.quantity > 1 ? `${o.quantity} × ` : ''}${o.product_name}, mañana ${dateLabel(o.date)}${o.slot ? ` (${o.slot})` : ''}`;
            await waSendLine(line, waTemplate(to, template, process.env.WA_TEMPLATE_LANG || 'es_AR', [String(o.customer_name || '').split(' ')[0] || 'Hola', bakery.name, what]));
            ok = true;
          }
        } catch {}
      }
      if (!ok && o.customer_email && mailEnabled()) ok = !!(await sendCustomerOrderEmail(admin, bakery, o, 'recordatorio').catch(() => false));
      if (ok) sent += 1;
      else {
        // No se pudo mandar solo: queda para que el dueño lo mande con un toque.
        await admin.from('orders').update({ reminder_sent_at: null }).in('id', idsOf(o));
        pendingManual += 1;
      }
    }
    if (pendingManual) manual.push({ bakery, n: pendingManual });
  }
  // Un aviso por negocio y por día con los que hay que mandar a mano.
  for (const { bakery, n } of manual) {
    const T = rubroOf(bakery);
    const { count } = await admin.from('notifications').select('id', { count: 'exact', head: true }).eq('bakery_id', bakery.id).eq('kind', 'recordatorio').gte('created_at', `${todayAR()}T03:00:00Z`);
    if (count) continue;
    await notify(admin, bakery, { kind: 'recordatorio', title: `Mañana tenés ${n} ${n === 1 ? T.order : T.orders.toLowerCase()} sin recordatorio`, body: 'Mandales el recordatorio por WhatsApp con un toque.', url: `/app?dia=${tomorrow}#dia` });
  }
  return { sent, manual: manual.reduce((t, m) => t + m.n, 0) };
}

// ---------- 2) Pedidos armados en el chat que nadie confirmó ----------
export async function nudgeAbandonedDrafts(admin) {
  const now = Date.now();
  const { data: convs } = await admin.from('assistant_conversations').select('*')
    .not('order_draft', 'is', null).is('order_id', null).is('nudged_at', null).in('channel', ['catalogo', 'whatsapp'])
    .lt('last_message_at', new Date(now - 2 * 3600e3).toISOString())
    .gt('last_message_at', new Date(now - 22 * 3600e3).toISOString())
    .limit(40);
  let n = 0;
  const h = hourAR();
  for (const c of convs || []) {
    const { data: claimed } = await admin.from('assistant_conversations').update({ nudged_at: new Date().toISOString() }).eq('id', c.id).is('nudged_at', null).select('id');
    if (!claimed?.length) continue;
    const { data: bakery } = await admin.from('bakeries').select('*').eq('id', c.bakery_id).maybeSingle();
    if (!bakery || bakery.suspended_at) continue;
    const items = draftItems(c.order_draft);
    const { data: ps } = items.length ? await admin.from('products').select('id,name').in('id', items.map((x) => x.product_id)) : { data: [] };
    const what = [...new Set(items.map((x) => (ps || []).find((p) => p.id === x.product_id)?.name).filter(Boolean))].join(' + ') || 'su pedido';
    const first = String(c.customer_name || c.order_draft?.name || '').split(' ')[0];
    // Al cliente, solo por WhatsApp, dentro de las 24 h y en horario razonable.
    if (c.channel === 'whatsapp' && insideWindow(c.wa_last_in_at) && h >= 9 && h < 22) {
      const line = lineOf(bakery);
      const to = String(c.customer_phone || '').replace(/\D/g, '');
      if (line && to) {
        try {
          const text = `¡Hola${first ? ` ${first}` : ''}! Te quedó a medio armar el pedido de ${what}${c.order_draft?.date ? ` para el ${dateLabel(c.order_draft.date)}` : ''}. ¿Lo terminamos? Así te guardo el lugar 🙂`;
          await waSendLine(line, waButtons(to, text, [{ id: 'go:order', title: 'Sí, sigamos' }, { id: 'no:order', title: 'Ya no, gracias' }]));
          await admin.from('assistant_messages').insert({ conversation_id: c.id, bakery_id: bakery.id, role: 'ia', text, meta: { nudge: true, suggestions: [] } });
        } catch {}
      }
    }
    await notify(admin, bakery, {
      kind: 'asistente',
      title: `${first || 'Un cliente'} armó un pedido y no lo confirmó`,
      body: `${what}${c.order_draft?.date ? ` · ${dateLabel(c.order_draft.date)}` : ''}${c.channel === 'whatsapp' ? ' · por WhatsApp (ya le recordamos)' : c.customer_phone ? ` · escribile al ${c.customer_phone}` : ''}`,
      url: `/app/asistente/${c.id}`,
    });
    n += 1;
  }
  return n;
}

export async function cleanupWaSeen(admin) {
  await admin.from('wa_seen').delete().lt('at', new Date(Date.now() - 3 * 86400e3).toISOString());
}
