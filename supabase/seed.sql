-- Solo para desarrollo local (supabase start / supabase db reset).
-- Los montos de mesada y práctica ya vienen en las migraciones.
update public.config set umbral_hormiga = 10000;
