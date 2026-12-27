import { CardLabel } from '../PlayingCard'

const NUMBER_STYLES = {
  hero: 'text-9xl font-bold text-white font-mono tracking-wider',
  answer: 'block text-5xl font-bold text-gray-400 font-mono',
  list: 'font-mono font-bold text-lg',
}
const CARD_STYLES = {
  hero: 'text-8xl',
  answer: 'block text-5xl',
  list: 'text-lg',
}

/** The key of a code item: a two-digit number or a playing card. `color` only applies to numbers (cards use suit colours). */
export function CodeKey({ system, itemKey, size = 'list', color = '', className = '' }) {
  if (system.keyKind === 'card') {
    return <CardLabel cardKey={itemKey} className={`${CARD_STYLES[size]} ${className}`} />
  }
  return <span className={`${NUMBER_STYLES[size]} ${color} ${className}`}>{itemKey}</span>
}
