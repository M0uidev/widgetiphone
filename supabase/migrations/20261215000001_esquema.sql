-- Esquema base: configuración, gastos e ingresos.
-- Todo vive en `public`, con RLS activado y sin políticas: solo el service role
-- (las Edge Functions) puede leer y escribir.

-- ---------------------------------------------------------------------------
-- config: una sola fila
-- ---------------------------------------------------------------------------
create table public.config (
  id                     boolean primary key default true check (id),
  -- Ingreso fijo esperado del mes (mesada + práctica). Se usa como piso
  -- mientras no hayas anotado esos ingresos en el mes.
  ingreso_mensual        integer not null default 0 check (ingreso_mensual >= 0),
  -- Fracción del ingreso que es "plata libre".
  porcentaje_libre       numeric(4, 3) not null default 0.20
                           check (porcentaje_libre >= 0 and porcentaje_libre <= 1),
  -- Fracción de los pagos extra que pasa a plata libre.
  -- null = usar porcentaje_libre.
  porcentaje_libre_extra numeric(4, 3)
                           check (porcentaje_libre_extra >= 0 and porcentaje_libre_extra <= 1),
  -- Un gasto de categoría hormiga es hormiga si monto < umbral_hormiga.
  umbral_hormiga         integer not null default 10000 check (umbral_hormiga >= 0)
);

insert into public.config (id) values (true) on conflict do nothing;

-- ---------------------------------------------------------------------------
-- gastos
-- ---------------------------------------------------------------------------
create table public.gastos (
  id             uuid primary key default gen_random_uuid(),
  creado_en      timestamptz not null default now(),
  texto_original text not null,
  monto          integer not null check (monto > 0),
  categoria      text not null check (categoria in (
                   'comida', 'café', 'snacks', 'delivery', 'transporte', 'supermercado',
                   'suscripciones', 'salud', 'ocio', 'ropa', 'hogar', 'otros')),
  descripcion    text not null,
  es_hormiga     boolean not null default false,
  -- Todos los movimientos de un mismo dictado comparten lote_id (para deshacer).
  lote_id        uuid not null,
  -- Preparado para importar cartolas más adelante sin duplicar.
  origen         text not null default 'atajo' check (origen in ('atajo', 'cartola')),
  ref_externa    text unique
);

create index gastos_creado_en_idx on public.gastos (creado_en desc);
create index gastos_lote_id_idx on public.gastos (lote_id);

-- ---------------------------------------------------------------------------
-- ingresos: mesada, pago de la práctica y pagos extra
-- ---------------------------------------------------------------------------
create table public.ingresos (
  id             uuid primary key default gen_random_uuid(),
  creado_en      timestamptz not null default now(),
  texto_original text not null,
  monto          integer not null check (monto > 0),
  tipo           text not null check (tipo in ('mesada', 'practica', 'extra')),
  descripcion    text not null,
  lote_id        uuid not null,
  origen         text not null default 'atajo' check (origen in ('atajo', 'cartola')),
  ref_externa    text unique
);

create index ingresos_creado_en_idx on public.ingresos (creado_en desc);
create index ingresos_lote_id_idx on public.ingresos (lote_id);

-- ---------------------------------------------------------------------------
-- es_hormiga: se calcula al insertar o al cambiar monto/categoría
-- ---------------------------------------------------------------------------
create function public.calcular_es_hormiga()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.es_hormiga :=
    new.categoria in ('café', 'snacks', 'delivery', 'transporte', 'ocio')
    and new.monto < coalesce((select c.umbral_hormiga from public.config c where c.id), 10000);
  return new;
end;
$$;

create trigger gastos_es_hormiga
  before insert or update of monto, categoria on public.gastos
  for each row execute function public.calcular_es_hormiga();

-- ---------------------------------------------------------------------------
-- Seguridad: RLS sin políticas y sin privilegios para anon/authenticated
-- ---------------------------------------------------------------------------
alter table public.config   enable row level security;
alter table public.gastos   enable row level security;
alter table public.ingresos enable row level security;

revoke all on table public.config, public.gastos, public.ingresos from anon, authenticated;
grant all on table public.config, public.gastos, public.ingresos to service_role;

revoke all on function public.calcular_es_hormiga() from public, anon, authenticated;
