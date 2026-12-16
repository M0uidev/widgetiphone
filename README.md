# Finanzas personales: backend

Backend para anotar gastos e ingresos dictados desde un Atajo de iOS. Un intérprete
propio los entiende y categoriza, sin APIs externas, y un widget de iPhone lee el resumen del mes.

- **Supabase**: Postgres y Edge Functions (TypeScript/Deno).
- **Intérprete propio** (`_shared/interprete.ts`): reglas y un diccionario, sin APIs
  externas ni costo por uso. Entiende "lucas", "luca y media", "gambas", "palos", números
  escritos ("cuatro mil quinientos") y varias cosas en una frase. Para enseñarle una
  palabra nueva, agrégala a `DICCIONARIO` y suma un caso en `tests/interprete_test.ts`.
- **Moneda y hora**: CLP y `America/Santiago`. El mes y los días se cortan en hora de
  Chile, con el cambio de horario incluido.

## Endpoints

| Método | Ruta                                | Autenticación         | Responde                          |
| ------ | ----------------------------------- | --------------------- | --------------------------------- |
| POST   | `/functions/v1/registrar-gasto`     | header `X-Secreto`    | texto para leer en voz alta       |
| POST   | `/functions/v1/deshacer`            | header `X-Secreto`    | texto para leer en voz alta       |
| GET    | `/functions/v1/resumen/<TOKEN>`     | token en la ruta      | JSON con totales (< 1 KB)         |

### `POST /registrar-gasto`

```json
{ "texto": "gasté 4500 en sushi y 2 lucas en un café" }
```

Responde `Anotado: sushi $4.500, café $2.000. Te quedan $151.500 este mes.`

En el mismo dictado también puedes anotar ingresos: "me llegó la mesada, 150 lucas",
"me pagaron la práctica", "me transfirieron 20 lucas por un pituto". Cuando parte de un
ingreso no es plata libre, la respuesta te dice cuánto mover a ahorro:

```
Anotado ingreso: práctica $500.000, cuenta para enero. Pasa $400.000 a ahorro.
Te quedan $12.000 este mes.
```

| Código | Cuándo                                                        |
| ------ | ------------------------------------------------------------- |
| 200    | anotado                                                       |
| 400    | JSON inválido, texto vacío o de más de 1.000 caracteres       |
| 401    | falta el `X-Secreto` o no coincide                            |
| 422    | no se encontró ningún monto (no se guarda nada)               |

Todas las respuestas son frases cortas, así que el Atajo puede leer también los errores.

### `POST /deshacer`

Borra el **último dictado completo**: si dijiste "sushi y café", borra los dos. Responde
`Borré: sushi $4.500, café $2.000. Te quedan $158.000 este mes.` o
`No hay nada que deshacer.`

### `GET /resumen/<TOKEN_RESUMEN>`

Solo totales, nunca el detalle de cada compra. Responde 200 aunque no haya gastos (con
ceros y listas vacías), 404 si el token no coincide y nunca redirige.

```json
{
  "actualizado": "2026-12-14T21:00:00-03:00",
  "mes": "2026-12",
  "dia": 14, "dias_mes": 31,
  "libre_mes": 200000,
  "gastado_libre": 48500,
  "restante": 151500,
  "estado": "bien",
  "ritmo_fin_mes": 107000,
  "hormiga": { "total": 32000, "veces": 14 },
  "por_categoria": [{ "categoria": "café", "total": 12500, "veces": 5 }],
  "ultimos_14_dias": [{ "fecha": "2026-12-01", "total": 3500 }]
}
```

- `restante` = `libre_mes − gastado_libre`.
- `estado`: `pasado` si `restante < 0`; `rapido` si `gastado_libre > libre_mes × dia / dias_mes`;
  si no, `bien`.
- `ritmo_fin_mes`: lo que gastarías a fin de mes a este ritmo
  (`gastado_libre / dia × dias_mes`), redondeado a miles.
- `ultimos_14_dias`: siempre 14 entradas, hasta hoy inclusive, con 0 en los días sin gastos.
- `por_categoria`: ordenado de mayor a menor gasto.

## Cómo se calcula la plata libre

Cada fuente de ingreso tiene su porcentaje de plata libre (tabla `fuentes_ingreso`):

| Fuente     | Esperado al mes   | Libre | El resto     | Se espera                     |
| ---------- | ----------------- | ----- | ------------ | ----------------------------- |
| `mesada`   | $150.000          | 100%  | —            | todos los meses               |
| `practica` | $450.000 (bruto)  | 20%   | 80% a ahorro | enero 2027 a junio 2028 (18)  |
| `extra`    | —                 | 20%   | 80% a ahorro | —                             |

