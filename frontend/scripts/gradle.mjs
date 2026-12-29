// Runs the Android Gradle wrapper in frontend/android, e.g. `node scripts/gradle.mjs assembleDebug`.
// Like Android Studio, it finds the Android SDK and Studio's bundled JDK (JBR) itself, so a plain shell whose
// JAVA_HOME points at an older JDK still builds. Override with ANDROID_HOME / AOM_JAVA_HOME. See docs/mobile-app-design.md §8.
import { spawnSync } from 'node:child_process'
import { existsSync, writeFileSync } from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const androidDir = fileURLToPath(new URL('../android', import.meta.url))
const home = os.homedir()
const firstExisting = (paths) => paths.find(p => p && existsSync(p))

const sdk = firstExisting([
  process.env.ANDROID_HOME, process.env.ANDROID_SDK_ROOT,
  path.join(home, 'Android', 'Sdk'), path.join(home, 'AppData', 'Local', 'Android', 'Sdk'),
  path.join(home, 'Library', 'Android', 'sdk'),
])
if (!sdk) {
  console.error('Android SDK not found. Install Android Studio or set ANDROID_HOME.')
  process.exit(1)
}

const javaHome = firstExisting([
  process.env.AOM_JAVA_HOME,
  path.join(home, 'Android', 'android-studio', 'jbr'),
  'C:\\Program Files\\Android\\Android Studio\\jbr',
  '/Applications/Android Studio.app/Contents/jbr/Contents/Home',
  '/opt/android-studio/jbr',
]) ?? process.env.JAVA_HOME

// Gradle reads the SDK location from local.properties (git-ignored, machine-specific)
writeFileSync(path.join(androidDir, 'local.properties'), `sdk.dir=${sdk.replace(/\\/g, '\\\\').replace(/:/g, '\\:')}\n`)

const windows = process.platform === 'win32'
const result = spawnSync(windows ? 'gradlew.bat' : './gradlew', process.argv.slice(2), {
  cwd: androidDir,
  stdio: 'inherit',
  shell: windows,
  env: { ...process.env, ANDROID_HOME: sdk, ...(javaHome ? { JAVA_HOME: javaHome } : {}) },
})
process.exit(result.status ?? 1)
