// Frenos contra abuso en lo público (link del cliente y chat del Asistente).
// 1) Límite por conexión: cuántas veces puede hacer algo la misma IP en una ventana de tiempo.
//    La IP no se guarda: se guarda un resumen (hash) que no se puede volver atrás.
// 2) Captcha de Cloudflare Turnstile: se activa solo si están TURNSTILE_SITE_KEY y TURNSTILE_SECRET_KEY en Vercel.
import crypto from 'node:crypto';
import { headers } from 'next/headers';

export async function clientIp() {
  try {
    const h = await headers();
    const fwd = h.get('x-forwarded-for') || '';
    return (fwd.split(',')[0] || h.get('x-real-ip') || '').trim() || null;
  } catch {
    return null;
  }
}

function ipHash(ip) {
  return crypto.createHash('sha256').update(`${ip}|${process.env.APP_ENCRYPTION_KEY || 'hakkira'}`).digest('hex').slice(0, 32);
}

// Devuelve true si todavía puede (y cuenta este intento); false si pasó el límite.
// Sin IP (pruebas locales) o si la base falla, deja pasar: un freno caído no puede frenar las ventas.
export async function allow(admin, ip, scope, { windowSec, max }) {
  if (!ip) return true;
  try {
    const { data, error } = await admin.rpc('rate_hit', { p_key: `${scope}:${ipHash(ip)}`, p_window: windowSec, p_max: max });
    if (error) return true;
    return data !== false;
  } catch {
    return true;
  }
}

// Límites
export const LIMITS = {
  // Pedidos y suscripciones desde el link (por negocio y conexión). Muchas personas pueden compartir IP
  // (datos móviles), por eso los topes son holgados para un negocio chico pero cortan un ataque.
  orderHour: { windowSec: 3600, max: 8 },
  orderDay: { windowSec: 86400, max: 30 },
  // Asistente: charlas nuevas por negocio y conexión, y mensajes por conexión.
  chatNewHour: { windowSec: 3600, max: 6 },
  chatNewDay: { windowSec: 86400, max: 20 },
  chatMsg10m: { windowSec: 600, max: 60 },
};

export const TOO_MANY = 'Recibimos muchos pedidos desde tu conexión. Esperá un rato o escribile al negocio por WhatsApp.';

// Pedido (desde el formulario o el chat): dos ventanas, por hora y por día.
export async function allowOrder(admin, ip, bakeryId) {
  const scope = `pedido:${bakeryId}`;
  return (await allow(admin, ip, `${scope}:h`, LIMITS.orderHour)) && (await allow(admin, ip, `${scope}:d`, LIMITS.orderDay));
}

export const turnstileSiteKey = () => (process.env.TURNSTILE_SITE_KEY && process.env.TURNSTILE_SECRET_KEY ? process.env.TURNSTILE_SITE_KEY : null);

// Verifica el captcha (si está activado). Si Cloudflare no responde, deja pasar: el límite por conexión sigue.
export async function verifyCaptcha(token, ip) {
  const secret = process.env.TURNSTILE_SECRET_KEY;
  if (!secret || !process.env.TURNSTILE_SITE_KEY) return true;
  if (!token) return false;
  try {
    const body = new URLSearchParams({ secret, response: String(token) });
    if (ip) body.set('remoteip', ip);
    const res = await fetch('https://challenges.cloudflare.com/turnstile/v0/siteverify', { method: 'POST', body, signal: AbortSignal.timeout(6000) });
    const j = await res.json();
    return !!j.success;
  } catch {
    return true;
  }
}
