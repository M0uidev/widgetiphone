# Despliega todo el backend en Supabase, de principio a fin. Se puede correr de nuevo
# sin problema: lo que ya está hecho se reutiliza.
#
#   .\scripts\desplegar.ps1
#
# Qué hace:
#   1. Revisa que tengas sesión en Supabase (si no, abre el login).
#   2. Crea el proyecto "mi-plata" (o reutiliza el que ya existe con ese nombre).
#   3. Genera los secretos del Atajo y del widget si faltan.
#   4. Conecta la carpeta, crea las tablas, sube los secretos y despliega las 3 funciones.
#   5. Prueba los endpoints.
#
# No usa ninguna API externa: las frases se interpretan dentro de la función.
#
# El ref y la contraseña de la base quedan en .env.db (ignorado por git).

param(
  [string]$Nombre = 'mi-plata',
  [string]$OrgId  = 'hwwdpypyodsoqxcpiszv',   # org "Personal" (solo tú)
  [string]$Region = 'sa-east-1'               # São Paulo, la más cercana a Chile
)

$ErrorActionPreference = 'Stop'
Set-Location (Split-Path $PSScriptRoot -Parent)
[Console]::OutputEncoding = [System.Text.Encoding]::UTF8

function Paso($texto) { Write-Host "`n==> $texto" -ForegroundColor Cyan }
function Falla($texto) { Write-Host "`nERROR: $texto" -ForegroundColor Red; exit 1 }

# Corre la CLI de Supabase y corta el script si falla.
function Supa {
  $a = @($args)   # copiar antes de reenviar: splatear $args directo a npx pierde los argumentos
  & npx.cmd -y supabase@3.6.0 @a
  if ($LASTEXITCODE -ne 0) { Falla "falló: supabase $($a[0]) $($a[1])" }
}

function Leer-Env($archivo) {
  $vals = [ordered]@{}
  if (Test-Path $archivo) {
    foreach ($l in Get-Content $archivo -Encoding UTF8) {
      if ($l -match '^\s*([A-Z_][A-Z0-9_]*)=(.*)$') { $vals[$Matches[1]] = $Matches[2].Trim() }
    }
  }
  return $vals
}

function Poner-Env($archivo, $clave, $valor) {
  $lineas = @(if (Test-Path $archivo) { Get-Content $archivo -Encoding UTF8 })
  $hay = $false
  $lineas = @($lineas | ForEach-Object { if ($_ -match "^$clave=") { $hay = $true; "$clave=$valor" } else { $_ } })
  if (-not $hay) { $lineas += "$clave=$valor" }
  [IO.File]::WriteAllLines((Join-Path (Get-Location) $archivo), [string[]]$lineas, (New-Object Text.UTF8Encoding $false))
}

function Hex($bytes) {
  $b = New-Object byte[] $bytes
  [Security.Cryptography.RandomNumberGenerator]::Create().GetBytes($b)
  -join ($b | ForEach-Object { $_.ToString('x2') })
}

function Proyectos {
  $json = & npx -y supabase@3.6.0 projects list -o json 2>$null
  if ($LASTEXITCODE -ne 0) { return $null }
  return @(($json -join "`n") | ConvertFrom-Json)
}

# --- 1. Sesión -----------------------------------------------------------------------
Paso 'Revisando la sesión de Supabase'
$lista = Proyectos
if ($null -eq $lista) {
  Write-Host 'No hay sesión. Se abre el navegador para que inicies sesión.'
  Supa login
  $lista = Proyectos
  if ($null -eq $lista) { Falla 'sigue sin haber sesión en Supabase.' }
}
Write-Host 'Sesión OK.'

# --- 2. Proyecto ---------------------------------------------------------------------
Paso "Proyecto '$Nombre'"
$db = Leer-Env '.env.db'
$ref = $db['PROJECT_REF']
$pw  = $db['DB_PASSWORD']

if (-not $ref) {
  $existe = $lista | Where-Object { $_.name -eq $Nombre } | Select-Object -First 1
  if ($existe) {
    $ref = $existe.ref
    Write-Host "Ya existe ($ref)."
    if (-not $pw) {
      $sec = Read-Host "Contraseña de la base de '$Nombre'" -AsSecureString
      $pw = [Runtime.InteropServices.Marshal]::PtrToStringAuto([Runtime.InteropServices.Marshal]::SecureStringToBSTR($sec))
    }
  } else {
    $pw = Hex 16
    Write-Host "Creando '$Nombre' en $Region (plan gratis)..."
    Supa projects create $Nombre --org-id $OrgId --db-password $pw --region $Region --yes
    $creado = Proyectos | Where-Object { $_.name -eq $Nombre } | Select-Object -First 1
    if (-not $creado) { Falla 'el proyecto no aparece después de crearlo.' }
    $ref = $creado.ref
  }
  Poner-Env '.env.db' 'PROJECT_REF' $ref
  Poner-Env '.env.db' 'DB_PASSWORD' $pw
  Write-Host 'Guardado en .env.db.'
} else {
  Write-Host "Usando $ref (de .env.db)."
}

