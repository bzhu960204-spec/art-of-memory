import { cardOf } from '../utils/cards'

const SIZES = {
  sm: 'w-12 h-16 text-xs',
  md: 'w-24 h-36 text-lg',
  lg: 'w-40 h-56',
}
const RANK_SIZES = { sm: 'text-sm', md: 'text-4xl mt-1', lg: 'text-6xl mt-2' }
const SUIT_SIZES = { sm: '', md: 'text-3xl', lg: 'text-5xl' }

/** Face of a playing card; `cardKey` is e.g. "SA" or "H10". */
export function PlayingCard({ cardKey, size = 'md', className = '' }) {
  const card = cardOf(cardKey)
  const color = card.red ? 'suit-red' : 'suit-black'
  return (
    <div className={`${SIZES[size]} rounded-lg border-2 border-gray-600 bg-gray-900 flex flex-col items-center justify-center font-bold select-none ${className}`}>
      <span className={`${color} ${SUIT_SIZES[size]}`}>{card.symbol}</span>
      <span className={`${color} ${RANK_SIZES[size]} font-bold`}>{card.rank}</span>
    </div>
  )
}

/** Inline coloured label such as "♠A". */
export function CardLabel({ cardKey, className = '' }) {
  const card = cardOf(cardKey)
  return <span className={`${card.red ? 'suit-red' : 'suit-black'} font-bold ${className}`}>{card.symbol}{card.rank}</span>
}
