# 从 GitHub Release 下载构建 APK 所需的 2K 监看源 monitor_2k.raw（约 22.1 MB，2560×1440，16 位，flags=1 字节平面无损格式）
# 该文件随 Release 发布，不放进 Git 仓库树（体积大）。
param([string]$Version = 'v0.3.0')

$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
$dest = Join-Path $root 'app\src\main\assets\www\assets\monitor_2k.raw'
$expected = 'b2b90ed4159c830996735bcaabab0e970d403365089d69c5b26c040f3f41d3d5'

if (Test-Path -LiteralPath $dest) {
    $h = (Get-FileHash -LiteralPath $dest -Algorithm SHA256).Hash.ToLower()
    if ($h -eq $expected) { Write-Host "monitor_2k.raw 已存在，SHA-256 校验通过"; exit 0 }
    Write-Host "monitor_2k.raw 校验不匹配，重新下载..."
}

New-Item -ItemType Directory -Force -Path (Split-Path -Parent $dest) | Out-Null
$url = "https://github.com/chanhf/a7c-lut-studio/releases/download/$Version/monitor_2k.raw"
Write-Host "下载 $url"
try {
    & curl.exe -L --fail --retry 3 --connect-timeout 20 -o $dest $url
    if ($LASTEXITCODE -ne 0) { throw "curl 退出码 $LASTEXITCODE" }
} catch {
    if (Test-Path -LiteralPath $dest) { Remove-Item -LiteralPath $dest -Force -ErrorAction SilentlyContinue }
    throw "下载 monitor_2k.raw 失败：$($_.Exception.Message)。可手动从 Release 下载后放到 $dest"
}
$h = (Get-FileHash -LiteralPath $dest -Algorithm SHA256).Hash.ToLower()
if ($h -ne $expected) {
    Remove-Item -LiteralPath $dest -Force
    throw "monitor_2k.raw SHA-256 不匹配：$h"
}
Write-Host "monitor_2k.raw 下载完成，SHA-256 校验通过"