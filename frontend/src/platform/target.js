// Kept free of Capacitor imports so the desktop bundle can check the build target without pulling in native plugins
export const IS_MOBILE_BUILD = import.meta.env.VITE_TARGET === 'mobile'

/** Features that depend on the desktop backend; the mobile build hides their UI. */
export const capabilities = {
  historySync: !IS_MOBILE_BUILD,
  proxySettings: !IS_MOBILE_BUILD,
  backupDownload: !IS_MOBILE_BUILD,
}
