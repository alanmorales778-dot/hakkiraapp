-- Mails de arranque ya mandados a cada negocio (ej. 'productos', 'link'), para no repetirlos.
alter table public.bakeries add column if not exists activation_nudges text[] not null default '{}';
