$ErrorActionPreference = 'Stop'
$projectRoot = Split-Path $PSScriptRoot -Parent
Set-Location $projectRoot

if (Get-NetTCPConnection -LocalPort 3000 -State Listen -ErrorAction SilentlyContinue) {
  throw 'Port 3000 is already in use. Stop the existing API before starting another.'
}

docker compose up -d --wait
if ($LASTEXITCODE -ne 0) { throw 'Docker Compose failed.' }

$env:DATABASE_URL = 'postgresql://agenly:agenly@localhost:5432/agenly'
$env:DIRECT_URL = $env:DATABASE_URL
$env:REDIS_URL = 'redis://localhost:6379'

pnpm prisma:deploy
if ($LASTEXITCODE -ne 0) { throw 'Database migration failed.' }
pnpm build
if ($LASTEXITCODE -ne 0) { throw 'Backend build failed.' }

New-Item -ItemType Directory -Force logs | Out-Null
$api = Start-Process -FilePath node -ArgumentList @('--env-file=.env', 'dist/api/server.js') -WorkingDirectory $projectRoot -RedirectStandardOutput 'logs/api.out.log' -RedirectStandardError 'logs/api.err.log' -WindowStyle Hidden -PassThru
$worker = Start-Process -FilePath node -ArgumentList @('--env-file=.env', 'dist/workers/main.js') -WorkingDirectory $projectRoot -RedirectStandardOutput 'logs/worker.out.log' -RedirectStandardError 'logs/worker.err.log' -WindowStyle Hidden -PassThru

Write-Output "API PID: $($api.Id)"
Write-Output "Worker PID: $($worker.Id)"
Write-Output 'Check http://localhost:3000/ready'
