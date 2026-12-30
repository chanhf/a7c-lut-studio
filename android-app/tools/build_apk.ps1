# 构建 索创（原 A7C LUT Studio）APK（不依赖 Gradle，只用 JDK + Android build-tools）
# 用法： pwsh -File tools\build_apk.ps1
param(
    [string]$Jdk = 'D:\dev\jdk',
    [string]$Sdk = 'D:\dev\android-sdk',
    [string]$BuildTools = '36.0.0',
    [string]$Platform = 'android-36',
    [string]$VersionName = '0.3.21',
    [int]$VersionCode = 33,
    [string]$PythonExe = 'python'
)

$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
$app = Join-Path $root 'app\src\main'
$res = Join-Path $app 'res'
$assets = Join-Path $app 'assets'
$raw2k = Join-Path $assets 'www\assets\monitor_2k.raw'
if (-not (Test-Path -LiteralPath $raw2k)) {
    Write-Host '[0/7] 未找到 monitor_2k.raw，尝试从 GitHub Release 下载...'
    & (Join-Path $PSScriptRoot 'fetch_assets.ps1') -Version "v$VersionName"
}
$manifest = Join-Path $app 'AndroidManifest.xml'
$javaRoot = Join-Path $app 'java'
$javaSrc = @(Get-ChildItem -LiteralPath (Join-Path $app 'java\com\chanhf\a7clut') -Filter '*.java' | ForEach-Object { $_.FullName })
$zxingJar = Join-Path $root 'app\libs\zxing-core-3.5.3.jar'
$build = Join-Path $root 'build'
$gen = Join-Path $build 'gen'
$classes = Join-Path $build 'classes'
$dex = Join-Path $build 'dex'
$release = Join-Path $root 'release'
$keystore = Join-Path $root 'keystore\a7clut.jks'

$javac = Join-Path $Jdk 'bin\javac.exe'
$keytool = Join-Path $Jdk 'bin\keytool.exe'
$androidJar = Join-Path $Sdk "platforms\$Platform\android.jar"
$bt = Join-Path $Sdk "build-tools\$BuildTools"
$aapt2 = Join-Path $bt 'aapt2.exe'
$d8 = Join-Path $bt 'd8.bat'
$zipalign = Join-Path $bt 'zipalign.exe'
$apksigner = Join-Path $bt 'apksigner.bat'

if (-not (Test-Path -LiteralPath $PythonExe)) {
    $pyCmd = Get-Command $PythonExe -ErrorAction SilentlyContinue
    if (-not $pyCmd) { throw "缺少构建工具：$PythonExe" }
    $PythonExe = $pyCmd.Source
}
foreach ($p in @($javac, $keytool, $androidJar, $aapt2, $d8, $zipalign, $apksigner, $zxingJar)) {
    if (-not (Test-Path -LiteralPath $p)) { throw "缺少构建工具：$p" }
}
# d8.bat / apksigner.bat 通过 JAVA_HOME / PATH 找 java
$env:JAVA_HOME = $Jdk
$env:Path = "$(Join-Path $Jdk 'bin');$env:Path"

foreach ($p in @($res, $assets, $manifest, $javaRoot)) {
    if (-not (Test-Path -LiteralPath $p)) { throw "缺少源码/资源：$p" }
}

if (Test-Path -LiteralPath $build) { Remove-Item -LiteralPath $build -Recurse -Force }
New-Item -ItemType Directory -Force -Path $build, $gen, $classes, $dex, $release | Out-Null
if (-not (Test-Path -LiteralPath $keystore)) {
    New-Item -ItemType Directory -Force -Path (Split-Path $keystore) | Out-Null
    Write-Host "[1/7] 生成签名密钥 $keystore"
    & $keytool -genkeypair -noprompt -keystore $keystore -storepass a7clut2026 -keypass a7clut2026 `
        -alias a7clut -keyalg RSA -keysize 2048 -validity 10000 `
        -dname 'CN=A7C LUT Studio, OU=chanhf, O=chanhf, L=Foshan, ST=Guangdong, C=CN' | Out-Host
    if ($LASTEXITCODE -ne 0) { throw 'keytool 生成密钥失败' }
} else {
    Write-Host "[1/7] 复用签名密钥 $keystore"
}

