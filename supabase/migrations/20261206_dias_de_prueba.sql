-- Días de prueba gratis para cuentas nuevas (Admin → Módulos y precios). Una sola fila; solo la usa el servidor.
create table if not exists public.platform_settings (
  id boolean primary key default true check (id),
  trial_days integer not null default 14 check (trial_days between 1 and 365),
  updated_at timestamptz not null default now(),
  updated_by text
);
alter table public.platform_settings enable row level security;
revoke all on public.platform_settings from anon, authenticated;
insert into public.platform_settings (id) values (true) on conflict do nothing;

-- Al crear un negocio, la prueba arranca con los días configurados (14 si faltara la fila).
create or replace function public.bakery_init_subscription()
returns trigger language plpgsql security definer set search_path to '' as $function$
begin
  insert into public.subscriptions (bakery_id, has_costs, has_whatsapp, trial_ends_at)
  values (new.id, true, true, now() + make_interval(days => coalesce((select trial_days from public.platform_settings limit 1), 14)))
  on conflict do nothing;
  return new;
end $function$;
