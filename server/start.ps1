# Starts the shop's server with what Windows already has. Answers this computer only.
param([int]$Port = 8347, [string]$Data = (Join-Path $PSScriptRoot '..\data'), [switch]$Open, [switch]$NoMarket, [string]$TestMarket)
$ErrorActionPreference = 'Stop'
New-Item -ItemType Directory -Force $Data | Out-Null
Add-Type -Path (Join-Path $PSScriptRoot 'Db.cs'), (Join-Path $PSScriptRoot 'Shop.cs'), (Join-Path $PSScriptRoot 'Market.cs'), (Join-Path $PSScriptRoot 'Server.cs') -ReferencedAssemblies System.Core, System.Web.Extensions -IgnoreWarnings
if ($TestMarket) { [Resham.Market]::Main = $TestMarket; [Resham.Market]::Backup = $TestMarket + '/backup' }
$server = New-Object Resham.Server $Port, (Join-Path $PSScriptRoot '..\site'), (Resolve-Path $Data).Path, (Join-Path $PSScriptRoot 'seed.json'), (-not $NoMarket)
$server.Start()
Write-Host "The shop is open at http://localhost:$Port/"
Write-Host "Staff page: http://localhost:$Port/staff.html"
Write-Host 'Keep this window open. Close it to stop the shop.'
if ($Open) { Start-Process "http://localhost:$Port/" }
try { while ($true) { Start-Sleep -Seconds 1 } } finally { $server.Stop() }
