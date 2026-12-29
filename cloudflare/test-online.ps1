# Tests an online copy of the shop from outside, the way customers, staff and troublemakers would use it.
# Use it only on a copy with an empty TEST database: it places orders, makes accounts and changes prices.
# The two halves use different pieces, so -Part front and -Part back can run at the same time.
param([Parameter(Mandatory)][string]$Site, [string]$Code, [ValidateSet('front', 'back')][string[]]$Part = @('front', 'back'))
$ErrorActionPreference = 'Stop'; [Net.ServicePointManager]::SecurityProtocol = 'Tls12'; [Net.ServicePointManager]::DefaultConnectionLimit = 40
Add-Type -AssemblyName System.Net.Http, System.Web.Extensions
$json = New-Object Web.Script.Serialization.JavaScriptSerializer; $json.MaxJsonLength = 2e7; $script:good = 0; $script:bad = 0

function New-Visitor { $h = New-Object Net.Http.HttpClientHandler; $h.CookieContainer = New-Object Net.CookieContainer; $h.AllowAutoRedirect = $false; $c = New-Object Net.Http.HttpClient $h; $c.Timeout = [TimeSpan]::FromSeconds(40); $c }
function Start-Call($v, $method, $path, $data, $headers = @{ 'X-Resham' = '1' }, $type = 'application/json') {
  $m = New-Object Net.Http.HttpRequestMessage ([Net.Http.HttpMethod]::new($method)), "$Site$path"
  foreach ($k in $headers.Keys) { [void]$m.Headers.TryAddWithoutValidation($k, $headers[$k]) }
  if ($null -ne $data) {
    if ($data -is [byte[]]) { $m.Content = New-Object Net.Http.ByteArrayContent (, $data) } else { if ($data -isnot [string]) { $data = $json.Serialize($data) }; $m.Content = New-Object Net.Http.StringContent $data, ([Text.Encoding]::UTF8) }
    $m.Content.Headers.ContentType = [Net.Http.Headers.MediaTypeHeaderValue]::Parse($type)
  }
  $v.SendAsync($m)
}
function Read-Call($task) { $r = $task.GetAwaiter().GetResult(); $t = $r.Content.ReadAsStringAsync().GetAwaiter().GetResult(); $d = $null; if ("$($r.Content.Headers.ContentType)" -like 'application/json*') { $d = $json.DeserializeObject($t) }; [pscustomobject]@{ code = [int]$r.StatusCode; d = $d; text = $t; r = $r } }
function Call { Read-Call (Start-Call @args) }
function Check($what, $ok, $seen) { if ($ok) { $script:good++; "  ok   $what" } else { $script:bad++; "  FAIL $what   [$seen]" } }
function Is($what, $r, $code) { Check $what ($r.code -eq $code) "$($r.code) $($r.text.Substring(0, [math]::Min(160, $r.text.Length)))" }
function Key($word) { -join ([Security.Cryptography.SHA256]::Create().ComputeHash([Text.Encoding]::UTF8.GetBytes($word)) | ForEach-Object { $_.ToString('x2') }) }
function Once { [guid]::NewGuid().ToString('N') }
function Rnd($x) { [math]::Floor([double]$x + .5) }
function Price($shop, $metal, $weight, $making, $stones) { $m = Rnd ([double]$shop.rates[$metal] * [double]$weight); $k = Rnd ($m * [double]$making); $m + $k + $stones + (Rnd (($m + $k + $stones) * [double]$shop.gst)) }
function PriceOf($shop, $p) { Price $shop $p.metal $p.weight $p.making $p.stones }
function Line($shop, $p, $qty) { $l = @{ id = $p.id; qty = $qty }; if ($p.size) { $l.size = $shop.sizes[$p.size].options[0] }; $l }
function Order($lines, $total, $more = @{}) { $o = @{ name = 'Test Buyer'; phone = '98765 43210'; how = 'Collect from the shop'; once = (Once); lines = @($lines); total = $total }; foreach ($k in $more.Keys) { $o[$k] = $more[$k] }; $o }

