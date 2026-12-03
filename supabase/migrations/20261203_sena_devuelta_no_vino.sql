-- Qué pasó con la seña al cancelar y si el cliente no vino (simulación de un mes, 03/12).
alter table public.orders add column if not exists deposit_refunded_at timestamptz;
alter table public.orders add column if not exists no_show boolean not null default false;
