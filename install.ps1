# Instala el CLI de Shalom y su skill. Volver a ejecutarlo actualiza.
$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue' # la barra de progreso hace lentísima la descarga en PowerShell 5
$repo = 'https://github.com/srsergi0/shalom-skill'
$raw = 'https://raw.githubusercontent.com/srsergi0/shalom-skill/main'

$bin = Join-Path $env:USERPROFILE '.shalom-cli\bin'
$zip = Join-Path ([IO.Path]::GetTempPath()) "shalom-$([guid]::NewGuid()).zip"
New-Item -ItemType Directory -Force $bin | Out-Null
Write-Host 'Descargando Shalom CLI...'
try {
  Invoke-WebRequest -UseBasicParsing "$repo/releases/latest/download/shalom-windows-x64.zip" -OutFile $zip
  # tar viene con Windows; Expand-Archive falla si PowerShell 5 se abre desde PowerShell 7
  & "$env:SystemRoot\System32\tar.exe" -xf $zip -C $bin
  if ($LASTEXITCODE) { throw 'No se pudo descomprimir. Si Shalom CLI esta en uso, cierralo y repite.' }
} finally {
  if (Test-Path $zip) { Remove-Item $zip }
}

# .agents: estándar común (Codex, Cursor, Gemini CLI, Copilot, OpenCode...). .claude: Claude Code.
foreach ($agent in '.agents', '.claude') {
  $dir = Join-Path $env:USERPROFILE "$agent\skills\shalom"
  New-Item -ItemType Directory -Force $dir | Out-Null
  Invoke-WebRequest -UseBasicParsing "$raw/skills/shalom/SKILL.md" -OutFile (Join-Path $dir 'SKILL.md')
}
Write-Host 'Listo. Reinicia tu agente de IA y dile: "Inicia sesion en Shalom"'
