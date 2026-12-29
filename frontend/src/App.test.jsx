import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { render, screen, fireEvent, waitFor, within, act } from '@testing-library/react'
import App from './App'
import { CARD_KEYS, dealDecks } from './utils/cards'
import { makeCorsiSequence } from './utils/warmup'

const responses = {
  '/api/analytics/summary': { modules: [{ moduleType: 'TEXT', sessions: 2, avgAccuracy: 0.5, avgResponseMs: 0 }], totalSessions: 2, heatmap: {} },
  '/api/analytics/trend': [],
  '/api/analytics/weakest': [],
  '/api/analytics/bests': {},
  '/api/challenge/daily': { id: 1, challengeDate: '2026-10-31', moduleType: 'PAO', attempts: 0 },
  '/api/challenge/daily/history': [],
  '/api/challenge/streak': { currentStreak: 0, longestStreak: 0, lastTrainDate: null },
  '/api/challenge/achievements': [],
  '/api/records/list': [],
  '/api/words/random': ['老虎', '钢琴', '自由', '奔跑', '灯塔', '月饼', '雨伞', '火山', '风筝', '饺子',
    '城堡', '蜡烛', '企鹅', '雪花', '剪刀', '火车', '镜子', '蜂蜜', '桥', '熊猫'],
  '/api/history/stats': {
    active: 3, hidden: 0, learned: 0, due: 0, categories: [{ category: '战役', count: 3 }],
    topics: [{ key: 'WORLD', name: '世界史', count: 3 }, { key: 'CHINA', name: '中国史', count: 2 }, { key: 'TECH', name: '科技史', count: 0 }],
  },
  '/api/history/sync/status': { running: false, failedRequests: 0 },
  '/api/settings/proxy': { mode: 'SYSTEM', address: null, envProxy: null, systemProxy: 'http://127.0.0.1:7890' },
  '/api/card-codes/all': CARD_KEYS.map(cardKey => ({ cardKey, imageName: `形象${cardKey}`, hint: '', weight: 1 })),
  '/api/srs/due': ['H10'],
  '/api/history/round': {
    includesLearned: false,
    events: [
      { wikidataId: 'Q1', title: '1917年俄国革命', description: null, year: 1917, month: 11, day: 7, importance: 120, category: '革命与起义', topics: ['RUSSIA', 'WORLD'] },
      { wikidataId: 'Q2', title: '赤壁之战', description: '三国时期的战役', year: 208, month: null, day: null, importance: 38, category: '战役', topics: ['CHINA'] },
      { wikidataId: 'Q3', title: '开国大典', description: null, year: 1949, month: 10, day: 1, importance: 300, category: '综合', topics: ['CHINA', 'WORLD'] },
    ],
  },
  '/api/history/recent': [
    { wikidataId: 'Q3', title: '开国大典', description: null, year: 1949, month: 10, day: 1, importance: 300, category: '综合', topics: ['CHINA', 'WORLD'] },
    { wikidataId: 'Q2', title: '赤壁之战', description: null, year: 208, month: null, day: null, importance: 38, category: '战役', topics: ['CHINA'] },
  ],
  '/api/history/events': {
    total: 1, page: 0, size: 20,
    items: [{
      event: { wikidataId: 'Q4', title: '琐碎事件', description: null, year: 1890, month: null, day: null, importance: 5, category: '综合', topics: ['WORLD'] },
      status: 'UNIMPORTANT', learnedAt: '2026-12-20T10:00:00', dueDate: '2026-12-28', knownBefore: true,
    }],
  },
}

