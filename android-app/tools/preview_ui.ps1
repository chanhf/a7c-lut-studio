# 无 Android 环境的界面预览服务器（纯 PowerShell / TcpListener，不需要管理员权限）
# 用法： pwsh -File tools\preview_ui.ps1  或  powershell -File tools\preview_ui.ps1
param(
    [string]$Root = (Join-Path (Split-Path -Parent $PSScriptRoot) 'app\src\main\assets\www'),
    [int]$Port = 8765,
    [switch]$NoBrowser
)

$ErrorActionPreference = 'Stop'
$rootFull = (Resolve-Path -LiteralPath $Root).Path
$listener = [System.Net.Sockets.TcpListener]::new([System.Net.IPAddress]::Loopback, $Port)
$listener.Start()
$url = "http://127.0.0.1:$Port/index.html"
Write-Host "界面预览：$url"
Write-Host "根目录：$rootFull（Ctrl+C 停止）"
if (-not $NoBrowser) { Start-Process $url }

$mimeMap = @{
    '.html' = 'text/html; charset=utf-8'
    '.htm'  = 'text/html; charset=utf-8'
    '.css'  = 'text/css; charset=utf-8'
    '.js'   = 'text/javascript; charset=utf-8'
    '.mjs'  = 'text/javascript; charset=utf-8'
    '.json' = 'application/json; charset=utf-8'
    '.svg'  = 'image/svg+xml'
    '.png'  = 'image/png'
    '.jpg'  = 'image/jpeg'
    '.jpeg' = 'image/jpeg'
    '.webp' = 'image/webp'
    '.gif'  = 'image/gif'
    '.ico'  = 'image/x-icon'
    '.wasm' = 'application/wasm'
    '.bin'  = 'application/octet-stream'
    '.raw'  = 'application/octet-stream'
    '.woff' = 'font/woff'
    '.woff2' = 'font/woff2'
    '.ttf'  = 'font/ttf'
}

function Send-Reply {
    param($Stream, [int]$Code, [string]$Text, [string]$Mime, [byte[]]$Body, [bool]$HeadOnly)
    $len = if ($Body) { $Body.Length } else { 0 }
    $head = "HTTP/1.1 $Code $Text`r`nContent-Type: $Mime`r`nContent-Length: $len`r`nCache-Control: no-store`r`nConnection: close`r`n`r`n"
    $hb = [System.Text.Encoding]::ASCII.GetBytes($head)
    try {
        $Stream.Write($hb, 0, $hb.Length)
        if (-not $HeadOnly -and $len -gt 0) { $Stream.Write($Body, 0, $len) }
        $Stream.Flush()
    } catch { }
}

try {
    while ($true) {
        $client = $listener.AcceptTcpClient()
        try {
            $stream = $client.GetStream()
            $reader = [System.IO.StreamReader]::new($stream, [System.Text.Encoding]::ASCII, $false, 2048, $true)
            $line = $reader.ReadLine()
            while ($true) {
                $h = $reader.ReadLine()
                if ([string]::IsNullOrEmpty($h)) { break }
            }
            if ([string]::IsNullOrWhiteSpace($line)) { continue }
            $parts = $line.Split(' ')
            $method = $parts[0].ToUpperInvariant()
            $rawPath = if ($parts.Length -gt 1) { $parts[1] } else { '/' }
            $path = $rawPath.Split('?')[0]
            if ($path -eq '/') { $path = '/index.html' }
            try { $path = [System.Uri]::UnescapeDataString($path) } catch { }
            $rel = $path.TrimStart('/').Replace('/', [System.IO.Path]::DirectorySeparatorChar)
            $full = [System.IO.Path]::GetFullPath((Join-Path $rootFull $rel))
            $rootPrefix = $rootFull.TrimEnd([System.IO.Path]::DirectorySeparatorChar) + [System.IO.Path]::DirectorySeparatorChar
            if (-not $full.StartsWith($rootPrefix, [System.StringComparison]::OrdinalIgnoreCase)) {
                Send-Reply $stream 403 'Forbidden' 'text/plain; charset=utf-8' ([System.Text.Encoding]::UTF8.GetBytes('403 Forbidden')) ($method -eq 'HEAD')
                continue
            }
            if (Test-Path -LiteralPath $full -PathType Container) { $full = Join-Path $full 'index.html' }
            if (-not (Test-Path -LiteralPath $full -PathType Leaf)) {
                Send-Reply $stream 404 'Not Found' 'text/plain; charset=utf-8' ([System.Text.Encoding]::UTF8.GetBytes('404 Not Found')) ($method -eq 'HEAD')
                continue
            }
            $ext = [System.IO.Path]::GetExtension($full).ToLowerInvariant()
            $mime = if ($mimeMap.ContainsKey($ext)) { $mimeMap[$ext] } else { 'application/octet-stream' }
            $bytes = [System.IO.File]::ReadAllBytes($full)
            Send-Reply $stream 200 'OK' $mime $bytes ($method -eq 'HEAD')
        } catch {
        } finally {
            $client.Close()
        }
    }
} finally {
    $listener.Stop()
}