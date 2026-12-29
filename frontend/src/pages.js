import { lazy } from 'react'

/** Route (URL hash) → page component; shared by the desktop sidebar layout and the mobile tab shell. */
export const PAGES = {
  dashboard: lazy(() => import('./modules/AnalyticsDashboard')),
  pao: lazy(() => import('./modules/PaoTrainer')),
  object: lazy(() => import('./modules/ObjectTrainer')),
  'object/config': lazy(() => import('./modules/ObjectCrud')),
  cardCode: lazy(() => import('./modules/CardCodeTrainer')),
  'cardCode/config': lazy(() => import('./modules/CardCodeCrud')),
  binaryCode: lazy(() => import('./modules/BinaryCodeTrainer')),
  words: lazy(() => import('./modules/WordsRecall')),
  cards: lazy(() => import('./modules/CardMemorization')),
  numbers: lazy(() => import('./modules/NumbersTrainer')),
  numMemory: lazy(() => import('./modules/NumberMemory')),
  spoken: lazy(() => import('./modules/SpokenNumbers')),
  images: lazy(() => import('./modules/AbstractImages')),
  names: lazy(() => import('./modules/NamesAndFaces')),
  textMemory: lazy(() => import('./modules/TextMemory')),
  binary: lazy(() => import('./modules/BinaryDigits')),
  dates: lazy(() => import('./modules/DatesTrainer')),
  knowledge: lazy(() => import('./modules/KnowledgeCards')),
  palace: lazy(() => import('./modules/MemoryPalace')),
  warmup: lazy(() => import('./modules/WarmupTrainer')),
  challenge: lazy(() => import('./modules/ChallengeAchievements')),
}
