// Registro de errores internos y aviso a los dueños de HakkiraApp.
// - Siempre se guarda en la tabla app_errors (solo accesible con la service role).
// - Se avisa como máximo una vez por hora para el mismo origen y mensaje:
//   por ALERT_WEBHOOK_URL si está cargada (Discord, Slack o Google Chat) y, si no, por mail
//   a ALERT_EMAIL (o MAIL_REPLY_TO, la casilla del equipo) con el envío de mails de la app.
//   Tope de 15 mails de aviso por día para no gastar el cupo de Resend.
import { createAdmin } from './supabase';
import { sendEmail, mailEnabled, esc } from './email';
import { appUrl } from './env';

const MAX_ALERT_MAILS_PER_DAY = 15;

// Para qué sirve cada origen, en palabras (va en el mail de aviso).
const WHAT = {
  'cron:vencer-senas': 'La tarea que vence las señas no pagadas y libera los cupos.',
  'cron:recurrentes': 'La tarea que arma los pedidos recurrentes (suscripciones de clientes).',
  'cron:resumen': 'El resumen de la mañana a los negocios.',
  'cron:fin-prueba': 'Los avisos de fin de la prueba gratis.',
  'cron:arranque': 'Los mails de arranque («cargá tus productos», «compartí tu link»).',
  'cron:redes': 'La publicación automática en Instagram.',
  'cron:marketing-memoria': 'La memoria de Marketing IA.',
  'cron:sync-drive': 'La sincronización con Google Drive de un negocio.',
  'webhook:mp-senas': 'La confirmación de una seña pagada con Mercado Pago.',
  'webhook:mp-suscripciones': 'El aviso de Mercado Pago de una suscripción a HakkiraApp.',
  'billing:cancelar-anterior': 'La cancelación de la suscripción anterior después de un cambio de plan (revisá que no se cobre dos veces).',
  'billing:cobro-rechazado': 'El cobro mensual del plan de un negocio rebotó. Mercado Pago reintenta solo y ya le avisamos al dueño.',
  'billing:consulta': 'La consulta a Mercado Pago del estado de las suscripciones a HakkiraApp.',
  'bot-whatsapp': 'El bot de WhatsApp de un negocio.',
  asistente: 'El Asistente IA del catálogo.',
  'ia:asistente': 'La IA del asistente del catálogo o del bot: el cliente recibió «Ahora no puedo responderte bien». Si se repite, revisá la cuota y la facturación de Gemini.',
  'ia:chat-pedido': 'La lectura de chats para armar un pedido. Si se repite, revisá la cuota y la facturación de Gemini.',
  'ia:radar': 'La IA del Radar de oportunidades. Si se repite, revisá la cuota y la facturación de Gemini.',
  selftest: 'La autoprueba diaria de la app.',
};

async function mailAlert(admin, source, message, bakeryId) {
  const to = process.env.ALERT_EMAIL || process.env.MAIL_REPLY_TO;
  if (!to || !mailEnabled()) return false;
  const day = new Date(Date.now() - 86400000).toISOString();
  const { count } = await admin.from('app_errors').select('id', { count: 'exact', head: true }).eq('notified', true).gte('at', day);
  if ((count || 0) >= MAX_ALERT_MAILS_PER_DAY) return false;
  let biz = '';
  if (bakeryId) {
    const { data: b } = await admin.from('bakeries').select('name,slug').eq('id', bakeryId).maybeSingle();
    if (b) biz = `${b.name} (/c/${b.slug})`;
  }
  const what = WHAT[source] || (source.startsWith('mail:') ? 'El envío de un mail.' : '');
  const html = `<div style="font:15px/1.5 -apple-system,Segoe UI,Roboto,Arial,sans-serif;color:#18181b">
<p style="margin:0 0 12px"><strong>Falló algo en HakkiraApp</strong></p>
<p style="margin:0 0 6px"><strong>Dónde:</strong> ${esc(source)}${what ? ` — ${esc(what)}` : ''}</p>
${biz ? `<p style="margin:0 0 6px"><strong>Negocio:</strong> ${esc(biz)}</p>` : ''}
<p style="margin:0 0 12px"><strong>Error:</strong> ${esc(message)}</p>
<p style="margin:0 0 12px"><a href="${appUrl()}/admin/rendimiento">Ver todos los errores en el panel</a></p>
<p style="margin:0;color:#71717a;font-size:13px">Si se repite, te volvemos a avisar como máximo una vez por hora.</p></div>`;
  await sendEmail({
    to,
    subject: `⚠️ HakkiraApp: falló ${source}`,
    html,
    text: `Falló algo en HakkiraApp\nDónde: ${source}${what ? ` — ${what}` : ''}${biz ? `\nNegocio: ${biz}` : ''}\nError: ${message}\n${appUrl()}/admin/rendimiento`,
    tag: 'alerta',
  });
  return true;
}

const THROTTLE_MS = 60 * 60 * 1000;

function messageOf(err) {
  if (!err) return 'Error desconocido';
  if (typeof err === 'string') return err;
  return String(err.message || err).slice(0, 500);
}

async function postWebhook(url, text) {
  // Discord usa "content"; Slack y Google Chat usan "text".
  const res = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ content: text.slice(0, 1900), text }),
    signal: AbortSignal.timeout(5000),
  });
  if (!res.ok) throw new Error(`webhook ${res.status}`);
}

export async function reportError(source, err, { bakeryId = null, ...context } = {}) {
  const message = messageOf(err);
  console.error(`[${source}]`, message, context, err?.stack || '');
  try {
    const admin = createAdmin();
    const since = new Date(Date.now() - THROTTLE_MS).toISOString();
    const { count } = await admin
      .from('app_errors')
      .select('id', { count: 'exact', head: true })
      .eq('source', source)
      .eq('message', message)
      .eq('notified', true)
      .gte('at', since);
    const url = process.env.ALERT_WEBHOOK_URL;
    let notified = false;
    // Errores de cuentas de prueba (ej. mails a @example.com): se guardan, pero no se avisa.
    let testAccount = false;
    if (bakeryId) {
      const { data: b } = await admin.from('bakeries').select('is_test').eq('id', bakeryId).maybeSingle();
      testAccount = !!b?.is_test;
    }
    if (url && !count && !testAccount) {
      try {
        const where = bakeryId ? ` · negocio ${bakeryId}` : '';
        await postWebhook(url, `⚠️ HakkiraApp · ${source}${where}\n${message}`);
        notified = true;
      } catch (e) {
        console.error('[alerts] no se pudo avisar', e.message);
      }
    } else if (!url && !count && !testAccount) {
      try {
        notified = await mailAlert(admin, source, message, bakeryId);
      } catch (e) {
        console.error('[alerts] no se pudo mandar el mail de aviso', e.message);
      }
    }
    await admin.from('app_errors').insert({ source, message, context, bakery_id: bakeryId, notified });
  } catch (e) {
    console.error('[alerts] no se pudo registrar', e.message);
  }
}

export async function heartbeat(key, info = {}) {
  try {
    await createAdmin().from('system_heartbeat').upsert({ key, at: new Date().toISOString(), info });
  } catch (e) {
    console.error('[heartbeat]', e.message);
  }
}
