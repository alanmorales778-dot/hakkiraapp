// Los mails que manda HakkiraApp: a los negocios (bienvenida, prueba, plan, pedidos)
// y a los clientes de cada negocio (pedido recibido, seña recibida).
// Todos fallan en silencio: un mail que no sale nunca frena un pedido ni un registro.
import { sendEmail, mailEnabled, layout, p, strong, button, rowsTable, steps, callout, plain, esc } from './email';
import { appUrl } from './env';
import { money, dateLabel, dateTimeLabel, whenLabel } from './format';
import { optionsSummary } from './options';
import { rubroOf } from './rubros';
import { offersFor, planNames } from './modules';
import { getCatalog } from './plan-catalog';
import { balanceDue, orderStatusUrl } from './balance';
import { linesOf } from './groups';
import { reportError } from './alerts';

export { mailEnabled };

const SIGN = p('Un abrazo,<br><strong style="color:#18181B">El equipo de HakkiraApp</strong>');
const HELP = p('¿Tenés alguna duda? <strong style="color:#18181B">Respondé este mail</strong> y te ayudamos.');
const cap = (s) => String(s || '').charAt(0).toUpperCase() + String(s || '').slice(1);
const firstName = (s) => String(s || '').trim().split(/\s+/)[0] || '';

// Mail del dueño: el que cargó en Ajustes → Avisos o, si no, el de su cuenta.
export async function ownerEmail(admin, bakery) {
  if (bakery?.notify_email) return bakery.notify_email;
  if (!bakery?.owner_id) return null;
  const { data } = await admin.auth.admin.getUserById(bakery.owner_id);
  return data?.user?.email || null;
}

async function safe(source, bakery, fn) {
  if (!mailEnabled()) return false;
  try {
    return await fn();
  } catch (e) {
    await reportError(`mail:${source}`, e, { bakeryId: bakery?.id });
    return false;
  }
}

// Palabras del rubro con su género: «tu pedido está confirmado» / «tu reserva está confirmada».
function words(bakery) {
  const T = rubroOf(bakery);
  const fem = T.order === 'reserva';
  return { T, o: fem ? 'a' : 'o', el: fem ? 'la' : 'el', lo: fem ? 'la' : 'lo' };
}

// ================= A los negocios =================

