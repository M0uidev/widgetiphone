-- Funciones que usan las Edge Functions. Todas calculan el mes y los días en
-- hora de Chile (America/Santiago), no en UTC.

-- ---------------------------------------------------------------------------
-- resumen_mes: solo totales, nunca el detalle de cada compra
-- ---------------------------------------------------------------------------
create function public.resumen_mes(p_ahora timestamptz default now())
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
  v_cfg       public.config;
  v_pct       numeric;
  v_pct_extra numeric;
  v_fijo      bigint;
  v_extra     bigint;
  v_gastado   bigint;
  v_hormiga   jsonb;
  v_categoria jsonb;
  v_dias      jsonb;
begin
  select * into v_cfg from public.config c where c.id;
  v_pct       := coalesce(v_cfg.porcentaje_libre, 0.20);
  v_pct_extra := coalesce(v_cfg.porcentaje_libre_extra, v_pct);

  -- Ingresos del mes. Mesada + práctica nunca bajan de ingreso_mensual
  -- (el estimado), para que el widget no parta en $0 antes de que llegue la plata.
  select coalesce(sum(i.monto) filter (where i.tipo in ('mesada', 'practica')), 0),
         coalesce(sum(i.monto) filter (where i.tipo = 'extra'), 0)
    into v_fijo, v_extra
    from public.ingresos i
   where i.creado_en >= v_desde and i.creado_en < v_hasta;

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

  -- Siempre 14 días (hasta hoy inclusive), con 0 en los días sin gastos.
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
    'libre_mes',       round(greatest(v_fijo, coalesce(v_cfg.ingreso_mensual, 0)) * v_pct
                             + v_extra * v_pct_extra)::bigint,
    'gastado_libre',   v_gastado,
    'hormiga',         v_hormiga,
    'por_categoria',   v_categoria,
    'ultimos_14_dias', v_dias);
end;
$$;

-- ---------------------------------------------------------------------------
-- registrar_lote: inserta todo lo de un dictado en una sola transacción
-- p_gastos:   [{"monto": 4500, "categoria": "comida", "descripcion": "sushi"}]
-- p_ingresos: [{"monto": 150000, "tipo": "mesada", "descripcion": "mesada"}]
-- ---------------------------------------------------------------------------
create function public.registrar_lote(p_texto text, p_gastos jsonb, p_ingresos jsonb)
returns jsonb
language plpgsql
set search_path = ''
as $$
declare
  v_lote uuid := gen_random_uuid();
begin
  p_gastos   := coalesce(p_gastos, '[]'::jsonb);
  p_ingresos := coalesce(p_ingresos, '[]'::jsonb);
  if jsonb_array_length(p_gastos) + jsonb_array_length(p_ingresos) = 0 then
    raise exception 'registrar_lote: no hay movimientos';
  end if;

  insert into public.gastos (texto_original, monto, categoria, descripcion, lote_id)
  select p_texto, (e.v ->> 'monto')::integer, e.v ->> 'categoria', e.v ->> 'descripcion', v_lote
    from jsonb_array_elements(p_gastos) as e(v);

  insert into public.ingresos (texto_original, monto, tipo, descripcion, lote_id)
  select p_texto, (e.v ->> 'monto')::integer, e.v ->> 'tipo', e.v ->> 'descripcion', v_lote
    from jsonb_array_elements(p_ingresos) as e(v);

  return jsonb_build_object('lote_id', v_lote, 'resumen', public.resumen_mes());
end;
$$;

-- ---------------------------------------------------------------------------
-- deshacer_ultimo: borra el último dictado completo (gastos e ingresos).
-- Devuelve null si no hay nada que deshacer.
-- ---------------------------------------------------------------------------
create function public.deshacer_ultimo()
returns jsonb
language plpgsql
set search_path = ''
as $$
declare
  v_lote     uuid;
  v_gastos   jsonb;
  v_ingresos jsonb;
begin
  select t.lote_id into v_lote
    from (select g.lote_id, g.creado_en from public.gastos g where g.origen = 'atajo'
          union all
          select i.lote_id, i.creado_en from public.ingresos i where i.origen = 'atajo') t
   order by t.creado_en desc
   limit 1;

  if v_lote is null then
    return null;
  end if;

  with borrados as (
    delete from public.gastos g where g.lote_id = v_lote
    returning g.descripcion, g.monto, g.creado_en)
  select coalesce(jsonb_agg(jsonb_build_object('descripcion', b.descripcion, 'monto', b.monto)
                            order by b.creado_en), '[]'::jsonb)
    into v_gastos from borrados b;

  with borrados as (
    delete from public.ingresos i where i.lote_id = v_lote
    returning i.descripcion, i.monto, i.creado_en)
  select coalesce(jsonb_agg(jsonb_build_object('descripcion', b.descripcion, 'monto', b.monto)
                            order by b.creado_en), '[]'::jsonb)
    into v_ingresos from borrados b;

  return jsonb_build_object(
    'gastos', v_gastos, 'ingresos', v_ingresos, 'resumen', public.resumen_mes());
end;
$$;

-- Solo el service role puede ejecutarlas.
revoke all on function public.resumen_mes(timestamptz)          from public, anon, authenticated;
revoke all on function public.registrar_lote(text, jsonb, jsonb) from public, anon, authenticated;
revoke all on function public.deshacer_ultimo()                  from public, anon, authenticated;
grant execute on function public.resumen_mes(timestamptz)          to service_role;
grant execute on function public.registrar_lote(text, jsonb, jsonb) to service_role;
grant execute on function public.deshacer_ultimo()                  to service_role;
