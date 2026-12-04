import { sendPlanStatus } from './emails';
import { updatePreapproval } from './mp';
import { reportError } from './alerts';

// Aplica el estado de una suscripción (preapproval) de Mercado Pago a la tabla subscriptions
// external_reference = bakeryId|costos|whatsapp|recurrentes|periodo|marketing|base|asistente|radar (1/0)
// Las suscripciones viejas no traen marketing, base ni asistente: se toman como sin Marketing, con Base, sin Asistente y sin Radar.
//
// Qué suscripción manda:
// - mp_preapproval_id es la vigente; mp_preapproval_pending, la que el dueño empezó a pagar y todavía no se autorizó.
// - Un aviso de la vigente se aplica siempre (activa, pausada o cancelada).
// - Un aviso de otra suscripción solo se aplica si quedó autorizada y es la pendiente (o no hay ninguna vigente activa):
//   ese es el cambio de plan. La vieja se cancela en Mercado Pago para no cobrar dos veces.
// - Cualquier otro aviso de una suscripción que no es la vigente (por ejemplo, la cancelación de la vieja
//   que llega tarde) se ignora: así no deja sin plan a alguien que sí está pagando.
export async function applyPreapproval(admin, pre, { token = process.env.MP_PLATFORM_ACCESS_TOKEN } = {}) {
  if (!pre || !pre.external_reference || !pre.id) return null;
  const [bakeryId, costs, wa, rec, period, mkt, base, asst, radar] = String(pre.external_reference).split('|');
  if (!bakeryId) return null;
  const map = { authorized: 'active', paused: 'paused', cancelled: 'cancelled' };
  const status = map[pre.status];
  if (!status) return null; // pending: todavía no pagó
  const { data: before } = await admin.from('subscriptions').select('status,mp_preapproval_id,mp_preapproval_pending').eq('bakery_id', bakeryId).maybeSingle();
  if (!before) return null;

  const isCurrent = !!before.mp_preapproval_id && before.mp_preapproval_id === pre.id;
  const isPending = !!before.mp_preapproval_pending && before.mp_preapproval_pending === pre.id;
  const currentActive = before.status === 'active' && !!before.mp_preapproval_id;
  let replaces = null; // suscripción vieja que queda reemplazada por esta
  if (!isCurrent) {
    if (status !== 'active') return null; // aviso de una suscripción que ya no es la vigente
    if (!isPending && currentActive) return null; // autorización vieja repetida: la vigente es otra
    if (before.mp_preapproval_id) replaces = before.mp_preapproval_id;
  }

  const patch = {
    status,
    has_costs: costs === '1',
    has_whatsapp: wa === '1',
    has_recurring: rec === '1',
    has_marketing: mkt === '1',
    has_assistant: asst === '1',
    has_radar: radar === '1',
    has_base: base !== '0',
    billing_period: period === 'anual' ? 'anual' : 'mensual',
    amount: pre.auto_recurring?.transaction_amount ?? null,
    mp_preapproval_id: pre.id,
    updated_at: new Date().toISOString(),
  };
  if (isPending) patch.mp_preapproval_pending = null;
  const { data } = await admin.from('subscriptions').update(patch).eq('bakery_id', bakeryId).select().single();

  // Cambio de plan: la suscripción anterior se cancela para que Mercado Pago no siga cobrándola.
  if (data && replaces && replaces !== pre.id && token) {
    try {
      await updatePreapproval(token, replaces, 'cancelled');
    } catch (e) {
      await reportError('billing:cancelar-anterior', e, { bakeryId, preapprovalId: String(replaces) });
    }
  }

  // Mail al dueño solo cuando el estado cambia (Mercado Pago repite las notificaciones).
  if (data && (before.status !== status || before.mp_preapproval_id !== pre.id)) {
    await sendPlanStatus(admin, bakeryId, data, status);
  }
  return data;
}

// Monto por mes de una suscripción (el plan anual se paga una vez por año).
export function monthlyAmount(sub) {
  const n = Number(sub?.amount) || 0;
  return sub?.billing_period === 'anual' ? Math.round(n / 12) : n;
}
