import { useCallback, useEffect, useRef, useState } from 'react'
import QRCode from 'qrcode'
import { api } from '../api'

const POLL_MS = 2000
const FIREWALL_COMMAND = (port) =>
  `netsh advfirewall firewall add rule name="闪电记忆大师 手机同步" dir=in action=allow protocol=TCP localport=${port}`

const time = (t) => (t ? t.replace('T', ' ').slice(0, 16) : '—')

const USB_STATES = {
  device: null,
  unauthorized: '请在手机上点「允许 USB 调试」',
  offline: '连接中断，请重新插拔数据线',
}

/**
 * Syncing through the USB cable (backend UsbBridgeService maps the phone's 127.0.0.1 to this computer with adb), the
 * way around firewalls that block phones on the Wi-Fi.
 */
function UsbSection({ usb, port }) {
  const devices = usb?.devices ?? []
  return (
    <section className="bg-gray-900 rounded-xl p-6 border border-gray-800 space-y-3 lg:col-span-2" aria-label="USB 数据线连接">
      <h3 className="text-lg font-semibold text-gray-200">USB 数据线连接（Wi-Fi 被防火墙拦截时）</h3>
      {usb && !usb.enabled && <p className="text-sm text-gray-500">已通过 APP_USB_BRIDGE=false 关闭。</p>}
      {usb?.enabled && !usb.adbPath && (
        <p className="text-sm text-amber-400">
          没有找到 adb。请安装 Android SDK Platform-Tools，或用环境变量 APP_ADB_PATH 指向 adb.exe 后重启程序。
        </p>
      )}
      {usb?.adbPath && (
        devices.length === 0 ? (
          <p className="text-sm text-gray-400">没有检测到用 USB 连接、并打开了 USB 调试的手机。</p>
        ) : (
          <ul className="divide-y divide-gray-800">
            {devices.map(d => (
              <li key={d.serial} className="py-2 flex items-center justify-between gap-3 text-sm">
                <span className="text-gray-200">{d.model ?? d.serial}</span>
                {d.forwarded
                  ? <span className="text-green-400">✓ 已连通，手机打开 App 即可同步</span>
                  : <span className="text-amber-400">{USB_STATES[d.state] ?? `状态：${d.state}`}</span>}
              </li>
            ))}
          </ul>
        )
      )}
      <ol className="text-sm text-gray-400 space-y-1 list-decimal pl-5">
        <li>手机打开「设置 → 关于手机」，连续点「版本号」7 次，开启开发者选项。</li>
        <li>在「开发者选项」中打开「USB 调试」，用数据线连接电脑，手机上弹出提示时选「允许」（可勾选「一律允许」）。</li>
        <li>
          这里显示「已连通」后，在手机 App 中扫码配对（二维码已包含 USB 地址），或手动输入地址 127.0.0.1:{port} 和配对码。
          之后插着线打开 App 就会自动同步。
        </li>
      </ol>
    </section>
  )
}