$anon = New-Visitor; $boss = New-Visitor; $tag = (Once).Substring(0, 8)
$s = (Call $anon GET '/api/shop').d
if ($Part -contains 'front') {
$p = $s.pieces[1]; $one = PriceOf $s $p; $startStock = $p.stock
'The shop'
Check 'shows its pieces' ($s.pieces.Count -ge 12) $s.pieces.Count
Check 'asks devices to stretch passwords' $s.stretch $s.stretch
$r = Call $anon GET '/'; Check 'pages carry the safety rules' ($r.code -eq 200 -and $r.r.Headers.ToString() -match "default-src 'self'" -and $r.r.Headers.ToString() -match 'nosniff') $r.code
Is 'an unknown page says so' (Call $anon GET '/nothing-here') 404
Is 'the server code cannot be read' (Call $anon GET '/_worker.js') 404
Is 'an unknown request is refused' (Call $anon GET '/api/nothing') 404

'Orders'
$o = Order (Line $s $p 2) ($one * 2); $a = Call $anon POST '/api/orders' $o
Is 'an order is taken' $a 200; Check 'with the right total' ($a.d.total -eq $one * 2) $a.d.total
$b = Call $anon POST '/api/orders' $o; Check 'pressing twice makes one order' ($b.d.id -eq $a.d.id) $b.text
$after = (Call $anon GET '/api/shop').d.pieces[1].stock; Check 'stock goes down by two, once' ($after -eq $startStock - 2) $after
Is 'a cheaper made-up total is refused' (Call $anon POST '/api/orders' (Order (Line $s $p 1) 1)) 409
Is 'half a piece is refused' (Call $anon POST '/api/orders' (Order (Line $s $p 1.5) $one)) 400
Is 'minus one piece is refused' (Call $anon POST '/api/orders' (Order (Line $s $p -1) $one)) 400
Is 'a piece we do not have is refused' (Call $anon POST '/api/orders' (Order @{ id = 'constructor'; qty = 1 } $one)) 409
Is 'an empty bag is refused' (Call $anon POST '/api/orders' (Order @() 0)) 400
Is 'a wrong phone number is refused' (Call $anon POST '/api/orders' (Order (Line $s $p 1) $one @{ phone = '12345' })) 400
Is 'delivery needs a real PIN code' (Call $anon POST '/api/orders' (Order (Line $s $p 1) $one @{ how = 'Deliver'; address = '12 Example Road, Bengaluru'; pin = '12' })) 400
Is 'online payment is refused with no gateway' (Call $anon POST '/api/orders' (Order (Line $s $p 1) $one @{ pay = 'online' })) 409
$d = $s.design; $mk = @($d.metals.Keys)[0]; $sk = @($d.stones.Keys)[0]; $ck = @($d.carats.Keys)[0]
$ring = Price $s $d.metals[$mk].metal $d.metals[$mk].weight $d.making (Rnd ([double]$d.stones[$sk].carat * [double]$d.carats[$ck]))
Is 'a designed ring is priced here, not by the visitor' (Call $anon POST '/api/orders' (Order @{ ring = @{ metal = $mk; stone = $sk; carat = $ck }; size = $s.sizes.ring.options[0]; engraving = 'A & B'; qty = 1 } $ring)) 200

'Requests from elsewhere'
Is 'without our mark' (Call $anon POST '/api/orders' (Order (Line $s $p 1) $one) @{}) 403
Is 'from another website' (Call $anon POST '/api/orders' (Order (Line $s $p 1) $one) @{ 'X-Resham' = '1'; Origin = 'https://evil.example' }) 403
Is 'not JSON' (Call $anon POST '/api/letters' 'hello' @{ 'X-Resham' = '1' } 'text/plain') 415
Is 'broken JSON' (Call $anon POST '/api/letters' '{"email":') 400
Is 'far too much text' (Call $anon POST '/api/letters' ('{"email":"' + ('a' * 70000) + '"}')) 413
Is 'staff pages closed to strangers' (Call $anon GET '/api/staff/all') 401
Is 'a made-up sign-in is refused' (Call (New-Visitor) GET '/api/staff/all' $null @{ Cookie = 'staff=' + ('a' * 64) }) 401

'Visits'
$day = [DateTime]::UtcNow.AddHours(5.5).Date.AddDays(8); while ($s.shop.open.days -notcontains [int]$day.DayOfWeek) { $day = $day.AddDays(1) }; $closed = $day; while ($s.shop.open.days -contains [int]$closed.DayOfWeek) { $closed = $closed.AddDays(1) }
$slots = $s.shop.open.slots; $v = @{ name = 'Test Visitor'; phone = '9876543210'; date = $day.ToString('yyyy-MM-dd'); time = $slots[0]; note = '' }
$many = 1..6 | ForEach-Object { Start-Call (New-Visitor) POST '/api/visits' $v }; $got = @($many | ForEach-Object { (Read-Call $_).code })
Check 'six people, one time: one gets it' (@($got -eq 200).Count -eq 1 -and @($got -eq 409).Count -eq 5) ($got -join ' ')
$v.date = $closed.ToString('yyyy-MM-dd'); Is 'closed days are refused' (Call $anon POST '/api/visits' $v) 400
$v.date = '2020-01-01'; Is 'past days are refused' (Call $anon POST '/api/visits' $v) 400
}
if ($Part -contains 'back') {
$p = $s.pieces[0]; $one = PriceOf $s $p; $a = Call $anon POST '/api/orders' (Order (Line $s $p 2) ($one * 2))
'Customers'
$cust = New-Visitor; $mail = "test-$tag@example.com"; $acc = @{ name = "Robert'); DROP TABLE orders;--"; phone = '9876543210'; email = $mail; password = (Key 'one') }
Is 'an account is made, whatever the name' (Call $cust POST '/api/signup' $acc) 200
Is 'a password that was not stretched is refused' (Call (New-Visitor) POST '/api/signup' @{ name = 'Test'; phone = '9876543210'; email = "x$mail"; password = 'admin' }) 400
Is 'one account per email' (Call (New-Visitor) POST '/api/signup' $acc) 409
Is 'a wrong password is refused' (Call (New-Visitor) POST '/api/signin' @{ email = $mail; password = (Key 'two') }) 401
Is 'an injection in place of a password is refused' (Call (New-Visitor) POST '/api/signin' @{ email = $mail; password = "' OR 1=1 --" }) 401
Is 'the right password signs in' (Call (New-Visitor) POST '/api/signin' @{ email = $mail.ToUpper(); password = (Key 'one') }) 200
$co = Call $cust POST '/api/orders' (Order (Line $s $p 1) $one); $me = (Call $cust GET '/api/me').d
Check 'the customer sees their own order' (@($me.orders).Count -eq 1 -and $me.orders[0].id -eq $co.d.id) (@($me.orders).Count)
Check 'and nobody else sees it' (-not (Call $anon GET '/api/me').d.customer) ''
Is 'favourites are kept' (Call $cust PUT '/api/saved' @{ saved = @($p.id, '<b>') }) 200
Check 'only real ones' ((Call $cust GET '/api/me').d.saved.Count -eq 1) ''
Is 'a customer is not staff' (Call $cust GET '/api/staff/all') 401

'Staff'
Is 'a wrong setup code is refused' (Call $boss POST '/api/staff/setup' @{ name = 'Boss'; password = (Key 'boss'); code = 'WRONGCODE' }) 403
Is 'the right code makes the owner' (Call $boss POST '/api/staff/setup' @{ name = 'Boss'; password = (Key 'boss'); code = $Code }) 200
Is 'the code works once only' (Call (New-Visitor) POST '/api/staff/setup' @{ name = 'Thief'; password = (Key 'x'); code = $Code }) 403
$all = (Call $boss GET '/api/staff/all').d; Check 'the owner sees every order' (@($all.orders).Count -ge 2) (@($all.orders).Count)
Is 'the owner adds a helper' (Call $boss POST '/api/staff/people' @{ name = 'Helper'; password = (Key 'h1'); perms = @('orders', 'pieces'); owner = $false }) 200
$help = New-Visitor; Is 'the helper signs in' (Call $help POST '/api/staff/signin' @{ name = 'helper'; password = (Key 'h1') }) 200
Is 'but must choose a password first' (Call $help PUT '/api/staff/shop' @{ name = 'Mine' }) 403
Is 'and does' (Call $help PUT '/api/staff/password' @{ old = (Key 'h1'); password = (Key 'h2') }) 200
$seen = (Call $help GET '/api/staff/all').d; Check 'a helper sees no customers, staff or history' (-not @($seen.customers).Count -and -not @($seen.staff).Count -and -not @($seen.history).Count -and @($seen.orders).Count) ''
foreach ($t in @(@('PUT', 'prices'), @('PUT', 'shop'), @('PUT', 'payments'), @('POST', 'people'), @('POST', 'market'), @('PUT', 'people/1'), @('POST', 'customers/1/code'))) { Is "a helper may not: $($t -join ' ')" (Call $help $t[0] "/api/staff/$($t[1])" @{}) 403 }
Is 'a helper may move an order on' (Call $help PATCH "/api/staff/orders/$($a.d.id)" @{ status = 'Confirmed' }) 200
Is 'a helper may not cancel it' (Call $help PATCH "/api/staff/orders/$($a.d.id)" @{ status = 'Cancelled' }) 403
$q = @{}; foreach ($k in 'name', 'means', 'type', 'kind', 'tone', 'big', 'metal', 'weight', 'making', 'stones', 'set', 'size', 'about', 'photo') { $q[$k] = $p[$k] }; $q.pos = 0; $q.hidden = $false
$q.stock = 1; $q.weight = .1; $q.stones = 0; Is 'a helper may set the stock' (Call $help PUT "/api/staff/pieces/$($p.id)" $q) 200
$now = (Call $anon GET '/api/shop').d; $np = $now.pieces | Where-Object { $_.id -eq $p.id }; Check 'but the price stays' ($np.weight -eq $p.weight -and $np.stones -eq $p.stones -and $np.stock -eq 1) "$($np.weight) $($np.stock)"

'The last piece'
$many = 1..8 | ForEach-Object { Start-Call (New-Visitor) POST '/api/orders' (Order (Line $s $p 1) $one) }; $got = @($many | ForEach-Object { (Read-Call $_).code })
Check 'eight people, one piece: one gets it' (@($got -eq 200).Count -eq 1 -and @($got -eq 409).Count -eq 7) ($got -join ' ')
Check 'the shop says it is sold out' (((Call $anon GET '/api/shop').d.pieces | Where-Object { $_.id -eq $p.id }).stock -eq 0) ''
Is 'the owner cancels an order' (Call $boss PATCH "/api/staff/orders/$($a.d.id)" @{ status = 'Cancelled' }) 200
Check 'and its two pieces are back on sale' (((Call $anon GET '/api/shop').d.pieces | Where-Object { $_.id -eq $p.id }).stock -eq 2) ''

'Photos'
$webp = [IO.File]::ReadAllBytes((Get-ChildItem (Join-Path $PSScriptRoot '..\site\photos') -Filter *.webp | Sort-Object Length | Select-Object -First 1).FullName); $up = Call $help POST '/api/staff/photo' $webp @{ 'X-Resham' = '1' } 'image/webp'
Is 'a photo is kept' $up 200; $r = $anon.GetByteArrayAsync("$Site/media/$($up.d.photo).webp").GetAwaiter().GetResult(); Check 'and comes back the same' ([Convert]::ToBase64String($r) -eq [Convert]::ToBase64String($webp)) $r.Length
Is 'a disguised file is refused' (Call $help POST '/api/staff/photo' ([Text.Encoding]::UTF8.GetBytes('<script>alert(1)</script>' * 9)) @{ 'X-Resham' = '1' } 'image/webp') 400
Is 'strangers cannot send photos' (Call $anon POST '/api/staff/photo' $webp @{ 'X-Resham' = '1' } 'image/webp') 401

'Payment place'
Is 'an unsafe link is refused' (Call $boss PUT '/api/staff/payments' @{ name = 'Pay'; link = 'http://pay.example.com' }) 400
Is 'a script link is refused' (Call $boss PUT '/api/staff/payments' @{ name = 'Pay'; link = 'javascript:alert(1)' }) 400
Is 'a real link is kept' (Call $boss PUT '/api/staff/payments' @{ name = 'Test Pay'; link = 'https://pay.example.com/x?a={amount}&o={order}' }) 200
$now = (Call $anon GET '/api/shop').d; $pay = Call $anon POST '/api/orders' (Order (Line $now $p 1) (PriceOf $now $p) @{ pay = 'online' })
Check 'the customer gets the link with order and amount' ($pay.d.link.url -eq "https://pay.example.com/x?a=$($pay.d.total)&o=$($pay.d.id)") $pay.text
Is 'a helper may not mark it paid' (Call $help POST "/api/staff/orders/$($pay.d.id)/paid" @{ paid = $true }) 403
Is 'the owner may' (Call $boss POST "/api/staff/orders/$($pay.d.id)/paid" @{ paid = $true }) 200
Is 'the gateway can be taken off' (Call $boss PUT '/api/staff/payments' @{ off = $true }) 200

'Live prices'
$m = Call $boss POST '/api/staff/market' @{ approve = $true }; Is 'the market is asked' $m 200; Check 'and both metals answer' ($null -eq $m.d.wrong) "$($m.d.wrong): $($m.d.why)"
$now = (Call $anon GET '/api/shop').d; Check '18K is three quarters of 24K, 22K eleven twelfths' ([math]::Abs($now.rates['22K gold'] / $now.rates['18K gold'] - 22 / 18) -lt .001) ''
"         today: " + (@($now.rates.Keys | ForEach-Object { "$_ Rs $($now.rates[$_])" }) -join ', ')

'Locked out and forgotten'
$id = ((Call $boss GET '/api/staff/all').d.staff | Where-Object { $_.name -eq 'Helper' }).id
Is 'the owner cannot lock themselves out' (Call $boss PUT "/api/staff/people/$($all.me.id)" @{ perms = @(); owner = $false; active = $false }) 409
Is 'the owner turns the helper off' (Call $boss PUT "/api/staff/people/$id" @{ perms = @('orders'); owner = $false; active = $false }) 200
Is 'and they are out at once' (Call $help GET '/api/staff/all') 401
$cid = ((Call $boss GET '/api/staff/all').d.customers | Where-Object { $_.email -eq $mail }).id; $rc = (Call $boss POST "/api/staff/customers/$cid/code" @{}).d.code; $new = New-Visitor
Is 'a password code works' (Call $new POST '/api/reset' @{ email = $mail; code = $rc; password = (Key 'three') }) 200
Is 'once only' (Call (New-Visitor) POST '/api/reset' @{ email = $mail; code = $rc; password = (Key 'four') }) 400
Check 'and signs out the old devices' (-not (Call $cust GET '/api/me').d.customer) ''
Is 'a customer can erase their account' (Call $new DELETE '/api/me' @{ password = (Key 'three') }) 200
Is 'and it is gone' (Call (New-Visitor) POST '/api/signin' @{ email = $mail; password = (Key 'three') }) 401
$got = 1..14 | ForEach-Object { (Call (New-Visitor) POST '/api/staff/signin' @{ name = 'Boss'; password = (Key "guess$_") }).code }
Check 'guessing a staff password gets shut out' ($got[0] -eq 401 -and $got[-1] -eq 429) ($got -join ' ')
Check 'the shop itself keeps working' ((Call $anon GET '/api/shop').code -eq 200) ''}
"`n$good passed, $bad failed"