Write-Host "[2/7] aapt2 编译资源"
& $aapt2 compile --dir $res -o (Join-Path $build 'res.zip')
if ($LASTEXITCODE -ne 0) { throw 'aapt2 compile 失败' }

Write-Host "[3/7] aapt2 链接资源（assets 稍后由 Python 以 level 9 压缩写入）"
$baseApk = Join-Path $build 'base-unsigned.apk'
& $aapt2 link -o $baseApk `
    -I $androidJar `
    --manifest $manifest `
    --java $gen `
    --min-sdk-version 24 `
    --target-sdk-version 34 `
    --version-code $VersionCode `
    --version-name $VersionName `
    --auto-add-overlay `
    (Join-Path $build 'res.zip')
if ($LASTEXITCODE -ne 0) { throw 'aapt2 link 失败' }

Write-Host "[4/7] javac 编译 Java"
& $javac --release 11 -encoding UTF-8 -classpath "$androidJar;$zxingJar" -d $classes $javaSrc
if ($LASTEXITCODE -ne 0) { throw 'javac 失败' }

Write-Host "[5/7] d8 生成 classes.dex（含 ZXing core）"
$classDir = Join-Path $classes 'com\chanhf\a7clut'
& $d8 --release --lib $androidJar --min-api 24 --output $dex (Join-Path $classDir '*.class') $zxingJar
if ($LASTEXITCODE -ne 0) { throw 'd8 失败' }
$dexFile = Join-Path $dex 'classes.dex'

Write-Host "[6/7] 组装 APK 并 zipalign"
$unsignedApk = Join-Path $build 'app-unsigned.apk'
$alignedApk = Join-Path $build 'app-aligned.apk'
$pyCode = @'
import os, shutil, sys, zipfile
base, assets_dir, dex_file, out = sys.argv[1:5]
with zipfile.ZipFile(base, 'r') as zin, zipfile.ZipFile(out, 'w', compression=zipfile.ZIP_DEFLATED, compresslevel=9) as z:
    for item in zin.infolist():
        z.writestr(item, zin.read(item.filename))
    names = set(z.namelist())
    if 'classes.dex' not in names:
        z.write(dex_file, 'classes.dex', compress_type=zipfile.ZIP_DEFLATED, compresslevel=9)
    for root, _, files in os.walk(assets_dir):
        for f in files:
            full = os.path.join(root, f)
            arc = 'assets/' + os.path.relpath(full, assets_dir).replace(os.sep, '/')
            if arc not in names:
                z.write(full, arc, compress_type=zipfile.ZIP_DEFLATED, compresslevel=9)
print('apk entries:', len(zipfile.ZipFile(out).namelist()))
'@
$pyFile = Join-Path $build 'pack_apk.py'
Set-Content -LiteralPath $pyFile -Value $pyCode -Encoding utf8
& $PythonExe $pyFile $baseApk $assets $dexFile $unsignedApk
if ($LASTEXITCODE -ne 0) { throw '组装 APK 失败' }
& $zipalign -f -p 4 $unsignedApk $alignedApk
if ($LASTEXITCODE -ne 0) { throw 'zipalign 失败' }

Write-Host "[7/7] apksigner 签名"
$outApk = Join-Path $release "A7C-LUT-Studio-v$VersionName.apk"
& $apksigner sign --ks $keystore --ks-key-alias a7clut --ks-pass pass:a7clut2026 --key-pass pass:a7clut2026 --out $outApk $alignedApk
if ($LASTEXITCODE -ne 0) { throw 'apksigner 签名失败' }
& $apksigner verify --verbose --print-certs $outApk | Out-Host
if ($LASTEXITCODE -ne 0) { throw 'apksigner 校验失败' }

$fi = Get-Item -LiteralPath $outApk
$sha = (Get-FileHash -LiteralPath $outApk -Algorithm SHA256).Hash.ToLower()
Write-Host ("APK 输出：{0}" -f $fi.FullName)
Write-Host ("大小：{0:N0} 字节  SHA256：{1}" -f $fi.Length, $sha)