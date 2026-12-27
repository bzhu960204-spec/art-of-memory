import { useState, useEffect, useRef } from 'react'
import { usePersistentState } from '../hooks/usePersistentState'
import { useTrainingSession, PHASES, TRAIN_MODES } from '../hooks/useTrainingSession'
import { ModeToggle, OptionGroup, PhaseHeader, PrimaryButton, StatCards } from '../components/TrainingUI'
import { scoreSpoken } from '../utils/scoring'

// Spoken as words so every voice reads single digits (not "十二" for "12")
const CHINESE = ['零', '一', '二', '三', '四', '五', '六', '七', '八', '九']
const ENGLISH = ['zero', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine']
// WMC spoken numbers: one digit per second; recall time here is 5 minutes per 100 digits
const COMPETITION_LENGTHS = [100, 200, 300]

function speechAvailable() {
  return typeof window !== 'undefined' && 'speechSynthesis' in window && typeof window.SpeechSynthesisUtterance === 'function'
}

/** A Chinese voice if installed, otherwise an English one (Windows ships English voices only by default). */
function pickVoice(voices) {
  const chinese = voices.find(v => /^zh[-_]CN/i.test(v.lang)) ?? voices.find(v => /^zh/i.test(v.lang))
  if (chinese) return { voice: chinese, lang: 'zh-CN', words: CHINESE, chinese: true }
  const english = voices.find(v => /^en/i.test(v.lang))
  return { voice: english ?? null, lang: english ? english.lang : 'zh-CN', words: english ? ENGLISH : CHINESE, chinese: false }
}

/** Voices load asynchronously in Chrome, possibly before the listener is attached; poll briefly as well. */
function useDigitVoice() {
  const [choice, setChoice] = useState(() => pickVoice(speechAvailable() ? window.speechSynthesis.getVoices() : []))
  useEffect(() => {
    if (!speechAvailable()) return
    const synth = window.speechSynthesis
    const update = () => setChoice(pickVoice(synth.getVoices()))
    synth.addEventListener?.('voiceschanged', update)
    update()
    let tries = 0
    const poll = setInterval(() => {
      update()
      if (synth.getVoices().length > 0 || ++tries >= 20) clearInterval(poll)
    }, 250)
    return () => {
      clearInterval(poll)
      synth.removeEventListener?.('voiceschanged', update)
    }
  }, [])
  return choice
}

function speak(digit, choice, interval) {
  const utterance = new window.SpeechSynthesisUtterance(choice.words[digit])
  utterance.lang = choice.lang
  if (choice.voice) utterance.voice = choice.voice
  utterance.rate = interval < 1 ? 1.6 : 1.1
  // Drop anything still queued so a slow voice never falls behind the clock
  window.speechSynthesis.cancel()
  window.speechSynthesis.speak(utterance)
}

export default function SpokenNumbers() {
  const [config, setConfig] = usePersistentState('spoken.config', { mode: TRAIN_MODES.PRACTICE, length: 50, interval: 1, competitionLength: 100 })
  const [digits, setDigits] = useState('')
  const [spoken, setSpoken] = useState(0)
  const [answer, setAnswer] = useState('')
  const voice = useDigitVoice()
  const timer = useRef(null)
  const session = useTrainingSession({ moduleType: 'SPOKEN', onRecallTimeout: () => submit() })
  const isCompetition = config.mode === TRAIN_MODES.COMPETITION
  const supported = speechAvailable()

  // Stop speaking whenever the listening phase ends (finished, stopped early, or page left)
  useEffect(() => {
    if (session.phase !== PHASES.MEMORIZE) return
    return () => {
      clearInterval(timer.current)
      window.speechSynthesis?.cancel()
    }
  }, [session.phase])

  const start = () => {
    const length = isCompetition ? config.competitionLength : config.length
    const interval = isCompetition ? 1 : config.interval
    const generated = Array.from({ length }, () => Math.floor(Math.random() * 10)).join('')
    setDigits(generated)
    setAnswer('')
    setSpoken(0)
    // The listening phase ends a moment after the last digit; recall starts automatically
    session.start({
      memorizeSeconds: Math.ceil(length * interval) + 2,
      recallSeconds: isCompetition ? length * 3 : 0,
      mode: config.mode,
    })

    let i = 0
    const next = () => {
      if (i >= generated.length) {
        clearInterval(timer.current)
        return
      }
      speak(Number(generated[i]), voice, interval)
      i++
      setSpoken(i)
    }
    next()
    timer.current = setInterval(next, interval * 1000)
  }

  const submit = () => {
    const graded = scoreSpoken(digits, answer)
    const competition = session.mode === TRAIN_MODES.COMPETITION
    session.finish({
      accuracyRate: graded.correctDigits / digits.length,
      totalItems: digits.length,
      // Practice keeps the same rule so scores stay comparable; it is the score that matters in this event
      score: graded.score,
      graded,
      expected: digits,
      answer,
      competition,
    })
  }

  if (session.phase === PHASES.CONFIG) {
    return (
      <div className="flex flex-col items-center justify-center h-full p-8">
        <h2 className="text-3xl font-bold text-cyan-400 mb-2">听记数字</h2>
        <p className="text-gray-400 mb-8">听语音按顺序记住数字，播放结束后写出来；从第一位开始，遇到第一个错误为止计分</p>

        <div className="bg-gray-900 rounded-xl p-8 border border-gray-800 w-full max-w-md space-y-6">
          {!supported && <p className="text-sm text-red-400">当前浏览器不支持语音合成，请使用新版 Chrome 或 Edge。</p>}
          {supported && !voice.chinese && (
            <p className="text-sm text-amber-300">
              {voice.voice ? `没有找到中文语音，将用英文朗读（${voice.voice.name}）。` : '没有找到可用的语音。'}
              如需中文朗读，可以在 Windows“设置 → 时间和语言 → 语音”中添加中文语音包。
            </p>
          )}

          <ModeToggle mode={config.mode} onChange={mode => setConfig(c => ({ ...c, mode }))} />

          {isCompetition ? (
            <>
              <OptionGroup label="位数" value={config.competitionLength} onChange={n => setConfig(c => ({ ...c, competitionLength: n }))}
                options={COMPETITION_LENGTHS.map(n => ({ value: n, label: `${n}位` }))} />
              <p className="text-sm text-gray-400 bg-gray-800/60 rounded-lg p-4">
                每秒 1 位，播放中不显示进度；回忆限时 {config.competitionLength * 3 / 60} 分钟。
              </p>
            </>
          ) : (
            <>
              <OptionGroup label="位数" value={config.length} onChange={n => setConfig(c => ({ ...c, length: n }))}
                options={[20, 50, 100, 200].map(n => ({ value: n, label: `${n}位` }))} />
              <OptionGroup label="语速" value={config.interval} onChange={t => setConfig(c => ({ ...c, interval: t }))}
                options={[{ value: 2, label: '2秒/位' }, { value: 1, label: '1秒/位' }, { value: 0.5, label: '0.5秒/位' }]} />
            </>
          )}

          <PrimaryButton onClick={start} disabled={!supported} className="w-full text-lg">开始播放</PrimaryButton>
        </div>
      </div>
    )
  }

  if (session.phase === PHASES.MEMORIZE) {
    const competition = session.mode === TRAIN_MODES.COMPETITION
    return (
      <div className="flex flex-col items-center h-full p-6">
        <div className="w-full max-w-2xl">
          <PhaseHeader title="正在播放 - 请专心听" actionLabel="停止播放" onAction={session.enterRecall} />
        </div>
        <div className="flex-1 flex flex-col items-center justify-center gap-8">
          <div className="w-32 h-32 rounded-full bg-cyan-900/40 border-4 border-cyan-600 animate-pulse flex items-center justify-center text-5xl">🔊</div>
          {!competition && (
            <div className="w-80">
              <div className="text-center text-gray-400 mb-2 font-mono">{spoken} / {digits.length}</div>
              <div className="bg-gray-800 rounded-full h-2">
                <div className="bg-cyan-500 h-2 rounded-full transition-all" style={{ width: `${(spoken / digits.length) * 100}%` }} />
              </div>
            </div>
          )}
        </div>
      </div>
    )
  }

  if (session.phase === PHASES.RECALL) {
    return (
      <div className="flex flex-col items-center h-full p-6 overflow-auto">
        <div className="w-full max-w-3xl">
          <PhaseHeader title="回忆阶段 - 按顺序写出听到的数字" remaining={session.recallRemaining} actionLabel="提交答案" onAction={submit} />
          <textarea
            aria-label="听到的数字"
            value={answer}
            onChange={e => setAnswer(e.target.value.replace(/\D/g, '').slice(0, digits.length))}
            autoFocus
            rows={6}
            className="w-full bg-gray-800 border border-gray-700 rounded-lg px-4 py-3 text-xl text-white font-mono tracking-[0.3em] break-all focus:border-cyan-500 focus:outline-none"
          />
          <div className="text-right text-sm text-gray-500 font-mono mt-2 mb-6">{answer.length} / {digits.length}</div>
          <div className="text-center">
            <PrimaryButton onClick={submit}>提交答案</PrimaryButton>
          </div>
        </div>
      </div>
    )
  }

  const { result } = session
  if (session.phase === PHASES.RESULTS && result) {
    const { graded, expected } = result
    return (
      <div className="flex flex-col items-center h-full p-6 overflow-auto">
        <h2 className="text-2xl font-bold text-cyan-400 mb-4">训练结果{result.competition ? '（比赛模式）' : ''}</h2>
        <StatCards items={[
          { label: '得分（首错前位数）', value: graded.score, color: 'text-yellow-400' },
          { label: '逐位正确', value: `${graded.correctDigits}/${expected.length}`, color: 'text-green-400' },
          { label: '逐位正确率', value: `${Math.round(result.accuracyRate * 100)}%`, color: 'text-blue-400' },
        ]} />
        <p className="text-xs text-gray-500 mb-3">绿色：首个错误之前；红色：第一个错误；之后的位置按对错显示为浅色。</p>
        <div className="w-full max-w-3xl bg-gray-900 rounded-xl p-4 border border-gray-800 font-mono text-xl tracking-widest break-all mb-8">
          {[...expected].map((d, i) => {
            const correct = result.answer[i] === d
            const color = i < graded.score ? 'text-green-400' : i === graded.score ? 'text-red-400 underline' : correct ? 'text-green-700' : 'text-red-800'
            return <span key={i} className={`${color} ${i % 10 === 9 ? 'mr-3' : ''}`}>{d}</span>
          })}
        </div>
        <PrimaryButton onClick={session.reset}>重新开始</PrimaryButton>
      </div>
    )
  }

  return null
}
