import { useEffect, useState } from 'react'
import { version } from '../../../package.json'
import { getDatabaseInfo } from '../../api/local/info'
import { getLastExport } from '../../api/local/backupFiles'
import ModuleGrid from '../ModuleGrid'
import { mobileModules } from '../mobileModules'
import { backupHint } from '../backupHint'

const SETTINGS = [
  { icon: '💻', name: '电脑同步', route: 'desktopSync' },
  { icon: '📦', name: '导入 / 导出', route: 'backup' },
  { icon: '⚙️', name: '复习提醒与训练反馈', route: 'settings' },
]

export default function MeTab({ navigate }) {
  const [info, setInfo] = useState(null)
  const [lastExport, setLastExport] = useState(undefined)

  useEffect(() => {
    let active = true
    getDatabaseInfo().then(i => active && setInfo(i)).catch(e => active && setInfo({ error: e.message }))
    getLastExport().then(t => active && setLastExport(t)).catch(() => {})
    return () => {
      active = false
    }
  }, [])

  const hint = info && lastExport !== undefined ? backupHint(lastExport, info.trainRecords) : null

  return (
    <>
      <ModuleGrid title="统计" modules={mobileModules(['stats'])} navigate={navigate} />

      <section className="px-4 pb-4">
        <h2 className="px-1 mb-2 text-xs font-semibold tracking-wider text-gray-500">设置</h2>
        {hint && (
          <button onClick={() => navigate('backup')} role="status"
            className="w-full mb-2 rounded-xl border border-amber-800 bg-amber-900/20 px-4 py-3 text-left text-sm text-amber-300">
            💾 {hint}，点这里导出
          </button>
        )}
        <ul className="rounded-xl border border-gray-800 divide-y divide-gray-800 bg-gray-900/40">
          {SETTINGS.map(s => (
            <li key={s.name}>
              <button onClick={() => navigate(s.route)} className="w-full flex items-center gap-3 px-4 py-3 text-left active:bg-gray-800">
                <span aria-hidden="true">{s.icon}</span>
                <span className="flex-1 text-sm text-gray-200">{s.name}</span>
                <span className="text-gray-500" aria-hidden="true">›</span>
              </button>
            </li>
          ))}
        </ul>
      </section>

      <section className="px-4 pb-6">
        <h2 className="px-1 mb-2 text-xs font-semibold tracking-wider text-gray-500">关于</h2>
        <dl className="rounded-xl border border-gray-800 bg-gray-900/40 px-4 py-3 text-sm grid grid-cols-[auto_1fr] gap-x-4 gap-y-1.5">
          <dt className="text-gray-500">版本</dt>
          <dd>{version}</dd>
          {info?.error ? (
            <>
              <dt className="text-gray-500">数据库</dt>
              <dd className="text-red-400">{info.error}</dd>
            </>
          ) : (
            <>
              <dt className="text-gray-500">数据库版本</dt>
              <dd>{info?.schemaVersion ?? '–'}</dd>
              <dt className="text-gray-500">PAO 编码</dt>
              <dd>{info?.paoCodes ?? '–'}</dd>
              <dt className="text-gray-500">物品编码</dt>
              <dd>{info?.objectCodes ?? '–'}</dd>
              <dt className="text-gray-500">词库</dt>
              <dd>{info?.words ?? '–'}</dd>
              <dt className="text-gray-500">训练记录</dt>
              <dd>{info?.trainRecords ?? '–'}</dd>
              <dt className="text-gray-500">知识卡片</dt>
              <dd>{info?.knowledgeCards ?? '–'}</dd>
              <dt className="text-gray-500">历史事件</dt>
              <dd>{info?.historyEvents ?? '–'}</dd>
            </>
          )}
        </dl>
      </section>
    </>
  )
}
