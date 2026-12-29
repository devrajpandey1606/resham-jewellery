# Clicks through the real pages in a hidden browser, on a throwaway database. Steps come from a JSON file.
param([Parameter(Mandatory)][string]$Steps, [Parameter(Mandatory)][string]$Out, [int]$Port = 8461)
$ErrorActionPreference = 'Stop'; $dbg = $Port + 1000
$tmp = Join-Path ([Environment]::GetFolderPath('LocalApplicationData') + '\Temp') ('resham-test-' + [guid]::NewGuid().ToString('N').Substring(0, 8)); New-Item -ItemType Directory "$tmp\data" | Out-Null; New-Item -ItemType Directory -Force $Out | Out-Null
$server = Start-Process powershell -WindowStyle Hidden -PassThru -RedirectStandardOutput "$tmp\out.txt" -ArgumentList "-NoProfile -ExecutionPolicy Bypass -File `"$PSScriptRoot\start.ps1`" -Port $Port -Data `"$tmp\data`""
$chrome = Start-Process "$env:ProgramFiles\Google\Chrome\Application\chrome.exe" -WindowStyle Hidden -PassThru -ArgumentList "--headless=new --disable-gpu --mute-audio --no-first-run --disable-extensions --hide-scrollbars --remote-debugging-port=$dbg --user-data-dir=`"$tmp\p`" about:blank"
$script:id = 0; $script:errs = @()
function Invoke-Cdp($m, $p = @{}) {
  $script:id++; $my = $script:id; $b = [Text.Encoding]::UTF8.GetBytes((@{ id = $my; method = $m; params = $p } | ConvertTo-Json -Depth 9 -Compress)); $ws.SendAsync([ArraySegment[byte]]::new($b), 'Text', $true, [Threading.CancellationToken]::None).Wait()
  while ($true) { $ms = New-Object IO.MemoryStream; $buf = New-Object byte[] 262144; do { $t = $ws.ReceiveAsync([ArraySegment[byte]]::new($buf), [Threading.CancellationToken]::None); if (-not $t.Wait(30000)) { throw "no answer to $m" }; $ms.Write($buf, 0, $t.Result.Count) } until ($t.Result.EndOfMessage); $r = [Text.Encoding]::UTF8.GetString($ms.ToArray()) | ConvertFrom-Json
    if ($r.method -eq 'Runtime.exceptionThrown') { $script:errs += 'EXCEPTION ' + $r.params.exceptionDetails.exception.description }; if ($r.method -eq 'Log.entryAdded' -and $r.params.entry.level -eq 'error') { $script:errs += 'LOG ' + $r.params.entry.text + ' ' + $r.params.entry.url }; if ($r.id -eq $my) { return $r.result } }
}
function Invoke-Js($e) { $r = Invoke-Cdp 'Runtime.evaluate' @{ expression = $e; awaitPromise = $true; returnByValue = $true; userGesture = $true }; if ($r.exceptionDetails) { "JS ERROR $($r.exceptionDetails.exception.description)" } else { $r.result.value } }
try {
  for ($i = 0; $i -lt 60; $i++) { try { $tabs = Invoke-RestMethod "http://127.0.0.1:$dbg/json"; [void](Invoke-WebRequest -UseBasicParsing "http://localhost:$Port/api/shop"); break } catch { Start-Sleep -Milliseconds 300 } }
  $ws = New-Object Net.WebSockets.ClientWebSocket; $ws.ConnectAsync([Uri]($tabs | Where-Object type -eq 'page' | Select-Object -First 1).webSocketDebuggerUrl, [Threading.CancellationToken]::None).Wait(); foreach ($d in 'Page', 'Runtime', 'Log') { [void](Invoke-Cdp "$d.enable") }
  foreach ($x in ([IO.File]::ReadAllText($Steps) | ConvertFrom-Json)) {
    if ($x.size) { [void](Invoke-Cdp 'Emulation.setDeviceMetricsOverride' @{ width = $x.size[0]; height = $x.size[1]; deviceScaleFactor = 1; mobile = ($x.size[0] -lt 700) }) }
    if ($x.cpu) { [void](Invoke-Cdp 'Emulation.setCPUThrottlingRate' @{ rate = $x.cpu }) }
    if ($null -ne $x.calm) { [void](Invoke-Cdp 'Emulation.setEmulatedMedia' @{ features = @(@{ name = 'prefers-reduced-motion'; value = $(if ($x.calm) { 'reduce' } else { '' }) }) }) }
    if ($null -ne $x.go) { [void](Invoke-Cdp 'Page.navigate' @{ url = "http://localhost:$Port/$($x.go)" }); Start-Sleep -Milliseconds 1100 }
    if ($x.fill) { foreach ($f in $x.fill.psobject.Properties) { [void](Invoke-Js "document.querySelector('$($f.Name)').value='';document.querySelector('$($f.Name)').focus()"); [void](Invoke-Cdp 'Input.insertText' @{ text = $f.Value }) } }
    if ($x.click) { $p = Invoke-Js "(()=>{const e=[...document.querySelectorAll(``$($x.click)``)].find(e=>e.getClientRects().length);if(!e)return null;e.scrollIntoView({block:'center'});const r=e.getBoundingClientRect(),x=r.x+r.width/2,y=r.y+r.height/2,h=document.elementFromPoint(x,y);return x+' '+y+' '+(!!h&&(e.contains(h)||h.contains(e)))})()"
      if (-not $p) { "MISSING $($x.click)" } else { $p = $p -split ' '; if ($p[2] -ne 'true') { "COVERED $($x.click)" }; foreach ($t in 'mousePressed', 'mouseReleased') { [void](Invoke-Cdp 'Input.dispatchMouseEvent' @{ type = $t; x = [double]$p[0]; y = [double]$p[1]; button = 'left'; clickCount = 1 }) } }; Start-Sleep -Milliseconds 150 }
    if ($x.wait) { Start-Sleep -Milliseconds $x.wait }
    if ($x.js) { "$($x.say): $(Invoke-Js $x.js)" }
    if ($x.shot) { $r = Invoke-Cdp 'Page.captureScreenshot' @{ format = 'jpeg'; quality = 82 }; [IO.File]::WriteAllBytes((Join-Path $Out "$($x.shot).jpg"), [Convert]::FromBase64String($r.data)) }
  }
} catch { "STOPPED $_" } finally {
  foreach ($p in $chrome, $server) { if (-not $p.HasExited) { try { taskkill /PID $p.Id /T /F 2>$null | Out-Null } catch {} } }
  Start-Sleep -Milliseconds 900; $o = Get-Content "$tmp\out.txt" -Raw; if ($o -match 'Exception') { $o }; for ($i = 0; $i -lt 8 -and (Test-Path -LiteralPath $tmp); $i++) { try { [IO.Directory]::Delete($tmp, $true) } catch { Start-Sleep -Milliseconds 400 } }
  "page errors: $($script:errs.Count)"; $script:errs | Select-Object -Unique -First 8
}
