import { useRef, useState } from 'react'

// Digit sheets shared by the binary and numbers trainers: rows memorised top to bottom and recalled row by row.

function groups(digits, size) {
  return digits.match(new RegExp(`.{1,${size}}`, 'g')) ?? []
}

export function DigitGroups({ digits, group, className = '' }) {
  return (
    <span className={`inline-flex flex-wrap font-mono tracking-widest ${className}`}>
      {groups(digits, group).map((g, i) => <span key={i} className="mr-3">{g}</span>)}
    </span>
  )
}

/**
 * Rows to memorise; clicking a row highlights it to keep one's place.
 * Optional `rowAside(i)` is shown at the end of every row, `rowDetail(i)` under the highlighted row.
 */
export function MemorizeRows({ rows, group, rowAside, rowDetail }) {
  const [focusRow, setFocusRow] = useState(0)
  return (
    <div className="space-y-1">
      {rows.map((row, i) => (
        <div key={i} onClick={() => setFocusRow(i)}
          className={`px-4 py-2 rounded-lg cursor-pointer border ${
            focusRow === i ? 'bg-cyan-900/30 border-cyan-700' : 'bg-gray-900 border-gray-800 hover:border-gray-600'
          }`}>
          <div className="flex items-center gap-4">
            <span className="text-gray-500 font-mono w-8 text-right shrink-0">{i + 1}</span>
            <DigitGroups digits={row} group={group} className="text-xl text-cyan-200 min-w-0 flex-1" />
            {rowAside?.(i)}
          </div>
          {focusRow === i && rowDetail && <div className="mt-2">{rowDetail(i)}</div>}
        </div>
      ))}
    </div>
  )
}

/**
 * One input per row. Only characters matching `allowed` (a single-character regex) are kept;
 * a full row or Enter moves to the next row. The phone app types on an on-screen keypad instead of the system
 * keyboard, which would cover half the sheet (docs/mobile-app-design.md §6.4).
 */
export function RecallRows({ answers, rowLength, allowed, onChange }) {
  if (import.meta.env.VITE_TARGET === 'mobile') {
    return <KeypadRecallRows answers={answers} rowLength={rowLength} allowed={allowed} onChange={onChange} />
  }
  return <InputRecallRows answers={answers} rowLength={rowLength} allowed={allowed} onChange={onChange} />
}

const KEYPAD_DIGITS = ['1', '2', '3', '4', '5', '6', '7', '8', '9', '0']

/** Tap a row to select it; digits fill it and move on to the next row once it is full. */
export function KeypadRecallRows({ answers, rowLength, allowed, onChange }) {
  const [row, setRow] = useState(0)
  const keys = KEYPAD_DIGITS.filter(d => allowed.test(d))
  const type = (digit) => {
    const current = answers[row]
    if (current.length >= rowLength) return
    const value = current + digit
    onChange(answers.map((a, k) => (k === row ? value : a)))
    if (value.length === rowLength && row < answers.length - 1) setRow(row + 1)
  }
  const erase = () => {
    if (answers[row].length === 0 && row > 0) {
      setRow(row - 1)
      return
    }
    onChange(answers.map((a, k) => (k === row ? a.slice(0, -1) : a)))
  }
  return (
    <div className="pb-56">
      <div className="space-y-1">
        {answers.map((answer, i) => (
          <button key={i} onClick={() => setRow(i)} aria-label={`第 ${i + 1} 行`} aria-pressed={i === row}
            className={`w-full flex items-center gap-3 px-3 py-2 rounded-lg border text-left ${
              i === row ? 'bg-cyan-900/30 border-cyan-600' : 'bg-gray-900 border-gray-800'}`}>
            <span className="text-gray-500 font-mono w-6 text-right shrink-0">{i + 1}</span>
            <span className="flex-1 min-w-0 font-mono text-lg tracking-[0.2em] text-white break-all" data-testid={`row-${i}`}>
              {answer}{i === row && <span className="animate-pulse text-cyan-400">▏</span>}
            </span>
            <span className={`font-mono text-xs shrink-0 ${answer.length === rowLength ? 'text-green-400' : 'text-gray-500'}`}>
              {answer.length}/{rowLength}
            </span>
          </button>
        ))}
      </div>
      <div className="fixed inset-x-0 bottom-0 bg-gray-900 border-t border-gray-800 p-2 pb-[calc(env(safe-area-inset-bottom)+0.5rem)] z-40"
        role="group" aria-label="数字键盘">
        <div className={`grid gap-2 ${keys.length > 2 ? 'grid-cols-5' : 'grid-cols-2'}`}>
          {keys.map(d => (
            <button key={d} onClick={() => type(d)} className="h-12 rounded-lg bg-gray-800 active:bg-gray-700 text-2xl font-mono text-white">
              {d}
            </button>
          ))}
        </div>
        <div className="grid grid-cols-3 gap-2 mt-2">
          <button onClick={() => setRow(Math.max(0, row - 1))} className="h-11 rounded-lg bg-gray-800 text-gray-300">上一行</button>
          <button onClick={erase} aria-label="退格" className="h-11 rounded-lg bg-gray-800 text-gray-300 text-xl">⌫</button>
          <button onClick={() => setRow(Math.min(answers.length - 1, row + 1))} className="h-11 rounded-lg bg-gray-800 text-gray-300">下一行</button>
        </div>
      </div>
    </div>
  )
}

