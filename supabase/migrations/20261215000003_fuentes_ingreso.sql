-- Cada fuente de ingreso tiene su propio porcentaje de plata libre:
--   mesada   100% libre
--   práctica  20% libre, el resto a ahorro. Se espera durante 18 meses.
--   extra     20% libre, el resto a ahorro
-- Reemplaza a config.ingreso_mensual / porcentaje_libre / porcentaje_libre_extra.

create table public.fuentes_ingreso (
  tipo             text primary key check (tipo in ('mesada', 'practica', 'extra')),
  porcentaje_libre numeric(4, 3) not null
                     check (porcentaje_libre >= 0 and porcentaje_libre <= 1),
  -- Lo que esperas recibir al mes. Sirve de piso mientras no llegue la plata,
  -- para que el widget no parta el mes en $0.
  monto_esperado   integer not null default 0 check (monto_esperado >= 0),
  -- Primer y último mes en que se espera (primer día del mes). null = sin límite.
  desde            date check (desde = date_trunc('month', desde)::date),
  hasta            date check (hasta = date_trunc('month', hasta)::date),
  check (desde is null or hasta is null or desde <= hasta)
);

insert into public.fuentes_ingreso (tipo, porcentaje_libre, monto_esperado, desde, hasta) values
  ('mesada',   1.00, 0, null,         null),
  -- Primer pago cerca del 1 de enero de 2027; 18 pagos, hasta junio de 2028.
  ('practica', 0.20, 0, '2027-01-01', '2028-06-01'),
  ('extra',    0.20, 0, null,         null);

alter table public.fuentes_ingreso enable row level security;
revoke all on table public.fuentes_ingreso from anon, authenticated;
grant all on table public.fuentes_ingreso to service_role;

alter table public.config
  drop column ingreso_mensual,
  drop column porcentaje_libre,
  drop column porcentaje_libre_extra;

-- ---------------------------------------------------------------------------
-- ingresos.mes: el mes al que corresponde la plata
-- La mesada o la práctica que llegan en los últimos 5 días del mes cuentan
-- para el mes siguiente (un pago "del 1" que llega el 30 es plata de enero).
-- Los extra cuentan en el mes en que llegan.
-- ---------------------------------------------------------------------------
alter table public.ingresos add column mes date
  check (mes = date_trunc('month', mes)::date);

create function public.calcular_mes_ingreso()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  v_dia    date;
  v_ini    date;
  v_ultimo date;
begin
  if new.mes is null then
    v_dia    := (new.creado_en at time zone 'America/Santiago')::date;
    v_ini    := date_trunc('month', v_dia)::date;
    v_ultimo := (v_ini + interval '1 month' - interval '1 day')::date;
    if new.tipo in ('mesada', 'practica') and v_dia > v_ultimo - 5 then
      new.mes := (v_ini + interval '1 month')::date;
    else
      new.mes := v_ini;
    end if;
  end if;
  return new;
end;
$$;

create trigger ingresos_mes
  before insert on public.ingresos
  for each row execute function public.calcular_mes_ingreso();

update public.ingresos
   set mes = date_trunc('month', creado_en at time zone 'America/Santiago')::date
 where mes is null;
alter table public.ingresos alter column mes set not null;
create index ingresos_mes_idx on public.ingresos (mes);

revoke all on function public.calcular_mes_ingreso() from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- resumen_mes: libre_mes ahora suma fuente por fuente
--   libre_mes = Σ max(recibido en el mes, esperado si la fuente está activa) × porcentaje
-- ---------------------------------------------------------------------------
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
  select coalesce(sum(round(
           greatest(
             coalesce(r.total, 0),
             case when (f.desde is null or v_mes_ini >= f.desde)
                   and (f.hasta is null or v_mes_ini <= f.hasta)
                  then f.monto_esperado else 0 end)
           * f.porcentaje_libre)), 0)
    into v_libre
    from public.fuentes_ingreso f
    left join (select i.tipo, sum(i.monto) as total
                 from public.ingresos i
                where i.mes = v_mes_ini
                group by i.tipo) r on r.tipo = f.tipo;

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

-- ---------------------------------------------------------------------------
-- registrar_lote: ahora también devuelve, por ingreso, el mes al que se
-- imputó y cuánto pasar a ahorro (monto − la parte libre).
-- ---------------------------------------------------------------------------
create or replace function public.registrar_lote(p_texto text, p_gastos jsonb, p_ingresos jsonb)
returns jsonb
language plpgsql
set search_path = ''
as $$
declare
  v_lote     uuid := gen_random_uuid();
  v_ingresos jsonb;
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

  select coalesce(jsonb_agg(jsonb_build_object(
           'descripcion', i.descripcion,
           'monto',       i.monto,
           'tipo',        i.tipo,
           'mes',         to_char(i.mes, 'YYYY-MM'),
           'a_ahorro',    i.monto - round(i.monto * coalesce(f.porcentaje_libre, 1))::integer)
           order by i.id), '[]'::jsonb)
    into v_ingresos
    from public.ingresos i
    left join public.fuentes_ingreso f on f.tipo = i.tipo
   where i.lote_id = v_lote;

  return jsonb_build_object(
    'lote_id', v_lote, 'ingresos', v_ingresos, 'resumen', public.resumen_mes());
end;
$$;
