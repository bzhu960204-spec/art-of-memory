import ModuleGrid from '../ModuleGrid'
import { mobileModules } from '../mobileModules'

export default function LibraryTab({ navigate }) {
  return (
    <>
      <ModuleGrid title="知识记忆" modules={mobileModules(['knowledge'])} navigate={navigate} />
      <ModuleGrid title="工具" modules={mobileModules(['tools'])} navigate={navigate} />
    </>
  )
}