Write-Host 'Esperando a que el proyecto esté listo (la primera vez tarda 1 a 3 minutos)...'
$listo = $false
for ($i = 0; $i -lt 60; $i++) {
  $p = Proyectos | Where-Object { $_.ref -eq $ref } | Select-Object -First 1
  if ($p.status -eq 'ACTIVE_HEALTHY') { $listo = $true; break }
  if ($p.status -eq 'INACTIVE') { Falla "el proyecto está pausado. Reactívalo en https://supabase.com/dashboard/project/$ref" }
  Start-Sleep 10
}
if (-not $listo) { Falla 'el proyecto no quedó listo en 10 minutos. Vuelve a correr el script en un rato.' }
Write-Host 'Listo.'

# --- 3. .env -------------------------------------------------------------------------
Paso 'Revisando .env'
if (-not (Test-Path .env)) { Copy-Item .env.example .env }
$env_ = Leer-Env '.env'
if (-not $env_['SECRETO_ATAJO'] -or $env_['SECRETO_ATAJO'] -eq 'REEMPLAZAR') { Poner-Env '.env' 'SECRETO_ATAJO' (Hex 24) }
if (-not $env_['TOKEN_RESUMEN'] -or $env_['TOKEN_RESUMEN'] -eq 'REEMPLAZAR') { Poner-Env '.env' 'TOKEN_RESUMEN' (Hex 32) }
Poner-Env '.env' 'FUNCIONES_URL' "https://$ref.supabase.co/functions/v1"
$env_ = Leer-Env '.env'
Write-Host '.env OK.'

# --- 4. Link, base, secretos y funciones ---------------------------------------------
$env:SUPABASE_DB_PASSWORD = $pw

Paso 'Conectando la carpeta con el proyecto'
Supa link --project-ref $ref

Paso 'Creando tablas y funciones SQL (db push)'
$ok = $false
for ($i = 1; $i -le 4; $i++) {
  & npx.cmd -y supabase@3.6.0 db push --remote --yes
  if ($LASTEXITCODE -eq 0) { $ok = $true; break }
  Write-Host "Reintentando en 20 s (la base recién creada a veces tarda)..." -ForegroundColor Yellow
  Start-Sleep 20
}
if (-not $ok) { Falla 'db push no funcionó.' }

Paso 'Subiendo los secretos'
$tmp = Join-Path ([IO.Path]::GetTempPath()) ("mi-plata-" + (Hex 4) + '.env')
try {
  [IO.File]::WriteAllLines($tmp, [string[]]@(
    "SECRETO_ATAJO=$($env_['SECRETO_ATAJO'])",
    "TOKEN_RESUMEN=$($env_['TOKEN_RESUMEN'])"), (New-Object Text.UTF8Encoding $false))
  Supa secrets set --env-file $tmp --yes
} finally { Remove-Item $tmp -ErrorAction SilentlyContinue }

foreach ($f in 'registrar-gasto', 'deshacer', 'resumen') {
  Paso "Desplegando la función $f"
  Supa functions deploy $f --no-verify-jwt --use-api --yes
}

# --- 5. Prueba -----------------------------------------------------------------------
Paso 'Probando los endpoints'
Start-Sleep 5
& (Join-Path $PSScriptRoot 'probar.ps1')
$prueba = $LASTEXITCODE

$base = "https://$ref.supabase.co/functions/v1"
Write-Host "`n================ Para el iPhone ================" -ForegroundColor Green
Write-Host "Atajo 'Anotar gasto'  URL:  $base/registrar-gasto"
Write-Host "Atajo 'Borrar último' URL:  $base/deshacer"
Write-Host "Encabezado X-Secreto:       $($env_['SECRETO_ATAJO'])"
Write-Host "Widget (GET):               $base/resumen/$($env_['TOKEN_RESUMEN'])"
Write-Host "Dashboard:                  https://supabase.com/dashboard/project/$ref"
Write-Host '================================================' -ForegroundColor Green
exit $prueba
