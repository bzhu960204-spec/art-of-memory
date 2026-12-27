import CodeTrainer from '../components/codes/CodeTrainer'
import { CARD_CODES } from '../constants/codeSystems'

export default function CardCodeTrainer() {
  return <CodeTrainer system={CARD_CODES} />
}
