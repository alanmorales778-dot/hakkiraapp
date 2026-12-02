'use server';

import { redirect } from 'next/navigation';
import { revalidatePath } from 'next/cache';
import { requireBakery } from '@/lib/session';
import { hasAI } from '@/lib/ai';
import { createAdmin } from '@/lib/supabase';
import { memoryKeys, extractProposals } from '@/lib/assistant';
import { sendOwnerMessage } from '@/lib/wa-assistant';
import { waMeLink } from '@/lib/customers';

// Charlas de WhatsApp: el mensaje del dueño también tiene que llegarle al cliente por WhatsApp.
async function deliverWa(bakery, conv, text) {
  if (conv?.channel !== 'whatsapp') return null;
  const r = await sendOwnerMessage(bakery, conv, text);
  if (r.ok) return null;
  if (r.reason === 'ventana') return 'Pasaron más de 24 h desde el último mensaje del cliente: WhatsApp no deja que el bot le escriba. Escribile desde tu WhatsApp.';
  return `No se pudo mandar por WhatsApp${r.message ? ` (${r.message})` : ''}. Escribile desde tu WhatsApp.`;
}

const HOME = '/app/asistente';
const internal = (path) => (typeof path === 'string' && path.startsWith('/app/asistente') && !path.startsWith('//') ? path : HOME);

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

async function guard() {
  const ctx = await requireBakery();
  if (!ctx.access.assistant && !ctx.access.whatsapp) back('/app/asistente', { error: 'Activá el módulo Asistente IA o el Bot de WhatsApp para usarlo.' });
  return ctx;
}

// ---------- Ajustes ----------
export async function saveSettings(fd) {
  const { supabase, bakery } = await guard();
  const from = str(fd, 'back') || `${HOME}/entrenar`;
  const row = {
    bakery_id: bakery.id,
    enabled: fd.get('enabled') === 'on',
    name: str(fd, 'name', 40) || 'Asistente',
    greeting: str(fd, 'greeting', 300) || null,
    tone: str(fd, 'tone', 300) || null,
    instructions: str(fd, 'instructions', 1500) || null,
    ask_contact: fd.get('ask_contact') === 'on',
    updated_at: new Date().toISOString(),
  };
  const { error } = await supabase.from('assistant_settings').upsert(row, { onConflict: 'bakery_id' });
  if (error) back(from, { error: 'No se pudo guardar. Probá de nuevo.' });
  revalidatePath(HOME, 'layout');
  back(from, { ok: row.enabled ? 'Listo: tu asistente ya usa estos ajustes.' : 'Asistente apagado: tu catálogo vuelve a mostrar solo el botón de WhatsApp.' });
}

export async function toggleEnabled(fd) {
  const { supabase, bakery } = await guard();
  const enabled = str(fd, 'enabled') === '1';
  const { data: cur } = await supabase.from('assistant_settings').select('bakery_id').eq('bakery_id', bakery.id).maybeSingle();
  const { error } = cur
    ? await supabase.from('assistant_settings').update({ enabled, updated_at: new Date().toISOString() }).eq('bakery_id', bakery.id)
    : await supabase.from('assistant_settings').insert({ bakery_id: bakery.id, enabled });
  if (error) back(HOME, { error: 'No se pudo cambiar. Probá de nuevo.' });
  revalidatePath(HOME, 'layout');
  back(str(fd, 'back') || HOME, { ok: enabled ? 'Asistente prendido: ya atiende en tu catálogo.' : 'Asistente apagado.' });
}

// ---------- Lo que sabe ----------
export async function addKnowledge(fd) {
  const { supabase, bakery } = await guard();
  const from = `${HOME}/entrenar#${str(fd, 'back') === 'tipicas' ? 'tipicas' : 'sabe'}`;
  const question = str(fd, 'question', 300) || null;
  const answer = str(fd, 'answer', 1000);
  if (!answer) back(from, { error: question ? 'Escribí la respuesta.' : 'Escribí qué querés que sepa.' });
  const { count } = await supabase.from('assistant_knowledge').select('id', { count: 'exact', head: true }).eq('bakery_id', bakery.id);
  if ((count || 0) >= 200) back(from, { error: 'Llegaste a 200 cosas guardadas. Borrá las que ya no sirvan.' });
  const { error } = await supabase.from('assistant_knowledge').insert({ bakery_id: bakery.id, question, answer, source: question ? 'manual' : 'nota' });
  if (error) back(from, { error: 'No se pudo guardar.' });
  back(from, { ok: 'Aprendido. Ya lo usa en las próximas respuestas.' });
}

