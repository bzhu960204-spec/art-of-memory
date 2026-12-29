import { lazy, Suspense } from 'react'
import { NAV_SECTIONS } from './constants/modules'
import { useHashRoute } from './hooks/useHashRoute'
import { PAGES } from './pages'
import { ApiErrorToast, Loading } from './components/AppChrome'

// Only the mobile build includes the tab shell (and the Capacitor plugins it pulls in). The env check must stay inline:
// a constant imported from another module is not folded, which would leave the shell in the desktop bundle.
const MobileShell = import.meta.env.VITE_TARGET === 'mobile' ? lazy(() => import('./mobile/MobileShell')) : null

const DEFAULT_ROUTE = 'dashboard'
// Pages only the desktop app has, next to the module pages shared with the phone
const DESKTOP_PAGES = { ...PAGES, phoneSync: lazy(() => import('./modules/PhoneSync')) }

function NavEntry({ item, active, subView, navigate }) {
  const subButton = (selected) => `flex-1 text-xs py-1.5 rounded-md transition-colors ${
    selected ? 'bg-cyan-800/50 text-cyan-300' : 'text-gray-500 hover:text-gray-300'
  }`
  return (
    <div>
      <button
        onClick={() => navigate(item.id)}
        aria-current={active ? 'page' : undefined}
        className={`w-full text-left px-4 py-2.5 rounded-lg transition-all duration-200 ${
          active ? 'bg-cyan-900/40 text-cyan-300 border border-cyan-700' : 'text-gray-400 hover:bg-gray-800 hover:text-gray-200'
        }`}
      >
        <span className="text-lg mr-2" aria-hidden="true">{item.icon}</span>
        <span className="text-sm font-medium">{item.name}</span>
      </button>

      {/* 编码模块的子导航：训练 / 配置编码 */}
      {item.hasConfig && active && (
        <div className="flex mt-1 ml-4 gap-1">
          <button onClick={() => navigate(item.id)} className={subButton(!subView)}>训练</button>
          <button onClick={() => navigate(`${item.id}/config`)} className={subButton(subView === 'config')}>配置编码</button>
        </div>
      )}
    </div>
  )
}

function DesktopApp() {
  const [route, navigate] = useHashRoute(DEFAULT_ROUTE)
  const pageKey = DESKTOP_PAGES[route] ? route : DEFAULT_ROUTE
  const [activeModule, subView] = pageKey.split('/')
  const Page = DESKTOP_PAGES[pageKey]

  return (
    <div className="flex h-screen bg-gray-950">
      {/* Sidebar */}
      <aside className="w-64 bg-gray-900 border-r border-gray-800 flex flex-col">
        <div className="p-6 border-b border-gray-800">
          <h1 className="text-xl font-bold text-cyan-400">⚡ 闪电记忆大师</h1>
          <p className="text-xs text-gray-500 mt-1">Lightning Memory Master</p>
        </div>
        <nav className="flex-1 p-4 space-y-4 overflow-y-auto">
          {NAV_SECTIONS.map(section => (
            <div key={section.id} role="group" aria-label={section.name}>
              <div className="px-4 mb-1 text-[11px] font-semibold tracking-wider text-gray-600">{section.name}</div>
              <div className="space-y-1">
                {section.items.map(m => (
                  <NavEntry key={m.id} item={m} active={activeModule === m.id} subView={subView} navigate={navigate} />
                ))}
              </div>
            </div>
          ))}
        </nav>
        <div className="p-4 border-t border-gray-800">
          <p className="text-xs text-gray-600 text-center">v2.0 · Memory Sports Trainer</p>
        </div>
      </aside>

      {/* Main Content */}
      <main className="flex-1 overflow-auto">
        <Suspense fallback={<Loading />}>
          <Page key={pageKey} />
        </Suspense>
      </main>

      <ApiErrorToast />
    </div>
  )
}

export default function App() {
  if (MobileShell) {
    return (
      <Suspense fallback={<Loading />}>
        <MobileShell />
      </Suspense>
    )
  }
  return <DesktopApp />
}
