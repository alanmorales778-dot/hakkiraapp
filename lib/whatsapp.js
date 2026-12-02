import { decrypt, hmacSha256Hex, safeEqual } from './crypto';

const V = () => process.env.WHATSAPP_GRAPH_VERSION || 'v23.0';

// ---------- Líneas ----------
// Cada negocio puede atender con su propio número de la API de Meta (lo configura en Ajustes) o con el número
// compartido de HakkiraApp (sin configurar nada: el cliente entra por un link que trae el código del negocio).
// El número compartido se configura una sola vez en Vercel:
//   HAKKIRA_WA_PHONE_NUMBER_ID  identificador del número en Meta
//   HAKKIRA_WA_TOKEN            token permanente (usuario del sistema)
//   HAKKIRA_WA_APP_SECRET       clave secreta de la app (para validar los avisos de Meta)
//   HAKKIRA_WA_NUMBER           el número para los links wa.me, ej. 5491155555555

export function sharedLine() {
  const phoneId = process.env.HAKKIRA_WA_PHONE_NUMBER_ID;
  const token = process.env.HAKKIRA_WA_TOKEN;
  if (!phoneId || !token) return null;
  return { phoneId: String(phoneId), token: String(token), shared: true };
}

export const sharedNumber = () => String(process.env.HAKKIRA_WA_NUMBER || '').replace(/\D/g, '') || null;
export const sharedReady = () => !!(sharedLine() && sharedNumber());

export const ownLineReady = (bakery) => !!(bakery?.wa_phone_number_id && bakery?.wa_token_enc);

// Por dónde le habla este negocio a sus clientes. Su número propio tiene prioridad.
export function lineOf(bakery) {
  if (ownLineReady(bakery)) return { phoneId: bakery.wa_phone_number_id, token: decrypt(bakery.wa_token_enc), shared: false };
  if (bakery?.wa_shared) return sharedLine();
  return null;
}

export const botReady = (bakery) => !!lineOf(bakery);

// Código que identifica al negocio en el número compartido (va en el mensaje pre-armado del link).
export const shareCode = (bakery) => `#${bakery.slug}`;

// Link para que los clientes le escriban al bot del negocio.
export function botChatLink(bakery, text = null) {
  if (ownLineReady(bakery)) return null; // con número propio el link es el de su WhatsApp de siempre
  const n = sharedNumber();
  if (!n || !bakery?.wa_shared) return null;
  const msg = text || `Hola ${bakery.name} 👋 (${shareCode(bakery)})`;
  return `https://wa.me/${n}?text=${encodeURIComponent(msg)}`;
}

// ---------- Envío ----------

export async function waSendLine(line, payload) {
  if (!line) return null;
  const res = await fetch(`https://graph.facebook.com/${V()}/${line.phoneId}/messages`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${line.token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ messaging_product: 'whatsapp', recipient_type: 'individual', ...payload }),
    cache: 'no-store',
  });
  const json = await res.json().catch(() => ({}));
  if (!res.ok) {
    const err = new Error(`WhatsApp ${res.status}: ${json?.error?.message || res.statusText}`);
    err.code = json?.error?.code;
    throw err;
  }
  return json;
}

export async function waSend(bakery, payload) {
  return waSendLine(lineOf(bakery), payload);
}

// Marca el mensaje como leído (tildes azules) y muestra «escribiendo…» mientras la IA piensa.
export async function waMarkRead(line, messageId, typing = true) {
  if (!line || !messageId) return;
  try {
    await waSendLine(line, { status: 'read', message_id: messageId, ...(typing ? { typing_indicator: { type: 'text' } } : {}) });
  } catch {
    try { await waSendLine(line, { status: 'read', message_id: messageId }); } catch {}
  }
}

// Descarga un audio o foto que mandó el cliente. Devuelve { type, data (base64), bytes } o null.
export async function waDownloadMedia(line, mediaId, maxBytes = 3_000_000) {
  if (!line || !mediaId) return null;
  const meta = await fetch(`https://graph.facebook.com/${V()}/${mediaId}`, { headers: { Authorization: `Bearer ${line.token}` }, cache: 'no-store' }).then((r) => r.json()).catch(() => null);
  if (!meta?.url) return null;
  if (Number(meta.file_size) > maxBytes) return { tooBig: true };
  const res = await fetch(meta.url, { headers: { Authorization: `Bearer ${line.token}` }, cache: 'no-store' });
  if (!res.ok) return null;
  const buf = Buffer.from(await res.arrayBuffer());
  if (buf.length > maxBytes) return { tooBig: true };
  return { type: String(meta.mime_type || '').split(';')[0].trim(), data: buf.toString('base64'), bytes: buf.length };
}

export const waText = (to, body) => ({ to, type: 'text', text: { body: String(body).slice(0, 4000), preview_url: true } });

export const waButtons = (to, body, buttons) => ({
  to,
  type: 'interactive',
  interactive: {
    type: 'button',
    body: { text: String(body).slice(0, 1024) },
    action: { buttons: buttons.slice(0, 3).map((b) => ({ type: 'reply', reply: { id: b.id, title: b.title.slice(0, 20) } })) },
  },
});

export const waList = (to, body, button, sectionTitle, rows) => ({
  to,
  type: 'interactive',
  interactive: {
    type: 'list',
    body: { text: String(body).slice(0, 1024) },
    action: {
      button: button.slice(0, 20),
      sections: [
        {
          title: sectionTitle.slice(0, 24),
          rows: rows.slice(0, 10).map((r) => ({ id: r.id.slice(0, 200), title: r.title.slice(0, 24), description: (r.description || '').slice(0, 72) })),
        },
      ],
    },
  },
});

// Mensaje de plantilla aprobada por Meta (para escribir fuera de las 24 h de la última respuesta del cliente).
export const waTemplate = (to, name, lang, params) => ({
  to,
  type: 'template',
  template: {
    name,
    language: { code: lang || 'es_AR' },
    components: params?.length ? [{ type: 'body', parameters: params.map((t) => ({ type: 'text', text: String(t).slice(0, 200) })) }] : [],
  },
});

export function verifyMetaSignature(rawBody, header, appSecretEnc) {
  if (!appSecretEnc) return true; // sin app secret cargado no se puede validar
  if (!header || !header.startsWith('sha256=')) return false;
  const expected = `sha256=${hmacSha256Hex(decrypt(appSecretEnc), rawBody)}`;
  return safeEqual(expected, header);
}

export function verifySharedSignature(rawBody, header) {
  const secret = process.env.HAKKIRA_WA_APP_SECRET;
  if (!secret) return true;
  if (!header || !header.startsWith('sha256=')) return false;
  return safeEqual(`sha256=${hmacSha256Hex(secret, rawBody)}`, header);
}

// WhatsApp deja escribir texto libre solo hasta 24 h después del último mensaje del cliente.
export const insideWindow = (lastInAt) => !!lastInAt && Date.now() - new Date(lastInAt).getTime() < 23.5 * 3600e3;
