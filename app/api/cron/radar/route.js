import { NextResponse } from 'next/server';
import { createAdmin } from '@/lib/supabase';
import { safeEqual } from '@/lib/crypto';
import { reportError, heartbeat } from '@/lib/alerts';
import { notify } from '@/lib/notifications';
import { runRadar } from '@/lib/radar';

export const maxDuration = 120;
export const dynamic = 'force-dynamic';

// Radar de oportunidades: se llama cada hora (pg_cron «radar-semanal», minuto 17).
// En cada pasada arma el informe semanal de hasta 2 negocios a los que les toca (la búsqueda web con IA tarda 20 a 60 s).
async function run(request) {
  const secret = process.env.CRON_SECRET;
  const auth = request.headers.get('authorization') || '';
  if (!secret || !safeEqual(auth, `Bearer ${secret}`)) return NextResponse.json({ error: 'unauthorized' }, { status: 401 });
  const admin = createAdmin();
  let reports = 0;
  let failed = false;
  try {
    reports = await runRadar(admin, { limit: 2, notify, deadline: Date.now() + 55000 });
  } catch (e) {
    failed = true;
    await reportError('cron:radar', e);
  }
  await heartbeat('cron-radar', { reports, failed });
  return NextResponse.json({ ok: !failed, reports });
}

export const GET = run;
export const POST = run;