```
libre_mes = Σ por fuente: (lo recibido en el mes, o si no ha llegado nada, lo esperado) × porcentaje
```

Con esos montos: **$150.000 libres en diciembre** (solo la mesada) y **$240.000 al mes
desde enero** ($150.000 + 20% de $450.000).

- **Lo esperado** solo cuenta mientras esa plata no llega, para que el widget no parta
  el mes en $0. Cuando dictas lo que llegó, manda eso: si la práctica llega líquida por
  menos que el bruto, el mes usa lo líquido.
- **Pagos cerca del cambio de mes**: si la mesada o la práctica llegan en los últimos 5
  días del mes, cuentan para el mes siguiente. Un pago "del 1" que llega el 30 es plata
  de enero, y no se cuenta dos veces. Los extra cuentan en el mes en que llegan.
- **Gastos**: todos los que anotas cuentan como gasto libre.
- **Hormiga**: categoría café, snacks, delivery, transporte u ocio, con monto menor
  a `umbral_hormiga` (tabla `config`).

## Estructura

```
├── .env.example                 # variables a completar
├── deno.json                    # deno task test / deno task check
├── scripts/probar.sh            # prueba los endpoints con curl
├── tests/
│   ├── resumen_test.ts          # pruebas de la lógica en TypeScript
│   └── db_test.sql              # pruebas de la base (se deshacen solas)
└── supabase/
    ├── config.jsonc             # verify_jwt = false en las 3 funciones
    ├── seed.sql                 # datos de ejemplo para desarrollo local
    ├── migrations/
    │   ├── 20261215000001_esquema.sql           # tablas, RLS, trigger es_hormiga
    │   ├── 20261215000002_funciones.sql         # resumen_mes, registrar_lote, deshacer_ultimo
    │   ├── 20261215000003_fuentes_ingreso.sql   # % libre por fuente, mes de cada ingreso
    │   └── 20261215000004_lo_recibido_manda.sql # lo recibido reemplaza lo esperado; tus montos
    └── functions/
        ├── _shared/             # intérprete, base de datos, formato, frases
        ├── registrar-gasto/
        ├── deshacer/
        └── resumen/
```

## Seguridad

- RLS está activado en todas las tablas, sin políticas, y `anon`/`authenticated` no
  tienen permisos sobre tablas ni funciones. Solo las Edge Functions (service role)
  leen y escriben.
- Las funciones se despliegan con `verify_jwt = false` porque ni el Atajo ni el widget
  pueden mandar un JWT. Cada una hace su propio chequeo: `X-Secreto` o el token de la
  ruta, comparados en tiempo constante.
- El token del widget va en la URL, así que puede quedar en logs. Por eso ese endpoint
  solo expone totales. Si se filtra, cambia `TOKEN_RESUMEN` y actualiza el widget.

## Instalación y deploy

**En Windows, todo de una vez:** `.\scripts\desplegar.ps1` crea el proyecto `mi-plata`
(o usa el que ya existe), genera los secretos, aplica las migraciones, despliega las
funciones y corre `scripts\probar.ps1`. Al final imprime las URLs del Atajo y del widget.
El ref y la contraseña de la base quedan en `.env.db` (fuera de git).

A mano:

Necesitas:

