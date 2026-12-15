-- Pruebas de la base de datos. Corren dentro de una transacción que se
-- deshace al final, así que no dejan datos.
--   psql "$DB_URL" -v ON_ERROR_STOP=1 -q -o /dev/null -f tests/db_test.sql
begin;

create function pg_temp.igual(obtenido anyelement, esperado anyelement, que text)
returns void language plpgsql as $$
begin
  if obtenido is distinct from esperado then
    raise exception 'FALLA %: se esperaba %, llegó %', que, esperado, obtenido;
  end if;
  raise notice 'ok  %', que;
end $$;

update public.config set ingreso_mensual = 1000000, porcentaje_libre = 0.20,
                         porcentaje_libre_extra = null, umbral_hormiga = 10000;
delete from public.gastos;
delete from public.ingresos;

-- 1. Mes vacío: 200 aunque no haya nada, con ceros y 14 días en 0.
select pg_temp.igual(
  public.resumen_mes('2026-12-14 21:00:00-03'),
  '{"mes":"2026-12","dia":14,"dias_mes":31,"libre_mes":200000,"gastado_libre":0,
    "hormiga":{"total":0,"veces":0},"por_categoria":[],
    "ultimos_14_dias":[{"fecha":"2026-12-01","total":0},{"fecha":"2026-12-02","total":0},
      {"fecha":"2026-12-03","total":0},{"fecha":"2026-12-04","total":0},
      {"fecha":"2026-12-05","total":0},{"fecha":"2026-12-06","total":0},
      {"fecha":"2026-12-07","total":0},{"fecha":"2026-12-08","total":0},
      {"fecha":"2026-12-09","total":0},{"fecha":"2026-12-10","total":0},
      {"fecha":"2026-12-11","total":0},{"fecha":"2026-12-12","total":0},
      {"fecha":"2026-12-13","total":0},{"fecha":"2026-12-14","total":0}]}'::jsonb,
  'mes vacío');

-- 2. registrar_lote inserta todo con el mismo lote y devuelve el resumen.
select pg_temp.igual(
  (public.registrar_lote('gasté 4500 en sushi y 2 lucas en un café',
    '[{"monto":4500,"categoria":"comida","descripcion":"sushi"},
      {"monto":2000,"categoria":"café","descripcion":"café"}]', '[]')
   -> 'resumen' ->> 'gastado_libre')::int,
  6500, 'registrar_lote devuelve el gastado del mes');
select pg_temp.igual((select count(distinct lote_id)::int from public.gastos), 1, 'un solo lote');

-- 3. Hormiga: categoría hormiga y monto bajo el umbral.
select pg_temp.igual(
  (select array_agg(descripcion order by descripcion) from public.gastos where es_hormiga),
  array['café'], 'el sushi no es hormiga y el café sí');
insert into public.gastos (texto_original, monto, categoria, descripcion, lote_id)
values ('x', 10000, 'ocio', 'cine', gen_random_uuid()),   -- igual al umbral: no
       ('x', 9999, 'transporte', 'uber', gen_random_uuid()); -- bajo el umbral: sí
select pg_temp.igual(
  (select array_agg(descripcion order by descripcion) from public.gastos where es_hormiga),
  array['café', 'uber'], 'umbral estricto (menor que)');
delete from public.gastos where texto_original = 'x';

-- 4. Bordes del mes en hora de Chile, no UTC.
delete from public.gastos;
insert into public.gastos (texto_original, monto, categoria, descripcion, lote_id, creado_en)
values ('borde', 1000, 'otros', 'último minuto de noviembre', gen_random_uuid(), '2026-11-30 23:59:00-03'),
       ('borde', 3000, 'otros', 'primer minuto de diciembre', gen_random_uuid(), '2026-12-01 00:01:00-03');
select pg_temp.igual(
  (public.resumen_mes('2026-12-14 21:00:00-03') ->> 'gastado_libre')::int,
  3000, 'el 30/11 23:59 de Chile no cuenta en diciembre (en UTC ya es 1/12)');
