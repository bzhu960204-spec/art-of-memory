import CodeTrainer from '../components/codes/CodeTrainer'
import { OBJECT_CODES } from '../constants/codeSystems'

export default function ObjectTrainer() {
  return <CodeTrainer system={OBJECT_CODES} />
}