- La [Supabase CLI](https://supabase.com/docs/guides/cli) (`brew install supabase/tap/supabase`).
- Un proyecto en [supabase.com](https://supabase.com).

```bash
# 1. Conectar la carpeta con tu proyecto (el ref sale en la URL del dashboard)
supabase login
supabase link --project-ref TU_PROJECT_REF

# 2. Crear tablas y funciones SQL
supabase db push

# 3. Secrets: copia el ejemplo, genera los valores y súbelos
cp .env.example .env
openssl rand -hex 24   # → SECRETO_ATAJO
openssl rand -hex 32   # → TOKEN_RESUMEN
# edita .env con SECRETO_ATAJO, TOKEN_RESUMEN y FUNCIONES_URL
supabase secrets set --env-file .env

# 4. Desplegar las funciones (--use-api no necesita Docker)
supabase functions deploy registrar-gasto --no-verify-jwt --use-api
supabase functions deploy deshacer        --no-verify-jwt --use-api
supabase functions deploy resumen         --no-verify-jwt --use-api

# 5. Probar
./scripts/probar.sh
./scripts/probar.sh "3 lucas en el metro y 800 en una micro"
```

`SUPABASE_URL` y la clave de service role las pone Supabase solo; no las agregues a `.env`.

### Configurar tus montos

Los montos, porcentajes y fechas de la tabla de arriba ya vienen en las migraciones.
Para cambiarlos, en el dashboard de Supabase → **SQL Editor**:

```sql
update public.fuentes_ingreso set monto_esperado = 150000 where tipo = 'mesada';
update public.fuentes_ingreso set monto_esperado = 450000 where tipo = 'practica';
update public.fuentes_ingreso set porcentaje_libre = 0.20 where tipo = 'extra';
update public.fuentes_ingreso set desde = '2027-01-01', hasta = '2028-06-01' where tipo = 'practica';
update public.config set umbral_hormiga = 10000;
```

### Cambiar un secreto

```bash
supabase secrets set TOKEN_RESUMEN=$(openssl rand -hex 32)
```

No hace falta volver a desplegar. Recuerda actualizar la URL en el widget.

## Desarrollo local

```bash
supabase start                      # Postgres, API y funciones en Docker
supabase db reset                   # aplica migraciones y seed.sql
cp .env.example supabase/functions/.env   # con FUNCIONES_URL=http://127.0.0.1:54321/functions/v1
supabase functions serve
./scripts/probar.sh

deno task test                      # pruebas de TypeScript
deno task check                     # chequeo de tipos de las funciones
psql "postgresql://postgres:postgres@127.0.0.1:54322/postgres" \
  -v ON_ERROR_STOP=1 -q -o /dev/null -f tests/db_test.sql   # pruebas SQL
```

## Atajo de iOS: "Anotar gasto"

En la app **Atajos**:

1. Toca **+** para crear un atajo nuevo y ponle de nombre **Anotar gasto**. Ese nombre es
   lo que le dirás a Siri.
2. Agrega la acción **Dictar texto**.
   - Idioma: **Español (Chile)**.
   - Dejar de escuchar: **Tras una pausa**.
3. Agrega la acción **Obtener contenido de URL**.
   - URL: `https://TU_PROJECT_REF.supabase.co/functions/v1/registrar-gasto`
   - Toca **Mostrar más**.
   - Método: **POST**.
   - Encabezados → **Añadir nuevo encabezado**: clave `X-Secreto`, valor tu `SECRETO_ATAJO`.
   - Cuerpo de la solicitud: **JSON** → **Añadir nuevo campo** → **Texto**: clave `texto`,
     valor la variable **Texto dictado** (tócala en la barra de variables).
4. Agrega la acción **Leer texto** y elige como entrada **Contenido de la URL**.
5. Pruébalo con ▶︎. La primera vez iOS te pide permiso para conectarse a
   `supabase.co`: elige **Permitir siempre**.

Para escribir en vez de dictar, haz una copia del atajo y cambia **Dictar texto** por
**Solicitar entrada** (tipo Texto).

### Siri

El nombre del atajo funciona como frase: di **"Oye Siri, anotar gasto"**, espera el
sonido y dicta: "cinco lucas en almuerzo y dos en un café". Siri te lee la respuesta.

### Botón de Acción (iPhone 15 Pro o más nuevo)

**Configuración** → **Botón de Acción** → desliza hasta **Atajo** → **Elegir un atajo** →
**Anotar gasto**. Desde entonces, mantener presionado el botón empieza a dictar. Con el
iPhone bloqueado, iOS puede pedirte desbloquearlo antes de enviar.

### Atajo "Borrar último gasto"

1. Atajo nuevo llamado **Borrar último gasto**.
2. **Obtener contenido de URL**:
   - URL: `https://TU_PROJECT_REF.supabase.co/functions/v1/deshacer`
   - Método: **POST**.
   - Encabezado: `X-Secreto` con tu secreto.
   - Cuerpo: no hace falta.
3. **Leer texto** con **Contenido de la URL**.

Para usarlo: **"Oye Siri, borrar último gasto"**.

## Widget

El widget lee con un GET, sin headers:

```
https://TU_PROJECT_REF.supabase.co/functions/v1/resumen/TU_TOKEN_RESUMEN
```

## Siguiente paso: cartolas

Las tablas ya tienen `origen` (`atajo` | `cartola`) y `ref_externa` (única) para
importar cartolas sin duplicar lo que ya dictaste. Falta:

- un endpoint `importar-cartola` que reciba la cartola de Santander (cuenta corriente,
  que es la de gasto). La Cuenta Copec y la cuenta de ahorro quedan fuera;
- categorizar los movimientos en lote con el mismo intérprete;
- separar los gastos fijos (arriendo, cuentas), que no deberían restar de la plata libre.
