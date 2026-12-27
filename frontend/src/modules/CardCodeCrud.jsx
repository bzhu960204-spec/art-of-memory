import CodeCrud from '../components/codes/CodeCrud'
import { CARD_CODES } from '../constants/codeSystems'

export default function CardCodeCrud() {
  return <CodeCrud system={CARD_CODES} />
}
