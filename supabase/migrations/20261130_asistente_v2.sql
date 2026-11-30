-- Asistente IA v2: toma pedidos en el chat, memoria por cliente y aprendizaje desde chats viejos.

-- Los pedidos que arma el asistente quedan marcados con su propio canal.
alter table public.orders drop constraint if exists orders_channel_check;
alter table public.orders add constraint orders_channel_check
  check (channel = any (array['web', 'whatsapp', 'manual', 'suscripcion', 'asistente']));

-- visitor_id: identificador que guarda el navegador del cliente (para reconocerlo cuando vuelve).
-- order_draft: el pedido que se está armando en la charla. order_id: el pedido que se creó desde la charla.
alter table public.assistant_conversations
  add column if not exists visitor_id text check (char_length(visitor_id) <= 64),
  add column if not exists order_draft jsonb,
  add column if not exists order_id uuid references public.orders(id) on delete set null;
create index if not exists assistant_conversations_visitor_idx on public.assistant_conversations (bakery_id, visitor_id);

-- Memoria por cliente. key: 'v:<visitor_id>' (mismo navegador) o 'tel:<teléfono normalizado>'.
-- facts: datos cortos para recordar (preferencias, alergias, ocasiones). Los datos personales
-- (dirección) solo se guardan con la clave del navegador, nunca con la del teléfono.
create table if not exists public.assistant_memory (
  id uuid primary key default gen_random_uuid(),
  bakery_id uuid not null references public.bakeries(id) on delete cascade,
  key text not null check (char_length(key) between 3 and 80),
  name text check (char_length(name) <= 80),
  facts jsonb not null default '[]'::jsonb,
  updated_at timestamptz not null default now(),
  unique (bakery_id, key)
);

-- Preguntas y respuestas que la IA sacó de chats viejos, esperando que el dueño las apruebe.
create table if not exists public.assistant_proposals (
  id uuid primary key default gen_random_uuid(),
  bakery_id uuid not null references public.bakeries(id) on delete cascade,
  question text not null check (char_length(question) between 1 and 300),
  answer text not null check (char_length(answer) between 1 and 1000),
  source text not null default 'whatsapp' check (source in ('whatsapp', 'charlas', 'texto')),
  created_at timestamptz not null default now()
);
create index if not exists assistant_proposals_bakery_idx on public.assistant_proposals (bakery_id, created_at desc);

alter table public.assistant_memory enable row level security;
alter table public.assistant_proposals enable row level security;
create policy assistant_memory_owner on public.assistant_memory for all
  using ((select private.owns_bakery(bakery_id))) with check ((select private.owns_bakery(bakery_id)));
create policy assistant_proposals_owner on public.assistant_proposals for all
  using ((select private.owns_bakery(bakery_id))) with check ((select private.owns_bakery(bakery_id)));
