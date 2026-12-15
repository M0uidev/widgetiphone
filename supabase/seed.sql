-- Solo para desarrollo local (supabase start / supabase db reset).
-- En producción configura tus montos con el UPDATE del README.
update public.fuentes_ingreso set monto_esperado = 150000 where tipo = 'mesada';
update public.fuentes_ingreso set monto_esperado = 500000 where tipo = 'practica';
update public.config set umbral_hormiga = 10000;
