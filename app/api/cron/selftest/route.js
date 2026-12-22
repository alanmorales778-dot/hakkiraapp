import { NextResponse } from 'next/server';
import { createAdmin } from '@/lib/supabase';
import { safeEqual } from '@/lib/crypto';
import { appUrl } from '@/lib/env';
import { reportError, heartbeat } from '@/lib/alerts';
import { createOrder, createCartOrder, cartDates, availableDates } from '@/lib/orders';
import { readChat } from '@/lib/chat-order';
import { todayAR, addDays } from '@/lib/format';
import { askAI, hasAI } from '@/lib/ai';
import { rubroOf } from '@/lib/rubros';
import { testToken } from '@/lib/mp';
import { mailEnabled, sendActivationNudge, sendTrialNotice, sendCustomerOrderEmail } from '@/lib/emails';

export const maxDuration = 60;
export const dynamic = 'force-dynamic';

// Autoprueba diaria (pg_cron): recorre las páginas públicas, los catálogos de los negocios activos,
// la base y el cron. Si algo falla, avisa por ALERT_WEBHOOK_URL y queda en app_errors.
async function run(request) {
  const secret = process.env.CRON_SECRET;
  const auth = request.headers.get('authorization') || '';
  if (!secret || !safeEqual(auth, `Bearer ${secret}`)) return NextResponse.json({ error: 'unauthorized' }, { status: 401 });

  const base = appUrl();
  const admin = createAdmin();
  const checks = [];
  const check = async (name, fn) => {
    try {
      const r = await fn();
      checks.push({ name, ok: r === true, detail: r === true ? '' : String(r) });
    } catch (e) {
      checks.push({ name, ok: false, detail: String(e.message || e).slice(0, 200) });
    }
  };
  const page = (path, must, status = 200) => async () => {
    const res = await fetch(base + path, { redirect: 'manual', signal: AbortSignal.timeout(15000), headers: { 'user-agent': 'hakkiraapp-selftest' } });
    if (res.status !== status) return `HTTP ${res.status}`;
    if (must) {
      const body = await res.text();
      if (body.includes('Application error: a server-side exception')) return 'error de servidor en la página';
      if (!body.includes(must)) return `no aparece «${must}»`;
    }
    return true;
  };

  // Se busca el link a «Crear cuenta», no un título: los textos de venta cambian seguido y no son una falla.
  await check('landing', page('/', 'href="/registro'));
  await check('login', page('/login', 'Hola de nuevo'));
  await check('registro', page('/registro', 'gratis</h1>'));
  // Los legales se separaron en /terminos y /privacidad (la ley de datos personales está en privacidad).
  await check('legales', page('/legal', '/privacidad'));
  await check('privacidad', page('/privacidad', 'Ley N° 25.326'));
  await check('admin sin sesión redirige', page('/admin', null, 307));
  await check('entrada del panel admin', page('/admin/login', 'Panel de administración'));
  await check('panel sin sesión redirige', page('/app', null, 307));
  await check('calendario inválido da 404', page('/cal/tokenInventadoQueNoExiste123456789.ics', null, 404));
  await check('base de datos', async () => {
    const { error } = await admin.from('bakeries').select('id', { head: true, count: 'exact' });
    return error ? error.message : true;
  });
  await check('cron corriendo', async () => {
    const { data } = await admin.from('system_heartbeat').select('at').eq('key', 'cron').maybeSingle();
    if (!data) return 'sin registro del cron';
    const min = (Date.now() - new Date(data.at).getTime()) / 60000;
    return min < 30 ? true : `último tick hace ${Math.round(min)} min`;
  });
  await check('mails listos para salir', async () => {
    if (!mailEnabled()) return 'falta RESEND_API_KEY';
    return [sendActivationNudge, sendTrialNotice, sendCustomerOrderEmail].every((f) => typeof f === 'function') ? true : 'falta una función de envío';
  });
  // La cuenta de Mercado Pago que cobra los planes responde y el aviso de pagos está publicado.
  await check('cobro de planes (Mercado Pago)', async () => {
    if (!process.env.MP_PLATFORM_ACCESS_TOKEN) return 'falta MP_PLATFORM_ACCESS_TOKEN';
    const me = await testToken(process.env.MP_PLATFORM_ACCESS_TOKEN);
    return me?.id ? true : 'Mercado Pago no reconoce la cuenta';
  });
  await check('aviso de pagos de planes', page('/api/billing/webhook', '"ok":true'));
  // La IA contesta (la que usan el asistente y Marketing). Si falla, los clientes ven «Ahora no puedo responderte bien».
  await check('IA responde', async () => {
    if (!hasAI()) return 'falta GEMINI_API_KEY o ANTHROPIC_API_KEY';
    const out = await askAI({}, 'Devolvé ok=true.', { type: 'object', properties: { ok: { type: 'boolean' } }, required: ['ok'] }, 'autoprueba', { maxTokens: 200, timeoutMs: 8000, totalMs: 20000, quiet: true });
    return out ? true : 'la IA no respondió (revisá la cuota y la facturación de Gemini)';
  });
  // Pedido de punta a punta en una cuenta de prueba: fechas disponibles → crear pedido → borrarlo.
  await check('pedido de punta a punta (cuenta de prueba)', async () => {
    const { data: tb } = await admin.from('bakeries').select('*').eq('is_test', true).order('created_at').limit(5);
    for (const bakery of tb || []) {
      const { data: product } = await admin.from('products').select('*').eq('bakery_id', bakery.id).eq('visible', true).not('sheet_row', 'is', null).limit(1).maybeSingle();
      if (!product) continue;
      const dates = await availableDates(admin, bakery, product, 1);
      if (!dates.length) return `sin fechas disponibles en ${bakery.slug}`;
      const d = dates[0];
      const order = await createOrder(admin, { ...bakery, mp_access_token_enc: null }, product, {
        quantity: 1, date: d.date, slot: d.slots?.find((x) => x.left > 0)?.slot || bakery.slots?.[0] || null,
        customer_name: 'Autoprueba', customer_phone: '', channel: 'manual', notes: 'autoprueba',
      });
      await admin.from('orders').delete().eq('id', order.id);
      return true;
    }
    // Sin una cuenta de prueba con productos este control no prueba nada: se avisa para crear una (Admin → Pruebas).
    return 'no hay cuenta de prueba con productos (crear una en Admin → Pruebas)';
  });
  // Un pedido con dos productos y la lectura de un chat, en una cuenta de prueba que venda por cantidad.
  const { data: tests } = await admin.from('bakeries').select('*').eq('is_test', true).order('created_at').limit(5);
  let two = null;
  for (const bakery of tests || []) {
    const { data: ps } = await admin.from('products').select('*').eq('bakery_id', bakery.id).eq('visible', true).not('sheet_row', 'is', null).order('sheet_row');
    const free = (ps || []).filter((p) => !(p.options || []).some((g) => g.required) && Number(p.price) > 0);
    if (rubroOf(bakery).link.qty !== false && free.length > 1) { two = { bakery: { ...bakery, mp_access_token_enc: null }, items: free.slice(0, 2) }; break; }
  }
  if (two) {
    const { bakery, items } = two;
    await check('pedido con dos productos (cuenta de prueba)', async () => {
      const lines = items.map((product) => ({ product, quantity: 1, selectedOptions: {} }));
      const d = (await cartDates(admin, bakery, lines))[0];
      if (!d) return `sin fechas para dos productos en ${bakery.slug}`;
      const order = await createCartOrder(admin, bakery, lines, {
        date: d.date, slot: d.slots?.find((x) => x.left > 0)?.slot || bakery.slots?.[0] || null,
        customer_name: 'Autoprueba', customer_phone: '', channel: 'manual', notes: 'autoprueba',
      });
      const { data: rows } = await admin.from('orders').select('id,total').eq('group_id', order.group_id);
      await admin.from('orders').delete().eq('bakery_id', bakery.id).in('id', order._lines.map((r) => r.id));
      const want = items.reduce((n, p) => n + Number(p.price), 0);
      const got = (rows || []).reduce((n, r) => n + Number(r.total), 0);
      return rows?.length === 2 && got === want ? true : `quedaron ${rows?.length} renglones por ${got} (esperado ${want})`;
    });
    if (hasAI()) {
      await check('lectura de un chat (cuenta de prueba)', async () => {
        const day = addDays(todayAR(), 5);
        const r = await readChat(admin, bakery, { text: `Cliente: Hola! Soy Caro Prueba. Quiero 2 ${items[0].name} y 1 ${items[1].name} para el ${day.slice(8)}/${day.slice(5, 7)}, lo paso a buscar\nNegocio: Dale, te anoto\nCliente: Mejor que sean 3 ${items[0].name}, gracias!` });
        const q = (p) => r.lines.filter((l) => l.p === p.id).reduce((n, l) => n + l.q, 0);
        const seen = `${q(items[0])}/${q(items[1])} ${r.fields.date} ${r.fields.customer_name}`;
        return q(items[0]) === 3 && q(items[1]) === 1 && r.fields.date === day && /caro/i.test(r.fields.customer_name) ? true : `leyó: ${seen}`;
      });
    }
  }

  const { data: bakeries } = await admin.from('bakeries').select('slug').order('created_at', { ascending: false }).limit(30);
  for (const b of bakeries || []) await check(`catálogo /c/${b.slug}`, page(`/c/${b.slug}`, '</html>'));

  const failed = checks.filter((c) => !c.ok);
  if (failed.length) await reportError('selftest', `Autoprueba: ${failed.length} de ${checks.length} fallaron — ${failed.map((f) => `${f.name}: ${f.detail}`).join(' · ')}`);
  await heartbeat('selftest', { total: checks.length, failed: failed.length, failedNames: failed.map((f) => f.name).slice(0, 10) });
  return NextResponse.json({ ok: failed.length === 0, total: checks.length, failed });
}

export const GET = run;
export const POST = run;