function InputRecallRows({ answers, rowLength, allowed, onChange }) {
  const inputRefs = useRef([])
  const change = (i, raw) => {
    const value = [...raw].filter(ch => allowed.test(ch)).join('').slice(0, rowLength)
    onChange(answers.map((a, k) => (k === i ? value : a)))
    if (value.length === rowLength && answers[i].length < rowLength) inputRefs.current[i + 1]?.focus()
  }
  return (
    <div className="space-y-1">
      {answers.map((answer, i) => (
        <div key={i} className="flex items-center gap-4 bg-gray-900 px-4 py-2 rounded-lg border border-gray-800">
          <span className="text-gray-500 font-mono w-8 text-right shrink-0">{i + 1}</span>
          <input
            ref={el => { inputRefs.current[i] = el }}
            aria-label={`第 ${i + 1} 行`}
            value={answer}
            onChange={e => change(i, e.target.value)}
            onKeyDown={e => { if (e.key === 'Enter') inputRefs.current[i + 1]?.focus() }}
            inputMode="numeric"
            autoComplete="off"
            autoFocus={i === 0}
            className="flex-1 min-w-0 bg-gray-800 border border-gray-700 rounded-lg px-3 py-1 text-lg text-white font-mono tracking-[0.3em] focus:border-cyan-500 focus:outline-none"
          />
          <span className={`font-mono text-xs w-12 text-right shrink-0 ${answer.length === rowLength ? 'text-green-400' : 'text-gray-500'}`}>
            {answer.length}/{rowLength}
          </span>
        </div>
      ))}
    </div>
  )
}

/** Expected digits coloured by the answer: green = correct, red = wrong, grey = not graded. */
function GradedRow({ expected, answer, gradedLength, group }) {
  return (
    <span className="inline-flex flex-wrap font-mono tracking-widest">
      {groups(expected, group).map((g, gi) => (
        <span key={gi} className="mr-3">
          {[...g].map((d, j) => {
            const k = gi * group + j
            const color = k >= gradedLength ? 'text-gray-600' : answer[k] === d ? 'text-green-400' : 'text-red-400 underline'
            return <span key={j} className={color}>{d}</span>
          })}
        </span>
      ))}
    </span>
  )
}

/** Row-by-row result with the row score; `onlyAttempted` hides rows that were never reached. */
export function GradedRows({ expected, answers, graded, group, onlyAttempted }) {
  const shown = expected.map((row, i) => ({ row, i, ...graded.rows[i] })).filter(r => !onlyAttempted || r.attempted)
  if (shown.length === 0) return <p className="text-center text-gray-500">没有作答</p>
  return (
    <div className="space-y-1">
      {shown.map(({ row, i, score, errors, length, attempted }) => (
        <div key={i} className="flex items-center gap-4 bg-gray-900 px-4 py-2 rounded-lg border border-gray-800">
          <span className="text-gray-500 font-mono w-8 text-right shrink-0">{i + 1}</span>
          <div className="flex-1 min-w-0">
            <GradedRow expected={row} answer={answers[i] ?? ''} gradedLength={length} group={group} />
            {attempted && errors > 0 && (
              <div className="text-xs text-gray-500 font-mono mt-1">你的：<DigitGroups digits={answers[i] || '(空)'} group={group} /></div>
            )}
          </div>
          <span className={`font-bold w-12 text-right shrink-0 ${score === row.length ? 'text-green-400' : score > 0 ? 'text-yellow-400' : 'text-red-400'}`}>
            {score}
          </span>
        </div>
      ))}
    </div>
  )
}
