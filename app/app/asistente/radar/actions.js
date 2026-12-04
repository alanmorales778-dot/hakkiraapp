'use server';

import { redirect } from 'next/navigation';
import { revalidatePath } from 'next/cache';
import { requireBakery } from '@/lib/session';
import { createAdmin } from '@/lib/supabase';
import { hasAI } from '@/lib/ai';
import { RADAR_LIMITS, SECTIONS, runRadarFor, askRadar, manualRunsThisWeek, chatUsage } from '@/lib/radar';

const HOME = '/app/asistente/radar';

function back({ error, ok, hash } = {}) {
  const p = new URLSearchParams();
  if (error) p.set('error', String(error).slice(0, 300));
  if (ok) p.set('ok', String(ok).slice(0, 300));
  const qs = p.toString();
  redirect(`${HOME}${qs ? `?${qs}` : ''}${hash ? `#${hash}` : ''}`);
}

const str = (fd, k, n = 400) => String(fd.get(k) ?? '').trim().slice(0, n);
const isUuid = (v) => /^[0-9a-f-]{36}$/i.test(String(v || ''));

async function guard() {
  const ctx = await requireBakery();
  if (!ctx.access.radar) back({ error: 'Activá el Radar de oportunidades en tu plan para usarlo.' });
  if (!hasAI()) back({ error: 'La IA todavía no está configurada en el servidor.' });
  return ctx;
}

function settingsFrom(fd) {
  return {
    focus: str(fd, 'focus') || null,
    zone: str(fd, 'zone', 120) || null,
    suppliers: str(fd, 'suppliers', 300) || null,
    avoid: str(fd, 'avoid', 300) || null,
  };
}

// Prender el radar: guarda lo que le contó el dueño y arma el primer informe en el momento.
export async function enableRadar(fd) {
  const { supabase, bakery } = await guard();
  const now = new Date().toISOString();
  const { error } = await supabase.from('radar_settings').upsert({ bakery_id: bakery.id, enabled: true, ...settingsFrom(fd), updated_at: now }, { onConflict: 'bakery_id' });
  if (error) back({ error: error.message });
  const { count } = await supabase.from('radar_reports').select('id', { count: 'exact', head: true }).eq('bakery_id', bakery.id).eq('status', 'ok');
  let msg = 'Radar prendido. Te avisamos cada semana con lo nuevo.';
  if (!count) {
    const out = await runRadarFor(createAdmin(), bakery, { trigger: 'semanal' }).catch(() => ({ ok: false, error: 'La investigación no salió bien esta vez.' }));
    if (!out.ok) back({ error: `${out.error} Quedó prendido: lo intenta de nuevo solo mañana, o tocá «Buscar ahora».` });
    msg = 'Listo: este es tu primer informe. Te avisamos cada semana con lo nuevo.';
  }
  revalidatePath(HOME);
  back({ ok: msg });
}

export async function saveRadarSettings(fd) {
  const { supabase, bakery } = await guard();
  const { error } = await supabase.from('radar_settings').upsert({ bakery_id: bakery.id, ...settingsFrom(fd), updated_at: new Date().toISOString() }, { onConflict: 'bakery_id' });
  if (error) back({ error: error.message, hash: 'ajustes' });
  revalidatePath(HOME);
  back({ ok: 'Guardado. Lo tiene en cuenta desde la próxima búsqueda.', hash: 'ajustes' });
}

export async function toggleRadar(fd) {
  const { supabase, bakery } = await guard();
  const enabled = fd.get('enabled') === '1';
  await supabase.from('radar_settings').upsert({ bakery_id: bakery.id, enabled, updated_at: new Date().toISOString() }, { onConflict: 'bakery_id' });
  revalidatePath(HOME);
  back({ ok: enabled ? 'Radar prendido.' : 'Radar pausado: no busca más hasta que lo prendas.' });
}

export async function runRadarNow() {
  const { supabase, bakery } = await guard();
  const used = await manualRunsThisWeek(supabase, bakery.id);
  if (used >= RADAR_LIMITS.manualPerWeek) back({ error: `Ya buscaste ${RADAR_LIMITS.manualPerWeek} veces esta semana. El informe semanal llega solo; mientras tanto podés preguntarle en la charla.` });
  const out = await runRadarFor(createAdmin(), bakery, { trigger: 'manual' }).catch(() => ({ ok: false, error: 'La investigación no salió bien esta vez. Probá de nuevo en un rato.' }));
  if (!out.ok) back({ error: out.error });
  revalidatePath(HOME);
  back({ ok: 'Informe nuevo listo.' });
}

// Guardar, marcar como hecho o descartar una recomendación (el radar aprende de esto).
export async function radarFeedback(fd) {
  const { supabase, bakery } = await guard();
  const reportId = str(fd, 'report_id', 40);
  const action = str(fd, 'action', 20);
  const section = str(fd, 'section', 20);
  if (!isUuid(reportId) || !['guardar', 'descartar', 'hecho', 'deshacer'].includes(action) || !SECTIONS[section]) back({ error: 'No se pudo guardar.' });
  const itemId = str(fd, 'item_id', 40);
  if (action === 'deshacer') {
    await supabase.from('radar_feedback').delete().eq('report_id', reportId).eq('item_id', itemId);
  } else {
    const { error } = await supabase.from('radar_feedback').upsert({ bakery_id: bakery.id, report_id: reportId, item_id: itemId, section, title: str(fd, 'title', 120) || 'Recomendación', action }, { onConflict: 'report_id,item_id' });
    if (error) back({ error: error.message });
  }
  revalidatePath(HOME);
  back({ hash: `i-${itemId}` });
}

export async function askRadarAction(fd) {
  const { supabase, bakery } = await guard();
  const q = str(fd, 'q', 600);
  if (q.length < 3) back({ hash: 'charla' });
  const use = await chatUsage(supabase, bakery.id);
  if (use.day >= RADAR_LIMITS.chatPerDay) back({ error: `Llegaste a las ${RADAR_LIMITS.chatPerDay} preguntas de hoy. Mañana seguimos.`, hash: 'charla' });
  if (use.month >= RADAR_LIMITS.chatPerMonth) back({ error: `Llegaste a las ${RADAR_LIMITS.chatPerMonth} preguntas del mes.`, hash: 'charla' });
  await supabase.from('radar_messages').insert({ bakery_id: bakery.id, role: 'dueno', text: q });
  const out = await askRadar(createAdmin(), bakery, q).catch(() => null);
  if (!out) back({ error: 'No pude investigar eso ahora. Probá de nuevo en un rato.', hash: 'charla' });
  await supabase.from('radar_messages').insert({ bakery_id: bakery.id, role: 'radar', text: out.text, sources: out.sources });
  revalidatePath(HOME);
  back({ hash: 'charla' });
}

export async function clearRadarChat() {
  const { supabase, bakery } = await guard();
  await supabase.from('radar_messages').delete().eq('bakery_id', bakery.id);
  revalidatePath(HOME);
  back({ ok: 'Charla borrada.', hash: 'charla' });
}
