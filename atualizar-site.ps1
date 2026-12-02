# Atualiza o site com um novo download do Experience Builder (.zip).
# Uso: powershell -ExecutionPolicy Bypass -File .\atualizar-site.ps1 -Zip "C:\Users\...\Downloads\Falcao.zip"
# O app fica em falcao/ (a raiz do site é o hub: index.html + hub/, que este script não toca).
# Faz: extrai o pacote, troca falcao/index.html e falcao/cdn/, coloca o clientId do login ArcGIS, apaga web.config
# e mantém a versão anterior (cdn/<N>) para quem está com a página aberta. Não faz commit nem push.
param([Parameter(Mandatory = $true)][string]$Zip)
$ErrorActionPreference = 'Stop'
$site = $PSScriptRoot
$app = Join-Path $site 'falcao'   # pasta do Falcão SST (o hub fica na raiz)
if (-not (Test-Path $app)) { New-Item $app -ItemType Directory | Out-Null }
$clientId = 'lNYt5AOFsvNkreve'   # aplicativo OAuth "EWA 360 (GitHub Pages)" (libera efficosaneamento.github.io)
if (-not (Test-Path -LiteralPath $Zip)) { throw "Arquivo não encontrado: $Zip" }

$tmp = Join-Path $env:TEMP 'falcao-pacote'
if (Test-Path $tmp) { Remove-Item $tmp -Recurse -Force }
Expand-Archive -LiteralPath $Zip -DestinationPath $tmp
# o pacote às vezes vem com uma pasta raiz
$raiz = $tmp
if (-not (Test-Path (Join-Path $raiz 'index.html'))) {
  $sub = Get-ChildItem $tmp -Directory | Where-Object { Test-Path (Join-Path $_.FullName 'index.html') } | Select-Object -First 1
  if (-not $sub) { throw 'O zip não tem index.html: é um download do Experience Builder?' }
  $raiz = $sub.FullName
}

# versão anterior
$cdnSite = Join-Path $app 'cdn'
$ant = $null
if (Test-Path $cdnSite) {
  $ant = Get-ChildItem $cdnSite -Directory | Where-Object { $_.Name -match '^\d+$' } | Sort-Object { [int]$_.Name } | Select-Object -Last 1
  if ($ant) { $guarda = Join-Path $env:TEMP "falcao-cdn-anterior"; if (Test-Path $guarda) { Remove-Item $guarda -Recurse -Force }; Copy-Item $ant.FullName $guarda -Recurse }
}

# troca os arquivos do app dentro de falcao/ (ajustes/ fica; hub, README e este script não são tocados)
foreach ($n in 'index.html', 'service-worker.js', 'cdn') { $p = Join-Path $app $n; if (Test-Path $p) { Remove-Item $p -Recurse -Force } }
Get-ChildItem $raiz -Force | Where-Object { $_.Name -ne 'web.config' } | Copy-Item -Destination $app -Recurse -Force
if ($ant -and -not (Test-Path (Join-Path $cdnSite $ant.Name))) {
  Copy-Item (Join-Path $env:TEMP 'falcao-cdn-anterior') (Join-Path $cdnSite $ant.Name) -Recurse
  Write-Host "Versão anterior mantida em cdn/$($ant.Name)"
}

# login ArcGIS
$cfgs = Get-ChildItem $cdnSite -Recurse -Filter config.json | Where-Object { $_.Directory.Parent.FullName -eq $cdnSite }
foreach ($c in $cfgs) {
  $txt = [IO.File]::ReadAllText($c.FullName)
  $novo = [regex]::Replace($txt, '"clientId":\s*"[^"]*"', '"clientId": "' + $clientId + '"')
  if ($novo -ne $txt) { [IO.File]::WriteAllText($c.FullName, $novo, (New-Object Text.UTF8Encoding($false))); Write-Host "clientId ajustado em $($c.FullName.Substring($site.Length + 1))" }
}
# aviso sonoro do Monitoramento (ajustes/falcao.js + .css) fica fora do pacote: reinsere no index.html novo
$idx = Join-Path $app 'index.html'
$h = [IO.File]::ReadAllText($idx)
if ($h -notmatch 'ajustes/falcao\.css') {
  $v = [DateTime]::Now.ToString('yyyyMMddHHmm')
  $h = $h.Replace('</head>', "<link rel=`"stylesheet`" href=`"../../ajustes/falcao.css?v=$v`"></head>")
  $h = $h.Replace('</body>', "<script src=`"../../ajustes/falcao.js?v=$v`" defer></script></body>")
  [IO.File]::WriteAllText($idx, $h, (New-Object Text.UTF8Encoding($false)))
  Write-Host 'Aviso sonoro reinserido no index.html'
}
# portão de login (ajustes/login.js): no <head>, sem defer, para esconder o app antes de ele desenhar
$h = [IO.File]::ReadAllText($idx)
if ($h -notmatch 'ajustes/login\.js') {
  $v = [DateTime]::Now.ToString('yyyyMMddHHmm')
  $h = $h.Replace('</head>', "<script src=`"../../ajustes/login.js?v=$v`"></script></head>")
  [IO.File]::WriteAllText($idx, $h, (New-Object Text.UTF8Encoding($false)))
  Write-Host 'Portão de login reinserido no index.html'
}
if (-not (Test-Path (Join-Path $site '.nojekyll'))) { New-Item (Join-Path $site '.nojekyll') -ItemType File | Out-Null }
Remove-Item $tmp -Recurse -Force
Write-Host 'Pronto. Confira e depois: git add -A; git commit -m "Atualização"; git push'
