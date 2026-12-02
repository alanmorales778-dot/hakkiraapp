-- Suscripción de HakkiraApp que el dueño empezó a pagar en Mercado Pago pero que todavía no está autorizada.
-- Se guarda aparte para que un intento sin terminar (o un aviso tardío de una suscripción vieja)
-- no pise la suscripción vigente (mp_preapproval_id).
alter table public.subscriptions
  add column if not exists mp_preapproval_pending text;
