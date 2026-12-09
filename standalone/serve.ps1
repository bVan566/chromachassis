# ChromaChassis: local launcher.
#
# Serves this folder at http://localhost:<port>/ on this computer only and opens ChromaChassis in the default browser.
# Browsers do not let a page opened straight from disk read local video files, so use this launcher to play videos
# stored on this PC (put them in the "media" folder). Close this window to stop it.
#
# Works with the Windows PowerShell 5.1 that ships with Windows 10 and 11. No install, no admin rights, nothing written
# outside this window.

param([switch]$NoBrowser)

$ErrorActionPreference = 'Stop'
$root = [System.IO.Path]::GetFullPath($PSScriptRoot)
if (-not $root.EndsWith([System.IO.Path]::DirectorySeparatorChar)) { $root += [System.IO.Path]::DirectorySeparatorChar }

$types = @{
  '.html' = 'text/html; charset=utf-8'; '.htm' = 'text/html; charset=utf-8'; '.js' = 'text/javascript; charset=utf-8'
  '.css' = 'text/css; charset=utf-8'; '.json' = 'application/json'; '.txt' = 'text/plain; charset=utf-8'
  '.vtt' = 'text/vtt; charset=utf-8'; '.svg' = 'image/svg+xml'; '.png' = 'image/png'; '.jpg' = 'image/jpeg'
  '.jpeg' = 'image/jpeg'; '.webp' = 'image/webp'; '.gif' = 'image/gif'; '.ico' = 'image/x-icon'
  '.mp4' = 'video/mp4'; '.m4v' = 'video/mp4'; '.webm' = 'video/webm'; '.ogv' = 'video/ogg'; '.mov' = 'video/quicktime'
  '.mp3' = 'audio/mpeg'; '.m4a' = 'audio/mp4'; '.m3u8' = 'application/vnd.apple.mpegurl'; '.ts' = 'video/mp2t'
  '.m4s' = 'video/iso.segment'
}

# Largest slice sent per request. Browsers ask for more as they play, and smaller slices keep the server responsive.
$maxSlice = 4MB

$listener = $null
foreach ($port in 8137..8157) {
  $candidate = New-Object System.Net.HttpListener
  $candidate.Prefixes.Add("http://localhost:$port/")
  try { $candidate.Start(); $listener = $candidate; break } catch { $candidate.Close() }
}
if (-not $listener) { Write-Host 'ChromaChassis could not find a free port between 8137 and 8157.'; Read-Host 'Press Enter to close'; exit 1 }

$url = "http://localhost:$port/index.html"
Write-Host ''
Write-Host '  ChromaChassis is running at:'
Write-Host "  $url"
Write-Host ''
Write-Host '  Keep this window open while you watch. Close it to stop ChromaChassis.'
Write-Host ''
if (-not $NoBrowser) { Start-Process $url }

function Send-Status($res, [int]$code, [string]$text) {
  $res.StatusCode = $code
  $bytes = [System.Text.Encoding]::UTF8.GetBytes($text)
  $res.ContentType = 'text/plain; charset=utf-8'
  $res.ContentLength64 = $bytes.Length
  $res.OutputStream.Write($bytes, 0, $bytes.Length)
}

try {
  while ($listener.IsListening) {
    $ctx = $listener.GetContext()
    $req = $ctx.Request
    $res = $ctx.Response
    try {
      if ($req.HttpMethod -ne 'GET' -and $req.HttpMethod -ne 'HEAD') { Send-Status $res 405 'Method not allowed'; continue }

      $rel = [System.Uri]::UnescapeDataString($req.Url.AbsolutePath).TrimStart('/')
      if ($rel -eq '') { $rel = 'index.html' }
      $full = [System.IO.Path]::GetFullPath((Join-Path $root $rel))
      # Only files inside this folder are served.
      if (-not $full.StartsWith($root, [System.StringComparison]::OrdinalIgnoreCase) -or -not (Test-Path -LiteralPath $full -PathType Leaf)) {
        Send-Status $res 404 'Not found'; continue
      }

      $ext = [System.IO.Path]::GetExtension($full).ToLowerInvariant()
      $res.ContentType = if ($types.ContainsKey($ext)) { $types[$ext] } else { 'application/octet-stream' }
      $res.Headers['Accept-Ranges'] = 'bytes'
      $res.Headers['Cache-Control'] = 'no-cache'

      $stream = [System.IO.File]::Open($full, 'Open', 'Read', 'ReadWrite')
      try {
        $length = $stream.Length
        $start = 0L; $end = $length - 1
        $range = $req.Headers['Range']
        if ($range -and $range -match '^bytes=(\d*)-(\d*)$') {
          if ($matches[1] -ne '') { $start = [int64]$matches[1]; if ($matches[2] -ne '') { $end = [int64]$matches[2] } }
          elseif ($matches[2] -ne '') { $start = [Math]::Max(0L, $length - [int64]$matches[2]) }
          if ($end -ge $length) { $end = $length - 1 }
          if ($start -gt $end) {
            $res.StatusCode = 416; $res.Headers['Content-Range'] = "bytes */$length"; $res.ContentLength64 = 0; continue
          }
          if ($end - $start + 1 -gt $maxSlice) { $end = $start + $maxSlice - 1 }
          $res.StatusCode = 206
          $res.Headers['Content-Range'] = "bytes $start-$end/$length"
        }
        $count = $end - $start + 1
        $res.ContentLength64 = $count
        if ($req.HttpMethod -eq 'GET' -and $count -gt 0) {
          [void]$stream.Seek($start, 'Begin')
          $buffer = New-Object byte[] 65536
          $left = $count
          while ($left -gt 0) {
            $read = $stream.Read($buffer, 0, [int][Math]::Min($buffer.Length, $left))
            if ($read -le 0) { break }
            $res.OutputStream.Write($buffer, 0, $read)
            $left -= $read
          }
        }
      } finally { $stream.Dispose() }
    } catch {
      # The browser cancelled the request (it does this all the time while seeking video); carry on.
    } finally {
      try { $res.OutputStream.Close() } catch { }
    }
  }
} finally {
  $listener.Stop()
  $listener.Close()
}