export async function updateKnowledge(fd) {
  const { supabase, bakery } = await guard();
  const id = str(fd, 'id');
  const from = `${HOME}/entrenar#sabe`;
  if (!isUuid(id)) back(from);
  const answer = str(fd, 'answer', 1000);
  if (!answer) back(from, { error: 'La respuesta no puede quedar vacía.' });
  await supabase.from('assistant_knowledge').update({ question: str(fd, 'question', 300) || null, answer, updated_at: new Date().toISOString() }).eq('id', id).eq('bakery_id', bakery.id);
  back(from, { ok: 'Actualizado.' });
}

export async function deleteKnowledge(fd) {
  const { supabase, bakery } = await guard();
  const id = str(fd, 'id');
  if (isUuid(id)) await supabase.from('assistant_knowledge').delete().eq('id', id).eq('bakery_id', bakery.id);
  back(`${HOME}/entrenar#sabe`, { ok: 'Borrado: ya no lo usa.' });
}

// ---------- Aprender de lo que no supo ----------
// El dueño responde una pregunta que la IA no supo: queda guardada y, si quiere, se la manda al cliente.
export async function teachAnswer(fd) {
  const { supabase, bakery } = await guard();
  const id = str(fd, 'message_id');
  const from = str(fd, 'back') || HOME;
  if (!isUuid(id)) back(from);
  const { data: msg } = await supabase.from('assistant_messages').select('id,conversation_id,meta').eq('id', id).eq('bakery_id', bakery.id).maybeSingle();
  if (!msg) back(from, { error: 'No encontré esa pregunta.' });
  const question = str(fd, 'question', 300) || msg.meta?.question || null;
  const answer = str(fd, 'answer', 1000);
  if (!answer) back(from, { error: 'Escribí la respuesta.' });
  await supabase.from('assistant_knowledge').insert({ bakery_id: bakery.id, question, answer, source: 'aprendida' });
  await supabase.from('assistant_messages').update({ learned: true }).eq('id', msg.id);
  let waError = null;
  if (fd.get('send') === 'on') {
    await supabase.from('assistant_messages').insert({ conversation_id: msg.conversation_id, bakery_id: bakery.id, role: 'dueno', text: answer });
    await supabase.from('assistant_conversations').update({ last_message_at: new Date().toISOString(), unread_owner: false }).eq('id', msg.conversation_id);
    const { data: conv } = await supabase.from('assistant_conversations').select('*').eq('id', msg.conversation_id).maybeSingle();
    waError = await deliverWa(bakery, conv, answer);
  }
  if (waError) back(from, { error: `Aprendido, pero: ${waError}` });
  back(from, { ok: fd.get('send') === 'on' ? 'Aprendido y enviado al cliente.' : 'Aprendido. La próxima vez responde solo.' });
}

export async function dismissUnknown(fd) {
  const { supabase, bakery } = await guard();
  const id = str(fd, 'message_id');
  if (isUuid(id)) await supabase.from('assistant_messages').update({ learned: true }).eq('id', id).eq('bakery_id', bakery.id);
  back(str(fd, 'back') || HOME, { ok: 'Listo, no te la vuelvo a mostrar.' });
}

// ---------- Conversaciones ----------
// El dueño escribe en la charla: el cliente lo ve en el chat y la IA se calla 12 h en esa charla.
export async function ownerReply(fd) {
  const { supabase, bakery } = await guard();
  const id = str(fd, 'conversation_id');
  const from = `${HOME}/${id}`;
  if (!isUuid(id)) back(HOME);
  const text = str(fd, 'text', 1500);
  if (!text) back(from, { error: 'Escribí el mensaje.' });
  const { data: conv } = await supabase.from('assistant_conversations').select('*').eq('id', id).eq('bakery_id', bakery.id).maybeSingle();
  if (!conv) back(HOME, { error: 'No encontré esa conversación.' });
  await supabase.from('assistant_messages').insert({ conversation_id: id, bakery_id: bakery.id, role: 'dueno', text });
  await supabase.from('assistant_conversations').update({
    last_message_at: new Date().toISOString(),
    messages_count: conv.messages_count + 1,
    unread_owner: false,
    paused_until: new Date(Date.now() + 12 * 3600000).toISOString(),
  }).eq('id', id);
  if (fd.get('save') === 'on') {
    const question = str(fd, 'question', 300) || null;
    await supabase.from('assistant_knowledge').insert({ bakery_id: bakery.id, question, answer: text.slice(0, 1000), source: 'aprendida' });
  }
  const waError = await deliverWa(bakery, conv, text);
  if (waError) {
    const link = conv.customer_phone ? waMeLink(conv.customer_phone, text) : null;
    back(from, { error: `${waError}${link ? ` ${link}` : ''}` });
  }
  back(from, { ok: fd.get('save') === 'on' ? 'Enviado y guardado para la próxima.' : 'Enviado. La IA queda en pausa en esta charla por 12 horas.' });
}

