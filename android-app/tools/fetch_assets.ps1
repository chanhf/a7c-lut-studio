# 从 GitHub Release 下载构建 APK 所需的 4K 监看源 monitor_4k.raw（49.7 MB）
# 该文件超过 GitHub Git 单次 API 限制，因此随 Release 发布，不放进仓库树。
param([string]$Version = 'v0.2.9')

$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
$dest = Join-Path $root 'app\src\main\assets\www\assets\monitor_4k.raw'
$expected = 'c1edb078d417fe00ee1035d467d1752a7eff2e03d401d6225f8bdf6d9648b280'

if (Test-Path -LiteralPath $dest) {
    $h = (Get-FileHash -LiteralPath $dest -Algorithm SHA256).Hash.ToLower()
    if ($h -eq $expected) { Write-Host "monitor_4k.raw 已存在，SHA-256 校验通过"; exit 0 }
    Write-Host "monitor_4k.raw 校验不匹配，重新下载..."
}

New-Item -ItemType Directory -Force -Path (Split-Path -Parent $dest) | Out-Null
$url = "https://github.com/chanhf/a7c-lut-studio/releases/download/$Version/monitor_4k.raw"
Write-Host "下载 $url"
try {
    & curl.exe -L --fail --retry 3 --connect-timeout 20 -o $dest $url
    if ($LASTEXITCODE -ne 0) { throw "curl 退出码 $LASTEXITCODE" }
} catch {
    if (Test-Path -LiteralPath $dest) { Remove-Item -LiteralPath $dest -Force -ErrorAction SilentlyContinue }
    throw "下载 monitor_4k.raw 失败：$($_.Exception.Message)。可手动从 Release 下载后放到 $dest"
}
$h = (Get-FileHash -LiteralPath $dest -Algorithm SHA256).Hash.ToLower()
if ($h -ne $expected) {
    Remove-Item -LiteralPath $dest -Force
    throw "monitor_4k.raw SHA-256 不匹配：$h"
}
Write-Host "monitor_4k.raw 下载完成，SHA-256 校验通过"