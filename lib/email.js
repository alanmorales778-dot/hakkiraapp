// Envío de mails de HakkiraApp.
// - Con RESEND_API_KEY manda por la API de Resend (sin dependencias, con fetch) desde el dominio verificado
//   mail.hakkiraapp.com.ar. Las respuestas van a MAIL_REPLY_TO (la casilla de Gmail del equipo) o al
//   replyTo que se pase (por ejemplo, el mail del negocio cuando le escribimos a su cliente).
// - Sin RESEND_API_KEY, si hay SMTP_USER / SMTP_PASS, usa SMTP (Gmail) como antes.
// - Sin ninguno de los dos, no manda nada y devuelve false.
import nodemailer from 'nodemailer';
import { appUrl } from './env';

const FROM_ADDRESS = () => process.env.MAIL_FROM || 'hola@mail.hakkiraapp.com.ar';
const FROM_NAME = () => process.env.SMTP_FROM_NAME || 'HakkiraApp';

export const mailEnabled = () => !!(process.env.RESEND_API_KEY || (process.env.SMTP_USER && process.env.SMTP_PASS));

export const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

// Nombre visible del remitente: sin comillas ni saltos de línea, que romperían el encabezado.
const cleanName = (s) => String(s || '').replace(/["\r\n<>]/g, '').trim().slice(0, 70);
const isEmail = (s) => /^[^\s@<>"]+@[^\s@<>"]+\.[^\s@<>"]+$/.test(String(s || '').trim());

let smtp = null;
function smtpTransport() {
  if (!process.env.SMTP_USER || !process.env.SMTP_PASS) return null;
  if (!smtp) {
    const port = Number(process.env.SMTP_PORT || 465);
    smtp = nodemailer.createTransport({
      host: process.env.SMTP_HOST || 'smtp.gmail.com',
      port,
      secure: port === 465,
      auth: { user: process.env.SMTP_USER, pass: process.env.SMTP_PASS },
    });
  }
  return smtp;
}

/**
 * Manda un mail. Devuelve true si salió.
 * fromName: nombre visible (por defecto «HakkiraApp»).
 * replyTo: a dónde llegan las respuestas (por defecto MAIL_REPLY_TO).
 * idempotencyKey: evita mandar dos veces el mismo mail si algo se reintenta (Resend lo guarda 24 h).
 * tag: categoría para ver en los registros de Resend (bienvenida, prueba, pedido, etc.).
 */
export async function sendEmail({ to, subject, html, text, fromName, replyTo, idempotencyKey, tag }) {
  if (!isEmail(to)) return false;
  const name = cleanName(fromName) || FROM_NAME();
  const reply = isEmail(replyTo) ? replyTo.trim() : isEmail(process.env.MAIL_REPLY_TO) ? process.env.MAIL_REPLY_TO.trim() : undefined;

  if (process.env.RESEND_API_KEY) {
    const headers = { Authorization: `Bearer ${process.env.RESEND_API_KEY}`, 'Content-Type': 'application/json' };
    if (idempotencyKey) headers['Idempotency-Key'] = String(idempotencyKey).slice(0, 250);
    const body = {
      from: `${name} <${FROM_ADDRESS()}>`,
      to: [to.trim()],
      subject: String(subject).slice(0, 200),
      html,
      text,
      ...(reply ? { reply_to: reply } : {}),
      ...(tag ? { tags: [{ name: 'tipo', value: String(tag).replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 50) }] } : {}),
    };
    const res = await fetch('https://api.resend.com/emails', { method: 'POST', headers, body: JSON.stringify(body), signal: AbortSignal.timeout(10000) });
    if (!res.ok) {
      const detail = await res.text().catch(() => '');
      throw new Error(`Resend ${res.status}: ${detail.slice(0, 300)}`);
    }
    return true;
  }

  const t = smtpTransport();
  if (!t) return false;
  await t.sendMail({ from: `"${name}" <${process.env.SMTP_USER}>`, to: to.trim(), subject, html, text, ...(reply ? { replyTo: reply } : {}) });
  return true;
}

// ---------- Diseño común ----------
// Tablas y estilos en línea: es lo único que Gmail, Outlook y Apple Mail muestran igual.
const C = { bg: '#FAFAF9', card: '#FFFFFF', line: '#ECECEA', ink: '#18181B', soft: '#52525B', mute: '#71717A', accent: '#C2410C', red: '#DC2626' };
const FONT = "-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif";

const hakkiraLogo = () =>
  `<a href="${appUrl()}" style="text-decoration:none;color:${C.ink};font-family:${FONT};font-weight:800;font-size:22px;letter-spacing:-0.02em"><span style="color:${C.red}">h</span>akkira</a>`;

function brandHeader(brand) {
  if (!brand) return hakkiraLogo();
  const logo = brand.logo_url
    ? `<img src="${esc(brand.logo_url)}" width="44" height="44" alt="" style="display:block;width:44px;height:44px;border-radius:12px;object-fit:cover;border:1px solid ${C.line}">`
    : `<div style="width:44px;height:44px;border-radius:12px;background:${C.accent};color:#fff;font:700 20px/44px ${FONT};text-align:center">${esc(String(brand.name || '?').trim().charAt(0).toUpperCase())}</div>`;
  return `<table role="presentation" cellpadding="0" cellspacing="0" border="0"><tr><td style="padding-right:12px">${logo}</td><td style="font:700 18px/1.2 ${FONT};color:${C.ink}">${esc(brand.name)}</td></tr></table>`;
}

export const p = (html) => `<p style="margin:0 0 14px;font:16px/1.55 ${FONT};color:${C.soft}">${html}</p>`;
export const strong = (s) => `<strong style="color:${C.ink}">${esc(s)}</strong>`;

export function button(label, url) {
  return `<table role="presentation" cellpadding="0" cellspacing="0" border="0" style="margin:22px 0 22px"><tr><td style="border-radius:10px;background:${C.accent}">
    <a href="${esc(url)}" style="display:inline-block;padding:13px 22px;font:700 15px/1 ${FONT};color:#ffffff;text-decoration:none;border-radius:10px">${esc(label)}</a>
  </td></tr></table>`;
}

export function rowsTable(rows) {
  const list = rows.filter(Boolean);
  if (!list.length) return '';
  return `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="margin:8px 0 4px;border-collapse:collapse">${list
    .map(([k, v, opt = {}]) => `<tr>
      <td style="padding:10px 12px 10px 0;border-top:1px solid ${C.line};font:14px/1.4 ${FONT};color:${C.mute};width:130px;vertical-align:top">${esc(k)}</td>
      <td style="padding:10px 0;border-top:1px solid ${C.line};font:${opt.bold ? 700 : 400} 15px/1.4 ${FONT};color:${opt.warn ? '#B91C1C' : C.ink};vertical-align:top">${esc(v)}</td>
    </tr>`)
    .join('')}</table>`;
}

// Lista de pasos numerados (bienvenida).
export function steps(list) {
  return `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="margin:6px 0 8px">${list
    .map((s, i) => `<tr>
      <td style="width:34px;vertical-align:top;padding:8px 0"><div style="width:26px;height:26px;border-radius:13px;background:#FFF1EA;color:${C.accent};font:700 14px/26px ${FONT};text-align:center">${i + 1}</div></td>
      <td style="padding:8px 0;font:15px/1.5 ${FONT};color:${C.soft}"><strong style="color:${C.ink}">${esc(s.title)}</strong><br>${s.html}</td>
    </tr>`)
    .join('')}</table>`;
}

// Caja destacada (por ejemplo, el alias para transferir).
export function callout(html) {
  return `<div style="margin:16px 0;padding:14px 16px;border-radius:12px;background:#FFF7ED;border:1px solid #FED7AA;font:15px/1.5 ${FONT};color:${C.ink}">${html}</div>`;
}

/**
 * Arma el mail completo.
 * preheader: el texto gris que se ve en la bandeja al lado del asunto.
 * brand: { name, logo_url } para mails que el cliente recibe de parte de un negocio; sin brand, va el logo de HakkiraApp.
 * footer: texto chico al pie (por qué le llega el mail).
 */
export function layout({ preheader = '', title, body, brand = null, footer = '' }) {
  const foot = brand
    ? `${footer ? `${footer}<br>` : ''}Enviado por <a href="${appUrl()}" style="color:${C.mute}">HakkiraApp</a> en nombre de ${esc(brand.name)}.`
    : `${footer ? `${footer}<br>` : ''}HakkiraApp · Pedidos, cobros y ganancias para tu negocio · <a href="${appUrl()}" style="color:${C.mute}">hakkiraapp.com.ar</a>`;
  return `<!doctype html>
<html lang="es"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="color-scheme" content="light only"><title>${esc(title)}</title></head>
<body style="margin:0;padding:0;background:${C.bg}">
<div style="display:none;max-height:0;overflow:hidden;opacity:0;color:transparent">${esc(preheader)}${'&nbsp;&zwnj;'.repeat(40)}</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="background:${C.bg}"><tr><td align="center" style="padding:28px 14px">
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="max-width:560px">
    <tr><td style="padding:0 6px 18px">${brandHeader(brand)}</td></tr>
    <tr><td style="background:${C.card};border:1px solid ${C.line};border-radius:16px;padding:28px 26px">
      <h1 style="margin:0 0 14px;font:800 23px/1.25 ${FONT};color:${C.ink};letter-spacing:-0.01em">${esc(title)}</h1>
      ${body}
    </td></tr>
    <tr><td style="padding:18px 6px 0;font:12px/1.6 ${FONT};color:${C.mute}">${foot}</td></tr>
  </table>
</td></tr></table>
</body></html>`;
}

// Versión en texto plano: algunos lectores y filtros de spam la miran.
export function plain(...parts) {
  return parts.filter(Boolean).join('\n\n').replace(/\n{3,}/g, '\n\n');
}
