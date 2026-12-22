import { NextResponse } from 'next/server';
import { createAdmin } from '@/lib/supabase';
import { expireDueOrders } from '@/lib/lifecycle';
import { syncBakery } from '@/lib/sheets';
import { safeEqual } from '@/lib/crypto';
import { generateRecurringOrders, refreshPendingSubscriptions } from '@/lib/recurring';
import { reportError, heartbeat } from '@/lib/alerts';
import { syncSubscriptions } from '@/lib/billing';
import { sendMorningDigests, sendTrialNotices, sendActivationNudges } from '@/lib/digest';
import { publishDue, refreshSocialTokens } from '@/lib/social-publish';
import { runMarketingBrain } from '@/lib/marketing-brain';
import { notify } from '@/lib/notifications';
import { sendDayBeforeReminders, nudgeAbandonedDrafts, cleanupWaSeen } from '@/lib/assistant-followup';
import { runAssistantCoach } from '@/lib/assistant-coach';

export const maxDuration = 120;
export const dynamic = 'force-dynamic';

// Se llama cada 10 minutos (pg_cron en Supabase o Vercel Cron):
// 1) vence señas no pagadas y libera cupos  2) sincroniza planillas de Drive que cambiaron
async function run(request) {
  const secret = process.env.CRON_SECRET;
  const auth = request.headers.get('authorization') || '';
  if (!secret || !safeEqual(auth, `Bearer ${secret}`)) return NextResponse.json({ error: 'unauthorized' }, { status: 401 });

  const admin = createAdmin();
  const failures = [];
  let expired = 0;
  try {
    expired = await expireDueOrders(admin);
  } catch (e) {
    failures.push('señas');
    await reportError('cron:vencer-senas', e);
  }
  let recurring = 0;
  try {
    await refreshPendingSubscriptions(admin);
    recurring = await generateRecurringOrders(admin);
  } catch (e) {
    failures.push('recurrentes');
    await reportError('cron:recurrentes', e);
  }

  let digests = 0;
  try {
    digests = await sendMorningDigests(admin);
  } catch (e) {
    failures.push('resumen');
    await reportError('cron:resumen', e);
  }

  try {
    await sendTrialNotices(admin);
  } catch (e) {
    failures.push('fin-prueba');
    await reportError('cron:fin-prueba', e);
  }

  // Suscripciones de HakkiraApp: se consultan en Mercado Pago por si no llegó su aviso.
  try {
    await syncSubscriptions(admin);
  } catch (e) {
    failures.push('suscripciones');
    await reportError('billing:consulta', e);
  }

  // Mails de arranque: «cargá tus productos» y «compartí tu link» a quien quedó trabado en el alta.
  try {
    await sendActivationNudges(admin);
  } catch (e) {
    failures.push('arranque');
    await reportError('cron:arranque', e);
  }

  // Marketing IA: publicar en Instagram lo aprobado cuya hora llegó y renovar permisos por vencer.
  let social = { published: 0, failed: 0 };
  try {
    social = await publishDue(admin);
    await refreshSocialTokens(admin);
  } catch (e) {
    failures.push('redes');
    await reportError('cron:redes', e);
  }

  // Marketing IA aprende: recalcula la memoria de algunos negocios por pasada (cada uno una vez por día).
  let brains = 0;
  try {
    brains = await runMarketingBrain(admin, { limit: 6, notify, deadline: Date.now() + 20000 });
  } catch (e) {
    failures.push('marketing-memoria');
    await reportError('cron:marketing-memoria', e);
  }

  // Bot: recordatorio del día antes, pedidos armados sin confirmar y entrenamiento diario del asistente.
  let bot = { reminders: 0, nudges: 0, coached: 0 };
  try {
    const r = await sendDayBeforeReminders(admin, { deadline: Date.now() + 12000 });
    bot.reminders = r.sent;
    bot.nudges = await nudgeAbandonedDrafts(admin);
    await cleanupWaSeen(admin);
  } catch (e) {
    failures.push('bot-seguimiento');
    await reportError('cron:bot-seguimiento', e);
  }
  try {
    bot.coached = await runAssistantCoach(admin, { limit: 3, notify, deadline: Date.now() + 15000 });
  } catch (e) {
    failures.push('asistente-entrenador');
    await reportError('cron:asistente-entrenador', e);
  }

  const staleBefore = new Date(Date.now() - 9 * 60000).toISOString();
  const { data: bakeries } = await admin
    .from('bakeries')
    .select('*')
    .not('google_refresh_token_enc', 'is', null)
    .not('sheet_productos_id', 'is', null)
    .or(`last_sync_at.is.null,last_sync_at.lt.${staleBefore}`)
    .order('last_sync_at', { ascending: true, nullsFirst: true })
    .limit(15);
  const results = [];
  for (const b of bakeries || []) {
    try {
      const r = await syncBakery(admin, b);
      results.push({ id: b.id, changed: !!r.changed, error: r.error || null });
    } catch (e) {
      // r.error son problemas de la planilla del cliente (se le muestran a él); esto es una falla nuestra
      failures.push('drive');
      results.push({ id: b.id, changed: false, error: String(e.message || e) });
      await reportError('cron:sync-drive', e, { bakeryId: b.id });
    }
  }
  await heartbeat('cron', { expired, recurring, digests, social, bot, synced: results.length, failures });
  return NextResponse.json({ ok: failures.length === 0, expired, recurring, digests, social, brains, bot, synced: results.length, failures, results });
}

export const GET = run;
export const POST = run;
