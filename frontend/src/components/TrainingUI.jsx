import { TRAIN_MODES } from '../hooks/useTrainingSession'

// Shared building blocks of the memorize-then-recall trainers.

function formatSeconds(seconds) {
  const m = Math.floor(seconds / 60)
  const s = seconds % 60
  return m > 0 ? `${m}:${String(s).padStart(2, '0')}` : `${s}s`
}

export function PrimaryButton({ className = '', ...props }) {
  return (
    <button
      {...props}
      className={`px-8 py-3 bg-cyan-600 hover:bg-cyan-500 disabled:bg-gray-700 disabled:text-gray-500 rounded-lg text-white font-bold transition-colors ${className}`}
    />
  )
}

/** Row of toggle buttons; `options` are `{ value, label }`. */
export function OptionGroup({ label, options, value, onChange }) {
  return (
    <div>
      <label className="block text-sm text-gray-400 mb-2">{label}</label>
      <div className="flex gap-3">
        {options.map(o => (
          <button key={o.value} onClick={() => onChange(o.value)}
            className={`flex-1 py-2 rounded-lg font-medium transition-colors ${
              value === o.value ? 'bg-cyan-700 text-white' : 'bg-gray-800 text-gray-400 hover:bg-gray-700'
            }`}>
            {o.label}
          </button>
        ))}
      </div>
    </div>
  )
}

export function ModeToggle({ mode, onChange }) {
  return (
    <OptionGroup
      label="训练模式"
      value={mode}
      onChange={onChange}
      options={[
        { value: TRAIN_MODES.PRACTICE, label: '🎯 练习' },
        { value: TRAIN_MODES.COMPETITION, label: '🏆 比赛' },
      ]}
    />
  )
}

/** Phase title with a countdown and an optional action button (e.g. "记完了"). */
export function PhaseHeader({ title, remaining, actionLabel, onAction }) {
  return (
    <div className="flex justify-between items-center w-full mb-6">
      <h2 className="text-xl font-bold text-cyan-400 min-w-0">{title}</h2>
      <div className="flex items-center gap-4 shrink-0">
        {remaining != null && (
          <span className={`font-mono text-2xl font-bold ${remaining <= 10 ? 'text-red-400 animate-pulse' : 'text-cyan-400'}`}>
            {formatSeconds(remaining)}
          </span>
        )}
        {actionLabel && (
          <button onClick={onAction}
            className="px-4 py-2 bg-cyan-600 hover:bg-cyan-500 rounded-lg text-white text-sm font-medium transition-colors">
            {actionLabel}
          </button>
        )}
      </div>
    </div>
  )
}

/** Summary cards of a finished session; `items` are `{ label, value, color }`. */
export function StatCards({ items }) {
  return (
    <div className="flex flex-wrap justify-center gap-4 mb-6">
      {items.map(item => (
        <div key={item.label} className="bg-gray-900 rounded-xl px-6 py-4 text-center border border-gray-800 min-w-28">
          <div className={`text-3xl font-bold ${item.color ?? 'text-cyan-400'}`}>{item.value}</div>
          <div className="text-gray-400 text-sm mt-1">{item.label}</div>
        </div>
      ))}
    </div>
  )
}
