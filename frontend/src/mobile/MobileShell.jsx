import { useCallback, useEffect, useRef, useState, Suspense, lazy } from 'react'
import { useHashRoute } from '../hooks/useHashRoute'
import { PAGES } from '../pages'
import { ApiErrorToast, Loading } from '../components/AppChrome'
import { exitApp, keepAwake, onBackButton } from '../platform'
import { feedback, isTrainingActive, onTrainingActiveChange } from '../platform/session'
import { installPreferencesStorage } from '../platform/storage'
import { installPhoneFeedback } from '../platform/feedback'
import { onReminderTap } from '../platform/reminders'
import { onAppPause, onAppResume, onOpenedFile, onPairingLink } from '../platform/openWith'
import { notifyError } from '../api/errors'
import { loadSettings } from './settings'
import { rescheduleReminders } from './reminderSchedule'
import { runAutoBackupIfDue } from './autoBackupRunner'
import { setPendingImport } from './pendingImport'
import { autoSyncIfDue, onSyncDone } from './desktopSync/autoSync'
import { describeSync } from './desktopSync/engine'
import { setPendingPairing } from './desktopSync/pendingPairing'
import { MOBILE_PAGES, TABS, TAB_IDS, navItem, tabOfRoute } from './mobileModules'
import TodayTab from './tabs/TodayTab'
import TrainTab from './tabs/TrainTab'
import LibraryTab from './tabs/LibraryTab'
import MeTab from './tabs/MeTab'

const TAB_PAGES = { today: TodayTab, train: TrainTab, library: LibraryTab, me: MeTab }
// Phone-only pages (titles in MOBILE_PAGES) next to the module pages shared with the desktop
const ROUTE_PAGES = {
  ...PAGES,
  backup: lazy(() => import('./BackupCenter')),
  desktopSync: lazy(() => import('./desktopSync/DesktopSyncPage')),
  quick: lazy(() => import('./QuickPractice')),
  settings: lazy(() => import('./SettingsPage')),
}
const EXIT_WINDOW_MS = 2000
const LEAVE_TRAINING = '本轮训练还没结束，确定退出吗？未完成的部分不会保存。'

/** Loads the persistent settings (Preferences on the device) before any page reads them. */
export default function MobileShell() {
  const [ready, setReady] = useState(false)

  useEffect(() => {
    installPreferencesStorage()
      .catch(e => console.warn('Preferences unavailable, using localStorage', e))
      .finally(() => {
        installPhoneFeedback(loadSettings)
        setReady(true)
      })
  }, [])

  return ready ? <Shell /> : <Loading />
}

