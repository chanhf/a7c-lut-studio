# 从当前目录打包界面修改包：生成 ui-mod.zip（index.html 在 zip 根目录）
param(
    [string]$Output = (Join-Path $PSScriptRoot 'ui-mod.zip')
)

$ErrorActionPreference = 'Stop'
$root = $PSScriptRoot
$stage = Join-Path $root '.ui-pack-stage'
$exts = @('.html', '.htm', '.css', '.js', '.mjs', '.json', '.svg', '.png', '.jpg', '.jpeg', '.webp', '.gif', '.bin', '.raw', '.woff', '.woff2', '.ttf', '.txt')

if (Test-Path -LiteralPath $stage) { Remove-Item -LiteralPath $stage -Recurse -Force }
New-Item -ItemType Directory -Force -Path $stage | Out-Null
Get-ChildItem -LiteralPath $root -Recurse -File | Where-Object {
    $rel = $_.FullName.Substring($root.Length + 1)
    ($_.FullName -notlike "$stage*") -and ($exts -contains $_.Extension.ToLowerInvariant()) -and ($rel -ne '使用说明.md')
} | ForEach-Object {
    $rel = $_.FullName.Substring($root.Length + 1)
    $dest = Join-Path $stage $rel
    $dir = Split-Path -Parent $dest
    if (-not (Test-Path -LiteralPath $dir)) { New-Item -ItemType Directory -Force -Path $dir | Out-Null }
    Copy-Item -LiteralPath $_.FullName -Destination $dest -Force
}
if (-not (Test-Path -LiteralPath (Join-Path $stage 'index.html'))) { throw '缺少 index.html，无法打包' }
if (Test-Path -LiteralPath $Output) { Remove-Item -LiteralPath $Output -Force }
Compress-Archive -Path (Join-Path $stage '*') -DestinationPath $Output -CompressionLevel Optimal
Remove-Item -LiteralPath $stage -Recurse -Force
Write-Host "已生成：$Output"
Write-Host "把这个 zip 发到手机，在「索创 → 设置 → 界面修改包」里导入即可。"