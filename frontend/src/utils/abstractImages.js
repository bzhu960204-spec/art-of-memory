// Parameters of procedural black-and-white abstract images, rendered by components/AbstractImage.

export const SHADES = ['#f3f4f6', '#c7cbd1', '#8b919a', '#4b5563', '#1f2328']
const PATTERNS = ['none', 'stripes', 'dots', 'grid', 'waves', 'checker']
const ACCENTS = ['none', 'circle', 'bar', 'triangle', 'hole', 'ring']

function pick(rand, list) {
  return list[Math.floor(rand() * list.length)]
}

/** An irregular blob with a texture, an accent mark and a rotation. */
export function createImageSpec(rand = Math.random) {
  const pointCount = 5 + Math.floor(rand() * 5)
  const points = Array.from({ length: pointCount }, (_, i) => {
    const angle = (i / pointCount) * Math.PI * 2 + (rand() - 0.5) * 0.6
    const radius = 22 + rand() * 22
    return [Math.cos(angle) * radius, Math.sin(angle) * radius]
  })
  const fill = Math.floor(rand() * SHADES.length)
  // The texture contrasts with the fill so it stays visible
  const ink = fill >= 3 ? Math.floor(rand() * 2) : 3 + Math.floor(rand() * 2)
  return {
    points,
    fill: SHADES[fill],
    ink: SHADES[ink],
    pattern: pick(rand, PATTERNS),
    patternAngle: Math.floor(rand() * 180),
    patternScale: 5 + Math.floor(rand() * 6),
    accent: pick(rand, ACCENTS),
    accentX: (rand() - 0.5) * 30,
    accentY: (rand() - 0.5) * 30,
    accentSize: 6 + rand() * 10,
    rotation: Math.floor(rand() * 360),
  }
}
