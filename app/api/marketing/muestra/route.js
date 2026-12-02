// Muestra de la identidad visual (Perfil de marca): un diseño de ejemplo con un producto real del negocio,
// para ver estilo, paleta y color antes de guardar. Solo para el dueño logueado.
import { createElement } from 'react';
import { ImageResponse } from 'next/og';
import { getContext } from '@/lib/session';
import { designData, renderDesign, loadFonts, designText, FORMATS, TEMPLATES, STYLES, PALETTES } from '@/lib/marketing-design';

export const runtime = 'nodejs';

const SAMPLE = {
  cocina: { titular: 'Hecho esta mañana para tu mesa', destacado: 'esta mañana', bajada: 'Pedilo con anticipación y lo tenés listo el día que quieras.', etiqueta: 'A pedido', llamado: 'Pedilo hoy', lista: ['Ingredientes frescos', 'Hecho a mano', 'Listo para servir'] },
  belleza: { titular: 'Tu turno, sin apuro y prolijo', destacado: 'sin apuro', bajada: 'Turnos de la semana disponibles.', etiqueta: 'Turnos', llamado: 'Reservá tu turno', lista: ['Productos de calidad', 'Técnica prolija', 'Duración garantizada'] },
  oficios: { titular: 'Lo arreglamos bien la primera vez', destacado: 'primera vez', bajada: 'Presupuesto claro antes de empezar.', etiqueta: 'Visitas', llamado: 'Pedí tu visita', lista: ['Presupuesto previo', 'Trabajo prolijo', 'Garantía de trabajo'] },
};

async function toDataUrl(url) {
  if (!url || !/^https:\/\//.test(url)) return null;
  try {
    const res = await fetch(url, { signal: AbortSignal.timeout(8000) });
    const type = (res.headers.get('content-type') || '').split(';')[0];
    if (!res.ok || !['image/jpeg', 'image/png'].includes(type)) return null;
    const buf = Buffer.from(await res.arrayBuffer());
    return buf.length > 4 * 1024 * 1024 ? null : `data:${type};base64,${buf.toString('base64')}`;
  } catch {
    return null;
  }
}

export async function GET(req) {
  const { supabase, bakery } = await getContext();
  if (!bakery) return new Response('Sin sesión', { status: 401 });
  const q = new URL(req.url).searchParams;
  const { data: products } = await supabase.from('products').select('name,price,photo_url').eq('bakery_id', bakery.id).not('sheet_row', 'is', null).order('photo_url', { ascending: true, nullsFirst: false }).limit(1);
  const product = products?.[0] || null;
  const tpl = TEMPLATES[q.get('plantilla')] ? q.get('plantilla') : 'afiche';
  const [photo, logo] = await Promise.all([TEMPLATES[tpl].photo ? toDataUrl(product?.photo_url) : null, toDataUrl(bakery.logo_url)]);
  const brand = {
    style: STYLES[q.get('estilo')] ? q.get('estilo') : null,
    palette: PALETTES[q.get('paleta')] ? q.get('paleta') : null,
    color_primary: /^#[0-9a-f]{6}$/i.test(q.get('color') || '') ? q.get('color') : null,
    handle: String(q.get('usuario') || '').replace(/[^a-zA-Z0-9._]/g, '').slice(0, 40),
  };
  const rubro = bakery.business_type || 'otro';
  const data = designData({ content: { diseno: { ...(SAMPLE[rubro] || SAMPLE.cocina), plantilla: tpl } }, product, brand, bakeryName: bakery.name, rubro, logo, photo });
  const fonts = await loadFonts(data.s, designText(data));
  const F = FORMATS.post;
  return new ImageResponse(renderDesign(createElement, data, { format: 'post' }), { width: F.W, height: F.H, fonts: fonts.length ? fonts : undefined, headers: { 'Cache-Control': 'private, max-age=60' } });
}
