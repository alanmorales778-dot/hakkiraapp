-- Marketing IA v3: link rastreable por publicación, atribución hasta la ganancia,
-- publicaciones de fechas, reseñas y piloto automático, y «Volver a vender».

-- Cada publicación tiene su link corto (/m/<código>) y cuenta los clics.
alter table public.marketing_items
  add column if not exists short_code text unique check (short_code ~ '^[a-z0-9]{6,12}$'),
  add column if not exists clicks integer not null default 0;

alter table public.marketing_items drop constraint if exists marketing_items_source_check;
alter table public.marketing_items add constraint marketing_items_source_check
  check (source in ('manual','plan','kit','fecha','resena','piloto'));

-- El pedido recuerda de qué publicación vino (cookie de 30 días puesta por /m/<código>).
alter table public.orders
  add column if not exists marketing_item_id uuid references public.marketing_items(id) on delete set null;
create index if not exists orders_marketing_item_idx on public.orders (marketing_item_id) where marketing_item_id is not null;

-- «Volver a vender»: qué recordatorios ya mandó el dueño, para no repetirlos.
create table if not exists public.customer_nudges (
  id bigserial primary key,
  bakery_id uuid not null references public.bakeries(id) on delete cascade,
  customer_id uuid references public.customers(id) on delete cascade,
  kind text not null check (kind in ('ocasion','inactivo','resena')),
  ref text not null check (char_length(ref) <= 80),
  sent_at timestamptz not null default now(),
  unique (bakery_id, kind, ref)
);
create index if not exists customer_nudges_bakery_idx on public.customer_nudges (bakery_id, sent_at desc);
alter table public.customer_nudges enable row level security;
drop policy if exists customer_nudges_owner on public.customer_nudges;
create policy customer_nudges_owner on public.customer_nudges for all to authenticated
  using ((select private.owns_bakery(bakery_id))) with check ((select private.owns_bakery(bakery_id)));

-- Suma un clic sin carrera entre visitas simultáneas (solo el servidor).
create or replace function public.marketing_click(code text)
 returns table(item_id uuid, bakery_id uuid)
 language sql security definer set search_path to ''
as $function$
  update public.marketing_items set clicks = clicks + 1 where short_code = code
  returning id, bakery_id;
$function$;
revoke all on function public.marketing_click(text) from public, anon, authenticated;
grant execute on function public.marketing_click(text) to service_role;
