# Local test server that uses only what Windows already has.
# It answers this PC only. Pictures made in the studio are saved to ../site/photos.
param([int]$Port = 8347, [string]$Work = "")
$root = (Resolve-Path (Join-Path $PSScriptRoot '..')).Path
$photos = Join-Path $root 'site\photos'
New-Item -ItemType Directory -Force $photos | Out-Null
$types = @{ '.html'='text/html; charset=utf-8'; '.css'='text/css; charset=utf-8'; '.js'='text/javascript; charset=utf-8'; '.webp'='image/webp'; '.jpg'='image/jpeg'; '.png'='image/png'; '.svg'='image/svg+xml'; '.woff2'='font/woff2'; '.md'='text/plain; charset=utf-8' }
$l = New-Object System.Net.HttpListener
$l.Prefixes.Add("http://localhost:$Port/")
$l.Start()
Write-Output "Serving $root on http://localhost:$Port/site/"
while ($l.IsListening) {
  $c = $l.GetContext()
  try {
    $path = [Uri]::UnescapeDataString($c.Request.Url.AbsolutePath)
    $c.Response.Headers['Cache-Control'] = 'no-store'
    if ($c.Request.HttpMethod -eq 'POST' -and $path -match '^/save/([a-z0-9-]+\.(webp|jpg))$' -and $c.Request.Headers['Origin'] -eq "http://localhost:$Port") {
      $f = [IO.File]::Create((Join-Path $photos $Matches[1]))
      try { $c.Request.InputStream.CopyTo($f) } finally { $f.Close() }
      $c.Response.StatusCode = 204
    } elseif ($Work -and $c.Request.HttpMethod -eq 'POST' -and ($path -eq '/log' -or $path -eq '/test/sheet.jpg')) {
      if ($path -eq '/log') { $r = New-Object IO.StreamReader($c.Request.InputStream); Add-Content (Join-Path $Work 'log.txt') $r.ReadToEnd() -Encoding utf8 }
      else { $f = [IO.File]::Create((Join-Path $Work 'sheet.jpg')); try { $c.Request.InputStream.CopyTo($f) } finally { $f.Close() } }
      $c.Response.StatusCode = 204
    } elseif ($path -eq '/') {
      $c.Response.Redirect('/site/')
    } else {
      if ($path.EndsWith('/')) { $path += 'index.html' }
      $file = [IO.Path]::GetFullPath((Join-Path $root $path.TrimStart('/')))
      if ($file.StartsWith($root + '\') -and [IO.File]::Exists($file)) {
        $b = [IO.File]::ReadAllBytes($file)
        $t = $types[[IO.Path]::GetExtension($file).ToLower()]
        if (-not $t) { $t = 'application/octet-stream' }
        $c.Response.ContentType = $t
        $c.Response.ContentLength64 = $b.Length
        if ($c.Request.HttpMethod -ne 'HEAD') { $c.Response.OutputStream.Write($b, 0, $b.Length) }
      } else { $c.Response.StatusCode = 404 }
    }
  } catch { try { $c.Response.StatusCode = 500 } catch {} }
  try { $c.Response.Close() } catch {}
}
