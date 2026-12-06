-- Admin → Módulos y precios.
-- platform_modules: precio general y si el módulo está a la venta. Solo la usa el servidor (RLS sin políticas).
create table if not exists public.platform_modules (
  key text primary key check (key in ('base','costs','recurring','whatsapp','marketing','asistente','radar')),
  price integer not null check (price between 100 and 10000000),
  visible boolean not null default true,
  updated_at timestamptz not null default now(),
  updated_by text,
  constraint platform_modules_base_visible check (key <> 'base' or visible)
);
alter table public.platform_modules enable row level security;
revoke all on public.platform_modules from anon, authenticated;

insert into public.platform_modules (key, price) values
  ('base', 15000), ('costs', 9000), ('recurring', 9000), ('whatsapp', 25000),
  ('marketing', 29000), ('asistente', 29000), ('radar', 15000)
on conflict (key) do nothing;

-- Excepciones por negocio: { "costs": { "mode": "visible|free|hidden", "price": 5000 } }.
-- Va en subscriptions porque el dueño del negocio solo puede leer esa tabla (en bakeries podría cambiarlo él).
alter table public.subscriptions
  add column if not exists module_overrides jsonb not null default '{}'::jsonb;