export async function setConversation(fd) {
  const { supabase, bakery } = await guard();
  const id = str(fd, 'conversation_id');
  const what = str(fd, 'what');
  if (!isUuid(id)) back(HOME);
  const patch = what === 'resuelta' ? { status: 'resuelta', unread_owner: false }
    : what === 'ia' ? { status: 'ia', paused_until: null, unread_owner: false }
      : what === 'pausar' ? { paused_until: new Date(Date.now() + 12 * 3600000).toISOString() }
        : null;
  if (!patch) back(`${HOME}/${id}`);
  await supabase.from('assistant_conversations').update(patch).eq('id', id).eq('bakery_id', bakery.id);
  back(what === 'resuelta' ? HOME : `${HOME}/${id}`, { ok: what === 'resuelta' ? 'Marcada como resuelta.' : what === 'ia' ? 'La IA vuelve a atender esta charla.' : 'Tomaste la charla: la IA no contesta por 12 horas.' });
}

export async function deleteConversation(fd) {
  const { supabase, bakery } = await guard();
  const id = str(fd, 'conversation_id');
  if (isUuid(id)) await supabase.from('assistant_conversations').delete().eq('id', id).eq('bakery_id', bakery.id);
  back(HOME, { ok: 'Conversación borrada.' });
}

// ---------- Memoria por cliente ----------
// Borra lo que el asistente recuerda del cliente de esta charla (por navegador y por teléfono).
export async function forgetCustomer(fd) {
  const { supabase, bakery } = await guard();
  const id = str(fd, 'conversation_id');
  if (!isUuid(id)) back(HOME);
  const { data: conv } = await supabase.from('assistant_conversations').select('visitor_id,customer_phone,order_draft').eq('id', id).eq('bakery_id', bakery.id).maybeSingle();
  if (!conv) back(HOME);
  const keys = memoryKeys({ visitor: conv.visitor_id, phone: conv.customer_phone || conv.order_draft?.phone });
  if (keys.length) await supabase.from('assistant_memory').delete().eq('bakery_id', bakery.id).in('key', keys);
  back(`${HOME}/${id}`, { ok: 'Listo: el asistente ya no recuerda nada de este cliente.' });
}

// ---------- Aprender de chats viejos ----------
const LEARN = `${HOME}/aprender`;

async function saveProposals(supabase, bakery, items, source) {
  if (!items.length) return 0;
  const { error } = await supabase.from('assistant_proposals').insert(items.map((i) => ({ bakery_id: bakery.id, question: i.question, answer: i.answer, source })));
  if (error) throw new Error('No se pudieron guardar las propuestas.');
  return items.length;
}

async function existingQuestions(supabase, bakery) {
  const [{ data: k }, { data: p }] = await Promise.all([
    supabase.from('assistant_knowledge').select('question').eq('bakery_id', bakery.id).not('question', 'is', null).limit(150),
    supabase.from('assistant_proposals').select('question').eq('bakery_id', bakery.id).limit(150),
  ]);
  return [...(k || []), ...(p || [])].map((x) => x.question);
}

