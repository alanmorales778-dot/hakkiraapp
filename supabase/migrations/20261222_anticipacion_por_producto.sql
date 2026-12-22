-- Días de anticipación propios de un producto (null = los del negocio). Nunca baja los del negocio.
alter table public.products add column if not exists min_days_ahead integer check (min_days_ahead is null or min_days_ahead between 1 and 365);
