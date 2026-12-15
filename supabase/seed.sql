-- Solo para desarrollo local (supabase start / supabase db reset).
-- En producción configura tus montos con el UPDATE del README.
update public.config
   set ingreso_mensual = 1000000,
       porcentaje_libre = 0.20,
       porcentaje_libre_extra = null,
       umbral_hormiga = 10000;
