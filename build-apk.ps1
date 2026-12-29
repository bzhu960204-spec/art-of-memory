# Builds the Android APK of the phone app (docs/mobile-app-design.md §8).
#   .\build-apk.ps1                 # debug APK: web build + cap sync + assembleDebug
#   .\build-apk.ps1 -Install        # also install it on the phone connected with USB debugging (adb)
#   .\build-apk.ps1 -Release        # signed release APK; creates the signing key on first use
#   .\build-apk.ps1 -Release -Install
# The APK is copied to release\art-of-memory-<version>[-debug].apk. Android Studio's JBR and the Android SDK are found
# by frontend\scripts\gradle.mjs. A debug and a release APK are signed with different keys: Android only installs one
# over the other after uninstalling, which deletes the data on the phone (export a backup first).
param(
    [switch]$Release,
    [switch]$Install,
    # Where a new release key is created; keep it (and android\keystore.properties) backed up outside the repository
    [string]$KeystorePath = (Join-Path $env:USERPROFILE '.android\aom-release.jks')
)

$ErrorActionPreference = 'Stop'
$frontend = Join-Path $PSScriptRoot 'frontend'
$android = Join-Path $frontend 'android'
$keystoreProps = Join-Path $android 'keystore.properties'

function First-Existing([string[]]$paths) {
    foreach ($p in $paths) { if ($p -and (Test-Path $p)) { return $p } }
    return $null
}

if ($Release -and -not (Test-Path $keystoreProps)) {
    $jbr = First-Existing @($env:AOM_JAVA_HOME, "$env:USERPROFILE\Android\android-studio\jbr", "$env:ProgramFiles\Android\Android Studio\jbr", $env:JAVA_HOME)
    $keytool = if ($jbr) { Join-Path $jbr 'bin\keytool.exe' } else { 'keytool' }
    if (Test-Path $KeystorePath) { throw "$KeystorePath already exists but $keystoreProps is missing. Restore keystore.properties from your backup." }
    Write-Host "No release signing key yet. Creating $KeystorePath"
    $password = $env:AOM_KEYSTORE_PASSWORD
    if (-not $password) {
        $secure = Read-Host 'Choose a keystore password (at least 6 characters)' -AsSecureString
        $password = [Runtime.InteropServices.Marshal]::PtrToStringAuto([Runtime.InteropServices.Marshal]::SecureStringToBSTR($secure))
    }
    if ($password.Length -lt 6) { throw 'The password must have at least 6 characters.' }
    New-Item -ItemType Directory (Split-Path $KeystorePath) -Force | Out-Null
    & $keytool -genkeypair -keystore $KeystorePath -alias art-of-memory -keyalg RSA -keysize 3072 -validity 36500 `
        -storepass $password -keypass $password -dname 'CN=Art of Memory' | Out-Null
    if ($LASTEXITCODE -ne 0) { throw 'keytool failed.' }
    @(
        "storeFile=$($KeystorePath -replace '\\', '/')",
        "storePassword=$password",
        'keyAlias=art-of-memory',
        "keyPassword=$password"
    ) | Set-Content -Encoding ascii $keystoreProps
    Write-Host "Saved the signing settings to $keystoreProps. Back up it and the keystore." -ForegroundColor Yellow
}

Push-Location $frontend
try {
    & npm.cmd run cap:sync
    if ($LASTEXITCODE -ne 0) { throw 'Web build / cap sync failed.' }
    & node scripts/gradle.mjs $(if ($Release) { 'assembleRelease' } else { 'assembleDebug' })
    if ($LASTEXITCODE -ne 0) { throw 'Gradle build failed.' }
} finally {
    Pop-Location
}

$version = (Get-Content (Join-Path $frontend 'package.json') -Raw | ConvertFrom-Json).version
$built = if ($Release) { Join-Path $android 'app\build\outputs\apk\release\app-release.apk' } else { Join-Path $android 'app\build\outputs\apk\debug\app-debug.apk' }
$outDir = Join-Path $PSScriptRoot 'release'
New-Item -ItemType Directory $outDir -Force | Out-Null
$apk = Join-Path $outDir ("art-of-memory-$version" + $(if ($Release) { '' } else { '-debug' }) + '.apk')
Copy-Item $built $apk -Force
Write-Host ("APK: {0} ({1:N1} MB)" -f $apk, ((Get-Item $apk).Length / 1MB)) -ForegroundColor Green

if ($Install) {
    $sdk = First-Existing @($env:ANDROID_HOME, $env:ANDROID_SDK_ROOT, "$env:USERPROFILE\Android\Sdk", "$env:LOCALAPPDATA\Android\Sdk")
    $adb = if ($sdk) { Join-Path $sdk 'platform-tools\adb.exe' } else { 'adb' }
    & $adb install -r $apk
    if ($LASTEXITCODE -ne 0) { throw 'adb install failed (is the phone connected with USB debugging on?).' }
}
