import { reportError } from './alerts';

// Llamada genérica a la IA (Gemini o Claude) que devuelve un JSON con el esquema pedido.
// Gemini si está GEMINI_API_KEY (modelo GEMINI_MODEL); si no, Claude con ANTHROPIC_API_KEY.
// Uso diario limitado por negocio (tabla ai_usage) para controlar el costo.

export const hasAI = () => !!(process.env.GEMINI_API_KEY || process.env.ANTHROPIC_API_KEY);

export const AI_DAILY_LIMIT = 30;

// opts.perKind: el tope cuenta solo los usos de ese tipo (ej. el entrenador diario no compite con las charlas).
export async function useAI(admin, bakeryId, kind, limit = AI_DAILY_LIMIT, opts = {}) {
  const since = new Date(Date.now() - 86400000).toISOString();
  let q = admin.from('ai_usage').select('id', { count: 'exact', head: true }).eq('bakery_id', bakeryId).gte('at', since);
  if (opts.perKind) q = q.eq('kind', kind);
  const { count } = await q;
  if ((count || 0) >= limit) return false;
  await admin.from('ai_usage').insert({ bakery_id: bakeryId, kind });
  return true;
}

async function gemini({ media, text }, prompt, schema, tag, opts = {}) {
  const parts = [];
  for (const m of [].concat(media || [])) parts.push({ inline_data: { mime_type: m.type, data: m.data } });
  if (text) parts.push({ text });
  parts.push({ text: `${prompt}\nRespondé solo con un JSON con esta forma: ${JSON.stringify(schema)}` });
  const fallback = process.env.GEMINI_MODEL || 'gemini-3.5-flash-lite';
  // opts.model: un modelo más potente para tareas creativas (si no existe o falla, se usa el de siempre).
  // opts.thinking: nivel de razonamiento ('low', 'medium', 'high') para modelos que lo aceptan.
  const rawCall = (model, withSchema, withThinking, timeoutMs) => fetch(`https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-goog-api-key': process.env.GEMINI_API_KEY },
    body: JSON.stringify({
      contents: [{ role: 'user', parts }],
      generationConfig: {
        responseMimeType: 'application/json',
        maxOutputTokens: opts.maxTokens || 2000,
        ...(withSchema ? { responseJsonSchema: schema } : {}),
        ...(withThinking && opts.thinking ? { thinkingConfig: { thinkingLevel: opts.thinking } } : {}),
      },
    }),
    signal: AbortSignal.timeout(timeoutMs),
  });
  // Un modelo que tarda demasiado se toma como saturado (504) para pasar al siguiente,
  // en vez de dejar al cliente sin respuesta. Todo junto no pasa de totalMs.
  const firstTimeout = opts.timeoutMs || 40000;
  const deadline = Date.now() + (opts.totalMs || Math.round(firstTimeout * 1.5));
  const call = async (model, withSchema, withThinking, timeoutMs = firstTimeout) => {
    try {
      return await rawCall(model, withSchema, withThinking, timeoutMs);
    } catch (e) {
      console.error(`${tag} gemini ${model} ${e?.name === 'TimeoutError' || e?.name === 'AbortError' ? 'tardó demasiado' : `sin conexión: ${e?.message || e}`}`);
      return { ok: false, status: 504, json: async () => null };
    }
  };
  const model = opts.model || fallback;
  let res = await call(model, true, true);
  if (res.status === 400) res = await call(model, false, false);
  // Saturado o sin cuota: un reintento corto. Si tardó demasiado, se pasa directo a otro modelo.
  if ([429, 500, 503].includes(res.status)) {
    console.error(`${tag} gemini ${model} ${res.status}: reintento`);
    await new Promise((r) => setTimeout(r, res.status === 429 ? 1500 : 800));
    res = await call(model, true, false);
  }
  // Otros modelos, de a uno (cada uno tiene su propia cuota): primero los rápidos.
  const backups = [...new Set([process.env.GEMINI_BACKUP_MODEL, fallback, 'gemini-3.5-flash-lite', 'gemini-3.1-flash-lite', 'gemini-3.5-flash'])].filter((m) => m && m !== model);
  for (const m of backups) {
    if (res.ok) break;
    const left = deadline - Date.now();
    if (left < 3000) break;
    console.error(`${tag} gemini ${model} no respondió (${res.status}): uso ${m}`);
    const ms = Math.min(left, Math.max(8000, Math.round(firstTimeout / 2)));
    res = await call(m, true, false, ms);
    if (res.status === 400 && deadline - Date.now() > 3000) res = await call(m, false, false, Math.min(deadline - Date.now(), ms));
  }
  const body = await res.json().catch(() => null);
  if (!res.ok) {
    console.error(`${tag} gemini`, res.status, body?.error?.message);
    throw new Error('ai_failed');
  }
  const raw = (body?.candidates?.[0]?.content?.parts || []).filter((p) => !p.thought).map((p) => p.text || '').join('');
  return JSON.parse(raw.replace(/^```(?:json)?\s*|\s*```$/g, ''));
}

async function claude({ media, text }, prompt, schema, tag, opts = {}) {
  const content = [];
  for (const m of [].concat(media || [])) {
    if (/^audio\//.test(m.type)) throw new Error('claude no lee audios'); // mejor fallar que inventar
    content.push(m.type === 'application/pdf'
      ? { type: 'document', source: { type: 'base64', media_type: 'application/pdf', data: m.data } }
      : { type: 'image', source: { type: 'base64', media_type: m.type, data: m.data } });
  }
  if (text) content.push({ type: 'text', text });
  content.push({ type: 'text', text: `${prompt}\nRespondé con la herramienta guardar.` });
  const res = await fetch('https://api.anthropic.com/v1/messages', {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-api-key': process.env.ANTHROPIC_API_KEY, 'anthropic-version': '2023-06-01' },
    body: JSON.stringify({
      model: process.env.RECIPE_AI_MODEL || 'claude-haiku-5-5',
      max_tokens: opts.maxTokens || 2000,
      tools: [{ name: 'guardar', description: 'Guarda los datos leídos.', input_schema: schema }],
      tool_choice: { type: 'tool', name: 'guardar' },
      messages: [{ role: 'user', content }],
    }),
    signal: AbortSignal.timeout(opts.timeoutMs || 40000),
  });
  const body = await res.json().catch(() => null);
  if (!res.ok) {
    console.error(`${tag} claude`, res.status, body?.error?.message);
    throw new Error('ai_failed');
  }
  return (body?.content || []).find((c) => c.type === 'tool_use')?.input;
}

// Devuelve el objeto leído o null si la IA no está configurada o falló (nunca rompe el flujo).
// opts: { maxTokens, timeoutMs, totalMs } para respuestas largas (ej. kits de venta); quiet = no avisa si falla.
export async function askAI(input, prompt, schema, tag = 'ai', opts = {}) {
  if (!hasAI()) return null;
  try {
    return process.env.GEMINI_API_KEY ? await gemini(input, prompt, schema, tag, opts) : await claude(input, prompt, schema, tag, opts);
  } catch (e) {
    console.error(tag, String(e?.message || e));
    // Si Gemini no responde y hay clave de Claude, se usa Claude (los clientes no se quedan sin respuesta).
    if (process.env.GEMINI_API_KEY && process.env.ANTHROPIC_API_KEY) {
      try {
        return await claude(input, prompt, schema, tag, opts);
      } catch (e2) {
        console.error(tag, 'claude de respaldo', String(e2?.message || e2));
      }
    }
    // Aviso al equipo (máximo uno por hora por tipo de falla): si la IA no anda, los clientes reciben
    // «Ahora no puedo responderte bien» y conviene enterarse.
    if (!opts.quiet) await reportError(`ia:${tag}`, `La IA no respondió (${String(e?.message || e)})`, { bakeryId: opts.bakeryId || null }).catch(() => {});
    return null;
  }
}
