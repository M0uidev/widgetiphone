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

update public.config set umbral_hormiga = 10000;
-- 200.000 libres desde el día 1: mesada esperada 200.000 al 100%
update public.fuentes_ingreso set monto_esperado = 200000 where tipo = 'mesada';
update public.fuentes_ingreso set monto_esperado = 500000 where tipo = 'practica';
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

-- 5. Ingresos: cada fuente con su porcentaje y el esperado como piso.
-- (el resumen se pide en diciembre de 2026 y en enero de 2027)
create function pg_temp.libre(p_ahora timestamptz) returns int language sql as
  $$ select (public.resumen_mes(p_ahora) ->> 'libre_mes')::int $$;

select pg_temp.igual(pg_temp.libre('2026-12-14 12:00-03'), 200000,
  'diciembre: solo la mesada esperada (la práctica parte en enero)');
select pg_temp.igual(pg_temp.libre('2027-01-05 12:00-03'), 300000,
  'enero: mesada 200.000 al 100% + práctica esperada 500.000 al 20%');
select pg_temp.igual(pg_temp.libre('2028-07-05 12:00-04'), 200000,
  'julio 2028: la práctica ya terminó');

insert into public.ingresos (texto_original, monto, tipo, descripcion, lote_id, creado_en)
values ('x', 250000, 'mesada', 'mesada', gen_random_uuid(), '2026-12-10 12:00-03');
select pg_temp.igual(pg_temp.libre('2026-12-14 12:00-03'), 250000,
  'mesada recibida mayor que la esperada: se usa la recibida');

-- Si llega menos que lo esperado (líquido < bruto), manda lo que llegó.
insert into public.ingresos (texto_original, monto, tipo, descripcion, lote_id, creado_en)
values ('x', 380000, 'practica', 'práctica', gen_random_uuid(), '2027-02-02 10:00-03');
select pg_temp.igual(pg_temp.libre('2027-02-10 12:00-03'), 276000,
  'febrero: mesada esperada 200.000 + 20% de 380.000 recibidos (no de 500.000 esperados)');
delete from public.ingresos where creado_en >= '2027-02-01';

insert into public.ingresos (texto_original, monto, tipo, descripcion, lote_id, creado_en)
values ('x', 50000, 'extra', 'pituto', gen_random_uuid(), '2026-12-11 12:00-03');
select pg_temp.igual(pg_temp.libre('2026-12-14 12:00-03'), 260000,
  'el extra suma al 20%');

-- La práctica "del 1" llega el 30 de diciembre: cuenta para enero, no para diciembre.
insert into public.ingresos (texto_original, monto, tipo, descripcion, lote_id, creado_en)
values ('x', 520000, 'practica', 'práctica', gen_random_uuid(), '2026-12-30 10:00-03');
select pg_temp.igual(
  (select to_char(mes, 'YYYY-MM') from public.ingresos where tipo = 'practica'), '2027-01',
  'práctica recibida el 30/12 se imputa a enero');
select pg_temp.igual(pg_temp.libre('2026-12-31 12:00-03'), 260000,
  'diciembre no cambia');
select pg_temp.igual(pg_temp.libre('2027-01-05 12:00-03'), 304000,
  'enero: mesada esperada 200.000 + 20% de la práctica recibida (520.000)');

-- El extra que llega el 30 cuenta en el mes en que llega.
insert into public.ingresos (texto_original, monto, tipo, descripcion, lote_id, creado_en)
values ('x', 10000, 'extra', 'venta', gen_random_uuid(), '2026-12-30 10:00-03');
select pg_temp.igual(
  (select to_char(mes, 'YYYY-MM') from public.ingresos where descripcion = 'venta'), '2026-12',
  'un extra del 30/12 cuenta en diciembre');

-- registrar_lote dice cuánto pasar a ahorro.
select pg_temp.igual(
  public.registrar_lote('me pagaron 20 lucas por un pituto', '[]',
    '[{"monto":20000,"tipo":"extra","descripcion":"pituto"}]') -> 'ingresos' -> 0 -> 'a_ahorro',
  '16000'::jsonb, 'de un extra de 20.000 pasan 16.000 a ahorro');
delete from public.ingresos;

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
select pg_temp.sin_acceso('anon', 'select * from public.fuentes_ingreso');
select pg_temp.sin_acceso('authenticated', 'update public.config set umbral_hormiga = 1');
select pg_temp.sin_acceso('authenticated', $q$select public.registrar_lote('x', '[]', '[]')$q$);

rollback;
