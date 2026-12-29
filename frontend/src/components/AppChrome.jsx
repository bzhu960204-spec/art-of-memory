import { useEffect, useRef, useState } from 'react'
import { onApiError } from '../api'

export function Loading() {
  return (
    <div className="flex items-center justify-center h-full">
      <div className="text-cyan-400 text-xl animate-pulse">加载中...</div>
    </div>
  )
}

/** Shows api errors (reported through onApiError) for a few seconds. */
export function ApiErrorToast({ className = 'top-4 right-4' }) {
  const [toast, setToast] = useState(null)
  const toastTimer = useRef(null)

  useEffect(() => {
    const unsubscribe = onApiError((msg) => {
      setToast(msg)
      clearTimeout(toastTimer.current)
      toastTimer.current = setTimeout(() => setToast(null), 4000)
    })
    return () => {
      unsubscribe()
      clearTimeout(toastTimer.current)
    }
  }, [])

  if (!toast) return null
  return (
    <div role="alert" className={`fixed z-50 bg-red-900/90 border border-red-700 text-red-200 px-5 py-3 rounded-lg shadow-xl animate-pulse max-w-sm ${className}`}>
      <div className="flex items-center gap-2">
        <span className="text-red-400">⚠</span>
        <span className="text-sm">{toast}</span>
      </div>
    </div>
  )
}