// Al crear el negocio.
export async function sendWelcome(admin, bakery, toEmail) {
  return safe('bienvenida', bakery, async () => {
    const to = toEmail || (await ownerEmail(admin, bakery));
    if (!to) return false;
    const { T } = words(bakery);
    const { data: sub } = await admin.from('subscriptions').select('trial_ends_at').eq('bakery_id', bakery.id).maybeSingle();
    const link = `${appUrl()}/c/${bakery.slug}`;
    const shortLink = link.replace(/^https?:\/\//, '');
    const trial = sub?.trial_ends_at
      ? `Tenés la <strong style="color:#18181B">prueba gratis con todo incluido hasta el ${esc(dateTimeLabel(sub.trial_ends_at).split(' ')[0])}</strong>, sin tarjeta y sin compromiso.`
      : 'Tenés la <strong style="color:#18181B">prueba gratis con todo incluido</strong>, sin tarjeta y sin compromiso.';
    const body = [
      p(`¡Qué bueno tenerte! Ya creaste ${strong(bakery.name)} en HakkiraApp. ${trial}`),
      p('Para empezar a recibir pedidos te alcanzan 3 pasos:'),
      steps([
        { title: `Cargá tus ${T.items.toLowerCase()}`, html: 'Con precio y foto. Si querés, empezá con los de ejemplo y después los cambiás por los tuyos.' },
        { title: 'Compartí tu link', html: `Tu link es <a href="${esc(link)}" style="color:#C2410C;font-weight:700">${esc(shortLink)}</a>. Ponelo en tu Instagram y mandalo por WhatsApp: tus clientes eligen, ponen día y horario, y los ${T.orders.toLowerCase()} te llegan ordenados.` },
        { title: 'Activá los avisos en el celular', html: `Entrá desde el celular, tocá la campanita y después «Activar». Así te enterás de cada ${T.order} nuevo al instante.` },
      ]),
      button('Entrar a mi panel', `${appUrl()}/app`),
      HELP,
      SIGN,
    ].join('');
    return sendEmail({
      to,
      subject: `Te damos la bienvenida a HakkiraApp, ${bakery.name}`,
      html: layout({ preheader: `Tu link ${shortLink} ya está listo. Estos son los 3 pasos para recibir tu primer ${T.order}.`, title: 'Te damos la bienvenida a HakkiraApp', body, footer: `Te llega este mail porque creaste ${esc(bakery.name)} en HakkiraApp.` }),
      text: plain(
        `¡Te damos la bienvenida a HakkiraApp!`,
        `Ya creaste ${bakery.name}. Tenés la prueba gratis con todo incluido${sub?.trial_ends_at ? ` hasta el ${dateTimeLabel(sub.trial_ends_at).split(' ')[0]}` : ''}, sin tarjeta.`,
        `1. Cargá tus ${T.items.toLowerCase()} con precio y foto.\n2. Compartí tu link: ${link}\n3. Activá los avisos desde la campanita en el celular.`,
        `Entrá a tu panel: ${appUrl()}/app`,
        '¿Dudas? Respondé este mail.\n\nEl equipo de HakkiraApp',
      ),
      tag: 'bienvenida',
      idempotencyKey: `bienvenida-${bakery.id}`,
    });
  });
}

// Prueba gratis: 3 días antes (ended = false) y el día que vence (ended = true).
export async function sendTrialNotice(admin, bakery, { trialEndsAt, ended }) {
  return safe('prueba', bakery, async () => {
    const to = await ownerEmail(admin, bakery);
    if (!to) return false;
    const { T } = words(bakery);
    const days = Math.max(1, Math.ceil((new Date(trialEndsAt).getTime() - Date.now()) / 86400000));
    const endDate = dateTimeLabel(trialEndsAt).split(' ')[0];
    const { count } = await admin.from('orders').select('id', { count: 'exact', head: true }).eq('bakery_id', bakery.id).in('channel', ['web', 'whatsapp', 'asistente']);
    const got = count ? `En estos días entraron ${strong(`${count} ${count === 1 ? T.order : T.orders.toLowerCase()}`)} por tu link.` : '';
    const planUrl = `${appUrl()}/app/plan`;
    // Precio de la Base para este negocio (puede tener uno especial o no tenerla a la venta).
    const { data: sub } = await admin.from('subscriptions').select('module_overrides').eq('bakery_id', bakery.id).maybeSingle();
    const baseOffer = offersFor(sub, await getCatalog()).base;
    const baseCost = baseOffer.offered ? `El plan base cuesta ${strong(`${money(baseOffer.price)} por mes`)}. ` : '';
    let subject, title, preheader, body, text;
    if (ended) {
      subject = 'Terminó tu prueba gratis: tu link dejó de tomar pedidos';
      title = 'Terminó tu prueba gratis';
      preheader = `Tus datos siguen guardados. Elegí tu plan y tu link vuelve a tomar ${T.orders.toLowerCase()} en un minuto.`;
      body = [
        p(`Desde hoy tu link ya no toma ${T.orders.toLowerCase()} nuevos. ${got}`),
        p(`No perdiste nada: tus ${T.orders.toLowerCase()}, clientes, ${T.items.toLowerCase()} y números siguen guardados. Elegí tu plan y en un minuto vuelve a funcionar todo.`),
        p(`${baseCost}Pagás solo los módulos que usás, sin comisión por venta.`),
        button('Elegir mi plan', planUrl),
        p('¿Necesitás unos días más para decidir, o algo no te cerró? Respondé este mail y lo vemos.'),
        SIGN,
      ].join('');
      text = plain('Terminó tu prueba gratis de HakkiraApp y tu link dejó de tomar pedidos.', 'Tus datos siguen guardados. Elegí tu plan para volver a recibir pedidos:', planUrl, '¿Dudas? Respondé este mail.\n\nEl equipo de HakkiraApp');
    } else {
      subject = `Tu prueba gratis termina en ${days} ${days === 1 ? 'día' : 'días'}`;
      title = `Te ${days === 1 ? 'queda 1 día' : `quedan ${days} días`} de prueba gratis`;
      preheader = `Elegí tu plan antes del ${endDate} para que tu link siga tomando ${T.orders.toLowerCase()} sin cortes.`;
      body = [
        p(`Tu prueba gratis con todo incluido termina el ${strong(endDate)}. ${got}`),
        p(`Para que tu link siga tomando ${T.orders.toLowerCase()} sin cortes, elegí tu plan. ${baseCost}Pagás solo los módulos que usás y no cobramos comisión por venta.`),
        button('Elegir mi plan', planUrl),
        p('Si no elegís un plan, no pasa nada malo: tu link deja de tomar pedidos y tus datos quedan guardados para cuando quieras volver.'),
        HELP,
        SIGN,
      ].join('');
      text = plain(`Tu prueba gratis de HakkiraApp termina el ${endDate}.`, 'Elegí tu plan para que tu link siga tomando pedidos:', planUrl, '¿Dudas? Respondé este mail.\n\nEl equipo de HakkiraApp');
    }
    return sendEmail({
      to,
      subject,
      html: layout({ preheader, title, body, footer: `Te llega este mail por la prueba gratis de ${esc(bakery.name)} en HakkiraApp.` }),
      text,
      tag: 'prueba',
      idempotencyKey: `prueba-${bakery.id}-${ended ? 'fin' : '3d'}-${String(trialEndsAt).slice(0, 10)}`,
    });
  });
}

// Mails de arranque (una vez cada uno): 'productos' si no cargó nada y 'link' si no le entró ningún pedido.
export async function sendActivationNudge(admin, bakery, stage) {
  return safe('arranque', bakery, async () => {
    const to = await ownerEmail(admin, bakery);
    if (!to) return false;
    const { T } = words(bakery);
    const items = T.items.toLowerCase();
    const orders = T.orders.toLowerCase();
    const link = `${appUrl()}/c/${bakery.slug}`;
    const shortLink = link.replace(/^https?:\/\//, '');
    let subject, title, preheader, body, text;
    if (stage === 'productos') {
      const url = `${appUrl()}/app/productos?nuevo=1`;
      subject = `${bakery.name}: cargá tus ${items} y empezá a recibir ${orders}`;
      title = `Te falta cargar tus ${items}`;
      preheader = 'Con 3, con foto y precio, ya podés compartir tu link.';
      body = [
        p(`Tu link de ${strong(bakery.name)} ya está creado, pero todavía está vacío.`),
        p('Con 3 alcanza para empezar: nombre, precio y una foto sacada con el celular. Después sumás el resto.'),
        button(`Cargar mis ${items}`, url),
        HELP,
        SIGN,
      ].join('');
      text = plain(`Tu link de ${bakery.name} ya está creado, pero todavía está vacío.`, 'Con 3 alcanza para empezar: nombre, precio y una foto.', url, '¿Dudas? Respondé este mail.\n\nEl equipo de HakkiraApp');
    } else {
      subject = `${bakery.name}: compartí tu link para recibir ${orders}`;
      title = 'Tu link está listo para compartir';
      preheader = `Ponelo en tu Instagram y mandalo por WhatsApp: ${shortLink}`;
      body = [
        p(`Ya cargaste tus ${items} en ${strong(bakery.name)}. Falta que tus clientes vean tu link:`),
        p(`<a href="${esc(link)}" style="color:#C2410C;font-weight:700">${esc(shortLink)}</a>`),
        steps([
          { title: 'Ponelo en la bio de Instagram', html: 'Es lo primero que mira quien quiere comprarte.' },
          { title: 'Subilo a tu estado de WhatsApp', html: `Con la foto de lo que más vendés.` },
          { title: 'Mandalo cuando te pregunten precios', html: `Ahí ven todo y te llega cada ${T.order} con día y horario.` },
        ]),
        button('Ver mi link', link),
        HELP,
        SIGN,
      ].join('');
      text = plain(`Ya cargaste tus ${items} en ${bakery.name}. Falta que tus clientes vean tu link:`, link, 'Ponelo en la bio de Instagram, subilo a tu estado de WhatsApp y mandalo cuando te pregunten precios.', '¿Dudas? Respondé este mail.\n\nEl equipo de HakkiraApp');
    }
    return sendEmail({
      to,
      subject,
      html: layout({ preheader, title, body, footer: `Te llega este mail porque creaste ${esc(bakery.name)} en HakkiraApp.` }),
      text,
      tag: 'arranque',
      idempotencyKey: `arranque-${bakery.id}-${stage}`,
    });
  });
}

// Cambios del plan pago (vienen de Mercado Pago): active | paused | cancelled.
export async function sendPlanStatus(admin, bakeryId, sub, status) {
  const { data: bakery } = await admin.from('bakeries').select('*').eq('id', bakeryId).maybeSingle();
  if (!bakery || bakery.is_test) return false;
  return safe('plan', bakery, async () => {
    const to = await ownerEmail(admin, bakery);
    if (!to) return false;
    const { T } = words(bakery);
    const planUrl = `${appUrl()}/app/plan`;
    const period = sub.billing_period === 'anual' ? 'por año' : 'por mes';
    let subject, title, preheader, body;
    if (status === 'active') {
      subject = 'Tu plan de HakkiraApp está activo';
      title = '¡Listo! Tu plan está activo';
      preheader = `Gracias por sumarte. Tu link sigue tomando ${T.orders.toLowerCase()} sin cortes.`;
      body = [
        p(`Gracias por confiar en HakkiraApp. Ya está activo el plan de ${strong(bakery.name)} y tu link sigue tomando ${T.orders.toLowerCase()} sin cortes.`),
        rowsTable([
          ['Tu plan', planNames(sub).join(' + ') || 'HakkiraApp', { bold: true }],
          sub.amount ? ['Precio', `${money(sub.amount)} ${period}`] : null,
          ['Cómo se cobra', 'Débito automático por Mercado Pago'],
        ]),
        p('El comprobante de cada cobro te lo manda Mercado Pago. Podés sumar o sacar módulos, o cancelar, cuando quieras desde Plan.'),
        button('Ir a mi panel', `${appUrl()}/app`),
        HELP,
        SIGN,
      ].join('');
    } else if (status === 'paused') {
      subject = 'Tu plan de HakkiraApp quedó en pausa';
      title = 'Tu plan quedó en pausa';
      preheader = `Mientras esté en pausa, tu link no toma ${T.orders.toLowerCase()} nuevos.`;
      body = [
        p(`Mercado Pago nos avisó que el débito del plan de ${strong(bakery.name)} quedó en pausa. Puede pasar si lo pausaste vos o si no se pudo hacer un cobro (por ejemplo, una tarjeta vencida).`),
        p(`Mientras esté en pausa, tu link no toma ${T.orders.toLowerCase()} nuevos. Tus datos siguen guardados.`),
        callout('Para seguir: revisá tu medio de pago en Mercado Pago o volvé a activar el plan desde HakkiraApp.'),
        button('Revisar mi plan', planUrl),
        p('Si creés que es un error, respondé este mail y lo revisamos con vos.'),
        SIGN,
      ].join('');
    } else if (status === 'cancelled') {
      subject = 'Se canceló tu plan de HakkiraApp';
      title = 'Tu plan quedó cancelado';
      preheader = 'No te vamos a cobrar más. Tus datos quedan guardados por si querés volver.';
      body = [
        p(`El plan de ${strong(bakery.name)} quedó cancelado y no te vamos a cobrar más. Tu link ya no toma ${T.orders.toLowerCase()} nuevos.`),
        p(`Tus ${T.orders.toLowerCase()}, clientes y ${T.items.toLowerCase()} quedan guardados: si volvés, está todo como lo dejaste.`),
        button('Volver a activar mi plan', planUrl),
        p('Si te fuiste por algo que no funcionó como esperabas, nos ayuda mucho que nos cuentes: respondé este mail, lo leemos todo.'),
        SIGN,
      ].join('');
    } else return false;
    return sendEmail({
      to,
      subject,
      html: layout({ preheader, title, body, footer: `Te llega este mail por el plan de ${esc(bakery.name)} en HakkiraApp.` }),
      text: plain(title, preheader, planUrl, 'El equipo de HakkiraApp'),
      tag: 'plan',
      idempotencyKey: `plan-${bakery.id}-${status}-${sub.mp_preapproval_id || ''}-${new Date().toISOString().slice(0, 10)}`,
    });
  });
}

// Rebotó el cobro del plan: el servicio sigue y Mercado Pago reintenta.
export async function sendChargeFailed(admin, bakery, sub, chargeId) {
  if (bakery.is_test) return false;
  return safe('cobro-rechazado', bakery, async () => {
    const to = await ownerEmail(admin, bakery);
    if (!to) return false;
    const planUrl = `${appUrl()}/app/plan`;
    const title = 'No se pudo cobrar tu plan';
    const preheader = 'Tu plan sigue activo. Revisá tu medio de pago para que el próximo intento salga bien.';
    const body = [
      p(`Mercado Pago no pudo cobrar el plan de ${strong(bakery.name)}${sub.amount ? ` (${strong(money(sub.amount))})` : ''}. Suele pasar por una tarjeta vencida o por falta de fondos.`),
      p('Por ahora no cambia nada: tu plan sigue activo y Mercado Pago lo va a intentar de nuevo.'),
      callout('Entrá a Mercado Pago → Suscripciones y revisá la tarjeta o el saldo de tu cuenta.'),
      button('Ver mi plan', planUrl),
      HELP,
      SIGN,
    ].join('');
    return sendEmail({
      to,
      subject: 'No se pudo cobrar tu plan de HakkiraApp',
      html: layout({ preheader, title, body, footer: `Te llega este mail por el plan de ${esc(bakery.name)} en HakkiraApp.` }),
      text: plain(title, preheader, 'Entrá a Mercado Pago → Suscripciones y revisá la tarjeta o el saldo de tu cuenta.', planUrl, 'El equipo de HakkiraApp'),
      tag: 'plan',
      idempotencyKey: `cobro-rechazado-${chargeId}-${new Date().toISOString().slice(0, 10)}`,
    });
  });
}

function orderRows(bakery, order, { forCustomer = false } = {}) {
  const { T } = words(bakery);
  const qty = Number(order.quantity) > 1 || !['belleza', 'optica', 'oficios'].includes(bakery.business_type) ? `${order.quantity} × ` : '';
  const where =
    order.fulfillment === 'envio'
      ? [T.envio, order.address || '—']
      : [T.retiro, bakery.pickup_address || (forCustomer ? 'Te pasan la dirección por WhatsApp' : '—')];
  const due = balanceDue(order);
  return [
    ...(order._lines
      ? linesOf(order).map((l, i) => [i === 0 ? cap(T.items.toLowerCase()) : '', `${l.quantity} × ${l.product_name}${l.options?.length ? ` (${optionsSummary(l.options)})` : ''}`, { bold: true }])
      : [[cap(T.item), `${qty}${order.product_name}`, { bold: true }], order.options?.length ? ['Opciones', optionsSummary(order.options)] : null]),
    ['Día', `${cap(dateLabel(order.date))}${order.slot ? ` · ${order.slot}` : ''}`],
    where,
    forCustomer ? null : ['Cliente', `${order.customer_name}${order.customer_phone ? ` · ${order.customer_phone}` : ''}`],
    order.dedication ? [T.note1.label, order.dedication] : null,
    order.allergies ? [T.note2.label, order.allergies, { warn: !!T.note2.warn }] : null,
    order.notes ? ['Notas', order.notes] : null,
    ['Total', money(order.total), { bold: true }],
    Number(order.deposit_amount) > 0 ? ['Seña', `${money(order.deposit_amount)} · ${order.paid_at ? 'pagada' : 'a pagar'}`] : null,
    order.paid_at && due > 0 ? ['Saldo', `${money(due)} · ${T.order === 'turno' ? 'se paga en el turno' : 'a pagar en la entrega'}`] : null,
  ];
}

// Aviso al dueño: «nuevo» o «pagado». Solo el mail (la campanita la maneja notifyOwner).
export async function sendOwnerOrderEmail(admin, bakery, order, kind = 'nuevo') {
  return safe('aviso_pedido', bakery, async () => {
    const to = await ownerEmail(admin, bakery);
    if (!to) return false;
    const { T } = words(bakery);
    const pend = order.status === 'pendiente_sena';
    const title = kind === 'pagado' ? `Seña cobrada: ${order.customer_name}` : `${T.orderCap} nuevo de ${order.customer_name}`;
    const lead =
      kind === 'pagado'
        ? `${strong(order.customer_name)} pagó la seña de ${strong(money(order.deposit_amount))}. ${cap(T.order === 'reserva' ? 'la reserva' : `el ${T.order}`)} quedó confirmad${T.order === 'reserva' ? 'a' : 'o'}.`
        : pend
          ? `${strong(order.customer_name)} hizo un ${T.order} para el ${strong(dateLabel(order.date))}. Está esperando la seña${order.expires_at ? '' : ': coordiná el pago y marcalo como «Seña cobrada»'}.`
          : `${strong(order.customer_name)} hizo un ${T.order} para el ${strong(dateLabel(order.date))}. Ya está confirmado.`;
    const body = [p(lead), rowsTable(orderRows(bakery, order)), button('Ver en mi panel', `${appUrl()}/app/pedidos?q=${encodeURIComponent(order.customer_name)}`)].join('');
    return sendEmail({
      to,
      subject: `${title} · ${dateLabel(order.date)}`,
      html: layout({ preheader: `${order.quantity} × ${order.product_name} · ${dateLabel(order.date)}${order.slot ? ` · ${order.slot}` : ''} · ${money(order.total)}`, title, body, footer: `Te llega este aviso porque está activado en Ajustes → Avisos de ${esc(bakery.name)}.` }),
      text: plain(title, `${order.quantity} × ${order.product_name} · ${dateLabel(order.date)}${order.slot ? ` · ${order.slot}` : ''} · ${money(order.total)}`, `${appUrl()}/app/pedidos`),
      tag: kind === 'pagado' ? 'aviso_sena' : 'aviso_pedido',
      idempotencyKey: `aviso-${order.id}-${kind}`,
    });
  });
}

// ================= A los clientes de cada negocio =================
// Salen con el nombre del negocio y las respuestas le llegan al negocio, no a HakkiraApp.

// kind: 'nuevo' (al hacer el pedido) | 'pagado' (cuando se confirma la seña) | 'recordatorio' (el día antes).
export async function sendCustomerOrderEmail(admin, bakery, order, kind = 'nuevo') {
  if (!order?.customer_email) return false;
  return safe('cliente_pedido', bakery, async () => {
    const { T, o, el } = words(bakery);
    const name = firstName(order.customer_name);
    const statusUrl = orderStatusUrl(bakery, order);
    const replyTo = await ownerEmail(admin, bakery).catch(() => null);
    const wa = bakery.whatsapp_contact ? ' o escribile por WhatsApp' : '';
    const confirmed = order.status === 'confirmado';
    let subject, title, lead, extra = '';
    if (kind === 'recordatorio') {
      subject = `Mañana: tu ${T.order} en ${bakery.name}`;
      title = `¡Nos vemos mañana${name ? `, ${name}` : ''}!`;
      lead = `Te recordamos tu ${T.order} en ${strong(bakery.name)} para mañana, ${strong(dateLabel(order.date))}${order.slot ? ` (${esc(order.slot)})` : ''}. Si no podés, avisale así le dan el lugar a otra persona.`;
    } else if (kind === 'pagado') {
      subject = `Recibimos tu seña: tu ${T.order} está confirmad${o}`;
      title = `¡Seña recibida${name ? `, ${name}` : ''}!`;
      lead = `${strong(bakery.name)} recibió tu seña de ${strong(money(order.deposit_amount))}. Tu ${T.order} del ${strong(dateLabel(order.date))} está confirmad${o}.`;
    } else if (confirmed) {
      subject = `Tu ${T.order} en ${bakery.name} está confirmad${o}`;
      title = `¡Listo${name ? `, ${name}` : ''}! Tu ${T.order} está confirmad${o}`;
      lead = `${strong(bakery.name)} ya tiene tu ${T.order} para el ${strong(dateLabel(order.date))}. Te dejamos el detalle:`;
    } else {
      // Esperando la seña sin link de Mercado Pago (transferencia o a coordinar).
      subject = `Recibimos tu ${T.order}: falta la seña para confirmar${el === 'la' ? 'la' : 'lo'}`;
      title = `Recibimos tu ${T.order}${name ? `, ${name}` : ''}`;
      lead = `${strong(bakery.name)} recibió tu ${T.order} para el ${strong(dateLabel(order.date))}. Para confirmar${el === 'la' ? 'la' : 'lo'}, falta pagar la seña de ${strong(money(order.deposit_amount))}.`;
      const hold = order.expires_at ? ` Te guardamos el lugar hasta ${esc(whenLabel(order.expires_at))}.` : '';
      extra = bakery.transfer_alias
        ? callout(`Transferí la seña al alias ${strong(bakery.transfer_alias)}${bakery.transfer_holder ? ` (a nombre de ${esc(bakery.transfer_holder)})` : ''} y después subí el comprobante desde el botón de abajo.${hold}`)
        : callout(`${esc(bakery.name)} te va a escribir por WhatsApp para coordinar el pago.${hold}`);
    }
    const body = [
      p(lead),
      extra,
      rowsTable(orderRows(bakery, order, { forCustomer: true })),
      button(!confirmed && kind !== 'pagado' && bakery.transfer_alias ? 'Subir el comprobante' : `Ver mi ${T.order}`, statusUrl),
      p(`¿Querés cambiar algo? Respondé este mail${wa} a ${esc(bakery.name)}.`),
    ].join('');
    return sendEmail({
      to: order.customer_email,
      subject,
      fromName: bakery.name,
      replyTo,
      html: layout({ preheader: `${order.product_name} · ${dateLabel(order.date)}${order.slot ? ` · ${order.slot}` : ''}`, title, body, brand: { name: bakery.name, logo_url: bakery.logo_url }, footer: `Te llega este mail porque hiciste un${el === 'la' ? 'a' : ''} ${T.order} en ${esc(bakery.name)}.` }),
      text: plain(title, `${order.quantity} × ${order.product_name} · ${dateLabel(order.date)}${order.slot ? ` · ${order.slot}` : ''} · Total ${money(order.total)}`, `Ver tu ${T.order}: ${statusUrl}`, `— ${bakery.name}`),
      tag: kind === 'pagado' ? 'cliente_sena' : kind === 'recordatorio' ? 'cliente_recordatorio' : 'cliente_pedido',
      idempotencyKey: `cliente-${order.id}-${kind}`,
    });
  });
}
