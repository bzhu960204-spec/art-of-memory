import { useEffect, useRef, useState } from 'react'
import { api } from '../api'
import { usagePayload } from '../utils/loci'

/**
 * Optional memory palace route of a memorize-then-recall trainer.
 * - `palaces`: summaries for the picker (null while loading, [] on failure);
 * - `begin()`: starts loading the chosen route for a new session (no palace chosen, deleted or without loci → no route);
 *   the trainers start right away, the locus hints appear as soon as the route is loaded;
 * - `route`: the route of the current session;
 * - `record(report)`: saves which loci were used and which had mistakes (failures only lose the statistics).
 */
export function usePalaceRoute(palaceId) {
  const [palaces, setPalaces] = useState(null)
  const [route, setRoute] = useState(null)
  const request = useRef(0)

  useEffect(() => {
    let alive = true
    api.getMemoryPalaces().then(list => { if (alive) setPalaces(list) }).catch(() => { if (alive) setPalaces([]) })
    return () => { alive = false }
  }, [])

  function begin() {
    const id = ++request.current
    setRoute(null)
    if (palaceId == null || !palaces?.some(p => p.id === palaceId)) return
    api.getMemoryPalace(palaceId)
      .then(detail => { if (id === request.current && detail.loci.length > 0) setRoute(detail) })
      .catch(() => {})
  }

  function record(report) {
    if (!route || report.length === 0) return
    api.postMemoryPalaceUsage(route.id, usagePayload(report)).catch(() => {})
  }

  return { palaces, route, begin, record }
}
