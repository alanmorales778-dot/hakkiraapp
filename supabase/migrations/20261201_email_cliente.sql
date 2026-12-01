-- Email opcional del cliente en cada pedido, para mandarle la confirmación por mail.
alter table public.orders add column if not exists customer_email text;
alter table public.orders drop constraint if exists orders_customer_email_len;
alter table public.orders add constraint orders_customer_email_len check (customer_email is null or char_length(customer_email) <= 160);
