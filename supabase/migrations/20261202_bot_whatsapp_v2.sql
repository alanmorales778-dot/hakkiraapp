-- Bot de WhatsApp v2: el Asistente IA atiende también por WhatsApp (número propio o el compartido de HakkiraApp),
-- recordatorio automático del día antes, recuperación de charlas sin cerrar y entrenamiento continuo.

-- Charlas de WhatsApp en las mismas tablas del Asistente
alter table public.assistant_conversations drop constraint if exists assistant_conversations_channel_check;
alter table public.assistant_conversations add constraint assistant_conversations_channel_check
  check (channel = any (array['catalogo', 'prueba', 'whatsapp']));
alter table public.assistant_conversations
  add column if not exists wa_last_in_at timestamptz,   -- último mensaje del cliente por WhatsApp (ventana de 24 h)
  add column if not exists nudged_at timestamptz,       -- ya se le recordó el pedido sin confirmar
  add column if not exists reviewed_at timestamptz;     -- el entrenador diario ya la revisó
create index if not exists assistant_conversations_phone_idx on public.assistant_conversations (bakery_id, channel, customer_phone, last_message_at desc);
create index if not exists assistant_conversations_draft_idx on public.assistant_conversations (last_message_at) where order_draft is not null and order_id is null;

-- Número compartido de HakkiraApp
alter table public.bakeries add column if not exists wa_shared boolean not null default false;
create table if not exists public.wa_routes (
  phone text primary key check (char_length(phone) <= 40),
  bakery_id uuid not null references public.bakeries(id) on delete cascade,
  updated_at timestamptz not null default now()
);
create index if not exists wa_routes_bakery_idx on public.wa_routes (bakery_id);

-- Mensajes ya procesados (Meta reintenta los avisos)
create table if not exists public.wa_seen (
  id text primary key check (char_length(id) <= 200),
  at timestamptz not null default now()
);

-- Recordatorio automático del día antes
alter table public.orders add column if not exists reminder_sent_at timestamptz;
alter table public.bakeries add column if not exists auto_reminder boolean not null default true;

-- Entrenamiento continuo
-- Lecciones de estilo que el entrenador saca de las charlas (y de las correcciones del dueño). Se aplican solas;
-- el dueño las ve y las puede borrar en «Entrenar». Nunca traen datos (precios, políticas): eso es assistant_knowledge.
create table if not exists public.assistant_lessons (
  id uuid primary key default gen_random_uuid(),
  bakery_id uuid not null references public.bakeries(id) on delete cascade,
  kind text not null default 'estilo' check (kind in ('estilo', 'correccion')),
  text text not null check (char_length(text) between 3 and 300),
  evidence text check (char_length(evidence) <= 400),
  active boolean not null default true,
  created_at timestamptz not null default now()
);
create index if not exists assistant_lessons_bakery_idx on public.assistant_lessons (bakery_id, active, created_at desc);

-- Correcciones: el dueño marca una respuesta de la IA y escribe cómo debió ser.
create table if not exists public.assistant_feedback (
  id uuid primary key default gen_random_uuid(),
  bakery_id uuid not null references public.bakeries(id) on delete cascade,
  message_id uuid references public.assistant_messages(id) on delete set null,
  customer_text text check (char_length(customer_text) <= 600),
  bad_text text check (char_length(bad_text) <= 2000),
  better_text text not null check (char_length(better_text) between 1 and 1000),
  processed boolean not null default false,
  created_at timestamptz not null default now()
);
create index if not exists assistant_feedback_bakery_idx on public.assistant_feedback (bakery_id, processed);
create index if not exists assistant_feedback_message_idx on public.assistant_feedback (message_id);

-- Estado del entrenador por negocio (una revisión por día)
create table if not exists public.assistant_reviews (
  bakery_id uuid primary key references public.bakeries(id) on delete cascade,
  reviewed_on date,
  stats jsonb not null default '{}'::jsonb,
  history jsonb not null default '[]'::jsonb,
  updated_at timestamptz not null default now()
);

-- Preguntas que hacen los clientes de cada rubro (anónimas, sin datos de negocios ni clientes)
create table if not exists public.assistant_rubro_faqs (
  rubro text not null check (char_length(rubro) <= 30),
  question text not null check (char_length(question) between 3 and 200),
  norm text not null check (char_length(norm) <= 200),
  count integer not null default 1,
  businesses integer not null default 1,
  updated_at timestamptz not null default now(),
  primary key (rubro, norm)
);

alter table public.assistant_proposals drop constraint if exists assistant_proposals_source_check;
alter table public.assistant_proposals add constraint assistant_proposals_source_check
  check (source = any (array['whatsapp', 'charlas', 'texto', 'revision', 'correccion']));
alter table public.assistant_knowledge drop constraint if exists assistant_knowledge_source_check;
alter table public.assistant_knowledge add constraint assistant_knowledge_source_check
  check (source = any (array['manual', 'aprendida', 'nota', 'correccion']));

alter table public.wa_routes enable row level security;
alter table public.wa_seen enable row level security;
alter table public.assistant_lessons enable row level security;
alter table public.assistant_feedback enable row level security;
alter table public.assistant_reviews enable row level security;
alter table public.assistant_rubro_faqs enable row level security;

create policy assistant_lessons_owner on public.assistant_lessons for all
  using ((select private.owns_bakery(bakery_id))) with check ((select private.owns_bakery(bakery_id)));
create policy assistant_feedback_owner on public.assistant_feedback for all
  using ((select private.owns_bakery(bakery_id))) with check ((select private.owns_bakery(bakery_id)));
create policy assistant_reviews_owner on public.assistant_reviews for select
  using ((select private.owns_bakery(bakery_id)));
create policy assistant_rubro_faqs_read on public.assistant_rubro_faqs for select to authenticated using (true);
