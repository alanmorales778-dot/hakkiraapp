-- Radar de oportunidades (módulo aparte dentro del Asistente IA).
-- Una vez por semana investiga el mercado (búsqueda web con IA, Mercado Libre y los datos del negocio)
-- y le recomienda al dueño qué vender, dónde comprar más barato y de qué se habla en redes.

alter table public.subscriptions add column if not exists has_radar boolean not null default false;

-- Lo que el dueño le cuenta al radar para que busque mejor. enabled = el dueño lo prendió (sin eso no gasta IA).
create table if not exists public.radar_settings (
  bakery_id uuid primary key references public.bakeries(id) on delete cascade,
  enabled boolean not null default false,
  focus text,          -- qué le interesa vender o probar
  zone text,           -- dónde vende / compra (barrio, ciudad)
  suppliers text,      -- proveedores o mayoristas que ya usa o quiere comparar
  avoid text,          -- lo que no quiere que le recomiende
  last_run_at timestamptz,
  updated_at timestamptz not null default now()
);

-- Cada informe semanal (o pedido con «Buscar ahora»).
-- items: { vender: [...], comprar: [...], redes: [...], fechas: [...] } con un id por recomendación.
create table if not exists public.radar_reports (
  id uuid primary key default gen_random_uuid(),
  bakery_id uuid not null references public.bakeries(id) on delete cascade,
  created_at timestamptz not null default now(),
  trigger text not null default 'semanal' check (trigger in ('semanal', 'manual')),
  status text not null default 'ok' check (status in ('ok', 'error')),
  summary text,
  items jsonb not null default '{}'::jsonb,
  sources jsonb not null default '[]'::jsonb,
  error text
);
create index if not exists radar_reports_bakery_idx on public.radar_reports (bakery_id, created_at desc);

-- Lo que el dueño hizo con cada recomendación: el radar aprende qué le sirve y no repite lo descartado.
create table if not exists public.radar_feedback (
  id bigint generated always as identity primary key,
  bakery_id uuid not null references public.bakeries(id) on delete cascade,
  report_id uuid not null references public.radar_reports(id) on delete cascade,
  item_id text not null,
  section text not null,
  title text not null,
  action text not null check (action in ('guardar', 'descartar', 'hecho')),
  created_at timestamptz not null default now(),
  unique (report_id, item_id)
);
create index if not exists radar_feedback_bakery_idx on public.radar_feedback (bakery_id, created_at desc);

-- Charla del dueño con el radar («¿qué vendo para Navidad?», «¿dónde consigo cajas más baratas?»).
create table if not exists public.radar_messages (
  id bigint generated always as identity primary key,
  bakery_id uuid not null references public.bakeries(id) on delete cascade,
  role text not null check (role in ('dueno', 'radar')),
  text text not null,
  sources jsonb not null default '[]'::jsonb,
  created_at timestamptz not null default now()
);
create index if not exists radar_messages_bakery_idx on public.radar_messages (bakery_id, created_at desc);

alter table public.radar_settings enable row level security;
alter table public.radar_reports enable row level security;
alter table public.radar_feedback enable row level security;
alter table public.radar_messages enable row level security;

create policy radar_settings_owner on public.radar_settings for all
  using ((select private.owns_bakery(bakery_id))) with check ((select private.owns_bakery(bakery_id)));
create policy radar_reports_owner on public.radar_reports for all
  using ((select private.owns_bakery(bakery_id))) with check ((select private.owns_bakery(bakery_id)));
create policy radar_feedback_owner on public.radar_feedback for all
  using ((select private.owns_bakery(bakery_id))) with check ((select private.owns_bakery(bakery_id)));
create policy radar_messages_owner on public.radar_messages for all
  using ((select private.owns_bakery(bakery_id))) with check ((select private.owns_bakery(bakery_id)));

-- Cron propio (cada hora, minuto 17): arma los informes que tocan, de a pocos negocios por pasada.
select cron.schedule(
  'radar-semanal',
  '17 * * * *',
  $$select net.http_post(
    url := 'https://hakkiraapp.com.ar/api/cron/radar',
    headers := jsonb_build_object('Content-Type','application/json','Authorization','Bearer ' || (select decrypted_secret from vault.decrypted_secrets where name='cocina_cron_secret')),
    body := '{}'::jsonb,
    timeout_milliseconds := 55000
  );$$
);