// Chats exportados de WhatsApp (.txt) o texto pegado.
export async function learnFromChats(fd) {
  const { supabase, bakery } = await guard();
  if (!hasAI()) back(LEARN, { error: 'La IA no está configurada en el servidor.' });
  let text = String(fd.get('text') ?? '').slice(0, 300000);
  const files = fd.getAll('files').filter((f) => f && typeof f.text === 'function' && f.size);
  if (files.length > 5) back(LEARN, { error: 'Subí hasta 5 chats por vez.' });
  if (files.reduce((n, f) => n + f.size, 0) > 3 * 1024 * 1024) back(LEARN, { error: 'Entre todos los chats pasan los 3 MB. Subí menos o exportalos «sin archivos».' });
  for (const f of files) {
    if (f.size > 1024 * 1024) back(LEARN, { error: `«${f.name}» pesa más de 1 MB. Exportalo «sin archivos» o subí uno más corto.` });
    if (!/\.txt$/i.test(f.name || '') && !String(f.type).startsWith('text/')) back(LEARN, { error: `«${f.name}» no es un .txt. En WhatsApp: chat → Más → Exportar chat → Sin archivos.` });
    text += `\n\n=== ${String(f.name).slice(0, 80)} ===\n${await f.text()}`;
  }
  if (text.trim().length < 80) back(LEARN, { error: 'Subí un chat exportado o pegá conversaciones (el texto es muy corto).' });
  let n = 0;
  try {
    const items = await extractProposals(createAdmin(), bakery, text, await existingQuestions(supabase, bakery), files.length ? 'whatsapp' : 'texto');
    n = await saveProposals(supabase, bakery, items, files.length ? 'whatsapp' : 'texto');
  } catch (e) {
    back(LEARN, { error: e.message === 'ai_failed' ? 'La IA no pudo leer el chat. Probá con uno más corto.' : e.message });
  }
  back(LEARN, n ? { ok: `Encontré ${n} preguntas para que revises.` } : { error: 'No encontré preguntas nuevas en ese chat.' });
}

// Charlas del asistente donde respondiste vos (últimos 60 días).
export async function learnFromConversations() {
  const { supabase, bakery } = await guard();
  if (!hasAI()) back(LEARN, { error: 'La IA no está configurada en el servidor.' });
  const since = new Date(Date.now() - 60 * 86400000).toISOString();
  const { data: owner } = await supabase.from('assistant_messages').select('conversation_id').eq('bakery_id', bakery.id).eq('role', 'dueno').gte('created_at', since).limit(200);
  const ids = [...new Set((owner || []).map((m) => m.conversation_id))].slice(0, 40);
  if (!ids.length) back(LEARN, { error: 'Todavía no respondiste en ninguna charla del asistente. Usá un chat de WhatsApp.' });
  const { data: msgs } = await supabase.from('assistant_messages').select('conversation_id,role,text,created_at').in('conversation_id', ids).order('created_at').limit(2000);
  const by = new Map();
  for (const m of msgs || []) {
    if (!by.has(m.conversation_id)) by.set(m.conversation_id, []);
    by.get(m.conversation_id).push(`${m.role === 'cliente' ? 'Cliente' : m.role === 'dueno' ? bakery.name : 'Asistente'}: ${m.text}`);
  }
  const text = [...by.values()].map((lines) => lines.join('\n')).join('\n\n---\n\n');
  let n = 0;
  try {
    const items = await extractProposals(createAdmin(), bakery, text, await existingQuestions(supabase, bakery), 'charlas');
    n = await saveProposals(supabase, bakery, items, 'charlas');
  } catch (e) {
    back(LEARN, { error: e.message === 'ai_failed' ? 'La IA no pudo leer las charlas. Probá de nuevo.' : e.message });
  }
  back(LEARN, n ? { ok: `Encontré ${n} preguntas para que revises.` } : { error: 'No encontré preguntas nuevas en tus charlas.' });
}

export async function approveProposal(fd) {
  const { supabase, bakery } = await guard();
  const id = str(fd, 'id');
  if (!isUuid(id)) back(LEARN);
  const question = str(fd, 'question', 300);
  const answer = str(fd, 'answer', 1000);
  if (!question || !answer) back(LEARN, { error: 'La pregunta y la respuesta no pueden quedar vacías.' });
  const { data: p } = await supabase.from('assistant_proposals').select('id').eq('id', id).eq('bakery_id', bakery.id).maybeSingle();
  if (!p) back(LEARN);
  await supabase.from('assistant_knowledge').insert({ bakery_id: bakery.id, question, answer, source: 'aprendida' });
  await supabase.from('assistant_proposals').delete().eq('id', id);
  back(LEARN, { ok: 'Aprendida.' });
}

