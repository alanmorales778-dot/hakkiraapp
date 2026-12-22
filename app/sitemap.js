import { appUrl } from '@/lib/env';
import { createAdmin } from '@/lib/supabase';
import { moduleAccess } from '@/lib/modules';
import { getCatalog } from '@/lib/plan-catalog';

export const dynamic = 'force-dynamic';

// Páginas públicas + los links de los negocios que hoy toman pedidos (sin cuentas de prueba ni catálogos vacíos).
export default async function sitemap() {
  const base = appUrl();
  const out = ['', '/registro', '/terminos', '/privacidad'].map((p) => ({ url: `${base}${p || '/'}` }));
  try {
    const admin = createAdmin();
    const [{ data: bakeries }, { data: subs }, { data: products }, catalog] = await Promise.all([
      admin.from('bakeries').select('*').eq('is_test', false).is('suspended_at', null).limit(1000),
      admin.from('subscriptions').select('*').limit(1000),
      admin.from('products').select('bakery_id').eq('visible', true).not('photo_url', 'is', null).limit(5000),
      getCatalog(),
    ]);
    const subOf = new Map((subs || []).map((s) => [s.bakery_id, s]));
    const withPhotos = new Set((products || []).map((p) => p.bakery_id));
    for (const b of bakeries || []) {
      if (!withPhotos.has(b.id) || /^prueba(-|$|\d)/.test(b.slug) || !moduleAccess(subOf.get(b.id), b, catalog).base) continue;
      out.push({ url: `${base}/c/${b.slug}` });
    }
  } catch (e) {
    console.error('[sitemap]', e.message);
  }
  return out;
}
