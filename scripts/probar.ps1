# Prueba los tres endpoints (versión Windows de probar.sh).
#
#   .\scripts\probar.ps1                          # usa la frase de ejemplo
#   .\scripts\probar.ps1 "3 lucas en el metro"    # con tu propia frase
#
# Lee FUNCIONES_URL, SECRETO_ATAJO y TOKEN_RESUMEN de .env.
# Ojo: anota un gasto de verdad y luego lo deshace.

param([string]$Frase = 'gasté 4500 en sushi y 2 lucas en un café')

$ErrorActionPreference = 'Stop'
Set-Location (Split-Path $PSScriptRoot -Parent)
[Console]::OutputEncoding = [System.Text.Encoding]::UTF8
Add-Type -AssemblyName System.Net.Http

$cfg = @{}
foreach ($l in Get-Content .env -Encoding UTF8) {
  if ($l -match '^\s*([A-Z_][A-Z0-9_]*)=(.*)$') { $cfg[$Matches[1]] = $Matches[2].Trim() }
}
foreach ($k in 'FUNCIONES_URL', 'SECRETO_ATAJO', 'TOKEN_RESUMEN') {
  if (-not $cfg[$k] -or $cfg[$k] -match 'REEMPLAZAR|TU-PROYECTO') { Write-Host "Falta $k en .env" -ForegroundColor Red; exit 1 }
}
$url = $cfg['FUNCIONES_URL'].TrimEnd('/')

$http = New-Object Net.Http.HttpClient
$http.Timeout = [TimeSpan]::FromSeconds(30)
$script:fallas = 0

function Llamar($titulo, $esperado, $metodo, $ruta, $cuerpo = $null, [switch]$ConSecreto) {
  $req = New-Object Net.Http.HttpRequestMessage ([Net.Http.HttpMethod]::new($metodo)), "$url/$ruta"
  if ($ConSecreto) { $req.Headers.Add('X-Secreto', $cfg['SECRETO_ATAJO']) }
  if ($null -ne $cuerpo) {
    $json = @{ texto = $cuerpo } | ConvertTo-Json -Compress
    $req.Content = New-Object Net.Http.StringContent $json, ([Text.Encoding]::UTF8), 'application/json'
  }
  try {
    $res = $http.SendAsync($req).GetAwaiter().GetResult()
    $codigo = [int]$res.StatusCode
    $texto = [Text.Encoding]::UTF8.GetString($res.Content.ReadAsByteArrayAsync().GetAwaiter().GetResult())
  } catch {
    $codigo = 0; $texto = $_.Exception.GetBaseException().Message
  }
  if ($codigo -eq $esperado) {
    Write-Host "`n[OK] $titulo -> $codigo" -ForegroundColor Green
  } else {
    Write-Host "`n[X]  $titulo -> $codigo (se esperaba $esperado)" -ForegroundColor Red
    $script:fallas++
  }
  if ($texto.StartsWith('{')) {
    try { ($texto | ConvertFrom-Json | ConvertTo-Json -Depth 5) | Write-Host } catch { Write-Host $texto }
    Write-Host "($([Text.Encoding]::UTF8.GetByteCount($texto)) bytes)"
  } else { Write-Host $texto }
}

Llamar 'registrar-gasto sin secreto' 401 POST 'registrar-gasto' $Frase
Llamar "registrar-gasto: `"$Frase`"" 200 POST 'registrar-gasto' $Frase -ConSecreto
Llamar 'registrar-gasto sin montos' 422 POST 'registrar-gasto' 'hola, cómo estás' -ConSecreto
Llamar 'resumen' 200 GET "resumen/$($cfg['TOKEN_RESUMEN'])"
Llamar 'resumen con token incorrecto' 404 GET 'resumen/token-incorrecto-0000000000000000000000'
Llamar 'deshacer sin secreto' 401 POST 'deshacer'
Llamar 'deshacer' 200 POST 'deshacer' -ConSecreto
Llamar 'resumen después de deshacer' 200 GET "resumen/$($cfg['TOKEN_RESUMEN'])"

Write-Host ''
if ($script:fallas) { Write-Host "[X] $($script:fallas) prueba(s) fallaron" -ForegroundColor Red; exit 1 }
Write-Host '[OK] Todo bien' -ForegroundColor Green
exit 0