function remaining(expiresAt, now) {
  const seconds = Math.max(0, Math.round((new Date(expiresAt) - now) / 1000))
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`
}

/**
 * Pairing phones with this computer and managing them (docs/mobile-app-design.md §4.7). While a pairing code is
 * shown, the paired phones are polled so the page notices when the phone has scanned it.
 */
export default function PhoneSync() {
  const [overview, setOverview] = useState(null)
  const [offer, setOffer] = useState(null)
  const [qr, setQr] = useState(null)
  const [now, setNow] = useState(() => Date.now())
  const [notice, setNotice] = useState(null)
  const [copied, setCopied] = useState(false)
  const knownDevices = useRef(null)

  const refresh = useCallback(() => api.getSyncOverview().then(o => {
    setOverview(o)
    return o
  }), [])

  useEffect(() => {
    refresh().catch(() => {})
  }, [refresh])

  // Polls while the page is open: USB phones come and go; while a code is shown, count down and watch for the phone
  // that pairs with it
  useEffect(() => {
    const timer = setInterval(() => {
      setNow(Date.now())
      refresh().then(o => {
        if (!offer) return
        const added = o.devices.find(d => !knownDevices.current.has(d.id) || d.pairedTime > offer.startedAt)
        if (added) {
          setOffer(null)
          setNotice({ ok: true, text: `已配对：${added.name}。以后手机打开 App 时会自动同步。` })
        }
      }).catch(() => {})
    }, POLL_MS)
    return () => clearInterval(timer)
  }, [offer, refresh])

  const expired = offer && new Date(offer.expiresAt) <= now

  const start = async () => {
    setNotice(null)
    try {
      const o = await refresh()
      knownDevices.current = new Set(o.devices.map(d => d.id))
      const info = await api.startSyncPairing()
      setQr(await QRCode.toDataURL(info.pairingUrl, { margin: 1, width: 240 }))
      setNow(Date.now())
      // Re-pairing a phone keeps its entry: a later pairing time also counts as paired
      setOffer({ ...info, startedAt: o.devices.reduce((t, d) => (d.pairedTime > t ? d.pairedTime : t), '') })
    } catch {
      // The request helper already shows the error
    }
  }

  const cancel = () => {
    setOffer(null)
    api.cancelSyncPairing().catch(() => {})
  }

  const remove = async (device) => {
    if (!window.confirm(`移除「${device.name}」？它将不能再同步，需要重新扫码配对。`)) return
    try {
      await api.removeSyncDevice(device.id)
      await refresh()
    } catch {
      // Shown by the request helper
    }
  }

  const copyCommand = async () => {
    try {
      await navigator.clipboard.writeText(FIREWALL_COMMAND(overview?.port ?? 8080))
      setCopied(true)
      setTimeout(() => setCopied(false), 2000)
    } catch {
      setCopied(false)
    }
  }

  const addresses = overview?.addresses ?? []

  return (
    <div className="flex flex-col h-full p-6 overflow-auto">
      <div className="mb-6">
        <h2 className="text-2xl font-bold text-cyan-400">📲 手机同步</h2>
        <p className="text-sm text-gray-500 mt-1">
          用手机 App 扫码配对一次，之后手机和电脑连在同一个 Wi-Fi 时，打开 App 就会自动同步编码、知识卡片、记忆宫殿和训练进度。
        </p>
      </div>

      <div className="grid gap-6 lg:grid-cols-2">
        <section className="bg-gray-900 rounded-xl p-6 border border-gray-800 space-y-4" aria-label="配对新手机">
          <h3 className="text-lg font-semibold text-gray-200">配对新手机</h3>
          {!offer && (
            <>
              <p className="text-sm text-gray-400">在手机 App 中打开「我的 → 电脑同步 → 扫码配对」，再点下面的按钮。</p>
              <button onClick={start} className="px-4 py-2 rounded-lg bg-cyan-700 hover:bg-cyan-600 text-white text-sm font-medium">
                生成配对二维码
              </button>
            </>
          )}
          {offer && (
            <div className="space-y-3">
              {expired ? (
                <p className="text-sm text-amber-400">配对码已过期。</p>
              ) : (
                <div className="flex flex-wrap items-center gap-6">
                  {qr && <img src={qr} alt="配对二维码" className="w-48 h-48 rounded-lg bg-white p-1" />}
                  <div>
                    <p className="text-xs text-gray-500">无法扫码时，在手机上输入配对码</p>
                    <p className="text-3xl font-mono tracking-[0.3em] text-cyan-300" data-testid="pairing-code">{offer.code}</p>
                    <p className="text-xs text-gray-500 mt-2">{remaining(offer.expiresAt, now)} 后过期 · 等待手机扫码…</p>
                  </div>
                </div>
              )}
              <div className="flex gap-2">
                <button onClick={start} className="px-3 py-1.5 rounded-lg bg-gray-800 hover:bg-gray-700 text-gray-300 text-sm">
                  重新生成
                </button>
                <button onClick={cancel} className="px-3 py-1.5 rounded-lg bg-gray-800 hover:bg-gray-700 text-gray-300 text-sm">
                  取消
                </button>
              </div>
            </div>
          )}
          {notice && <p className={`text-sm ${notice.ok ? 'text-green-400' : 'text-red-400'}`}>{notice.text}</p>}
        </section>

        <section className="bg-gray-900 rounded-xl p-6 border border-gray-800 space-y-3" aria-label="已配对的手机">
          <h3 className="text-lg font-semibold text-gray-200">已配对的手机</h3>
          {overview && overview.devices.length === 0 && <p className="text-sm text-gray-500">还没有配对的手机</p>}
          <ul className="divide-y divide-gray-800">
            {overview?.devices.map(d => (
              <li key={d.id} className="py-2 flex items-center justify-between gap-3">
                <div className="min-w-0">
                  <p className="text-sm text-gray-200 truncate">{d.name}</p>
                  <p className="text-xs text-gray-500">
                    配对于 {time(d.pairedTime)} · 上次同步 {time(d.lastSyncTime)}{d.lastAddress ? ` · ${d.lastAddress}` : ''}
                  </p>
                </div>
                <button onClick={() => remove(d)} className="text-xs text-red-400 hover:text-red-300 shrink-0">移除</button>
              </li>
            ))}
          </ul>
        </section>

        <UsbSection usb={overview?.usb} port={overview?.port ?? 8080} />

        <section className="bg-gray-900 rounded-xl p-6 border border-gray-800 space-y-3 lg:col-span-2" aria-label="连接说明">
          <h3 className="text-lg font-semibold text-gray-200">Wi-Fi 连不上时</h3>
          <ul className="text-sm text-gray-400 space-y-2 list-disc pl-5">
            <li>
              手机和电脑要连在同一个 Wi-Fi（或同一个路由器）下。本机地址：
              {addresses.length > 0
                ? <span className="text-gray-200"> {addresses.map(a => `${a}:${overview.port}`).join('、')}</span>
                : <span className="text-amber-400"> 没有找到局域网地址，请确认电脑已连上 Wi-Fi 或网线</span>}
            </li>
            <li>同步时电脑上的程序要在运行（本页面能打开即可）。</li>
            <li>
              公司电脑连在「公用网络」时，防火墙通常只认公司下发的规则，手机经 Wi-Fi 连不进来，自己也改不了；这时请用上面的 USB 数据线方式。
            </li>
            <li>
              有管理员权限且网络是「专用网络」时，也可以放行端口（Windows 弹出防火墙提示时选「允许访问」，或用管理员身份运行）：
              <div className="mt-1 flex items-center gap-2">
                <code className="text-xs bg-gray-950 text-gray-300 px-2 py-1 rounded break-all">{FIREWALL_COMMAND(overview?.port ?? 8080)}</code>
                <button onClick={copyCommand} className="text-xs text-cyan-400 hover:text-cyan-300 shrink-0">{copied ? '已复制' : '复制'}</button>
              </div>
            </li>
            <li>
              为了安全，局域网中的其他设备只能使用同步接口（需要配对），其他功能只允许在本机访问
              {overview?.lanApiAccess ? '（当前已通过 APP_LAN_API_ACCESS 放开）' : ''}。
            </li>
          </ul>
        </section>
      </div>
    </div>
  )
}
