// Resumen de la mañana: una vez por día (desde las 8 en Argentina) le cuenta al dueño lo que tiene.
import { notify } from './notifications';
import { balanceDue } from './balance';
import { money, todayAR, addDays } from './format';
import { rubroOf } from './rubros';
import { mergeGroups } from './groups';
import { sendTrialNotice, sendActivationNudge } from './emails';
import { moduleAccess, overrideOf } from './modules';
import { getCatalog } from './plan-catalog';
import { winBackLists, pilotSuggestion } from './marketing-growth';

// Aviso de marketing de la mañana: la sugerencia del piloto (lugares libres + producto que más deja)
// y los clientes a los que conviene escribirles hoy. No frena el resumen si algo falla.
async function marketingNudge(admin, bakery) {
  try {
    const { data: sub } = await admin.from('subscriptions').select('*').eq('bakery_id', bakery.id).maybeSingle();
    const access = moduleAccess(sub, bakery, await getCatalog());
    const wb = access.base ? await winBackLists(admin, bakery.id) : { occasions: [], reviews: [] };
    const pilot = access.marketing ? await pilotSuggestion(admin, bakery) : null;
    const parts = [];
    if (pilot && !pilot.full && pilot.days?.length) parts.push(`${pilot.freeTotal} lugares libres esta semana: te sugerimos una historia de ${pilot.product.name}`);
    if (wb.occasions.length) parts.push(`${wb.occasions.length} ${wb.occasions.length === 1 ? 'cliente festeja' : 'clientes festejan'} de nuevo su fecha en estos días`);
    if (wb.reviews.length >= 3) parts.push(`${wb.reviews.length} clientes para pedirles reseña`);
    if (!parts.length) return false;
    const toMarketing = pilot && !pilot.full && pilot.days?.length;
    // Como máximo un aviso cada 3 días, y nunca el mismo texto dos veces en 2 semanas.
    const body = parts.join(' · ');
    const { data: last } = await admin.from('notifications').select('body,created_at').eq('bakery_id', bakery.id).eq('kind', 'marketing').like('title', 'Hoy conviene%')
      .gte('created_at', new Date(Date.now() - 14 * 86400000).toISOString());
    const recent = Date.now() - (3 * 86400000 - 3600000);
    if ((last || []).some((n) => n.body === body || new Date(n.created_at).getTime() > recent)) return false;
    await notify(admin, bakery, { kind: 'marketing', title: toMarketing ? 'Hoy conviene publicar 📣' : 'Hoy conviene escribirles a tus clientes 💬', body, url: toMarketing ? '/app/marketing' : '/app/clientes#ocasiones' });
    return true;
  } catch {
    return false;
  }
}

const hourAR = () => Number(new Intl.DateTimeFormat('en-GB', { hour: '2-digit', hour12: false, timeZone: 'America/Argentina/Buenos_Aires' }).format(new Date()));

export async function sendMorningDigests(admin) {
  if (hourAR() < 8) return 0;
  const today = todayAR();
  const { data: bakeries } = await admin.from('bakeries').select('*').or(`last_digest_date.is.null,last_digest_date.lt.${today}`).limit(200);
  let sent = 0;
  for (const bakery of bakeries || []) {
    // Se marca primero para no mandar dos veces si el cron corre en paralelo.
    const { data: claimed } = await admin.from('bakeries').update({ last_digest_date: today }).eq('id', bakery.id)
      .or(`last_digest_date.is.null,last_digest_date.lt.${today}`).select('id');
    if (!claimed?.length) continue;
    const T = rubroOf(bakery);
    const { data: orders } = await admin.from('orders').select('*').eq('bakery_id', bakery.id)
      .in('status', ['pendiente_sena', 'confirmado', 'entregado']).gte('date', addDays(today, -60)).lte('date', addDays(today, 1));
    const list = mergeGroups(orders);
    const active = list.filter((o) => ['pendiente_sena', 'confirmado'].includes(o.status));
    const todays = active.filter((o) => o.date === today);
    const tomorrow = active.filter((o) => o.date === addDays(today, 1));
    const waiting = todays.filter((o) => o.status === 'pendiente_sena').length;
    const owed = list.filter((o) => o.date < today && ['confirmado', 'entregado'].includes(o.status)).reduce((t, o) => t + balanceDue(o), 0);
    if (!bakery.is_test && !bakery.suspended_at) await marketingNudge(admin, bakery);
    if (!todays.length && !tomorrow.length && owed <= 0) continue;
    const orders1 = (n) => `${n} ${n === 1 ? T.order : T.orders.toLowerCase()}`;
    const title = todays.length ? `Buen día ☀️ Hoy tenés ${orders1(todays.length)}` : 'Buen día ☀️ Hoy tenés el día libre';
    const body = [
      waiting ? `${waiting} esperando seña` : null,
      tomorrow.length ? `mañana ${tomorrow.length}` : null,
      owed > 0 ? `te deben ${money(owed)}` : null,
    ].filter(Boolean).join(' · ') || 'Todo en orden.';
    await notify(admin, bakery, { kind: 'resumen', title, body, url: '/app' });
    sent += 1;
  }
  return sent;
}