beforeEach(() => {
  window.location.hash = ''
  vi.stubGlobal('fetch', vi.fn(async (url) => {
    const path = url.split('?')[0]
    return { json: async () => ({ code: 200, data: responses[path] ?? null }) }
  }))
})

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('App', () => {
  it('renders the sidebar with all training modules', () => {
    render(<App />)

    expect(screen.getByText('⚡ 闪电记忆大师')).toBeInTheDocument()
    for (const name of ['训练仪表盘', '数字编码大师', '物品编码系统', '记忆宫殿', '挑战与成就']) {
      expect(screen.getByText(name)).toBeInTheDocument()
    }
  })

  it('groups the sidebar entries into sections', () => {
    render(<App />)

    const sections = screen.getAllByRole('group').map(g => g.getAttribute('aria-label'))
    expect(sections).toEqual(['统计', '编码基础', '比赛项目', '知识记忆', '脑力热身', '工具'])
    const events = screen.getByRole('group', { name: '比赛项目' })
    expect(within(events).getByText('数字记忆')).toBeInTheDocument()
    expect(within(events).queryByText('人脸名字配对')).not.toBeInTheDocument()
    expect(within(screen.getByRole('group', { name: '统计' })).getByText('挑战与成就')).toBeInTheDocument()
  })

  it('loads the analytics dashboard by default and shows Chinese names for all module types', async () => {
    render(<App />)

    expect(await screen.findByText('训练仪表盘', { selector: 'h2' })).toBeInTheDocument()
    expect(fetch).toHaveBeenCalledWith('/api/analytics/summary?days=30', expect.any(Object))
    expect(await screen.findByText('文章段落')).toBeInTheDocument()
  })

  it('opens the page from the URL hash', async () => {
    window.location.hash = '#/challenge'
    render(<App />)

    expect(await screen.findByText('挑战与成就', { selector: 'h2' })).toBeInTheDocument()
  })

  it('updates the URL hash when navigating', async () => {
    render(<App />)

    fireEvent.click(screen.getByText('挑战与成就'))

    await waitFor(() => expect(window.location.hash).toBe('#/challenge'))
    expect(await screen.findByText('挑战与成就', { selector: 'h2' })).toBeInTheDocument()
  })

  it('falls back to the dashboard for unknown routes', async () => {
    window.location.hash = '#/nope'
    render(<App />)

    expect(await screen.findByText('训练仪表盘', { selector: 'h2' })).toBeInTheDocument()
  })

  it('hides retired modules from the sidebar but keeps their routes reachable', async () => {
    window.location.hash = '#/names'
    render(<App />)

    expect(screen.queryByRole('button', { name: /人脸名字配对/ })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /文章段落记忆/ })).not.toBeInTheDocument()
    expect(await screen.findByText('人脸名字配对', { selector: 'h2' })).toBeInTheDocument()
  })

  it('grades binary recall by competition rows without revealing decimal values', async () => {
    window.location.hash = '#/binary'
    render(<App />)

    fireEvent.click(await screen.findByText('1行'))
    fireEvent.click(screen.getByText('开始训练'))
    expect(screen.queryByText('=')).not.toBeInTheDocument()

    fireEvent.click(screen.getByText('记完了'))
    fireEvent.change(screen.getByLabelText('第 1 行'), { target: { value: '01x2' } })
    expect(screen.getByLabelText('第 1 行')).toHaveValue('01')

    fireEvent.click(screen.getAllByText('提交答案')[0])
    expect(await screen.findByText('训练结果')).toBeInTheDocument()
    expect(fetch).toHaveBeenCalledWith('/api/records/save', expect.objectContaining({
      body: expect.stringMatching(/"moduleType":"BINARY","mode":"PRACTICE"/),
    }))
  })

  it('trains real historical events: known ones are skipped, years are masked in recall, outcomes are scheduled', async () => {
    window.location.hash = '#/dates'
    render(<App />)

    expect(await screen.findByText(/^本主题/)).toHaveTextContent('本主题 3 条')
    fireEvent.click(screen.getByText('开始新学'))

    expect(await screen.findByText('1917年俄国革命')).toBeInTheDocument()
    fireEvent.click(screen.getAllByText('已熟知')[2])
    fireEvent.click(screen.getByText('记完了'))

    expect(await screen.findByText('□□□□年俄国革命')).toBeInTheDocument()
    expect(screen.queryByText('开国大典')).not.toBeInTheDocument()
    fireEvent.change(screen.getByLabelText('□□□□年俄国革命 年份'), { target: { value: '1917' } })
    fireEvent.change(screen.getByLabelText('赤壁之战 年份'), { target: { value: '209' } })
    fireEvent.click(screen.getByText('提交答案'))

    expect(await screen.findByText('1/2')).toBeInTheDocument()
    const answers = fetch.mock.calls.find(([url]) => url === '/api/history/answers')
    const outcomes = JSON.parse(answers[1].body)
    expect(outcomes).toHaveLength(3)
    expect(outcomes).toEqual(expect.arrayContaining([
      { wikidataId: 'Q1', outcome: 'CORRECT' },
      { wikidataId: 'Q2', outcome: 'WRONG' },
      { wikidataId: 'Q3', outcome: 'KNOWN' },
    ]))
  })

  it('history practice: exercise mode quizzes recent events without scheduling, flags toggle, wrong ones can be retried', async () => {
    localStorage.clear()
    window.location.hash = '#/dates'
    render(<App />)

    fireEvent.click(await screen.findByText('开始巩固练习（2）'))
    expect(fetch).toHaveBeenCalledWith('/api/history/recent?days=7&topic=ALL&includeKnown=false&wrongOnly=false&limit=500', expect.any(Object))
    fireEvent.change(await screen.findByLabelText('开国大典 年份'), { target: { value: '1949' } })
    fireEvent.change(screen.getByLabelText('赤壁之战 年份'), { target: { value: '209' } })
    fireEvent.click(screen.getByText('提交答案'))

    expect(await screen.findByText('巩固练习结果')).toBeInTheDocument()
    expect(fetch.mock.calls.find(([url]) => url === '/api/history/answers')).toBeUndefined()

    const flagCalls = () => fetch.mock.calls.filter(([url]) => url === '/api/history/events/Q2/status').map(([, o]) => JSON.parse(o.body).status)
    const row = within(screen.getByText('赤壁之战').parentElement.parentElement)
    fireEvent.click(row.getByText('不重要'))
    fireEvent.click(await row.findByText('✓ 不重要'))
    await waitFor(() => expect(flagCalls()).toEqual(['UNIMPORTANT', 'ACTIVE']))

    fireEvent.click(screen.getByText('再练错题（1）'))
    expect(await screen.findByLabelText('赤壁之战 年份')).toBeInTheDocument()
    expect(screen.queryByLabelText('开国大典 年份')).not.toBeInTheDocument()
  })

  it('history practice: learning mode with chronology sorting schedules the outcomes', async () => {
    vi.spyOn(Math, 'random').mockReturnValue(0.99)
    localStorage.clear()
    window.location.hash = '#/dates'
    render(<App />)

    fireEvent.click(await screen.findByText('针对学习（错题）'))
    fireEvent.click(screen.getByText('时间排序'))
    fireEvent.click(screen.getByText('中国史'))
    await waitFor(() => expect(fetch).toHaveBeenCalledWith(expect.stringContaining('topic=CHINA&includeKnown=false&wrongOnly=true'), expect.any(Object)))
    fireEvent.click(await screen.findByText('开始巩固练习（2）'))

    expect(await screen.findByText('时间排序 - 从早到晚排列事件')).toBeInTheDocument()
    // Shuffling keeps the order 开国大典, 赤壁之战; click to select, then click the target row to move it there
    expect(screen.getAllByLabelText(/^下移/)[0]).toHaveAttribute('aria-label', '下移 开国大典')
    fireEvent.click(screen.getByText('开国大典'))
    expect(screen.getByText(/已选中“开国大典”/)).toBeInTheDocument()
    fireEvent.click(screen.getByText('赤壁之战'))
    expect(screen.getAllByLabelText(/^下移/)[0]).toHaveAttribute('aria-label', '下移 赤壁之战')
    // With a row selected, ↑ / ↓ move it and Esc deselects
    fireEvent.click(screen.getByText('开国大典'))
    fireEvent.keyDown(window, { key: 'ArrowUp' })
    expect(screen.getAllByLabelText(/^下移/)[0]).toHaveAttribute('aria-label', '下移 开国大典')
    fireEvent.keyDown(window, { key: 'ArrowDown' })
    fireEvent.keyDown(window, { key: 'Escape' })
    expect(screen.queryByText(/已选中/)).not.toBeInTheDocument()
    expect(screen.getAllByLabelText(/^下移/)[0]).toHaveAttribute('aria-label', '下移 赤壁之战')
    fireEvent.click(screen.getByText('提交答案'))

    expect(await screen.findByText('2/2')).toBeInTheDocument()
    const answers = JSON.parse(fetch.mock.calls.find(([url]) => url === '/api/history/answers')[1].body)
    expect(answers).toEqual([{ wikidataId: 'Q2', outcome: 'CORRECT' }, { wikidataId: 'Q3', outcome: 'CORRECT' }])
    vi.restoreAllMocks()
  })

  it('history event library: hidden events can be restored and learning progress reset', async () => {
    vi.spyOn(window, 'confirm').mockReturnValue(true)
    window.location.hash = '#/dates'
    render(<App />)

    fireEvent.click(await screen.findByText(/管理事件库/))
    expect(await screen.findByText('琐碎事件')).toBeInTheDocument()
    expect(screen.getByText(/学于 2026-12-20 · 下次复习 2026-12-28 · 已熟知/)).toBeInTheDocument()
    fireEvent.click(screen.getByText('中国史'))
    await waitFor(() => expect(fetch).toHaveBeenCalledWith(expect.stringContaining('/api/history/events?filter=ALL&topic=CHINA'), expect.any(Object)))

    fireEvent.click(screen.getByText('正常'))
    fireEvent.click(screen.getByText('重置进度'))
    await waitFor(() => {
      const put = fetch.mock.calls.find(([url]) => url === '/api/history/events/Q4/status')
      expect(JSON.parse(put[1].body)).toEqual({ status: 'ACTIVE' })
      expect(fetch).toHaveBeenCalledWith('/api/history/events/Q4/progress', expect.objectContaining({ method: 'DELETE' }))
    })
    vi.restoreAllMocks()
  })

  it('history topics: focusing a topic filters the bank and only the selected topics are synced', async () => {
    localStorage.clear()
    window.location.hash = '#/dates'
    render(<App />)

    const picker = await screen.findByRole('group', { name: '学习主题' })
    fireEvent.click(await within(picker).findByText('科技史'))
    await waitFor(() => expect(fetch).toHaveBeenCalledWith('/api/history/stats?topic=TECH', expect.any(Object)))
    fireEvent.click(screen.getByText('开始新学'))
    await waitFor(() => expect(fetch).toHaveBeenCalledWith(expect.stringContaining('/api/history/round?count=10&topic=TECH'), expect.any(Object)))
  })

  it('history sync sends the topics ticked in the sync panel', async () => {
    localStorage.clear()
    window.location.hash = '#/dates'
    render(<App />)

    const chips = await screen.findByRole('group', { name: '要同步的主题' })
    fireEvent.click(await within(chips).findByText(/世界史/))
    fireEvent.click(within(chips).getByText(/科技史/))
    fireEvent.click(screen.getByText('同步所选主题（1）'))

    await waitFor(() => {
      const sync = fetch.mock.calls.find(([url]) => url === '/api/history/sync')
      expect(JSON.parse(sync[1].body)).toEqual({ topics: ['CHINA'] })
    })
  })

  it('knowledge cards: a deck is studied, forgotten cards come back and the first ratings are scheduled', async () => {
    responses['/api/knowledge/decks'] = [{ id: 7, name: '科技常识', description: null, topic: 'TECH', cards: 2, fresh: 2, learned: 0, due: 0 }]
    responses['/api/knowledge/session'] = {
      due: [],
      fresh: [
        { id: 1, deckId: 7, question: 'HTTP 默认端口？', answer: '80', note: null, suspended: false, dueDate: null },
        { id: 2, deckId: 7, question: 'TCP 握手几次？', answer: '三次', note: 'SYN, SYN-ACK, ACK', suspended: false, dueDate: null },
      ],
    }
    window.location.hash = '#/knowledge'
    render(<App />)

    expect(await screen.findByText(/共 2 张 · 新卡 2/)).toBeInTheDocument()
    fireEvent.click(screen.getByText('学习'))
    expect(await screen.findByText('HTTP 默认端口？')).toBeInTheDocument()
    fireEvent.keyDown(window, { key: ' ' })
    expect(screen.getByText('80')).toBeInTheDocument()
    fireEvent.click(screen.getByText('忘记了'))

    fireEvent.click(await screen.findByText('显示答案（空格）'))
    expect(screen.getByText('SYN, SYN-ACK, ACK')).toBeInTheDocument()
    fireEvent.keyDown(window, { key: '3' })

    // The forgotten card is asked again at the end
    expect(await screen.findByText('HTTP 默认端口？')).toBeInTheDocument()
    fireEvent.click(screen.getByText('显示答案（空格）'))
    fireEvent.click(screen.getByText('记得'))

    expect(await screen.findByText('学习结果')).toBeInTheDocument()
    expect(screen.getByText('忘记的卡片（明天复习）')).toBeInTheDocument()
    const reviews = JSON.parse(fetch.mock.calls.find(([url]) => url === '/api/knowledge/reviews')[1].body)
    expect(reviews).toEqual([{ cardId: 1, rating: 3 }, { cardId: 2, rating: 1 }, { cardId: 1, rating: 1 }])
    expect(fetch).toHaveBeenCalledWith('/api/records/save', expect.objectContaining({
      body: expect.stringMatching(/"moduleType":"KNOWLEDGE".*"totalItems":2/),
    }))
    delete responses['/api/knowledge/decks']
    delete responses['/api/knowledge/session']
  })

  it('knowledge cards: pasted lines are imported into a deck', async () => {
    responses['/api/knowledge/decks'] = [{ id: 7, name: '科技常识', description: null, topic: null, cards: 0, fresh: 0, learned: 0, due: 0 }]
    responses['/api/knowledge/decks/7/cards'] = []
    responses['/api/knowledge/decks/7/import'] = { added: 2, updated: 0 }
    window.location.hash = '#/knowledge'
    render(<App />)

    fireEvent.click(await screen.findByText('管理'))
    fireEvent.change(await screen.findByLabelText('导入内容'), { target: { value: 'HTTP 默认端口？\t80\nIPv4 地址长度 | 32 位 | 4 字节\n只有问题' } })
    fireEvent.click(screen.getByText('导入'))

    expect(await screen.findByText('导入完成：新增 2 张，更新 0 张，跳过 1 行无法识别的内容。')).toBeInTheDocument()
    const body = JSON.parse(fetch.mock.calls.find(([url]) => url === '/api/knowledge/decks/7/import')[1].body)
    expect(body).toEqual([{ question: 'HTTP 默认端口？', answer: '80' }, { question: 'IPv4 地址长度', answer: '32 位', note: '4 字节' }])
    delete responses['/api/knowledge/decks']
    delete responses['/api/knowledge/decks/7/cards']
    delete responses['/api/knowledge/decks/7/import']
  })

  it('saves a manual network proxy from the history sync panel', async () => {
    window.location.hash = '#/dates'
    render(<App />)

    fireEvent.click(await screen.findByText(/网络代理/))
    expect(await screen.findByText('系统代理：http://127.0.0.1:7890')).toBeInTheDocument()
    expect(screen.getByText('保存')).toBeDisabled()

    fireEvent.click(screen.getByText('手动设置'))
    fireEvent.change(screen.getByLabelText('代理地址'), { target: { value: ' 127.0.0.1:7890 ' } })
    fireEvent.click(screen.getByText('保存'))

    await waitFor(() => {
      const put = fetch.mock.calls.find(([url, options]) => url === '/api/settings/proxy' && options.method === 'PUT')
      expect(JSON.parse(put[1].body)).toEqual({ mode: 'MANUAL', address: '127.0.0.1:7890' })
    })
  })

  const savedRecord = (moduleType) => {
    const call = fetch.mock.calls.find(([url, options]) => url === '/api/records/save' && options.body.includes(`"${moduleType}"`))
    return call && JSON.parse(call[1].body)
  }

  it('numbers: speed sheet rows of 40 digits are scored by row, sprint lives in a tab of the same page', async () => {
    window.location.hash = '#/numbers'
    render(<App />)

    fireEvent.click(await screen.findByText('⚡ 快速数字'))
    fireEvent.click(screen.getByText('🎯 练习'))
    fireEvent.click(screen.getByText('1行'))
    fireEvent.click(screen.getByText('开始训练'))
    fireEvent.click(screen.getByText('记完了'))

    fireEvent.change(screen.getByLabelText('第 1 行'), { target: { value: '12a3' } })
    expect(screen.getByLabelText('第 1 行')).toHaveValue('123')
    fireEvent.click(screen.getAllByText('提交答案')[0])

    expect(await screen.findByText('训练结果')).toBeInTheDocument()
    expect(savedRecord('NUMBERS')).toMatchObject({ mode: 'PRACTICE', totalItems: 40 })

    fireEvent.click(screen.getByText('重新开始'))
    fireEvent.click(screen.getByText('🎯 冲刺'))
    expect(await screen.findByText('选择数字位数')).toBeInTheDocument()
  })

  it('spoken numbers: digits are read aloud with a Chinese voice and scored up to the first mistake', async () => {
    const speak = vi.fn()
    vi.stubGlobal('speechSynthesis', {
      getVoices: () => [{ lang: 'zh-CN', name: '中文' }], speak, cancel: vi.fn(),
      addEventListener: vi.fn(), removeEventListener: vi.fn(),
    })
    vi.stubGlobal('SpeechSynthesisUtterance', class { constructor(text) { this.text = text } })
    window.location.hash = '#/spoken'
    render(<App />)

    fireEvent.click(await screen.findByText('🎯 练习'))
    fireEvent.click(screen.getByText('20位'))
    fireEvent.click(screen.getByText('开始播放'))

    expect(speak).toHaveBeenCalledTimes(1)
    const first = '零一二三四五六七八九'.indexOf(speak.mock.calls[0][0].text)
    expect(first).toBeGreaterThanOrEqual(0)

    fireEvent.click(screen.getByText('停止播放'))
    fireEvent.change(await screen.findByLabelText('听到的数字'), { target: { value: `${first}x` } })
    expect(screen.getByLabelText('听到的数字')).toHaveValue(String(first))
    fireEvent.click(screen.getAllByText('提交答案')[0])

    expect(await screen.findByText('训练结果')).toBeInTheDocument()
    expect(savedRecord('SPOKEN')).toMatchObject({ totalItems: 20, score: expect.any(Number) })
    expect(savedRecord('SPOKEN').score).toBeGreaterThanOrEqual(1)
  })

  it('spoken numbers: falls back to English digit words when no Chinese voice is installed', async () => {
    const speak = vi.fn()
    vi.stubGlobal('speechSynthesis', {
      getVoices: () => [{ lang: 'en-US', name: 'Microsoft Zira' }], speak, cancel: vi.fn(),
      addEventListener: vi.fn(), removeEventListener: vi.fn(),
    })
    vi.stubGlobal('SpeechSynthesisUtterance', class { constructor(text) { this.text = text } })
    window.location.hash = '#/spoken'
    render(<App />)

    expect(await screen.findByText(/将用英文朗读（Microsoft Zira）/)).toBeInTheDocument()
    fireEvent.click(screen.getByText('开始播放'))
    expect(['zero', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine']).toContain(speak.mock.calls[0][0].text)
    expect(speak.mock.calls[0][0].lang).toBe('en-US')
    fireEvent.click(screen.getByText('停止播放'))
  })

  it('abstract images: clicking numbers images in order, clicking again clears the number', async () => {
    window.location.hash = '#/images'
    render(<App />)

    fireEvent.click(await screen.findByText('🎯 练习'))
    fireEvent.click(screen.getByText('2行'))
    fireEvent.click(screen.getByText('开始训练'))
    expect(screen.getAllByRole('img', { name: '抽象图形' })).toHaveLength(10)
    fireEvent.click(screen.getByText('记完了'))

    const image = (k) => screen.getByLabelText(`第 1 行第 ${k} 个图形`)
    fireEvent.click(image(3))
    fireEvent.click(image(1))
    expect(image(3)).toHaveTextContent('1')
    expect(image(1)).toHaveTextContent('2')
    fireEvent.click(image(3))
    expect(image(3)).not.toHaveTextContent('1')
    fireEvent.click(image(2))
    expect(image(2)).toHaveTextContent('1')

    fireEvent.click(screen.getAllByText('提交答案')[0])
    expect(await screen.findByText('训练结果')).toBeInTheDocument()
    expect(savedRecord('IMAGES')).toMatchObject({ mode: 'PRACTICE', totalItems: 10 })
  })

  it('random words: a competition-style mixed list is recalled in order and scored by column', async () => {
    window.location.hash = '#/words'
    render(<App />)

    fireEvent.click(await screen.findByText('🎯 练习'))
    fireEvent.click(screen.getByText('📋 列表'))
    fireEvent.click(screen.getByText('20个'))
    fireEvent.click(screen.getByText('开始训练'))

    expect(await screen.findByText('灯塔')).toBeInTheDocument()
    expect(fetch).toHaveBeenCalledWith('/api/words/random?limit=20&mixed=true', expect.any(Object))
    fireEvent.click(screen.getByText('记完了'))

    fireEvent.change(screen.getByLabelText('第 1 个词'), { target: { value: ' 老虎 ' } })
    fireEvent.change(screen.getByLabelText('第 2 个词'), { target: { value: '钢琴' } })
    fireEvent.click(screen.getAllByText('提交答案')[0])

    expect(await screen.findByText('训练结果')).toBeInTheDocument()
    expect(savedRecord('WORDS')).toMatchObject({ score: 2, totalItems: 20, accuracyRate: 0.1 })
  })

  it('card codes: due cards come first, the card face and its image are shown, config lists all 52 cards', async () => {
    window.location.hash = '#/cardCode'
    render(<App />)

    expect(await screen.findByText('♥10')).toBeInTheDocument()
    expect(fetch).toHaveBeenCalledWith('/api/srs/due?module=CARD_CODE&limit=20', expect.any(Object))
    fireEvent.click(screen.getByText('查看答案'))
    expect(screen.getByText('形象H10')).toBeInTheDocument()

    fireEvent.click(screen.getByText('配置编码'))
    expect(await screen.findByText('扑克编码配置')).toBeInTheDocument()
    expect(screen.getAllByRole('row')).toHaveLength(53)
  })

  it('cards: shows groups of cards, scores the recall and adds missed cards to the card code review', async () => {
    const expected = dealDecks(13, () => 0)[0]
    vi.spyOn(Math, 'random').mockReturnValue(0)
    window.location.hash = '#/cards'
    render(<App />)

    fireEvent.click(await screen.findByText('🎯 练习'))
    fireEvent.click(screen.getByText('13张'))
    fireEvent.click(screen.getByText('2张'))
    fireEvent.click(screen.getByText('开始训练'))
    expect(screen.getByLabelText('当前的牌').children).toHaveLength(2)
    fireEvent.click(screen.getByText('记完了'))

    const wrong = CARD_KEYS.find(k => !expected.slice(0, 2).includes(k))
    fireEvent.click(screen.getByLabelText(`选择 ${expected[0]}`))
    fireEvent.click(screen.getByLabelText(`选择 ${wrong}`))
    fireEvent.click(screen.getByText('提交答案'))

    expect(await screen.findByText('扑克记忆结果')).toBeInTheDocument()
    expect(savedRecord('CARDS')).toMatchObject({ mode: 'PRACTICE', totalItems: 13, accuracyRate: 1 / 13 })
    expect(await screen.findByText(`形象${expected[1]}`)).toBeInTheDocument()
    fireEvent.click(screen.getByText('错牌加入扑克编码复习'))

    expect(await screen.findByText('已加入扑克编码复习 ✓')).toBeInTheDocument()
    const review = fetch.mock.calls.find(([url]) => url === '/api/card-codes/review')
    expect(JSON.parse(review[1].body)).toEqual([{ cardKey: expected[1], rating: 3, responseMs: 0 }])
    vi.restoreAllMocks()
  })

  it('binary codes: 3-bit flash cards are answered with digits 0-7 and the response time is recorded', async () => {
    window.location.hash = '#/binaryCode'
    render(<App />)

    fireEvent.click(await screen.findByText('24题'))
    fireEvent.click(screen.getByText('开始训练'))
    for (let i = 0; i < 24; i++) {
      const bits = screen.getByLabelText('二进制').textContent
      fireEvent.keyDown(window, { key: String(parseInt(bits, 2)) })
    }

    expect(await screen.findByText('训练结果')).toBeInTheDocument()
    expect(savedRecord('BINARY_CODE')).toMatchObject({ accuracyRate: 1, totalItems: 24, avgResponseMs: expect.any(Number) })
  })

  it('memory palace in training: each group of cards gets a locus, mistakes are located and counted per locus', async () => {
    const locus = (id, position, name) => ({ id, position, name, note: null, imageId: null, useCount: 0, errorCount: 0 })
    responses['/api/memory-palaces'] = [{ id: 1, name: '家', note: null, lociCount: 2 }]
    responses['/api/memory-palaces/1'] = { id: 1, name: '家', note: null, loci: [locus(11, 0, '门口'), locus(12, 1, '鞋柜')] }
    const expected = dealDecks(13, () => 0)[0]
    vi.spyOn(Math, 'random').mockReturnValue(0)
    try {
      window.location.hash = '#/cards'
      render(<App />)

      fireEvent.click(await screen.findByText('🎯 练习'))
      fireEvent.click(screen.getByText('13张'))
      fireEvent.click(screen.getByText('2张'))
      fireEvent.change(await screen.findByLabelText('记忆宫殿（地点桩）'), { target: { value: '1' } })
      expect(screen.getByText(/最多需要 7 个地点/)).toBeInTheDocument()
      fireEvent.click(screen.getByText('开始训练'))

      expect(await screen.findByText('第 1 桩 · 门口')).toBeInTheDocument()
      fireEvent.click(screen.getByText('下一组 →'))
      expect(screen.getByText('第 2 桩 · 鞋柜')).toBeInTheDocument()
      fireEvent.click(screen.getByText('记完了'))

      const wrong = CARD_KEYS.find(k => !expected.slice(0, 2).includes(k))
      fireEvent.click(screen.getByLabelText(`选择 ${expected[0]}`))
      fireEvent.click(screen.getByLabelText(`选择 ${wrong}`))
      fireEvent.click(screen.getByText('提交答案'))

      expect(await screen.findByText('📍 地点桩：家')).toBeInTheDocument()
      expect(screen.getByText('第 1 桩 · 门口')).toBeInTheDocument()
      const usage = fetch.mock.calls.find(([url]) => url === '/api/memory-palaces/1/usage')
      expect(JSON.parse(usage[1].body)).toEqual({ used: [11], wrong: [11] })
    } finally {
      delete responses['/api/memory-palaces']
      delete responses['/api/memory-palaces/1']
      vi.restoreAllMocks()
    }
  })

  it('memory palace page: loci are added in bulk, reordered and saved as one ordered list', async () => {
    const palace = { id: 1, name: '家', note: null, loci: [] }
    vi.stubGlobal('fetch', vi.fn(async (url, options = {}) => {
      const method = options.method ?? 'GET'
      let data = null
      if (url === '/api/memory-palaces') data = [{ id: 1, name: palace.name, note: null, lociCount: palace.loci.length }]
      else if (url === '/api/memory-palaces/1') data = palace
      else if (url === '/api/memory-palaces/1/loci' && method === 'PUT') {
        palace.loci = JSON.parse(options.body).map((item, i) =>
          ({ ...item, id: item.id ?? 100 + i, position: i, useCount: 0, errorCount: 0 }))
        data = palace
      } else if (url === '/api/palaces/list') data = []
      return { json: async () => ({ code: 200, data }) }
    }))
    window.location.hash = '#/palace'
    render(<App />)

    fireEvent.click(await screen.findByText('📍 地点桩'))
    expect(await screen.findByLabelText('宫殿名称')).toHaveValue('家')
    fireEvent.change(screen.getByLabelText(/添加地点/), { target: { value: '门口\n\n鞋柜\n 沙发 ' } })
    fireEvent.click(screen.getByText('添加 3 个地点'))
    fireEvent.click(screen.getByLabelText('下移第 1 个地点'))
    expect(screen.getByLabelText('第 1 个地点名称')).toHaveValue('鞋柜')
    fireEvent.click(screen.getByText('保存修改'))

    expect(await screen.findByText('已保存', { selector: 'p' })).toBeInTheDocument()
    const put = fetch.mock.calls.find(([url, o]) => url === '/api/memory-palaces/1/loci' && o.method === 'PUT')
    expect(JSON.parse(put[1].body).map(l => l.name)).toEqual(['鞋柜', '门口', '沙发'])
    expect(screen.getByText('3 个地点')).toBeInTheDocument()
  })

  it('warm-up N-back: pressing A on every repeated position scores 100% and moves up a level', async () => {
    vi.spyOn(Math, 'random').mockReturnValue(0)
    window.location.hash = '#/warmup'
    render(<App />)
    fireEvent.click(await screen.findByText('1-back'))
    fireEvent.click(screen.getByText('自适应'))

    vi.useFakeTimers()
    try {
      fireEvent.click(screen.getByText('开始'))
      // Math.random() = 0: the same square lights every time, so every trial after the first is a 1-back match
      for (let i = 0; i < 21; i++) {
        if (i >= 1) fireEvent.keyDown(window, { key: 'a' })
        act(() => { vi.advanceTimersByTime(2500) })
      }
    } finally {
      vi.useRealTimers()
      vi.restoreAllMocks()
    }

    expect(screen.getByText('1-back 得分')).toBeInTheDocument()
    expect(screen.getByText('升到 2-back')).toBeInTheDocument()
    expect(savedRecord('WARMUP')).toMatchObject({ mode: 'PRACTICE', totalItems: 21, accuracyRate: 1 })
  })

  it('warm-up Corsi: a correct sequence lengthens the next one, a wrong one shortens it', async () => {
    vi.spyOn(Math, 'random').mockReturnValue(0)
    window.location.hash = '#/warmup'
    render(<App />)
    fireEvent.click(await screen.findByText('🟪 空间序列'))
    fireEvent.click(screen.getByText('顺序'))
    fireEvent.click(screen.getByText('3个'))
    fireEvent.click(screen.getByText('8题'))

    const spans = []
    // Effects (and so the next playback timer) only run when an act() ends, so time is advanced in small steps
    const advance = (ms) => { for (let t = 0; t < ms; t += 100) act(() => { vi.advanceTimersByTime(100) }) }
    vi.useFakeTimers()
    try {
      fireEvent.click(screen.getByText('开始'))
      for (let trial = 0; trial < 8; trial++) {
        const span = Number(screen.getByText(/^长度 \d$/).textContent.replace('长度 ', ''))
        spans.push(span)
        advance(600 + 1000 * span + 100)
        expect(screen.getByText(/按顺序点出方块/)).toBeInTheDocument()
        const sequence = makeCorsiSequence(span, () => 0)
        // Trial 2 is answered in the wrong order on purpose
        for (const block of trial === 1 ? [...sequence].reverse() : sequence) {
          fireEvent.click(screen.getByLabelText(`方块 ${block + 1}`))
        }
        advance(1000)
      }
    } finally {
      vi.useRealTimers()
      vi.restoreAllMocks()
    }

    expect(spans).toEqual([3, 4, 3, 4, 5, 6, 7, 8])
    expect(screen.getByText('最长跨度（顺序）')).toBeInTheDocument()
    expect(screen.getByText('7/8')).toBeInTheDocument()
    expect(savedRecord('WARMUP')).toMatchObject({ mode: 'PRACTICE', totalItems: 8, accuracyRate: 7 / 8 })
    expect(screen.getByText('空间序列最长：').querySelector('span')).toHaveTextContent('8')
  })
})