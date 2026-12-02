-- Límite por conexión para lo público (pedidos desde el link y chat del Asistente). Ver lib/antispam.js.
-- Se guarda un hash de la IP (no la IP) y la hora de cada intento; se borra a los 2 días.
create table if not exists public.rate_hits (
  key text not null,
  at timestamptz not null default now()
);
create index if not exists rate_hits_key_at_idx on public.rate_hits (key, at);
alter table public.rate_hits enable row level security; -- sin políticas: solo el servidor

create or replace function public.rate_hit(p_key text, p_window integer, p_max integer)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  n integer;
begin
  -- Dos intentos al mismo tiempo de la misma conexión se cuentan de a uno.
  perform pg_advisory_xact_lock(hashtext(p_key));
  select count(*) into n from public.rate_hits where key = p_key and at > now() - make_interval(secs => p_window);
  if n >= p_max then
    return false;
  end if;
  insert into public.rate_hits (key) values (p_key);
  return true;
end;
$$;
revoke execute on function public.rate_hit(text, integer, integer) from public, anon, authenticated;
grant execute on function public.rate_hit(text, integer, integer) to service_role;

-- Limpieza diaria
select cron.schedule('limpiar-rate-hits', '41 6 * * *', $$delete from public.rate_hits where at < now() - interval '2 days'$$);
