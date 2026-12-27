import { useId } from 'react'

// Renders a procedural black-and-white abstract image (spec from utils/abstractImages), like the WMC event.

/** Smooth closed curve through the midpoints, using the points as quadratic control points. */
function blobPath(points) {
  const mid = (a, b) => [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2]
  const n = points.length
  const start = mid(points[n - 1], points[0])
  let d = `M ${start[0].toFixed(1)} ${start[1].toFixed(1)}`
  for (let i = 0; i < n; i++) {
    const m = mid(points[i], points[(i + 1) % n])
    d += ` Q ${points[i][0].toFixed(1)} ${points[i][1].toFixed(1)} ${m[0].toFixed(1)} ${m[1].toFixed(1)}`
  }
  return `${d} Z`
}

function PatternDef({ id, spec }) {
  const s = spec.patternScale
  const stroke = { stroke: spec.ink, strokeWidth: s / 4 }
  let content
  switch (spec.pattern) {
    case 'stripes': content = <line x1="0" y1="0" x2="0" y2={s} {...stroke} />; break
    case 'dots': content = <circle cx={s / 2} cy={s / 2} r={s / 4} fill={spec.ink} />; break
    case 'grid': content = <path d={`M 0 0 L ${s} 0 M 0 0 L 0 ${s}`} {...stroke} fill="none" />; break
    case 'waves': content = <path d={`M 0 ${s / 2} Q ${s / 4} 0 ${s / 2} ${s / 2} T ${s} ${s / 2}`} {...stroke} fill="none" />; break
    case 'checker': content = <rect width={s / 2} height={s / 2} fill={spec.ink} />; break
    default: return null
  }
  return (
    <pattern id={id} width={s} height={s} patternUnits="userSpaceOnUse" patternTransform={`rotate(${spec.patternAngle})`}>
      <rect width={s} height={s} fill={spec.fill} />
      {content}
    </pattern>
  )
}

function Accent({ spec }) {
  const { accentX: x, accentY: y, accentSize: r } = spec
  switch (spec.accent) {
    case 'circle': return <circle cx={x} cy={y} r={r * 0.6} fill={spec.ink} />
    case 'ring': return <circle cx={x} cy={y} r={r * 0.7} fill="none" stroke={spec.ink} strokeWidth={2.5} />
    case 'bar': return <rect x={x - r} y={y - 2} width={r * 2} height={4} fill={spec.ink} transform={`rotate(${spec.patternAngle + 45} ${x} ${y})`} />
    case 'triangle': return <path d={`M ${x} ${y - r} L ${x + r} ${y + r * 0.7} L ${x - r} ${y + r * 0.7} Z`} fill={spec.ink} />
    case 'hole': return <circle cx={x} cy={y} r={r * 0.6} fill="#111827" stroke={spec.ink} strokeWidth={1.5} />
    default: return null
  }
}

export function AbstractImage({ spec, size = 88 }) {
  const id = `pat${useId().replace(/:/g, '')}`
  const fill = spec.pattern === 'none' ? spec.fill : `url(#${id})`
  return (
    <svg width={size} height={size} viewBox="-50 -50 100 100" role="img" aria-label="抽象图形" className="bg-gray-950 rounded-lg">
      <defs><PatternDef id={id} spec={spec} /></defs>
      <g transform={`rotate(${spec.rotation})`}>
        <path d={blobPath(spec.points)} fill={fill} stroke={spec.ink} strokeWidth={1.5} />
        <Accent spec={spec} />
      </g>
    </svg>
  )
}