/** Phone layout: four bottom tabs; module pages open full screen with a back button instead of the tab bar. */
function Shell() {
  const [route, navigate] = useHashRoute('today')
  const isTab = TAB_IDS.has(route)
  const isModule = !isTab && Boolean(ROUTE_PAGES[route])
  const current = isTab || isModule ? route : 'today'
  const routeRef = useRef(current)
  routeRef.current = current

  const [exitHint, setExitHint] = useState(false)
  const lastBackPress = useRef(0)

  const goBack = useCallback(() => {
    if (isModule) {
      if (isTrainingActive() && !window.confirm(LEAVE_TRAINING)) return
      navigate(tabOfRoute(current))
    } else if (current !== 'today') {
      navigate('today')
    } else if (Date.now() - lastBackPress.current < EXIT_WINDOW_MS) {
      exitApp()
    } else {
      lastBackPress.current = Date.now()
      setExitHint(true)
    }
  }, [isModule, current, navigate])

  useEffect(() => onBackButton(goBack), [goBack])

  useEffect(() => {
    if (!exitHint) return
    const timer = setTimeout(() => setExitHint(false), EXIT_WINDOW_MS)
    return () => clearTimeout(timer)
  }, [exitHint])

  // The screen stays on while a training session runs
  useEffect(() => onTrainingActiveChange(active => keepAwake(active)), [])

  // Reminders carry the due counts, so they are rebuilt at start and whenever the app goes to the background
  useEffect(() => {
    rescheduleReminders()
    runAutoBackupIfDue()
    const stopPause = onAppPause(() => {
      rescheduleReminders()
      runAutoBackupIfDue()
    })
    const stopTap = onReminderTap(target => navigate(target))
    const stopOpen = onOpenedFile(file => {
      setPendingImport(file)
      navigate('backup')
    }, e => notifyError(`无法读取打开的文件：${e.message}`))
    return () => {
      stopPause()
      stopTap()
      stopOpen()
    }
  }, [navigate])

  // Sync with the paired computer when the app starts and whenever it comes back to the foreground
  const [syncNotice, setSyncNotice] = useState(null)
  const [dataVersion, setDataVersion] = useState(0)
  useEffect(() => {
    autoSyncIfDue()
    const stopResume = onAppResume(() => autoSyncIfDue())
    const stopLink = onPairingLink(url => {
      setPendingPairing(url)
      navigate('desktopSync')
    })
    const stopDone = onSyncDone(({ ok, result, error, automatic }) => {
      if (ok && (result.toPhone + result.toDesktop > 0 || result.historyUpdated)) {
        // Pages show the synced data after re-mounting; a running training session and the sync page are left alone
        if (!isTrainingActive() && routeRef.current !== 'desktopSync') setDataVersion(v => v + 1)
        if (automatic) setSyncNotice(`已与电脑同步：${describeSync(result)}`)
      } else if (!ok && automatic && error?.status === 401) {
        setSyncNotice('电脑已移除这台手机，请在「我的 → 电脑同步」重新配对')
      }
    })
    return () => {
      stopResume()
      stopLink()
      stopDone()
    }
  }, [navigate])

  useEffect(() => {
    if (!syncNotice) return
    const timer = setTimeout(() => setSyncNotice(null), 4000)
    return () => clearTimeout(timer)
  }, [syncNotice])

  const openTab = (id) => {
    feedback.haptic('tap')
    navigate(id)
  }

  return (
    <div className="flex flex-col h-[100dvh] bg-gray-950 text-gray-100 pt-[env(safe-area-inset-top)] pb-[env(safe-area-inset-bottom)]">
      {isModule ? (
        <ModuleHeader route={current} onBack={goBack} navigate={navigate} />
      ) : (
        <header className="px-5 pt-4 pb-2">
          <h1 className="text-2xl font-bold text-cyan-400">{TABS.find(t => t.id === current).name}</h1>
        </header>
      )}

      <main className="flex-1 overflow-y-auto overscroll-contain">
        <Suspense fallback={<Loading />}>
          {isModule ? <ModulePage key={dataVersion} route={current} /> : <TabPage key={dataVersion} tab={current} navigate={navigate} />}
        </Suspense>
      </main>

      {!isModule && (
        <nav className="grid grid-cols-4 border-t border-gray-800 bg-gray-900" aria-label="主导航">
          {TABS.map(tab => (
            <button
              key={tab.id}
              onClick={() => openTab(tab.id)}
              aria-current={current === tab.id ? 'page' : undefined}
              className={`flex flex-col items-center gap-0.5 py-2 min-h-[56px] ${current === tab.id ? 'text-cyan-300' : 'text-gray-500'}`}
            >
              <span className="text-xl" aria-hidden="true">{tab.icon}</span>
              <span className="text-xs">{tab.name}</span>
            </button>
          ))}
        </nav>
      )}

      {exitHint && (
        <div role="status" className="fixed bottom-24 left-1/2 -translate-x-1/2 bg-gray-800 text-gray-200 text-sm px-4 py-2 rounded-full">
          再按一次退出
        </div>
      )}
      {syncNotice && (
        <div role="status" className="fixed bottom-24 left-3 right-3 bg-gray-800 border border-gray-700 text-gray-200 text-sm px-4 py-2 rounded-xl text-center">
          💻 {syncNotice}
        </div>
      )}
      <ApiErrorToast className="top-[calc(env(safe-area-inset-top)+0.75rem)] left-3 right-3" />
    </div>
  )
}

function TabPage({ tab, navigate }) {
  const Tab = TAB_PAGES[tab]
  return <Tab navigate={navigate} />
}

function ModulePage({ route }) {
  const Page = ROUTE_PAGES[route]
  return <Page key={route} />
}

function ModuleHeader({ route, onBack, navigate }) {
  const item = navItem(route)
  const [base, subView] = route.split('/')
  const subButton = (selected) => `px-3 py-1 rounded-md text-xs ${selected ? 'bg-cyan-800/50 text-cyan-300' : 'text-gray-400'}`
  return (
    <header className="flex items-center gap-2 px-2 py-2 border-b border-gray-800">
      <button onClick={onBack} aria-label="返回" className="w-11 h-11 flex items-center justify-center text-2xl text-gray-300">
        ←
      </button>
      <h1 className="flex-1 text-lg font-semibold truncate">{MOBILE_PAGES[route]?.name ?? item?.name ?? route}</h1>
      {item?.hasConfig && (
        <div className="flex gap-1 pr-2">
          <button onClick={() => navigate(base)} className={subButton(!subView)}>训练</button>
          <button onClick={() => navigate(`${base}/config`)} className={subButton(subView === 'config')}>编码</button>
        </div>
      )}
    </header>
  )
}
