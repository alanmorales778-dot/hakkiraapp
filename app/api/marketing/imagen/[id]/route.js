// Imagen de una publicación de Marketing IA, armada con el motor de diseño (lib/marketing-design.js):
// identidad visual del negocio, plantilla elegida por la IA (o la que eligió el dueño), foto real del producto.
// Parámetros: ?plantilla= (vista previa de otra plantilla), ?placa=N (carrusel/historia), ?formato=post|story, ?descargar=1
import { createElement } from 'react';
import { ImageResponse } from 'next/og';
import { createClient } from '@/lib/supabase';
import { designData, renderDesign, loadFonts, designText, FORMATS, TEMPLATES } from '@/lib/marketing-design';

export const runtime = 'nodejs';

// Trae una imagen y la pasa como data URL; solo JPG o PNG de hasta 4 MB (otros formatos se omiten).
async function toDataUrl(url) {
  if (!url || !/^https:\/\//.test(url)) return null;
  try {
    const res = await fetch(url, { signal: AbortSignal.timeout(8000) });
    if (!res.ok) return null;
    const type = (res.headers.get('content-type') || '').split(';')[0];
    if (!['image/jpeg', 'image/png'].includes(type)) return null;
    const buf = Buffer.from(await res.arrayBuffer());
    if (buf.length > 4 * 1024 * 1024) return null;
    return `data:${type};base64,${buf.toString('base64')}`;
  } catch {
    return null;
  }
}

export async function GET(req, { params }) {
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) return new Response('No encontrado', { status: 404 });
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return new Response('Sin sesión', { status: 401 });
  // RLS: solo devuelve la pieza si es de un negocio del usuario.
  const { data: it } = await supabase.from('marketing_items').select('id,bakery_id,kind,title,content,product_id').eq('id', id).maybeSingle();
  if (!it) return new Response('No encontrado', { status: 404 });
  const [{ data: bakery }, { data: product }, { data: brand }] = await Promise.all([
    supabase.from('bakeries').select('name,logo_url,business_type').eq('id', it.bakery_id).maybeSingle(),
    it.product_id ? supabase.from('products').select('name,price,photo_url').eq('id', it.product_id).maybeSingle() : Promise.resolve({ data: null }),
    supabase.from('marketing_brand').select('style,palette,color_primary,handle').eq('bakery_id', it.bakery_id).maybeSingle(),
  ]);
  const [photo, logo] = await Promise.all([toDataUrl(product?.photo_url), toDataUrl(bakery?.logo_url)]);

  const url = new URL(req.url);
  const override = url.searchParams.get('plantilla');
  const slides = Array.isArray(it.content?.placas) ? it.content.placas.slice(0, 9) : [];
  const slide = Math.max(0, Math.min(slides.length, Number(url.searchParams.get('placa')) || 0));
  const format = url.searchParams.get('formato') === 'story' || (!url.searchParams.get('formato') && it.kind === 'historia') ? 'story' : 'post';
  const data = designData({
    content: it.content,
    product,
    brand: brand || {},
    bakeryName: bakery?.name || '',
    rubro: bakery?.business_type || 'otro',
    logo,
    photo,
    template: TEMPLATES[override] ? override : null,
  });
  const F = FORMATS[format];
  const fonts = await loadFonts(data.s, designText(data, slides));
  const download = url.searchParams.get('descargar') === '1';
  const name = `${String(it.title || 'publicacion').toLowerCase().normalize('NFD').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 40) || 'publicacion'}${slide ? `-${slide + 1}` : ''}.png`;

  return new ImageResponse(renderDesign(createElement, data, { format, slide: slide || null, slides: slide ? slides : null }), {
    width: F.W,
    height: F.H,
    fonts: fonts.length ? fonts : undefined,
    headers: {
      'Cache-Control': 'private, max-age=300',
      ...(download ? { 'Content-Disposition': `attachment; filename="${name}"` } : {}),
    },
  });
}
