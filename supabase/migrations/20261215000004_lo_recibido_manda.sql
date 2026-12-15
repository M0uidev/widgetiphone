-- 1. Lo que llega reemplaza a lo esperado (antes se usaba el mayor de los dos).
--    Si la práctica llega líquida por menos que el bruto esperado, el mes usa lo
--    que llegó. Lo esperado solo cuenta mientras esa fuente no haya llegado.
-- 2. Montos esperados: mesada $150.000; práctica $450.000 bruto, 18 pagos
--    de enero 2027 a junio 2028.

update public.fuentes_ingreso set monto_esperado = 150000 where tipo = 'mesada';
update public.fuentes_ingreso
   set monto_esperado = 450000, desde = '2027-01-01', hasta = '2028-06-01'
 where tipo = 'practica';

-- Plata libre de un mes (p_mes = primer día del mes), fuente por fuente:
--   (lo recibido si ya llegó algo, si no lo esperado cuando la fuente está activa) × porcentaje
create function public.libre_del_mes(p_mes date)
returns bigint
language sql
stable
set search_path = ''
as $$
  select coalesce(sum(round(
           coalesce(
             r.total,
             case when (f.desde is null or p_mes >= f.desde)
                   and (f.hasta is null or p_mes <= f.hasta)
                  then f.monto_esperado else 0 end)
           * f.porcentaje_libre)), 0)::bigint
    from public.fuentes_ingreso f
    left join (select i.tipo, sum(i.monto) as total
                 from public.ingresos i
                where i.mes = p_mes
                group by i.tipo) r on r.tipo = f.tipo;
$$;

revoke all on function public.libre_del_mes(date) from public, anon, authenticated;
grant execute on function public.libre_del_mes(date) to service_role;

create or replace function public.resumen_mes(p_ahora timestamptz default now())
returns jsonb
language plpgsql
stable
set search_path = ''
as $$
declare
  v_tz        constant text := 'America/Santiago';
  v_hoy       date := (p_ahora at time zone v_tz)::date;
  v_mes_ini   date := date_trunc('month', v_hoy)::date;
  v_mes_fin   date := (date_trunc('month', v_hoy) + interval '1 month')::date;
  v_desde     timestamptz := v_mes_ini::timestamp at time zone v_tz;
  v_hasta     timestamptz := v_mes_fin::timestamp at time zone v_tz;
  v_libre     bigint;
  v_gastado   bigint;
  v_hormiga   jsonb;
  v_categoria jsonb;
  v_dias      jsonb;
begin
  v_libre := public.libre_del_mes(v_mes_ini);

  select coalesce(sum(g.monto), 0),
         jsonb_build_object(
           'total', coalesce(sum(g.monto) filter (where g.es_hormiga), 0),
           'veces', count(*) filter (where g.es_hormiga))
    into v_gastado, v_hormiga
    from public.gastos g
   where g.creado_en >= v_desde and g.creado_en < v_hasta;

  select coalesce(jsonb_agg(jsonb_build_object(
           'categoria', t.categoria, 'total', t.total, 'veces', t.veces)
           order by t.total desc, t.categoria), '[]'::jsonb)
    into v_categoria
    from (select g.categoria, sum(g.monto) as total, count(*) as veces
            from public.gastos g
           where g.creado_en >= v_desde and g.creado_en < v_hasta
           group by g.categoria) t;

  select jsonb_agg(jsonb_build_object(
           'fecha', to_char(d.dia, 'YYYY-MM-DD'), 'total', coalesce(t.total, 0))
           order by d.dia)
    into v_dias
    from (select v_hoy - n as dia from generate_series(0, 13) n) d
    left join (select (g.creado_en at time zone v_tz)::date as dia, sum(g.monto) as total
                 from public.gastos g
                where g.creado_en >= (v_hoy - 13)::timestamp at time zone v_tz
                  and g.creado_en <  (v_hoy + 1)::timestamp at time zone v_tz
                group by 1) t on t.dia = d.dia;

  return jsonb_build_object(
    'mes',             to_char(v_hoy, 'YYYY-MM'),
    'dia',             extract(day from v_hoy)::int,
    'dias_mes',        v_mes_fin - v_mes_ini,
    'libre_mes',       v_libre,
    'gastado_libre',   v_gastado,
    'hormiga',         v_hormiga,
    'por_categoria',   v_categoria,
    'ultimos_14_dias', v_dias);
end;
$$;
