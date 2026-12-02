'use server';

import { redirect } from 'next/navigation';
import { revalidatePath } from 'next/cache';
import { requireBakery } from '@/lib/session';
import { createAdmin } from '@/lib/supabase';
import { hasAI, askAI } from '@/lib/ai';
import { appUrl } from '@/lib/env';
import { notify } from '@/lib/notifications';
import { reportError } from '@/lib/alerts';
import { addDays, todayAR } from '@/lib/format';
import { buildContext, generatePiece, planWeek, generateKit, usage, reviewPiece, KINDS, GOALS, CREATIVE } from '@/lib/marketing';
import { rubroDates, pilotSuggestion, campaignSchedule } from '@/lib/marketing-growth';
import { computeBrain, distillRules } from '@/lib/marketing-brain';
import { getIgAccount, isPublicJpeg, hasInstagram } from '@/lib/instagram';
import { STYLES, PALETTES, TEMPLATES } from '@/lib/marketing-design';

const HOME = '/app/marketing';
const internal = (path) => (typeof path === 'string' && path.startsWith('/') && !path.startsWith('//') && !path.startsWith('/\\') ? path : HOME);

function back(path, { error, ok } = {}) {
  path = internal(path);
  const p = new URLSearchParams();
  if (error) p.set('error', String(error).slice(0, 300));
  if (ok) p.set('ok', String(ok).slice(0, 300));
  const qs = p.toString();
  const [base, hash] = String(path).split('#');
  redirect(qs ? `${base}${base.includes('?') ? '&' : '?'}${qs}${hash ? `#${hash}` : ''}` : path);
}

const str = (fd, k, n = 600) => String(fd.get(k) ?? '').trim().slice(0, n);
const isUuid = (v) => /^[0-9a-f-]{36}$/i.test(String(v || ''));
const isDate = (v) => /^\d{4}-\d{2}-\d{2}$/.test(String(v || ''));

async function guard(from = HOME) {
  const ctx = await requireBakery();
  if (!ctx.access.marketing) back('/app/plan', { error: 'Activá el módulo Marketing IA para usar el agente.' });
  return ctx;
}

async function guardAI(ctx, from, pieces = 1) {
  if (!hasAI()) back(from, { error: 'La IA todavía no está configurada. Avisanos y la activamos.' });
  const u = await usage(ctx.supabase, ctx.bakery.id);
  if (u.piecesLeft < pieces) back(from, { error: 'Llegaste al límite de publicaciones de este mes. El mes que viene se renueva.' });
  if (u.todayLeft < pieces) back(from, { error: 'Llegaste al límite de publicaciones de hoy. Probá de nuevo mañana.' });
  return u;
}

async function ownProduct(supabase, bakeryId, id) {
  if (!isUuid(id)) return null;
  const { data } = await supabase.from('products').select('id,name,price,description,category,cost,min_price,photo_url,visible').eq('bakery_id', bakeryId).eq('id', id).maybeSingle();
  return data || null;
}

async function ownItem(supabase, bakeryId, id) {
  if (!isUuid(id)) return null;
  const { data } = await supabase.from('marketing_items').select('*').eq('bakery_id', bakeryId).eq('id', id).maybeSingle();
  return data || null;
}

function networksOf(fd) {
  const n = ['instagram', 'facebook', 'tiktok'].filter((k) => fd.get(`net_${k}`) === 'on');
  return n.length ? n : ['instagram', 'facebook'];
}

// ---------- Perfil de marca ----------

export async function saveBrand(fd) {
  const { supabase, bakery } = await guard();
  const row = {
    bakery_id: bakery.id,
    tone: str(fd, 'tone', 300) || null,
    audience: str(fd, 'audience', 300) || null,
    differential: str(fd, 'differential', 300) || null,
    pillars: str(fd, 'pillars', 300) || null,
    location: str(fd, 'location', 120) || null,
    hashtags: str(fd, 'hashtags', 300) || null,
    banned_words: str(fd, 'banned_words', 300) || null,
    examples: str(fd, 'examples', 1500) || null,
    emojis: fd.get('emojis') === 'on',
    style: STYLES[str(fd, 'style')] ? str(fd, 'style') : null,
    palette: PALETTES[str(fd, 'palette')] ? str(fd, 'palette') : null,
    color_primary: fd.get('use_color') === 'on' && /^#[0-9a-f]{6}$/i.test(str(fd, 'color_primary')) ? str(fd, 'color_primary') : null,
    handle: str(fd, 'handle', 40).replace(/^@+/, '').replace(/[^a-zA-Z0-9._]/g, '') || null,
    updated_at: new Date().toISOString(),
  };
  const { error } = await supabase.from('marketing_brand').upsert(row, { onConflict: 'bakery_id' });
  if (error) back('/app/marketing/marca', { error: 'No se pudo guardar. Probá de nuevo.' });
  revalidatePath(HOME);
  back(HOME, { ok: 'Perfil de marca guardado. El agente ya escribe con tu estilo.' });
}

// ---------- Publicaciones ----------

export async function createPiece(fd) {
  const ctx = await guard();
  const from = '/app/marketing/crear';
  await guardAI(ctx, from);
  const kind = KINDS[str(fd, 'kind')] ? str(fd, 'kind') : 'post';
  const product = await ownProduct(ctx.supabase, ctx.bakery.id, str(fd, 'product_id'));
  const request = str(fd, 'request', 600);
  const date = isDate(str(fd, 'date')) ? str(fd, 'date') : null;
  const mctx = await buildContext(ctx.supabase, ctx.bakery, { catalogOpen: ctx.access.base });
  const piece = await generatePiece(mctx, { kind, product, request, date });
  if (!piece) back(from, { error: 'La IA no pudo armar la publicación. Probá de nuevo en un momento.' });
  const { data, error } = await ctx.supabase.from('marketing_items').insert({
    bakery_id: ctx.bakery.id,
    kind,
    title: piece.titulo.slice(0, 160),
    product_id: product?.id || null,
    source: 'manual',
    networks: networksOf(fd),
    content: piece,
    request: request || null,
    scheduled_for: date,
  }).select('id').single();
  if (error) back(from, { error: 'No se pudo guardar la publicación.' });
  revalidatePath(HOME);
  back(`/app/marketing/pieza/${data.id}`, { ok: 'Listo: revisala y aprobala si te gusta.' });
}

export async function createWeekPlan() {
  const ctx = await guard();
  await guardAI(ctx, HOME, 5);
  const t0 = Date.now();
  const mctx = await buildContext(ctx.supabase, ctx.bakery, { catalogOpen: ctx.access.base });
  if (!mctx.products.length) back(HOME, { error: 'Cargá al menos un producto con precio para que el agente sepa qué promocionar.' });
  const ideas = await planWeek(mctx, 5);
  // Las 5 piezas se escriben en paralelo con el tiempo que queda (la función corta a los 60 s).
  const left = Math.max(15000, 54000 - (Date.now() - t0));
  if (!ideas.length) back(HOME, { error: 'La IA no pudo armar el plan. Probá de nuevo en un momento.' });
  const byId = Object.fromEntries(mctx.products.map((p) => [p.id, p]));
  const results = await Promise.all(ideas.map(async (idea, i) => {
    const date = idea.date || addDays(mctx.today, i + 1);
    try {
      const piece = await generatePiece(mctx, { kind: idea.kind, product: byId[idea.productId] || null, request: idea.idea, date, occasion: idea.occasion, timeoutMs: left });
      return piece ? { idea, date, piece } : null;
    } catch (e) {
      await reportError('marketing-plan', e, { bakeryId: ctx.bakery.id });
      return null;
    }
  }));
  const rows = results.filter(Boolean).map(({ idea, date, piece }) => ({
    bakery_id: ctx.bakery.id,
    kind: idea.kind,
    title: piece.titulo.slice(0, 160),
    product_id: idea.productId,
    source: 'plan',
    content: piece,
    request: idea.idea,
    scheduled_for: date,
  }));
  if (!rows.length) back(HOME, { error: 'La IA no pudo armar las publicaciones. Probá de nuevo en un momento.' });
  const { error } = await ctx.supabase.from('marketing_items').insert(rows);
  if (error) back(HOME, { error: 'No se pudo guardar el plan.' });
  await notify(createAdmin(), ctx.bakery, { kind: 'marketing', title: `Tenés ${rows.length} publicaciones para aprobar`, body: 'El plan de la semana está listo. Revisalas y aprobá las que te gusten.', url: HOME });
  revalidatePath(HOME);
  back(HOME, { ok: `Plan listo: ${rows.length} publicaciones para aprobar.` });
}

export async function approvePiece(fd) {
  const { supabase, bakery } = await guard();
  const item = await ownItem(supabase, bakery.id, str(fd, 'id'));
  if (!item) back(HOME, { error: 'No encontramos esa publicación.' });
  const to = `/app/marketing/pieza/${item.id}`;
  const date = isDate(str(fd, 'date')) ? str(fd, 'date') : item.scheduled_for;
  const patch = { status: 'aprobada', approved_at: new Date().toISOString(), scheduled_for: date, auto_publish: false, publish_at: null, publish_error: null, publish_attempts: 0, updated_at: new Date().toISOString() };
  // Publicación automática en Instagram: solo posteos con foto JPEG del producto y la cuenta conectada.
  if (fd.get('auto') === 'on') {
    const time = /^\d{2}:\d{2}$/.test(str(fd, 'time')) ? str(fd, 'time') : '19:00';
    const at = new Date(`${date || todayAR()}T${time}:00-03:00`);
    if (Number.isNaN(at.getTime()) || at.getTime() < Date.now() + 5 * 60000) back(to, { error: 'Elegí un día y hora a partir de dentro de 5 minutos.' });
    if (!hasInstagram() || item.kind !== 'post' || !item.product_id) back(to, { error: 'La publicación automática es solo para posteos con un producto.' });
    const account = await getIgAccount(createAdmin(), bakery.id);
    if (!account || account.status !== 'ok') back(to, { error: 'Primero conectá Instagram en Marketing IA → Redes.' });
    const { data: product } = await supabase.from('products').select('photo_url').eq('id', item.product_id).maybeSingle();
    if (!(await isPublicJpeg(product?.photo_url))) back(to, { error: 'Para publicar solo, el producto necesita una foto JPG. Subila de nuevo desde la ficha del producto.' });
    patch.auto_publish = true;
    patch.publish_at = at.toISOString();
  }
  await supabase.from('marketing_items').update(patch).eq('id', item.id);
  revalidatePath(HOME);
  back(to, { ok: patch.auto_publish ? 'Aprobada. Se publica sola en Instagram el día y hora que elegiste.' : 'Aprobada. Copiá el texto y descargá la imagen para publicarla.' });
}

// El dueño elige otra plantilla para la imagen (sin volver a llamar a la IA).
export async function setDesign(fd) {
  const { supabase, bakery } = await guard();
  const item = await ownItem(supabase, bakery.id, str(fd, 'id'));
  if (!item) back(HOME, { error: 'No encontramos esa publicación.' });
  const t = str(fd, 'plantilla');
  if (!TEMPLATES[t]) back(`/app/marketing/pieza/${item.id}`, { error: 'Elegí un diseño de la lista.' });
  const content = { ...item.content, diseno: { ...(item.content?.diseno || {}), plantilla: t } };
  await supabase.from('marketing_items').update({ content, updated_at: new Date().toISOString() }).eq('id', item.id);
  revalidatePath(HOME);
  back(`/app/marketing/pieza/${item.id}#imagen`, { ok: `Diseño cambiado a «${TEMPLATES[t].label}».` });
}

export async function cancelAutoPublish(fd) {
  const { supabase, bakery } = await guard();
  const item = await ownItem(supabase, bakery.id, str(fd, 'id'));
  if (!item) back(HOME, { error: 'No encontramos esa publicación.' });
  await supabase.from('marketing_items').update({ auto_publish: false, publish_at: null, updated_at: new Date().toISOString() }).eq('id', item.id).eq('status', 'aprobada');
  revalidatePath(HOME);
  back(`/app/marketing/pieza/${item.id}`, { ok: 'Publicación automática cancelada. Podés publicarla a mano.' });
}

export async function disconnectInstagram() {
  const { bakery } = await guard();
  const admin = createAdmin();
  await admin.from('social_accounts').delete().eq('bakery_id', bakery.id).eq('network', 'instagram');
  await admin.from('marketing_items').update({ auto_publish: false, publish_at: null }).eq('bakery_id', bakery.id).eq('status', 'aprobada').eq('auto_publish', true);
  revalidatePath(HOME);
  back('/app/marketing/redes', { ok: 'Instagram desconectado. Borramos el permiso para publicar.' });
}

export async function rejectPiece(fd) {
  const { supabase, bakery } = await guard();
  const item = await ownItem(supabase, bakery.id, str(fd, 'id'));
  if (!item) back(HOME, { error: 'No encontramos esa publicación.' });
  await supabase.from('marketing_items').update({ status: 'rechazada', reject_reason: str(fd, 'reason', 300) || null, updated_at: new Date().toISOString() }).eq('id', item.id);
  revalidatePath(HOME);
  back(HOME, { ok: 'Rechazada. El agente lo tiene en cuenta para las próximas.' });
}

export async function requestChanges(fd) {
  const ctx = await guard();
  const item = await ownItem(ctx.supabase, ctx.bakery.id, str(fd, 'id'));
  if (!item) back(HOME, { error: 'No encontramos esa publicación.' });
  const to = `/app/marketing/pieza/${item.id}`;
  const feedback = str(fd, 'feedback', 600);
  if (!feedback) back(to, { error: 'Escribí qué querés cambiar.' });
  if (item.revisions >= 5) back(to, { error: 'Ya pediste 5 cambios en esta publicación. Editala a mano o creá una nueva.' });
  if (!hasAI()) back(to, { error: 'La IA todavía no está configurada.' });
  const mctx = await buildContext(ctx.supabase, ctx.bakery, { catalogOpen: ctx.access.base });
  const product = item.product_id ? mctx.products.find((p) => p.id === item.product_id) || null : null;
  const piece = await generatePiece(mctx, { kind: item.kind, product, request: item.request || '', feedback, previous: item.content, date: item.scheduled_for });
  if (!piece) back(to, { error: 'La IA no pudo rehacerla. Probá de nuevo en un momento.' });
  await ctx.supabase.from('marketing_items').update({
    content: piece, title: piece.titulo.slice(0, 160), feedback, status: 'para_aprobar', revisions: item.revisions + 1, updated_at: new Date().toISOString(),
  }).eq('id', item.id);
  revalidatePath(HOME);
  back(to, { ok: 'Rehecha con tus cambios.' });
}

export async function editPiece(fd) {
  const ctx = await guard();
  const item = await ownItem(ctx.supabase, ctx.bakery.id, str(fd, 'id'));
  if (!item) back(HOME, { error: 'No encontramos esa publicación.' });
  const tags = str(fd, 'hashtags', 500).split(/[\s,]+/).map((h) => h.replace(/^#+/, '')).filter(Boolean).slice(0, 12).map((h) => `#${h}`);
  const content = {
    ...item.content,
    texto: str(fd, 'texto', 2200),
    texto_facebook: str(fd, 'texto_facebook', 2200),
    speech: str(fd, 'speech', 1500) || item.content?.speech || '',
    hashtags: tags.slice(0, 5),
    diseno: { ...(item.content?.diseno || {}), ...(str(fd, 'titular', 80) ? { titular: str(fd, 'titular', 80), destacado: str(fd, 'destacado', 40) } : {}) },
  };
  const mctx = await buildContext(ctx.supabase, ctx.bakery, { catalogOpen: ctx.access.base });
  content.alertas = reviewPiece(content, mctx);
  const date = isDate(str(fd, 'date')) ? str(fd, 'date') : item.scheduled_for;
  await ctx.supabase.from('marketing_items').update({ content, scheduled_for: date, updated_at: new Date().toISOString() }).eq('id', item.id);
  revalidatePath(HOME);
  back(`/app/marketing/pieza/${item.id}`, { ok: 'Cambios guardados.' });
}

export async function markPublished(fd) {
  const { supabase, bakery } = await guard();
  const item = await ownItem(supabase, bakery.id, str(fd, 'id'));
  if (!item || item.status !== 'aprobada') back(HOME, { error: 'Solo se pueden marcar como publicadas las aprobadas.' });
  await supabase.from('marketing_items').update({ status: 'publicada', published_at: new Date().toISOString(), updated_at: new Date().toISOString() }).eq('id', item.id);
  revalidatePath(HOME);
  back(`${HOME}?ver=publicada`, { ok: 'Marcada como publicada.' });
}

export async function deletePiece(fd) {
  const { supabase, bakery } = await guard();
  const item = await ownItem(supabase, bakery.id, str(fd, 'id'));
  if (!item) back(HOME, { error: 'No encontramos esa publicación.' });
  await supabase.from('marketing_items').delete().eq('id', item.id);
  revalidatePath(HOME);
  back(HOME, { ok: 'Publicación borrada.' });
}

// ---------- Vendé este producto ----------

export async function createKit(fd) {
  const ctx = await guard();
  const from = '/app/marketing/vender';
  if (!hasAI()) back(from, { error: 'La IA todavía no está configurada. Avisanos y la activamos.' });
  const u = await usage(ctx.supabase, ctx.bakery.id);
  if (u.kitsLeft < 1) back(from, { error: 'Llegaste al límite de kits de venta de este mes.' });
  const product = await ownProduct(ctx.supabase, ctx.bakery.id, str(fd, 'product_id'));
  if (!product) back(from, { error: 'Elegí un producto de tu catálogo.' });
  const goal = GOALS[str(fd, 'goal')] ? str(fd, 'goal') : 'empujar';
  const answers = { publico: str(fd, 'publico', 300), distinto: str(fd, 'distinto', 300), promo: str(fd, 'promo', 300), donde: str(fd, 'donde', 200) };
  const mctx = await buildContext(ctx.supabase, ctx.bakery, { catalogOpen: ctx.access.base });
  const kit = await generateKit(mctx, product, goal, answers);
  if (!kit) back(from, { error: 'La IA no pudo armar el kit. Probá de nuevo en un momento.' });
  kit.alertas = reviewPiece(kit, mctx);
  const { data, error } = await ctx.supabase.from('marketing_kits').insert({
    bakery_id: ctx.bakery.id, product_id: product.id, product_name: product.name.slice(0, 200), goal, answers, content: kit,
  }).select('id').single();
  if (error) back(from, { error: 'No se pudo guardar el kit.' });
  back(`/app/marketing/kit/${data.id}`, { ok: 'Kit de venta listo.' });
}

// Convierte el kit en 5 publicaciones para aprobar, repartidas en 9 días (sin volver a llamar a la IA).
export async function kitToCampaign(fd) {
  const ctx = await guard();
  const id = str(fd, 'id');
  if (!isUuid(id)) back('/app/marketing/vender', { error: 'No encontramos ese kit.' });
  const to = `/app/marketing/kit/${id}`;
  const { data: kit } = await ctx.supabase.from('marketing_kits').select('*').eq('bakery_id', ctx.bakery.id).eq('id', id).maybeSingle();
  if (!kit) back('/app/marketing/vender', { error: 'No encontramos ese kit.' });
  const { count } = await ctx.supabase.from('marketing_items').select('id', { count: 'exact', head: true }).eq('kit_id', kit.id);
  if (count) back(to, { error: 'Este kit ya se convirtió en campaña.' });
  const u = await usage(ctx.supabase, ctx.bakery.id);
  if (u.piecesLeft < 5) back(to, { error: 'No te quedan publicaciones suficientes este mes para la campaña.' });
  const k = kit.content || {};
  const text = k.posteo?.texto || '';
  const tags = Array.isArray(k.posteo?.hashtags) ? [...new Set(k.posteo.hashtags.map((h) => `#${String(h).replace(/^#+/, '')}`))].slice(0, 5) : [];
  const base = { texto_facebook: text, hashtags: tags, llamado: 'Pedilo desde el link de la bio.', horario: '', escenas: [], placas: [], speech: '', ganchos: [], idea_visual: '' };
  const day = (n) => addDays(todayAR(), n);
  const benefits = Array.isArray(k.ficha?.beneficios) ? k.ficha.beneficios : [];
  // Dirección de arte de cada pieza: la portada del kit en distintas plantillas (con foto si el producto la tiene).
  const { data: prod } = kit.product_id ? await ctx.supabase.from('products').select('photo_url').eq('id', kit.product_id).maybeSingle() : { data: null };
  const photo = !!prod?.photo_url;
  const pt = k.portada || {};
  const look = (plantilla, extra = {}) => ({ plantilla, titular: pt.titular || k.ficha?.promesa || kit.product_name, destacado: pt.destacado || '', bajada: pt.bajada || '', etiqueta: pt.etiqueta || '', llamado: pt.llamado || 'Pedilo por mensaje', lista: [], ...extra });
  const pieces = [
    ['reel', 'Reel de 30 s', 1, { ...base, ganchos: k.reel30?.ganchos || [], escenas: k.reel30?.escenas || [], speech: k.speech_camara || '', texto: text, idea_visual: 'Seguí las escenas del guion.', diseno: look(photo ? 'foto' : 'afiche', { titular: k.reel30?.ganchos?.[0] || pt.titular }) }],
    ['carrusel', 'Carrusel', 3, { ...base, placas: k.carrusel || [], texto: text, idea_visual: 'Portada con la mejor foto; el resto de las placas ya están diseñadas.', diseno: look(photo ? 'marco' : 'afiche') }],
    ['historia', 'Historia', 4, { ...base, placas: [...benefits.slice(0, 3).map((b, i) => ({ titulo: ['Por qué elegirlo', 'Lo que lo hace distinto', 'Para quién es'][i] || kit.product_name, texto: b })), { titulo: '¿Lo querés?', texto: 'Pedilo desde el link.' }], speech: k.speech_camara || '', texto: text, diseno: look(photo ? 'foto' : 'afiche') }],
    ['reel', 'Reel de prueba (10 s)', 6, { ...base, ganchos: k.reel10?.gancho ? [k.reel10.gancho] : [], escenas: k.reel10?.escenas || [], texto: text, idea_visual: 'Publicalo como Trial Reel para probarlo con gente que no te sigue.', diseno: look(photo ? 'dividido' : 'afiche', { titular: k.reel10?.gancho || pt.titular }) }],
    ['post', 'Posteo', 8, { ...base, texto: text, idea_visual: 'La mejor foto del producto, con luz natural.', diseno: benefits.length >= 2 ? look('lista', { lista: benefits.slice(0, 3).map((b) => String(b).split(/[,.:;]/)[0].slice(0, 34)) }) : look(photo ? 'marco' : 'afiche') }],
  ];
  const rows = pieces.map(([kind, label, n, content]) => ({
    bakery_id: ctx.bakery.id,
    kind,
    title: `${kit.product_name} · ${label}`.slice(0, 160),
    product_id: kit.product_id,
    kit_id: kit.id,
    source: 'kit',
    content: { ...content, titulo: `${kit.product_name} · ${label}`, alertas: [] },
    scheduled_for: day(n),
    request: `Campaña del kit de venta (${GOALS[kit.goal] || ''})`,
  }));
  const { error } = await ctx.supabase.from('marketing_items').insert(rows);
  if (error) back(to, { error: 'No se pudo crear la campaña.' });
  await notify(createAdmin(), ctx.bakery, { kind: 'marketing', title: `Campaña de ${kit.product_name}: 5 publicaciones para aprobar`, url: HOME });
  revalidatePath(HOME);
  back(HOME, { ok: 'Campaña creada: 5 publicaciones para aprobar.' });
}

// ---------- v3: fechas, piloto automático, reseñas y marca con IA ----------

// Campaña de una fecha comercial: 3 publicaciones (posteo, carrusel e historia) repartidas antes de la fecha.
export async function createDateCampaign(fd) {
  const ctx = await guard();
  const date = str(fd, 'date');
  const occasion = str(fd, 'name', 100);
  const valid = rubroDates(ctx.bakery.business_type || 'otro', todayAR(), 45).find(([d, n]) => d === date && n === occasion);
  if (!valid) back(HOME, { error: 'Esa fecha ya no está en el calendario. Actualizá la página.' });
  const { count: done } = await ctx.supabase.from('marketing_items').select('id', { count: 'exact', head: true })
    .eq('bakery_id', ctx.bakery.id).eq('source', 'fecha').eq('request', `Campaña: ${occasion} (${date})`);
  if (done) back(HOME, { error: `La campaña de ${occasion} ya está armada. Buscala en «Para aprobar».` });
  await guardAI(ctx, HOME, 3);
  const mctx = await buildContext(ctx.supabase, ctx.bakery, { catalogOpen: ctx.access.base });
  if (!mctx.products.length) back(HOME, { error: 'Cargá al menos un producto con precio para armar la campaña.' });
  const schedule = campaignSchedule(date);
  const when = (i) => schedule[i];
  const plan = [
    ['carrusel', 0, `Ideas y opciones para ${occasion}: ayudá a elegir con productos reales del catálogo y decí hasta cuándo se puede pedir.`],
    ['post', 1, `Presentá el producto estrella para ${occasion}, con la anticipación para pedir.`],
    ['historia', 2, `Últimos días para pedir para ${occasion}: urgencia real según la anticipación del negocio, sin inventar cupos ni descuentos.`],
  ];
  const t0 = Date.now();
  const left = Math.max(15000, 54000 - (Date.now() - t0));
  const results = await Promise.all(plan.map(async ([kind, n, request]) => {
    try {
      const piece = await generatePiece(mctx, { kind, request, date: when(n), occasion: `${occasion} (${date})`, timeoutMs: left });
      return piece ? { kind, n, piece } : null;
    } catch (e) {
      await reportError('marketing-fecha', e, { bakeryId: ctx.bakery.id });
      return null;
    }
  }));
  const rows = results.filter(Boolean).map(({ kind, n, piece }) => ({
    bakery_id: ctx.bakery.id, kind, title: piece.titulo.slice(0, 160), source: 'fecha', content: piece,
    request: `Campaña: ${occasion} (${date})`, scheduled_for: when(n),
  }));
  if (!rows.length) back(HOME, { error: 'La IA no pudo armar la campaña. Probá de nuevo en un momento.' });
  const { error } = await ctx.supabase.from('marketing_items').insert(rows);
  if (error) back(HOME, { error: 'No se pudo guardar la campaña.' });
  revalidatePath(HOME);
  back(HOME, { ok: `Campaña de ${occasion}: ${rows.length} publicaciones para aprobar.` });
}

// Piloto automático: arma la publicación que conviene hoy (lugares libres + producto que más deja).
export async function createPilotPiece() {
  const ctx = await guard();
  await guardAI(ctx, HOME);
  const s = await pilotSuggestion(createAdmin(), ctx.bakery);
  if (!s || s.full || !s.product) back(HOME, { error: s?.full ? 'Tu semana ya está llena: no hace falta empujar más.' : 'Hoy no hay nada nuevo para sugerir.' });
  const mctx = await buildContext(ctx.supabase, ctx.bakery, { catalogOpen: ctx.access.base });
  const product = mctx.products.find((p) => p.id === s.product.id) || s.product;
  // Historia: es el formato con sticker de enlace, así el link de la publicación se puede tocar.
  const kind = s.days.length ? 'historia' : 'post';
  const piece = await generatePiece(mctx, { kind, product, request: s.reason, occasion: s.occasion || null, date: todayAR() });
  if (!piece) back(HOME, { error: 'La IA no pudo armar la publicación. Probá de nuevo en un momento.' });
  const { data, error } = await ctx.supabase.from('marketing_items').insert({
    bakery_id: ctx.bakery.id, kind, title: piece.titulo.slice(0, 160), product_id: product.id, source: 'piloto',
    content: piece, request: s.reason.slice(0, 600), scheduled_for: todayAR(),
  }).select('id').single();
  if (error) back(HOME, { error: 'No se pudo guardar la publicación.' });
  revalidatePath(HOME);
  back(`/app/marketing/pieza/${data.id}`, { ok: 'Lista: revisala, aprobala y usá el link de la publicación en el sticker de la historia.' });
}

// Una reseña real de un cliente se convierte en publicación (plantilla «Frase»), sin llamar a la IA.
export async function reviewToPiece(fd) {
  const { supabase, bakery, access } = await guard();
  const id = Number(str(fd, 'review_id'));
  if (!Number.isInteger(id) || id <= 0) back('/app/clientes#resenas', { error: 'No encontramos esa reseña.' });
  const { data: r } = await supabase.from('reviews').select('id,rating,comment,name,order_id').eq('bakery_id', bakery.id).eq('id', id).maybeSingle();
  if (!r || !r.comment || r.rating < 4) back('/app/clientes#resenas', { error: 'Solo las reseñas de 4 o 5 estrellas con comentario se pueden publicar.' });
  const u = await usage(supabase, bakery.id);
  if (u.piecesLeft < 1) back('/app/clientes#resenas', { error: 'Llegaste al límite de publicaciones de este mes.' });
  const { data: order } = await supabase.from('orders').select('product_id,product_name').eq('id', r.order_id).maybeSingle();
  const who = r.name ? `${r.name}, cliente` : 'Un cliente';
  const quote = String(r.comment).trim().replace(/\s+/g, ' ');
  const short = quote.length > 140 ? `${quote.slice(0, 137).replace(/\s+\S*$/, '')}…` : quote;
  const link = access.base ? ctxLink(bakery) : null;
  const content = {
    titulo: `Reseña de ${r.name || 'un cliente'}`,
    ganchos: [`«${short.slice(0, 110)}»`],
    texto: [`«${short}»`, `— ${who}${order?.product_name ? `, sobre ${order.product_name}` : ''} ${'★'.repeat(r.rating)}`, 'Gracias por elegirnos y por tomarte el tiempo de contarlo.', link ? `Pedí el tuyo: ${link}` : 'Pedí el tuyo por mensaje privado.'].join('\n\n'),
    texto_facebook: '',
    hashtags: [],
    llamado: link ? 'Pedí desde el link' : 'Escribinos por privado',
    idea_visual: 'La imagen ya está armada con la reseña. Si tenés una foto del pedido de este cliente, sumala como segunda placa.',
    diseno: { plantilla: 'frase', titular: short.slice(0, 80), destacado: '', bajada: `— ${who}`, etiqueta: 'LO QUE DICEN', llamado: 'Pedí el tuyo', lista: [], fecha: '', oferta: '', vigencia: '' },
    escenas: [], placas: [], speech: '', horario: '', conceptos: [], elegido: 0, alertas: [],
  };
  const { data, error } = await supabase.from('marketing_items').insert({
    bakery_id: bakery.id, kind: 'post', title: content.titulo.slice(0, 160), product_id: order?.product_id || null,
    source: 'resena', content, request: `Reseña real #${r.id}`, scheduled_for: addDays(todayAR(), 1),
  }).select('id').single();
  if (error) back('/app/clientes#resenas', { error: 'No se pudo crear la publicación.' });
  revalidatePath(HOME);
  back(`/app/marketing/pieza/${data.id}`, { ok: 'Publicación armada con la reseña. Revisala y aprobala.' });
}

function ctxLink(bakery) {
  return bakery?.slug ? `${appUrl()}/c/${bakery.slug}` : null;
}

// Completa el perfil de marca con IA a partir del negocio, sus productos y su logo. Solo llena lo vacío.
const BRAND_SCHEMA = {
  type: 'object',
  properties: {
    tono: { type: 'string' }, publico: { type: 'string' }, diferencial: { type: 'string' }, temas: { type: 'string' },
    hashtags: { type: 'array', items: { type: 'string' } },
    estilo: { type: 'string', enum: Object.keys(STYLES) }, paleta: { type: 'string', enum: Object.keys(PALETTES) },
    color: { type: 'string', description: 'Color principal del logo en hexadecimal #RRGGBB, o vacío si no hay logo' },
  },
  required: ['tono', 'publico', 'diferencial', 'temas', 'estilo', 'paleta'],
};

async function logoMedia(url) {
  if (!url) return null;
  try {
    const res = await fetch(url, { signal: AbortSignal.timeout(8000) });
    const type = String(res.headers.get('content-type') || '').split(';')[0];
    if (!res.ok || !/^image\/(jpeg|png|webp)$/.test(type)) return null;
    const buf = Buffer.from(await res.arrayBuffer());
    return buf.length <= 1500000 ? { type, data: buf.toString('base64') } : null;
  } catch {
    return null;
  }
}

export async function suggestBrand() {
  const ctx = await guard();
  const to = '/app/marketing/marca';
  if (!hasAI()) back(to, { error: 'La IA todavía no está configurada.' });
  const mctx = await buildContext(ctx.supabase, ctx.bakery, { catalogOpen: ctx.access.base });
  if (!mctx.products.length) back(to, { error: 'Cargá algunos productos primero: la IA los usa para entender tu marca.' });
  const media = await logoMedia(ctx.bakery.logo_url);
  const list = mctx.products.slice(0, 30).map((p) => `- ${p.name}${p.description ? `: ${String(p.description).slice(0, 140)}` : ''}`).join('\n');
  const prompt = [
    'Sos estratega de marca de una agencia argentina. Con los datos de este negocio, proponé su perfil de marca para redes. Concreto, específico de este negocio, en español rioplatense. Nada genérico.',
    `Negocio: «${ctx.bakery.name}», rubro ${mctx.T.label}.${ctx.bakery.pickup_address ? ` Zona: ${ctx.bakery.pickup_address}.` : ''}`,
    ctx.bakery.policy_text ? `Condiciones: ${String(ctx.bakery.policy_text).slice(0, 400)}` : null,
    `Productos:\n${list}`,
    media ? 'La imagen adjunta es su logo: tomá de ahí el color principal, el estilo tipográfico y la paleta más cercana.' : 'No hay logo: elegí estilo y paleta según el rubro y los productos; color vacío.',
    `Estilos posibles: ${Object.entries(STYLES).map(([k, s]) => `${k} (${s.label})`).join(', ')}. Paletas: ${Object.entries(PALETTES).map(([k, p]) => `${k} (${p.label})`).join(', ')}.`,
    'tono: cómo habla la marca en una frase. publico: a quién le vende (edad, situación, zona). diferencial: lo que la hace distinta, solo con datos de los productos (no inventes premios ni certificaciones). temas: 3 temas fijos para la cuenta separados por coma. hashtags: 3 a 5 específicos del producto, rubro y zona.',
  ].filter(Boolean).join('\n\n');
  const raw = await askAI(media ? { media } : {}, prompt, BRAND_SCHEMA, 'marketing-marca', { maxTokens: 2048, timeoutMs: 40000, ...CREATIVE });
  if (!raw) back(to, { error: 'La IA no pudo armar la propuesta. Probá de nuevo en un momento.' });
  const cur = mctx.brand || {};
  const s = (v, n) => String(v ?? '').trim().slice(0, n) || null;
  const row = {
    bakery_id: ctx.bakery.id,
    tone: cur.tone || s(raw.tono, 300),
    audience: cur.audience || s(raw.publico, 300),
    differential: cur.differential || s(raw.diferencial, 300),
    pillars: cur.pillars || s(raw.temas, 300),
    hashtags: cur.hashtags || s((Array.isArray(raw.hashtags) ? raw.hashtags : []).slice(0, 5).map((h) => `#${String(h).replace(/^#+/, '').replace(/\s+/g, '')}`).join(' '), 300),
    location: cur.location || null,
    style: cur.style || (STYLES[raw.estilo] ? raw.estilo : null),
    palette: cur.palette || (PALETTES[raw.paleta] ? raw.paleta : null),
    color_primary: cur.color_primary || (/^#[0-9a-f]{6}$/i.test(String(raw.color || '')) ? raw.color : null),
    emojis: cur.emojis ?? true,
    updated_at: new Date().toISOString(),
  };
  const { error } = await ctx.supabase.from('marketing_brand').upsert(row, { onConflict: 'bakery_id' });
  if (error) back(to, { error: 'No se pudo guardar la propuesta.' });
  revalidatePath(HOME);
  back(to, { ok: 'Listo: completamos lo que faltaba con IA. Revisalo, cambiá lo que quieras y guardá.' });
}

// ---------- Memoria: calificar resultados, reglas del dueño y aprender ahora ----------

const BRAIN = '/app/marketing/aprendizaje';
const num = (fd, k) => { const v = String(fd.get(k) ?? '').replace(/\D/g, ''); return v ? Math.min(10000000, Number(v)) : null; };

// «¿Cómo le fue?»: calificación rápida y, si quiere, los números de Instagram/Facebook.
export async function ratePiece(fd) {
  const { supabase, bakery } = await guard();
  const item = await ownItem(supabase, bakery.id, str(fd, 'id'));
  if (!item) back(HOME, { error: 'No encontramos esa publicación.' });
  const to = `/app/marketing/pieza/${item.id}`;
  const rating = Number(str(fd, 'rating'));
  if (![1, 2, 3].includes(rating)) back(to, { error: 'Elegí cómo le fue.' });
  if (item.status !== 'publicada') back(to, { error: 'Primero marcala como publicada.' });
  const metrics = { ...(item.metrics || {}) };
  for (const k of ['me_gusta', 'comentarios', 'guardados', 'compartidos', 'alcance', 'mensajes']) {
    const v = num(fd, k);
    if (v !== null) metrics[k] = v;
  }
  const nota = str(fd, 'nota', 300);
  if (nota) metrics.nota = nota;
  await supabase.from('marketing_items').update({ rating, rated_at: new Date().toISOString(), metrics, updated_at: new Date().toISOString() }).eq('id', item.id);
  revalidatePath(HOME);
  back(to, { ok: 'Gracias. Tu marketing lo tiene en cuenta desde mañana.' });
}

async function brainRow(supabase, bakeryId) {
  const { data } = await supabase.from('marketing_brain').select('*').eq('bakery_id', bakeryId).maybeSingle();
  return data || { bakery_id: bakeryId, rules: [], insights: [], stats: {} };
}

export async function addRule(fd) {
  const { supabase, bakery } = await guard();
  const texto = str(fd, 'texto', 200);
  if (texto.length < 5) back(BRAIN, { error: 'Escribí la regla (por ejemplo: «Nunca hablés de descuentos»).' });
  const b = await brainRow(supabase, bakery.id);
  const rules = (b.rules || []).filter((r) => r.texto.toLowerCase() !== texto.toLowerCase());
  if (rules.filter((r) => r.origen === 'dueño').length >= 10) back(BRAIN, { error: 'Podés tener hasta 10 reglas propias. Borrá alguna primero.' });
  rules.unshift({ id: Math.random().toString(36).slice(2, 10), texto, tipo: 'estilo', origen: 'dueño', evidencia: 1, desde: todayAR() });
  const { error } = await supabase.from('marketing_brain').upsert({ bakery_id: bakery.id, rules, updated_at: new Date().toISOString() }, { onConflict: 'bakery_id' });
  if (error) back(BRAIN, { error: 'No se pudo guardar la regla.' });
  revalidatePath(BRAIN);
  back(BRAIN, { ok: 'Regla guardada. Se usa desde la próxima publicación.' });
}

export async function deleteRule(fd) {
  const { supabase, bakery } = await guard();
  const id = str(fd, 'rule');
  const b = await brainRow(supabase, bakery.id);
  const rules = (b.rules || []).filter((r) => r.id !== id);
  await supabase.from('marketing_brain').upsert({ bakery_id: bakery.id, rules, updated_at: new Date().toISOString() }, { onConflict: 'bakery_id' });
  revalidatePath(BRAIN);
  back(BRAIN, { ok: 'Regla borrada: el agente deja de usarla.' });
}

// Recalcula la memoria ya (como mucho una vez por hora; la tarea diaria lo hace sola).
export async function learnNow() {
  const { supabase, bakery } = await guard();
  const b = await brainRow(supabase, bakery.id);
  if (b.updated_at && Date.parse(b.updated_at) > Date.now() - 3600000 && b.computed_on === todayAR()) back(BRAIN, { error: 'Ya aprendió hace menos de una hora. Probá más tarde.' });
  const admin = createAdmin();
  const { data: rubroStats } = await admin.from('marketing_rubro_stats').select('*').limit(5000);
  const { insights, stats } = await computeBrain(admin, bakery, { rubroStats: rubroStats || [] });
  const next = await distillRules(admin, bakery, b).catch(() => null);
  await admin.from('marketing_brain').upsert({
    bakery_id: bakery.id, insights, stats, rules: next || b.rules || [], distilled_at: next ? new Date().toISOString() : b.distilled_at || null,
    computed_on: todayAR(), updated_at: new Date().toISOString(),
  }, { onConflict: 'bakery_id' });
  revalidatePath(BRAIN);
  back(BRAIN, { ok: next ? 'Listo: revisó tus resultados y tus correcciones nuevas.' : 'Listo: revisó tus resultados.' });
}
