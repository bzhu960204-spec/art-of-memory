import ModuleGrid from '../ModuleGrid'
import { mobileModules } from '../mobileModules'

export default function TrainTab({ navigate }) {
  return (
    <>
      <ModuleGrid title="编码基础" modules={mobileModules(['codes'])} navigate={navigate} />
      <ModuleGrid title="比赛项目" modules={mobileModules(['events'])} navigate={navigate} />
      <ModuleGrid title="脑力热身" modules={mobileModules(['warmup'])} navigate={navigate} />
    </>
  )
}
