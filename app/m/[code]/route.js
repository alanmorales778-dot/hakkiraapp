import { NextResponse } from 'next/server';
import { createAdmin } from '@/lib/supabase';
import { appUrl } from '@/lib/env';
import { ATTR_COOKIE, ATTR_DAYS } from '@/lib/marketing-growth';

export const dynamic = 'force-dynamic';

// Las vistas previas de WhatsApp, Instagram y Facebook también abren el link: esas no cuentan como clic.
const BOT = /bot|crawler|spider|preview|facebookexternalhit|whatsapp|telegram|slack|discord|skype|curl|wget/i;

// Link corto de una publicación: cuenta el clic, recuerda de qué publicación vino el cliente
// (cookie de 30 días) y lo lleva al catálogo, directo al producto si la publicación es de uno.
export async function GET(request, { params }) {
  const { code } = await params;
  const home = NextResponse.redirect(new URL('/', appUrl()));
  if (!/^[a-z0-9]{6,12}$/.test(code || '')) return home;
  const admin = createAdmin();
  const bot = BOT.test(request.headers.get('user-agent') || '');
  let item = null;
  if (bot) {
    const { data } = await admin.from('marketing_items').select('id,bakery_id,product_id').eq('short_code', code).maybeSingle();
    item = data;
  } else {
    const { data } = await admin.rpc('marketing_click', { code });
    const row = Array.isArray(data) ? data[0] : data;
    if (row?.item_id) {
      const { data: full } = await admin.from('marketing_items').select('id,bakery_id,product_id').eq('id', row.item_id).maybeSingle();
      item = full;
    }
  }
  if (!item) return home;
  const { data: bakery } = await admin.from('bakeries').select('slug').eq('id', item.bakery_id).maybeSingle();
  if (!bakery?.slug) return home;
  const url = new URL(`/c/${bakery.slug}`, appUrl());
  if (item.product_id) {
    const { data: p } = await admin.from('products').select('id').eq('id', item.product_id).eq('visible', true).maybeSingle();
    if (p) url.searchParams.set('p', p.id);
  }
  const res = NextResponse.redirect(url);
  if (!bot) res.cookies.set(ATTR_COOKIE, `${item.id}.${item.bakery_id}`, { maxAge: ATTR_DAYS * 86400, path: '/', sameSite: 'lax', httpOnly: true, secure: true });
  return res;
}
