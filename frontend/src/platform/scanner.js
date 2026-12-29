import { BarcodeFormat, BarcodeScanner } from '@capacitor-mlkit/barcode-scanning'
import { isNative } from './index'

/**
 * Scans a QR code with the Google code scanner (shown by Google Play services, so the app needs no camera
 * permission). Returns its text, or null when the user cancels.
 */
export async function scanQrCode() {
  if (!isNative()) throw new Error('浏览器预览中不能扫码，请手动输入电脑地址和配对码')
  const { available } = await BarcodeScanner.isGoogleBarcodeScannerModuleAvailable()
  if (!available) {
    await BarcodeScanner.installGoogleBarcodeScannerModule()
    throw new Error('正在下载扫码组件，请稍等片刻再点一次「扫码配对」')
  }
  try {
    const { barcodes } = await BarcodeScanner.scan({ formats: [BarcodeFormat.QrCode] })
    return barcodes[0]?.rawValue ?? null
  } catch (e) {
    if (/cancel/i.test(e?.message ?? '')) return null
    throw e
  }
}
