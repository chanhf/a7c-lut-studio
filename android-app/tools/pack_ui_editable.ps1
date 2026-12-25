# 生成「索创 UI 可编辑包」zip：把 www 里的界面文件与预览/打包脚本放在 zip 根目录。
# 用法： pwsh -File tools\pack_ui_editable.ps1 [-VersionName 0.2.9]
param(
    [string]$VersionName = '0.2.9'
)

$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
$www = Join-Path $root 'app\src\main\assets\www'
$tpl = Join-Path $PSScriptRoot 'ui_editable_template'
$build = Join-Path $root 'build'
$release = Join-Path $root 'release'
$stage = Join-Path $build 'ui-editable-stage'
$out = Join-Path $release "索创-UI可编辑包-v$VersionName.zip"

if (-not (Test-Path -LiteralPath $www)) { throw "缺少界面源码：$www" }
if (-not (Test-Path -LiteralPath $tpl)) { throw "缺少模板目录：$tpl" }
New-Item -ItemType Directory -Force -Path $build, $release | Out-Null
if (Test-Path -LiteralPath $stage) { Remove-Item -LiteralPath $stage -Recurse -Force }
New-Item -ItemType Directory -Force -Path $stage | Out-Null

# 复制 www：4K 监看 raw 49MB 体积过大，不放进可编辑包（App 内覆盖时仍会使用 APK 内置资源；本地预览会回退 480p monitor.raw）
Get-ChildItem -LiteralPath $www -Recurse -File | ForEach-Object {
    $rel = $_.FullName.Substring($www.Length + 1)
    if ($rel -ieq 'assets\monitor_4k.raw' -or $rel -ieq 'assets/monitor_4k.raw') { return }
    $dest = Join-Path $stage $rel
    $dir = Split-Path -Parent $dest
    if (-not (Test-Path -LiteralPath $dir)) { New-Item -ItemType Directory -Force -Path $dir | Out-Null }
    Copy-Item -LiteralPath $_.FullName -Destination $dest -Force
}
Copy-Item -Path (Join-Path $tpl '*') -Destination $stage -Recurse -Force
# 把版本号写进可编辑包说明
$readme = Join-Path $stage '使用说明.md'
if (Test-Path -LiteralPath $readme) {
    $text = Get-Content -LiteralPath $readme -Raw -Encoding UTF8
    $text = $text.Replace('{{VERSION}}', $VersionName)
    Set-Content -LiteralPath $readme -Value $text -Encoding UTF8
}

if (-not (Test-Path -LiteralPath (Join-Path $stage 'index.html'))) { throw '暂存目录缺少 index.html' }
if (Test-Path -LiteralPath $out) { Remove-Item -LiteralPath $out -Force }
Compress-Archive -Path (Join-Path $stage '*') -DestinationPath $out -CompressionLevel Optimal
Remove-Item -LiteralPath $stage -Recurse -Force
$hash = (Get-FileHash -LiteralPath $out -Algorithm SHA256).Hash.ToLower()
Write-Host "已生成：$out"
Write-Host "SHA-256：$hash"
Write-Host ("大小：{0:N0} 字节" -f (Get-Item -LiteralPath $out).Length)