select pg_temp.igual(
  public.resumen_mes('2026-12-14 21:00:00-03') -> 'ultimos_14_dias' -> 0,
  '{"fecha":"2026-12-01","total":3000}'::jsonb, 'el gasto del 1/12 cae en su día');
select pg_temp.igual(
  (public.resumen_mes('2026-12-15 02:30:00+00') ->> 'dia')::int,
  14, 'a las 23:30 del 14 en Chile sigue siendo día 14');
delete from public.gastos where texto_original = 'borde';

-- 5. Ingresos: mesada + práctica nunca bajan del estimado; los extra suman.
select public.registrar_lote('me llegó la mesada', '[]',
  '[{"monto":300000,"tipo":"mesada","descripcion":"mesada"}]');
select pg_temp.igual((public.resumen_mes() ->> 'libre_mes')::int, 200000,
  'con solo la mesada (menos que el estimado) se usa el estimado');
select public.registrar_lote('me pagaron la práctica', '[]',
  '[{"monto":800000,"tipo":"practica","descripcion":"práctica"}]');
select pg_temp.igual((public.resumen_mes() ->> 'libre_mes')::int, 220000,
  'mesada + práctica (1.100.000) supera el estimado');
select public.registrar_lote('pituto', '[]',
  '[{"monto":50000,"tipo":"extra","descripcion":"pituto"}]');
select pg_temp.igual((public.resumen_mes() ->> 'libre_mes')::int, 230000,
  'el extra suma con porcentaje_libre');
update public.config set porcentaje_libre_extra = 1;
select pg_temp.igual((public.resumen_mes() ->> 'libre_mes')::int, 270000,
  'con porcentaje_libre_extra = 1 el extra va entero a lo libre');

-- 6. Deshacer borra el último dictado completo.
select public.registrar_lote('dos cosas',
  '[{"monto":1500,"categoria":"snacks","descripcion":"chocolate"},
    {"monto":800,"categoria":"transporte","descripcion":"micro"}]', '[]');
-- creado_en = now() es igual en toda la transacción: se separa a mano el orden
update public.gastos set creado_en = now() + interval '1 second' where texto_original = 'dos cosas';
select pg_temp.igual(
  public.deshacer_ultimo() - 'resumen',
  '{"gastos":[{"descripcion":"chocolate","monto":1500},{"descripcion":"micro","monto":800}],
    "ingresos":[]}'::jsonb,
  'deshacer devuelve lo borrado');
select pg_temp.igual((select count(*)::int from public.gastos where texto_original = 'dos cosas'), 0,
  'deshacer borró los dos gastos del dictado');
delete from public.gastos;
delete from public.ingresos;
select pg_temp.igual(public.deshacer_ultimo(), null::jsonb, 'nada que deshacer devuelve null');

-- 7. Sin acceso para anon ni authenticated.
create function pg_temp.sin_acceso(rol text, sentencia text)
returns void language plpgsql as $$
begin
  execute format('set local role %I', rol);
  begin
    execute sentencia;
    reset role;
    raise exception 'FALLA %: % pudo ejecutar: %', 'permisos', rol, sentencia;
  exception when insufficient_privilege then
    reset role;
    raise notice 'ok  % no puede: %', rol, sentencia;
  end;
end $$;
grant execute on function pg_temp.sin_acceso(text, text) to anon, authenticated;
select pg_temp.sin_acceso('anon', 'select * from public.gastos');
select pg_temp.sin_acceso('anon', 'select public.resumen_mes()');
select pg_temp.sin_acceso('anon', 'select public.deshacer_ultimo()');
select pg_temp.sin_acceso('authenticated', 'select * from public.ingresos');
select pg_temp.sin_acceso('authenticated', 'update public.config set umbral_hormiga = 1');
select pg_temp.sin_acceso('authenticated', $q$select public.registrar_lote('x', '[]', '[]')$q$);

rollback;
