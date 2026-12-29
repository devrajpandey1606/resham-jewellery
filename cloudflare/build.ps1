# Packs the shop for Cloudflare Pages into one zip: the pages, the server, and your shop's current details, prices, pieces and stock.
# Orders, customers, staff and passwords stay out of it. The details are used only the first time, on an empty database.
param([Parameter(Mandatory)][string]$Out, [string]$Data = (Join-Path $PSScriptRoot '..\data'))
$ErrorActionPreference = 'Stop'; $server = (Resolve-Path (Join-Path $PSScriptRoot '..\server')).Path; $site = (Resolve-Path (Join-Path $PSScriptRoot '..\site')).Path; $enc = New-Object Text.UTF8Encoding $false
Add-Type -Path (Get-ChildItem "$server\*.cs").FullName -ReferencedAssemblies System.Core, System.Web.Extensions -IgnoreWarnings; Add-Type -AssemblyName System.IO.Compression
New-Item -ItemType Directory -Force $Data | Out-Null; $shop = New-Object Resham.Shop (Resolve-Path $Data).Path, "$server\seed.json"
try { $seed = [Resham.Shop]::Js().Serialize($shop.Public()) } finally { $shop.Dispose() }
$js = [IO.File]::ReadAllText("$PSScriptRoot\worker.js"); $mark = 'const SEED = {};'; if (-not $js.Contains($mark)) { throw 'worker.js has no place for the seed' }
$csp = [regex]::Match($js, '"Content-Security-Policy": "([^"]+)"').Groups[1].Value
$extra = @{
  '_worker.js' = $js.Replace($mark, "const SEED = $seed;")
  '_routes.json' = '{"version":1,"include":["/api/*","/media/*"],"exclude":[]}'
  '_headers' = "/*`n  X-Content-Type-Options: nosniff`n  X-Frame-Options: SAMEORIGIN`n  Referrer-Policy: same-origin`n  Permissions-Policy: camera=(), microphone=(), geolocation=()`n  Strict-Transport-Security: max-age=31536000`n  Content-Security-Policy: $csp`n/photos/*`n  Cache-Control: public, max-age=86400`n"
  '404.html' = "<!DOCTYPE html><html lang=en><meta charset=utf-8><meta name=viewport content='width=device-width'><title>Not found</title><body style='font:18px Georgia,serif;background:#ffefcf;color:#3a0718;padding:3rem'><h1>This page is not here</h1><p><a style='color:inherit' href='/'>Go to the shop</a>"
}
if (Test-Path $Out) { [IO.File]::Delete($Out) }; $z = New-Object IO.Compression.ZipArchive ([IO.File]::Create($Out)), 'Create'
try {
  function Add-Entry($name, $bytes) { $e = $z.CreateEntry($name, 'Optimal'); $w = $e.Open(); $w.Write($bytes, 0, $bytes.Length); $w.Close() }
  foreach ($f in Get-ChildItem $site -Recurse -File) { Add-Entry $f.FullName.Substring($site.Length + 1).Replace('\', '/') ([IO.File]::ReadAllBytes($f.FullName)) }
  foreach ($k in $extra.Keys) { Add-Entry $k $enc.GetBytes($extra[$k]) }
  $n = $z.Mode
} finally { $z.Dispose() }
"written: $([math]::Round((Get-Item $Out).Length / 1MB, 1)) MB"