import CodeCrud from '../components/codes/CodeCrud'
import { OBJECT_CODES } from '../constants/codeSystems'

export default function ObjectCrud() {
  return <CodeCrud system={OBJECT_CODES} />
}
