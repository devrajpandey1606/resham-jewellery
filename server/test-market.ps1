# Checks automatic prices, stock and shop details with a pretend market and a throwaway database.
param([int]$Port = 8441)
$ErrorActionPreference = 'Stop'; Add-Type -AssemblyName System.Net.Http
$dir = Join-Path ([Environment]::GetFolderPath('LocalApplicationData') + '\Temp') ('resham-test-' + [guid]::NewGuid().ToString('N').Substring(0, 8)); New-Item -ItemType Directory "$dir\data" | Out-Null; $fp = $Port + 500
function Set-Market($gold, $plat, $mode = 'ok') { [IO.File]::WriteAllText("$dir\m.txt", "$gold|$plat|$mode") }; Set-Market 10000 4000
$fake = Start-Job { param($fp, $f)
  $l = New-Object Net.HttpListener; $l.Prefixes.Add("http://localhost:$fp/"); $l.Start()
  while ($true) { $c = $l.GetContext(); $m = [IO.File]::ReadAllText($f).Split('|'); $p = $c.Request.Url.AbsolutePath; if ($p -eq '/stop') { $c.Response.Close(); $l.Close(); return }; $at = [DateTime]::UtcNow; if ($m[2] -eq 'old') { $at = $at.AddDays(-9) }; $at = $at.ToString('yyyy-MM-ddTHH:mm:ssZ'); $o = 31.1034768; $b = ''
    if ($p -like '/backup*') { if ($m[2] -ne 'maindown') { $c.Response.StatusCode = 503 } else { $b = "{`"xau`":{`"price`":$($m[0]),`"currency`":`"INR`",`"unit`":`"gram`"},`"price_as_of`":`"$at`"}" } }
    elseif ($m[2] -eq 'maindown' -or $m[2] -eq 'down') { $c.Response.StatusCode = 500 } elseif ($m[2] -eq 'rubbish') { $b = '<html>hello' }
    elseif ($p -eq '/price/XAU/INR') { $b = "{`"currency`":`"INR`",`"symbol`":`"XAU`",`"price`":$([double]$m[0] * $o),`"updatedAt`":`"$at`"}" } else { $b = "{`"currency`":`"INR`",`"symbol`":`"XPT`",`"price`":$([double]$m[1] * $o),`"updatedAt`":`"$at`"}" }
    $x = [Text.Encoding]::UTF8.GetBytes($b); $c.Response.OutputStream.Write($x, 0, $x.Length); $c.Response.Close() } } -ArgumentList $fp, "$dir\m.txt"
$srv = Start-Process powershell -WindowStyle Hidden -PassThru -RedirectStandardOutput "$dir\out.txt" -ArgumentList "-NoProfile -ExecutionPolicy Bypass -File `"$PSScriptRoot\start.ps1`" -Port $Port -Data `"$dir\data`" -TestMarket http://localhost:$fp"
$script:good = 0; $script:bad = @(); $u = "http://localhost:$Port/api/"
function New-Browser { $h = New-Object Net.Http.HttpClientHandler; $h.CookieContainer = New-Object Net.CookieContainer; $c = New-Object Net.Http.HttpClient $h; $c.DefaultRequestHeaders.Add('X-Resham', '1'); $c }
function Send($b, $m, $p, $o) { $q = New-Object Net.Http.HttpRequestMessage ([Net.Http.HttpMethod]::new($m)), ($u + $p); if ($null -ne $o) { $q.Content = New-Object Net.Http.StringContent (ConvertTo-Json $o -Depth 8 -Compress), ([Text.Encoding]::UTF8), 'application/json' }; $r = $b.SendAsync($q).Result; $t = $r.Content.ReadAsStringAsync().Result; $d = $null; try { $d = $t | ConvertFrom-Json } catch {}; [pscustomobject]@{ s = [int]$r.StatusCode; d = $d } }
function Is($what, $got, $want) { if ("$got" -eq "$want") { $script:good++ } else { $script:bad += "$what : got '$got', wanted '$want'" } }
function Up($x) { [math]::Floor($x + .5) }; function Tara($rate) { $m = Up ($rate * 3.6); $k = Up ($m * .16); $m + $k + 245000 + (Up (($m + $k + 245000) * .03)) }
function Buy($id, $n, $total, $size = '12') { @{ once = [guid]::NewGuid().ToString('N'); lines = @(@{ id = $id; size = $size; qty = $n }); name = 'Test Person'; phone = '9876543210'; how = 'Collect from the shop'; total = $total } }
function Rates { $r = (Send $a GET 'shop').d.rates; "$($r.'22K gold') $($r.'18K gold') $($r.Platinum)" }
try {
  $a = New-Browser; $w = New-Browser; for ($i = 0; $i -lt 60; $i++) { try { if ((Send $a GET 'shop').d.market.at) { break } } catch {}; Start-Sleep -Milliseconds 300 }
  Is 'market rates used by themselves at the start' (Rates) '10771 8813 4385'
  $pw = [guid]::NewGuid().ToString(); [void](Send $w POST 'staff/setup' @{ name = 'Owner'; password = $pw }); Is 'order at the market price' (Send $a POST 'orders' (Buy 'tara' 1 (Tara 8813))).s 200
  Set-Market 10200 4040; $r = Send $w POST 'staff/market' @{}; Is 'small move follows' "$($r.d.moved) $($r.d.held) $(Rates)" 'True False 10986 8989 4429'
  $o = Send $a POST 'orders' (Buy 'tara' 1 (Tara 8813)); Is 'customer at the checkout keeps the price they saw' "$($o.s) $($o.d.total)" "200 $(Tara 8813)"; Is 'an older price is refused' (Send $a POST 'orders' (Buy 'tara' 1 294503)).s 409; Is 'new price works' (Send $a POST 'orders' (Buy 'tara' 1 (Tara 8989))).s 200
  Set-Market 14000 4040; $r = Send $w POST 'staff/market' @{}; Is 'big jump waits' "$($r.d.held) $(Rates)" 'True 10986 8989 4429'; Is 'staff see what is waiting' (Send $w GET 'staff/all').d.market.held.'22K gold' 15079
  $r = Send $w POST 'staff/market' @{ approve = $true }; Is 'owner accepts it' "$($r.d.held) $(Rates)" 'False 15079 12338 4429'
  foreach ($m in 'down', 'rubbish', 'old') { Set-Market 15000 4100 $m; $r = Send $w POST 'staff/market' @{}; Is "market $m keeps the last good price" "$($r.d.wrong) $(Rates)" 'gold and platinum 15079 12338 4429' }
  Set-Market 0 -5; $r = Send $w POST 'staff/market' @{ approve = $true }; Is 'nonsense price never used, even if accepted' (Rates) '15079 12338 4429'
  Set-Market 14100 4100 'maindown'; $r = Send $w POST 'staff/market' @{}; Is 'backup source takes over' "$((Send $w GET 'staff/all').d.market.from) $((Send $a GET 'shop').d.rates.'22K gold')" 'xaus.com 15187'
  $first = [guid]::NewGuid().ToString(); [void](Send $w POST 'staff/people' @{ name = 'Sales'; password = $first; owner = $false; perms = @('orders') }); $x = New-Browser; [void](Send $x POST 'staff/signin' @{ name = 'Sales'; password = $first }); [void](Send $x PUT 'staff/password' @{ old = $first; password = $pw }); Is 'sales cannot touch the market' (Send $x POST 'staff/market' @{ approve = $true }).s 403
  $st = @{ diamond = 210000; ruby = 96000; emerald = 78000; sapphire = 72000 }; Is 'extra percent' (Send $w PUT 'staff/prices' @{ auto = $true; gold = 20; platinum = 15.4; rates = @{}; stones = $st }).s 200; Is 'silly percent refused' (Send $w PUT 'staff/prices' @{ auto = $true; gold = 900; rates = @{}; stones = $st }).s 400
  Set-Market 14100 4100; [void](Send $w POST 'staff/market' @{}); Is 'percent used' (Send $a GET 'shop').d.rates.'22K gold' 15510
  [void](Send $w PUT 'staff/prices' @{ auto = $false; rates = @{ '22K gold' = 12000; '18K gold' = 9800; Platinum = 5200 }; stones = $st }); Set-Market 14300 4100; [void](Send $w POST 'staff/market' @{}); Is 'by hand stays by hand' (Rates) '12000 9800 5200'
  # stock
  $p = (Send $w GET 'staff/all').d.pieces | Where-Object id -eq 'neelam'; $body = @{}; foreach ($f in 'name', 'means', 'kind', 'type', 'metal', 'weight', 'making', 'stones', 'set', 'size', 'tone', 'about', 'photo', 'big') { $body[$f] = $p.$f }; $body.hidden = $false; $body.pos = 11; $body.stock = 99; [void](Send $w PUT 'staff/pieces/neelam' $body)
  Is 'two pendants bought' (Send $a POST 'orders' (Buy 'neelam' 2 823650 '16 inch')).s 200; Is '99 becomes 97' ((Send $a GET 'shop').d.pieces | Where-Object id -eq 'neelam').stock 97; $body.stock = 1; [void](Send $w PUT 'staff/pieces/neelam' $body); [void](Send $a POST 'orders' (Buy 'neelam' 1 411825 '16 inch')); Is 'last one sold' ((Send $a GET 'shop').d.pieces | Where-Object id -eq 'neelam').stock 0; Is 'out of stock cannot be bought' (Send $a POST 'orders' (Buy 'neelam' 1 411825 '16 inch')).s 409
  # shop details
  $d = @{ name = 'New Name'; phone = '+91 98765 43210'; email = 'new@example.com'; address = '5 New Street, Mysuru'; hours = 'Mondays only'; days = @(1); slots = @('10:15') }; Is 'details saved' (Send $w PUT 'staff/shop' $d).s 200; $s = (Send $a GET 'shop').d.shop; Is 'shop page gets them all' "$($s.name)|$($s.phone)|$($s.email)|$($s.address)|$($s.hours)" 'New Name|+91 98765 43210|new@example.com|5 New Street, Mysuru|Mondays only'
  $day = (Get-Date).Date.AddDays(2); while ($day.DayOfWeek -ne 'Monday') { $day = $day.AddDays(1) }; $v = @{ name = 'Test Person'; phone = '9876543210'; date = $day.ToString('yyyy-MM-dd'); time = '10:15'; note = '' }; Is 'new day and time can be booked' (Send $a POST 'visits' $v).s 200; $v.date = $day.AddDays(1).ToString('yyyy-MM-dd'); Is 'other days cannot' (Send $a POST 'visits' $v).s 400
  $d.slots = @('25:99'); Is 'impossible time refused' (Send $w PUT 'staff/shop' $d).s 400; $d.slots = @('10:15'); $d.days = @(); Is 'no open day refused' (Send $w PUT 'staff/shop' $d).s 400
} catch { $script:bad += "stopped: $_ $($_.ScriptStackTrace)" }
finally { taskkill /PID $srv.Id /T /F | Out-Null; try { [void](Invoke-WebRequest -UseBasicParsing "http://localhost:$fp/stop" -TimeoutSec 5) } catch {}; [void](Wait-Job $fake -Timeout 5); Remove-Job $fake -Force; Start-Sleep -Milliseconds 700; $log = Get-Content "$dir\out.txt" -Raw; try { [IO.Directory]::Delete($dir, $true) } catch { "left behind: $dir" } }
"$($script:good) passed, $($script:bad.Count) failed"; $script:bad; if ($log -match 'Exception') { $log.Substring(0, [Math]::Min(2000, $log.Length)) }
