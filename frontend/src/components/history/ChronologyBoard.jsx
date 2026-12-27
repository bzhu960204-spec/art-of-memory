import { useEffect, useRef, useState } from 'react'
import { DndContext, DragOverlay, MouseSensor, TouchSensor, closestCenter, useSensor, useSensors } from '@dnd-kit/core'
import { SortableContext, useSortable, verticalListSortingStrategy } from '@dnd-kit/sortable'
import { CSS } from '@dnd-kit/utilities'
import { maskYears, moveItem } from '../../utils/history'

function RowContent({ event, index, dragging }) {
  return (
    <>
      <span className={`select-none text-lg leading-none ${dragging ? 'text-cyan-300' : 'text-gray-600'}`} aria-hidden>⠿</span>
      <span className="font-mono text-gray-500 w-6 text-right shrink-0">{index + 1}</span>
      <span className="text-white flex-1 min-w-0">{maskYears(event.title)}</span>
    </>
  )
}

function SortableRow({ event, index, count, selected, selecting, onClick, onMove }) {
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({ id: event.wikidataId })
  const title = maskYears(event.title)
  const style = { transform: CSS.Transform.toString(transform), transition }
  const arrow = (to, label, symbol) => (
    <button onClick={ev => { ev.stopPropagation(); onMove(index, to) }} disabled={to < 0 || to >= count} aria-label={`${label} ${title}`}
      className="px-2 py-0.5 rounded bg-gray-800 text-gray-300 hover:bg-gray-700 disabled:opacity-30">{symbol}</button>
  )

  return (
    <div ref={setNodeRef} style={style} {...attributes} {...listeners} onClick={onClick} aria-pressed={selected}
      data-event-id={event.wikidataId}
      className={`flex items-center gap-3 rounded-lg px-3 py-2 border touch-none cursor-grab active:cursor-grabbing transition-colors ${
        isDragging ? 'border-dashed border-cyan-700 bg-transparent [&>*]:invisible'
          : selected ? 'border-cyan-400 bg-cyan-900/40'
            : selecting ? 'border-gray-800 bg-gray-900 hover:border-cyan-700 hover:bg-gray-800'
              : 'border-gray-800 bg-gray-900 hover:border-gray-600'
      }`}>
      <RowContent event={event} index={index} />
      <span className="flex gap-1 shrink-0">
        {arrow(index - 1, '上移', '↑')}
        {arrow(index + 1, '下移', '↓')}
      </span>
    </div>
  )
}

/**
 * Recall board of the chronology quiz. Events can be dragged (mouse or touch, the page scrolls near the edges),
 * or clicked to select and then moved by clicking the target row, the arrow buttons or the ↑ / ↓ keys.
 */
export default function ChronologyBoard({ events, onChange }) {
  const [activeId, setActiveId] = useState(null)
  const [selectedId, setSelectedId] = useState(null)
  const justDragged = useRef(false)
  const sensors = useSensors(
    // A small movement threshold keeps plain clicks working for click-to-move
    useSensor(MouseSensor, { activationConstraint: { distance: 5 } }),
    useSensor(TouchSensor, { activationConstraint: { delay: 150, tolerance: 5 } }),
  )
  const indexOf = (id) => events.findIndex(e => e.wikidataId === id)
  const move = (from, to) => onChange(moveItem(events, from, to))

  useEffect(() => {
    if (!selectedId) return
    const onKey = (ev) => {
      const i = events.findIndex(e => e.wikidataId === selectedId)
      if (ev.key === 'Escape') setSelectedId(null)
      else if (ev.key === 'ArrowUp' || ev.key === 'ArrowDown') {
        ev.preventDefault()
        onChange(moveItem(events, i, ev.key === 'ArrowUp' ? i - 1 : i + 1))
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [selectedId, events, onChange])

  useEffect(() => {
    if (selectedId) document.querySelector(`[data-event-id="${selectedId}"]`)?.scrollIntoView?.({ block: 'nearest' })
  }, [selectedId, events])

  const clickRow = (id) => {
    if (justDragged.current) return
    if (selectedId == null) setSelectedId(id)
    else if (selectedId === id) setSelectedId(null)
    else {
      move(indexOf(selectedId), indexOf(id))
      setSelectedId(null)
    }
  }

  const active = activeId ? events[indexOf(activeId)] : null
  const selected = selectedId ? events[indexOf(selectedId)] : null
  const nameOf = (id) => maskYears(events[indexOf(id)]?.title ?? '')
  const positionOf = (id) => indexOf(id) + 1
  const accessibility = {
    screenReaderInstructions: { draggable: '按住鼠标拖动事件调整顺序，或点选后用上下方向键移动。' },
    announcements: {
      onDragStart: ({ active }) => `开始拖动“${nameOf(active.id)}”`,
      onDragOver: ({ active, over }) => over ? `“${nameOf(active.id)}”移到第 ${positionOf(over.id)} 位` : undefined,
      onDragEnd: ({ active, over }) => over ? `“${nameOf(active.id)}”放在第 ${positionOf(over.id)} 位` : `取消拖动“${nameOf(active.id)}”`,
      onDragCancel: ({ active }) => `取消拖动“${nameOf(active.id)}”`,
    },
  }

  return (
    <DndContext sensors={sensors} collisionDetection={closestCenter} accessibility={accessibility}
      onDragStart={({ active }) => { setActiveId(active.id); setSelectedId(null); justDragged.current = true }}
      onDragEnd={({ active, over }) => {
        if (over && active.id !== over.id) move(indexOf(active.id), indexOf(over.id))
        setActiveId(null)
        // The mouseup that ends a drag may also fire a click on the row
        setTimeout(() => { justDragged.current = false }, 0)
      }}
      onDragCancel={() => { setActiveId(null); justDragged.current = false }}>
      <div className="h-6 mb-2 text-xs">
        {selected
          ? <span className="text-cyan-300">已选中“{maskYears(selected.title)}”：点击目标位置移过去，或按 ↑ ↓ 移动，Esc 取消</span>
          : <span className="text-gray-500">拖动事件，或先点选一个事件再点目标位置；最早的放在最上面，同一年的事件顺序不限。</span>}
      </div>
      <SortableContext items={events.map(e => e.wikidataId)} strategy={verticalListSortingStrategy}>
        <div className="space-y-1.5">
          {events.map((e, i) => (
            <SortableRow key={e.wikidataId} event={e} index={i} count={events.length}
              selected={selectedId === e.wikidataId} selecting={selectedId != null}
              onClick={() => clickRow(e.wikidataId)} onMove={move} />
          ))}
        </div>
      </SortableContext>
      <DragOverlay>
        {active && (
          <div className="flex items-center gap-3 rounded-lg px-3 py-2 border border-cyan-400 bg-gray-800 shadow-2xl shadow-cyan-900/50 cursor-grabbing scale-[1.02]">
            <RowContent event={active} index={indexOf(activeId)} dragging />
          </div>
        )}
      </DragOverlay>
    </DndContext>
  )
}
