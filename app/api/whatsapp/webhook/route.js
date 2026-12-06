import { NextResponse, after } from 'next/server';
import { createAdmin } from '@/lib/supabase';
import { verifyMetaSignature, verifySharedSignature, sharedLine, waSendLine, waText } from '@/lib/whatsapp';
import { handleIncoming } from '@/lib/bot';
import { WHO_ARE_YOU } from '@/lib/wa-assistant';
import { moduleAccess } from '@/lib/modules';
import { getCatalog } from '@/lib/plan-catalog';
import { safeEqual } from '@/lib/crypto';
import { reportError } from '@/lib/alerts';

export const maxDuration = 60;

// Verificación del webhook por parte de Meta (sirve para los números propios y para el compartido).
export async function GET(request) {
  const url = new URL(request.url);
  const mode = url.searchParams.get('hub.mode');
  const token = url.searchParams.get('hub.verify_token');
  const challenge = url.searchParams.get('hub.challenge');
  if (mode === 'subscribe' && process.env.WHATSAPP_VERIFY_TOKEN && safeEqual(token, process.env.WHATSAPP_VERIFY_TOKEN)) {
    return new Response(challenge, { status: 200 });
  }
  return new Response('Forbidden', { status: 403 });
}

// Meta reintenta si no respondemos rápido: cada mensaje se procesa una sola vez.
async function firstTime(admin, id) {
  if (!id) return true;
  const { error } = await admin.from('wa_seen').insert({ id: String(id).slice(0, 200) });
  return !error;
}

// Número compartido: a qué negocio le escribe este cliente (por el código #slug del link o por su última charla).
async function routeShared(admin, msg) {
  const phone = String(msg.from);
  const body = msg.type === 'text' ? String(msg.text?.body || '') : '';
  const code = body.match(/#([a-z0-9][a-z0-9-]{1,79})/i)?.[1]?.toLowerCase();
  if (code) {
    const { data: b } = await admin.from('bakeries').select('*').eq('slug', code).eq('wa_shared', true).maybeSingle();
    if (b) {
      await admin.from('wa_routes').upsert({ phone, bakery_id: b.id, updated_at: new Date().toISOString() });
      return b;
    }
  }
  const { data: r } = await admin.from('wa_routes').select('bakery_id,updated_at').eq('phone', phone).maybeSingle();
  if (!r || Date.now() - new Date(r.updated_at).getTime() > 60 * 86400e3) return null;
  const { data: b } = await admin.from('bakeries').select('*').eq('id', r.bakery_id).eq('wa_shared', true).maybeSingle();
  if (b) await admin.from('wa_routes').update({ updated_at: new Date().toISOString() }).eq('phone', phone);
  return b || null;
}

async function handleWebhook(admin, raw, signature, body) {
  const shared = sharedLine();
  for (const entry of body.entry || []) {
    for (const change of entry.changes || []) {
      const value = change.value || {};
      const phoneId = value.metadata?.phone_number_id;
      if (!phoneId || !value.messages?.length) continue;
      const contactName = value.contacts?.[0]?.profile?.name || '';
      const isShared = !!shared && String(phoneId) === shared.phoneId;
      let ownBakery = null;
      if (isShared) {
        if (!verifySharedSignature(raw, signature)) continue;
      } else {
        const { data } = await admin.from('bakeries').select('*').eq('wa_phone_number_id', phoneId).maybeSingle();
        if (!data || !verifyMetaSignature(raw, signature, data.wa_app_secret_enc)) continue;
        ownBakery = data;
      }
      for (const msg of value.messages) {
        if (!(await firstTime(admin, msg.id))) continue;
        let bakery = ownBakery;
        try {
          if (isShared) {
            bakery = await routeShared(admin, msg);
            if (!bakery) {
              await waSendLine(shared, waText(msg.from, WHO_ARE_YOU));
              continue;
            }
          }
          const { data: sub } = await admin.from('subscriptions').select('*').eq('bakery_id', bakery.id).maybeSingle();
          const access = moduleAccess(sub, bakery, await getCatalog());
          if (!access.whatsapp) {
            if (isShared) await waSendLine(shared, waText(msg.from, `Por ahora ${bakery.name} no atiende por este WhatsApp. Escribile por su número de siempre 🙌`));
            continue;
          }
          await handleIncoming(admin, bakery, access, msg, contactName);
        } catch (e) {
          await reportError('bot-whatsapp', e, { bakeryId: bakery?.id });
        }
      }
    }
  }
}

export async function POST(request) {
  const raw = await request.text();
  let body;
  try { body = JSON.parse(raw); } catch { return NextResponse.json({ ok: true }); }
  const admin = createAdmin();
  const signature = request.headers.get('x-hub-signature-256');
  // Se responde enseguida a Meta y la IA contesta después (si tarda, Meta no reintenta).
  after(() => handleWebhook(admin, raw, signature, body).catch((e) => reportError('bot-whatsapp', e)));
  return NextResponse.json({ ok: true });
}
