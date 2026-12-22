import { NextResponse } from 'next/server';
import { reportError } from '@/lib/alerts';
import { createAdmin } from '@/lib/supabase';
import { getPreapproval, getAuthorizedPayment } from '@/lib/mp';
import { applyPreapproval, applyAuthorizedPayment } from '@/lib/billing';

// Notificaciones de suscripciones de HakkiraApp (cuenta de Mercado Pago de la plataforma)
export async function POST(request) {
  const token = process.env.MP_PLATFORM_ACCESS_TOKEN;
  if (!token) return NextResponse.json({ ok: true });
  const url = new URL(request.url);
  let body = {};
  try { body = await request.json(); } catch {}
  const type = body.type || body.topic || url.searchParams.get('type') || url.searchParams.get('topic');
  const id = body?.data?.id || url.searchParams.get('data.id') || url.searchParams.get('id');
  const topic = String(type || '');
  const isCharge = topic.includes('authorized_payment');
  if (!id || topic.includes('preapproval_plan') || !(isCharge || topic.includes('preapproval'))) return NextResponse.json({ ok: true });
  try {
    if (isCharge) await applyAuthorizedPayment(createAdmin(), await getAuthorizedPayment(token, id));
    else await applyPreapproval(createAdmin(), await getPreapproval(token, id));
  } catch (e) {
    // El simulador de Mercado Pago manda números inventados: no existe, no hay nada que reintentar.
    if (e?.status === 404) return NextResponse.json({ ok: true, found: false });
    await reportError('webhook:mp-suscripciones', e, { preapprovalId: String(id) });
    return NextResponse.json({ ok: false, error: String(e.message || e) }, { status: 500 });
  }
  return NextResponse.json({ ok: true });
}

export async function GET() {
  return NextResponse.json({ ok: true });
}