export async function approveAllProposals() {
  const { supabase, bakery } = await guard();
  const { data: list } = await supabase.from('assistant_proposals').select('id,question,answer').eq('bakery_id', bakery.id).limit(100);
  if (!(list || []).length) back(LEARN);
  await supabase.from('assistant_knowledge').insert(list.map((p) => ({ bakery_id: bakery.id, question: p.question, answer: p.answer, source: 'aprendida' })));
  await supabase.from('assistant_proposals').delete().in('id', list.map((p) => p.id));
  back(LEARN, { ok: `Aprendidas ${list.length} preguntas.` });
}

export async function discardProposal(fd) {
  const { supabase, bakery } = await guard();
  const id = str(fd, 'id');
  if (isUuid(id)) await supabase.from('assistant_proposals').delete().eq('id', id).eq('bakery_id', bakery.id);
  back(LEARN, { ok: 'Descartada.' });
}

export async function discardAllProposals() {
  const { supabase, bakery } = await guard();
  await supabase.from('assistant_proposals').delete().eq('bakery_id', bakery.id);
  back(LEARN, { ok: 'Descartadas todas.' });
}

// ---------- Corregir una respuesta ----------
// El dueño dice cómo tendría que haber respondido: queda guardado para esa pregunta y el entrenador
// diario saca de ahí una forma de atender mejor.
export async function correctReply(fd) {
  const { supabase, bakery } = await guard();
  const id = str(fd, 'message_id');
  if (!isUuid(id)) back(HOME);
  const better = str(fd, 'better', 1000);
  const { data: msg } = await supabase.from('assistant_messages').select('id,conversation_id,text,created_at').eq('id', id).eq('bakery_id', bakery.id).eq('role', 'ia').maybeSingle();
  if (!msg) back(HOME, { error: 'No encontré esa respuesta.' });
  const from = `${HOME}/${msg.conversation_id}`;
  if (!better) back(from, { error: 'Escribí cómo tendría que haber respondido.' });
  const { data: prev } = await supabase.from('assistant_messages').select('text').eq('conversation_id', msg.conversation_id).eq('role', 'cliente').lt('created_at', msg.created_at).order('created_at', { ascending: false }).limit(1).maybeSingle();
  const { error } = await supabase.from('assistant_feedback').insert({ bakery_id: bakery.id, message_id: msg.id, customer_text: prev?.text?.slice(0, 600) || null, bad_text: msg.text.slice(0, 2000), better_text: better });
  if (error) back(from, { error: 'No se pudo guardar. Probá de nuevo.' });
  if (prev?.text) await supabase.from('assistant_knowledge').insert({ bakery_id: bakery.id, question: prev.text.slice(0, 300), answer: better, source: 'correccion' });
  back(from, { ok: 'Corrección guardada: ya la usa para esa pregunta.' });
}

// Lecciones que sacó el entrenador: el dueño puede borrar las que no le gustan.
export async function deleteLesson(fd) {
  const { supabase, bakery } = await guard();
  const id = str(fd, 'id');
  if (isUuid(id)) await supabase.from('assistant_lessons').update({ active: false }).eq('id', id).eq('bakery_id', bakery.id);
  back(`${HOME}/entrenar#aprendio`, { ok: 'Listo: ya no la aplica.' });
}

// Correr el entrenador ahora (una vez por día por negocio).
export async function runCoachNow() {
  const { bakery } = await guard();
  if (!hasAI()) back(`${HOME}/entrenar#aprendio`, { error: 'La IA no está configurada en el servidor.' });
  const { reviewBakery } = await import('@/lib/assistant-coach');
  const r = await reviewBakery(createAdmin(), bakery, { force: true }).catch(() => null);
  if (!r) back(`${HOME}/entrenar#aprendio`, { error: 'No se pudo revisar ahora. Probá más tarde.' });
  if (r.skipped === 'sin_charlas') back(`${HOME}/entrenar#aprendio`, { ok: 'No hay charlas nuevas para revisar.' });
  if (r.skipped === 'sin_ia') back(`${HOME}/entrenar#aprendio`, { error: 'Llegaste al límite de revisiones por hoy.' });
  if (r.skipped) back(`${HOME}/entrenar#aprendio`, { error: 'No se pudo revisar ahora. Probá más tarde.' });
  back(`${HOME}/entrenar#aprendio`, { ok: `Revisé ${r.convs} ${r.convs === 1 ? 'charla' : 'charlas'}: ${r.lessons} ${r.lessons === 1 ? 'mejora nueva' : 'mejoras nuevas'}${r.proposals ? ` y ${r.proposals} respuestas tuyas para aprobar` : ''}.` });
}
