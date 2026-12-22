-- Carrito: un pedido con varios productos son varias filas de orders con el mismo group_id
-- (el id de la primera). Un pedido de un solo producto tiene group_id null.
alter table public.orders add column if not exists group_id uuid;
create index if not exists orders_group_idx on public.orders (group_id) where group_id is not null;
