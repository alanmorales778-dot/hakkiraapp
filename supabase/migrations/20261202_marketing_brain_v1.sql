-- Marketing IA: memoria que aprende todos los días.
-- Resultado de cada publicación (calificación del dueño + números que carga si quiere),
-- memoria por negocio (reglas aprendidas, hallazgos, rendimiento) y promedios anónimos por rubro.

alter table public.marketing_items
  add column if not exists rating smallint check (rating between 1 and 3),
  add column if not exists rated_at timestamptz,
  add column if not exists metrics jsonb not null default '{}'::jsonb;

create table if not exists public.marketing_brain (
  bakery_id uuid primary key references public.bakeries(id) on delete cascade,
  rules jsonb not null default '[]'::jsonb,      -- [{id, texto, tipo, origen: 'aprendida'|'dueño', evidencia, desde}]
  insights jsonb not null default '[]'::jsonb,   -- hallazgos de rendimiento y gusto, ya redactados
  stats jsonb not null default '{}'::jsonb,      -- tablas por dimensión, tendencia y mejores ganchos
  distilled_at timestamptz,                      -- última vez que la IA resumió correcciones en reglas
  computed_on date,                              -- último día en que se recalculó
  weekly_on date,                                -- último aviso semanal
  updated_at timestamptz not null default now()
);
alter table public.marketing_brain enable row level security;
drop policy if exists marketing_brain_owner on public.marketing_brain;
create policy marketing_brain_owner on public.marketing_brain for all to authenticated
  using ((select private.owns_bakery(bakery_id))) with check ((select private.owns_bakery(bakery_id)));

-- Promedios anónimos por rubro (solo con 3 o más negocios): arranque en frío para negocios nuevos.
create table if not exists public.marketing_rubro_stats (
  rubro text not null,
  dim text not null,
  value text not null,
  n integer not null,
  businesses integer not null,
  score numeric not null,
  updated_at timestamptz not null default now(),
  primary key (rubro, dim, value)
);
alter table public.marketing_rubro_stats enable row level security; -- sin políticas: solo el servidor
