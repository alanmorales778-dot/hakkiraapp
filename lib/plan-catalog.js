// Precios y módulos a la venta que se editan en Admin → Módulos y precios (tabla platform_modules).
import { unstable_cache } from 'next/cache';
import { createAdmin } from './supabase';
import { DEFAULT_CATALOG } from './modules';

export const CATALOG_TAG = 'plan-catalog';

// Directo de la base. Para cobrar se usa siempre esta: si falla, tira error en vez de cobrar un precio viejo.
export async function readCatalog() {
  const { data, error } = await createAdmin().from('platform_modules').select('key,price,visible');
  if (error) throw new Error(error.message);
  const rows = new Map((data || []).map((r) => [r.key, r]));
  const missing = Object.keys(DEFAULT_CATALOG).filter((k) => !rows.has(k));
  if (missing.length) throw new Error(`Faltan módulos en platform_modules: ${missing.join(', ')}`);
  return Object.fromEntries(Object.keys(DEFAULT_CATALOG).map((k) => [k, { price: Number(rows.get(k).price), visible: rows.get(k).visible !== false }]));
}

const cached = unstable_cache(readCatalog, ['plan-catalog-v1'], { tags: [CATALOG_TAG], revalidate: 300 });

// Para mostrar y para saber qué ve cada negocio. Se actualiza al guardar en el panel.
export async function getCatalog() {
  try {
    return await cached();
  } catch (e) {
    console.error('[plan-catalog]', e.message);
    return DEFAULT_CATALOG;
  }
}

// Días de prueba gratis para cuentas nuevas. El que vale es el de la base (lo aplica bakery_init_subscription);
// esto es para los textos y el panel.
export async function readTrialDays() {
  const { data, error } = await createAdmin().from('platform_settings').select('trial_days').eq('id', true).single();
  if (error) throw new Error(error.message);
  return Number(data.trial_days);
}

const cachedDays = unstable_cache(readTrialDays, ['trial-days-v1'], { tags: [CATALOG_TAG], revalidate: 300 });

export async function getTrialDays() {
  try {
    return await cachedDays();
  } catch (e) {
    console.error('[plan-catalog] días de prueba:', e.message);
    return 14;
  }
}