// Fin de la prueba gratis: aviso 3 días antes y el día que vence (el link deja de tomar pedidos).
// bakeries.trial_notice guarda el último aviso mandado para no repetir.
export async function sendTrialNotices(admin) {
  const now = Date.now();
  const soon = new Date(now + 3 * 86400000).toISOString();
  const { data: subs } = await admin.from('subscriptions').select('bakery_id,trial_ends_at,status,module_overrides').eq('status', 'trial').lte('trial_ends_at', soon).limit(300);
  let sent = 0;
  for (const s of subs || []) {
    // Con la Base sin cargo, su link sigue andando cuando termina la prueba.
    if (overrideOf(s, 'base').mode === 'free') continue;
    const ends = new Date(s.trial_ends_at).getTime();
    const stage = ends <= now ? `fin:${s.trial_ends_at.slice(0, 10)}` : `3d:${s.trial_ends_at.slice(0, 10)}`;
    const { data: bakery } = await admin.from('bakeries').select('*').eq('id', s.bakery_id).maybeSingle();
    if (!bakery || bakery.is_test || bakery.trial_notice === stage) continue;
    // si ya venció hace más de 2 días no insistimos
    if (ends <= now - 2 * 86400000) continue;
    const { data: claimed } = await admin.from('bakeries').update({ trial_notice: stage }).eq('id', bakery.id)
      .or(`trial_notice.is.null,trial_notice.neq.${stage}`).select('id');
    if (!claimed?.length) continue;
    const days = Math.max(1, Math.ceil((ends - now) / 86400000));
    const ended = ends <= now;
    await notify(admin, bakery, {
      kind: 'sistema',
      title: ended ? 'Terminó tu prueba gratis: tu link dejó de tomar pedidos' : `Tu prueba gratis termina en ${days} ${days === 1 ? 'día' : 'días'}`,
      body: ended ? 'Elegí tu plan para que tus clientes puedan volver a pedir. Tus datos siguen guardados.' : 'Elegí tu plan para que tu link siga tomando pedidos sin cortes.',
      url: '/app/plan',
    });
    await sendTrialNotice(admin, bakery, { trialEndsAt: s.trial_ends_at, ended });
    sent += 1;
  }
  return sent;
}

// Mails de arranque para que nadie quede trabado en el alta (una vez cada uno por negocio):
// - 'productos': pasó un día desde el alta y no cargó ningún producto.
// - 'link': tiene productos, pasaron 3 días y nunca le entró un pedido por su link.
export async function sendActivationNudges(admin) {
  const now = Date.now();
  const { data: list } = await admin.from('bakeries').select('*')
    .eq('is_test', false)
    .gte('created_at', new Date(now - 10 * 86400000).toISOString())
    .lte('created_at', new Date(now - 20 * 3600000).toISOString())
    .limit(200);
  let sent = 0;
  for (const bakery of list || []) {
    const done = bakery.activation_nudges || [];
    const age = now - new Date(bakery.created_at).getTime();
    const { count: prods } = await admin.from('products').select('id', { count: 'exact', head: true }).eq('bakery_id', bakery.id);
    let stage = null;
    if (!prods && !done.includes('productos')) stage = 'productos';
    else if (prods && age >= 3 * 86400000 && !done.includes('link')) {
      const { count: orders } = await admin.from('orders').select('id', { count: 'exact', head: true }).eq('bakery_id', bakery.id).in('channel', ['web', 'asistente', 'whatsapp']);
      if (!orders) stage = 'link';
    }
    if (!stage) continue;
    const { data: claimed } = await admin.from('bakeries').update({ activation_nudges: [...done, stage] })
      .eq('id', bakery.id).not('activation_nudges', 'cs', `{${stage}}`).select('id');
    if (!claimed?.length) continue;
    await notify(admin, bakery, {
      kind: 'sistema',
      title: stage === 'productos' ? 'Cargá tus primeros productos para empezar' : 'Compartí tu link para recibir tu primer pedido',
      body: stage === 'productos' ? 'Con 3 productos con foto y precio ya podés compartir tu link.' : 'Ponelo en tu Instagram y mandalo por WhatsApp.',
      url: stage === 'productos' ? '/app/productos?nuevo=1' : '/app',
    });
    await sendActivationNudge(admin, bakery, stage);
    sent += 1;
  }
  return sent;
}
