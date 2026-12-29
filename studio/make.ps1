# Makes one batch of pictures with a browser already on this PC, with no window on screen and an empty profile.
param([Parameter(Mandatory)][string]$Batch, [Parameter(Mandatory)][string]$Work, [int]$Minutes = 60, [int]$Port = 8348)
$exe = "$env:ProgramFiles\Google\Chrome\Application\chrome.exe", "${env:ProgramFiles(x86)}\Microsoft\Edge\Application\msedge.exe" | Where-Object { Test-Path $_ } | Select-Object -First 1
if (-not $exe) { throw 'Neither Chrome nor Edge was found' }
New-Item -ItemType Directory -Force $Work | Out-Null
$log = Join-Path $Work 'log.txt'; Set-Content $log '' -Encoding utf8
$server = Start-Process powershell -WindowStyle Hidden -PassThru -ArgumentList "-NoProfile -ExecutionPolicy Bypass -File `"$PSScriptRoot\serve.ps1`" -Port $Port -Work `"$Work`""
$browser = Start-Process $exe -WindowStyle Hidden -PassThru -ArgumentList "--headless=new --mute-audio --no-first-run --disable-extensions --user-data-dir=`"$Work\profile`" --window-size=800,600 http://localhost:$Port/studio/index.html#$Batch"
$end = (Get-Date).AddMinutes($Minutes)
try {
  while ((Get-Date) -lt $end) {
    Start-Sleep -Milliseconds 700
    $t = Get-Content $log -Raw -ErrorAction SilentlyContinue
    if ($t -match '(?m)^(DONE|ERROR)') { break }
    if ($browser.HasExited) { 'browser closed early'; break }
  }
} finally {
  # only the two programs started above, and their own children
  foreach ($p in $browser, $server) { if (-not $p.HasExited) { taskkill /PID $p.Id /T /F | Out-Null } }
  # leave no browser data or cache behind
  for ($i = 0; $i -lt 10 -and (Test-Path "$Work\profile"); $i++) { Start-Sleep -Milliseconds 500; Remove-Item -LiteralPath "$Work\profile" -Recurse -Force -Confirm:$false -ErrorAction SilentlyContinue }
  "temporary browser data left: $(Test-Path "$Work\profile")"
}
Get-Content $log
