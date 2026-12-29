import { feedback } from '../platform/session'

/** Grid of module tiles; modules not ported yet are shown disabled with the milestone that brings them. */
export default function ModuleGrid({ title, modules, navigate }) {
  return (
    <section className="px-4 pb-4">
      {title && <h2 className="px-1 mb-2 text-xs font-semibold tracking-wider text-gray-500">{title}</h2>}
      <div className="grid grid-cols-2 gap-3">
        {modules.map(m => {
          const ready = m.status === 'ready'
          return (
            <button
              key={m.id}
              disabled={!ready}
              onClick={() => {
                feedback.haptic('tap')
                navigate(m.id)
              }}
              className={`text-left rounded-xl border p-4 min-h-[88px] ${
                ready ? 'bg-gray-900 border-gray-700 active:bg-gray-800' : 'bg-gray-900/40 border-gray-800 text-gray-500'
              }`}
            >
              <div className="text-2xl" aria-hidden="true">{m.icon}</div>
              <div className="mt-1 text-sm font-medium">{m.name}</div>
              {!ready && <div className="mt-0.5 text-[11px] text-gray-600">即将推出 · {m.status}</div>}
            </button>
          )
        })}
      </div>
    </section>
  )
}
