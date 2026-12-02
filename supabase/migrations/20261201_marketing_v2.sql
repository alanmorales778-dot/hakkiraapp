-- Identidad visual del Agente de Marketing: estilo tipográfico, paleta, color de marca y usuario de Instagram.
alter table public.marketing_brand
  add column if not exists style text check (style in ('calido','editorial','moderno','audaz','clasico','divertido')),
  add column if not exists palette text check (palette in ('terracota','bosque','noche','frutilla','oceano','limon','lavanda','carbon')),
  add column if not exists color_primary text check (color_primary ~ '^#[0-9A-Fa-f]{6}$'),
  add column if not exists handle text check (char_length(handle) <= 40);
