import { useState } from 'react'
import { DndContext, MouseSensor, TouchSensor, KeyboardSensor, closestCenter, useSensor, useSensors } from '@dnd-kit/core'
import { SortableContext, sortableKeyboardCoordinates, useSortable, verticalListSortingStrategy } from '@dnd-kit/sortable'
import { CSS } from '@dnd-kit/utilities'
import { api } from '../../api'
import { moveItem } from '../../utils/history'
import { errorRate, isBadLocus, parseLocusNames, toDraft } from '../../utils/loci'

function StatChip({ locus }) {
  if (!locus.useCount) return <span className="text-xs text-gray-600 w-20 text-right shrink-0">未使用</span>
  const bad = isBadLocus(locus)
  return (
    <span title={`用过 ${locus.useCount} 次，出错 ${locus.errorCount} 次`}
      className={`text-xs w-20 text-right shrink-0 ${bad ? 'text-red-400 font-bold' : locus.errorCount > 0 ? 'text-amber-300' : 'text-green-400'}`}>
      {bad && '⚠ '}错 {locus.errorCount}/{locus.useCount}
    </span>
  )
}

function LocusRow({ locus, index, count, images, onChange, onMove, onRemove }) {
  const { attributes, listeners, setNodeRef, setActivatorNodeRef, transform, transition, isDragging } = useSortable({ id: locus.key })
  const style = { transform: CSS.Transform.toString(transform), transition }
  const image = images.find(img => img.id === locus.imageId)
  const field = 'bg-gray-800 border border-gray-700 rounded px-2 py-1 text-sm text-white focus:border-cyan-500 focus:outline-none min-w-0'
  return (
    <div ref={setNodeRef} style={style}
      className={`flex items-center gap-2 rounded-lg px-2 py-1.5 border ${
        isDragging ? 'border-cyan-500 bg-gray-800 shadow-xl z-10 relative' : isBadLocus(locus) ? 'border-red-900/70 bg-red-950/20' : 'border-gray-800 bg-gray-900'
      }`}>
      <button ref={setActivatorNodeRef} {...attributes} {...listeners} aria-label={`拖动 ${locus.name || `第 ${index + 1} 个地点`}`}
        className="text-gray-500 hover:text-cyan-300 cursor-grab active:cursor-grabbing touch-none px-1 text-lg leading-none">⠿</button>
      <span className="font-mono text-gray-500 w-8 text-right shrink-0">{index + 1}</span>
      {image
        ? <img src={api.palaceImageUrl(image)} alt="" className="w-8 h-8 rounded object-cover shrink-0" />
        : <span className="w-8 h-8 shrink-0" />}
      <input value={locus.name} onChange={e => onChange({ ...locus, name: e.target.value })} maxLength={100}
        aria-label={`第 ${index + 1} 个地点名称`} placeholder="地点名称"
        className={`${field} flex-[2] ${locus.name.trim() === '' ? 'border-red-700' : ''}`} />
      <input value={locus.note} onChange={e => onChange({ ...locus, note: e.target.value })} maxLength={255}
        aria-label={`第 ${index + 1} 个地点备注`} placeholder="备注（可选）" className={`${field} flex-[3] hidden md:block`} />
      {images.length > 0 && (
        <select value={locus.imageId ?? ''} aria-label={`第 ${index + 1} 个地点图片`}
          onChange={e => onChange({ ...locus, imageId: e.target.value === '' ? null : Number(e.target.value) })}
          className={`${field} w-28 shrink-0`}>
          <option value="">无图片</option>
          {images.map(img => <option key={img.id} value={img.id}>{img.title}</option>)}
        </select>
      )}
      <StatChip locus={locus} />
      <span className="flex gap-1 shrink-0">
        <button onClick={() => onMove(index, index - 1)} disabled={index === 0} aria-label={`上移第 ${index + 1} 个地点`}
          className="px-1.5 rounded bg-gray-800 text-gray-300 hover:bg-gray-700 disabled:opacity-30">↑</button>
        <button onClick={() => onMove(index, index + 1)} disabled={index === count - 1} aria-label={`下移第 ${index + 1} 个地点`}
          className="px-1.5 rounded bg-gray-800 text-gray-300 hover:bg-gray-700 disabled:opacity-30">↓</button>
        <button onClick={() => onRemove(index)} aria-label={`删除第 ${index + 1} 个地点`}
          className="px-1.5 rounded bg-gray-800 text-gray-400 hover:bg-red-800 hover:text-white">✕</button>
      </span>
    </div>
  )
}

/** Ordered, drag-sortable list of loci (drafts made by toDraft); changes are reported through onChange. */
export default function LociEditor({ loci, images, onChange }) {
  const [bulk, setBulk] = useState('')
  const sensors = useSensors(
    useSensor(MouseSensor, { activationConstraint: { distance: 5 } }),
    useSensor(TouchSensor, { activationConstraint: { delay: 150, tolerance: 5 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  )
  const indexOf = (key) => loci.findIndex(l => l.key === key)
  const move = (from, to) => onChange(moveItem(loci, from, to))
  const addBulk = () => {
    const names = parseLocusNames(bulk)
    if (names.length === 0) return
    onChange([...loci, ...names.map(name => toDraft({ name }))])
    setBulk('')
  }
  const errorLoci = loci.filter(l => errorRate(l) > 0).length

  return (
    <div className="space-y-4">
      {loci.length === 0 ? (
        <p className="text-center text-gray-500 py-6">这个宫殿还没有地点。沿着路线，在下方按顺序每行写一个地点。</p>
      ) : (
        <>
          <p className="text-xs text-gray-500">
            拖动 ⠿ 或用 ↑ ↓ 调整顺序；共 {loci.length} 个地点{errorLoci > 0 ? `，${errorLoci} 个出过错` : ''}。
            “错 x/y”表示用过 y 次、其中 x 次在这个地点出错；用过 3 次以上且出错率不低于 40% 的标为 ⚠ 坏桩。
          </p>
          <DndContext sensors={sensors} collisionDetection={closestCenter}
            onDragEnd={({ active, over }) => { if (over && active.id !== over.id) move(indexOf(active.id), indexOf(over.id)) }}>
            <SortableContext items={loci.map(l => l.key)} strategy={verticalListSortingStrategy}>
              <div className="space-y-1">
                {loci.map((locus, i) => (
                  <LocusRow key={locus.key} locus={locus} index={i} count={loci.length} images={images}
                    onChange={next => onChange(loci.map(l => (l.key === locus.key ? next : l)))}
                    onMove={move}
                    onRemove={index => onChange(loci.filter((_, k) => k !== index))} />
                ))}
              </div>
            </SortableContext>
          </DndContext>
        </>
      )}

      <div className="bg-gray-900/60 border border-gray-800 rounded-xl p-3">
        <label htmlFor="loci-bulk" className="block text-sm text-gray-400 mb-2">添加地点（每行一个，按路线顺序追加到末尾）</label>
        <textarea id="loci-bulk" value={bulk} onChange={e => setBulk(e.target.value)} rows={3}
          placeholder={'门口\n鞋柜\n沙发'}
          className="w-full bg-gray-800 border border-gray-700 rounded-lg px-3 py-2 text-sm text-white focus:border-cyan-500 focus:outline-none" />
        <div className="text-right mt-2">
          <button onClick={addBulk} disabled={parseLocusNames(bulk).length === 0}
            className="px-4 py-1.5 bg-cyan-700 hover:bg-cyan-600 disabled:bg-gray-700 disabled:text-gray-500 text-white text-sm rounded-lg">
            {parseLocusNames(bulk).length > 0 ? `添加 ${parseLocusNames(bulk).length} 个地点` : '添加地点'}
          </button>
        </div>
      </div>
    </div>
  )
}
