import { Line } from '@react-three/drei'
import { useMemo } from 'react'
import { Label3D } from './Label3D'
import type { TableLayout } from './planLayout'

/** The high-water mark: a stepped line right after the last formatted block. */
export function HwmLine({ layout, spacing, y0 }: { layout: TableLayout; spacing: number; y0: number }) {
  const { cubes, cols } = layout
  const points = useMemo(() => {
    const lastRow = Math.floor((cubes - 1) / cols)
    const lastCol = (cubes - 1) % cols
    const xl = (-(cols - 1) / 2 - 0.5) * spacing
    const xr = ((cols - 1) / 2 + 0.5) * spacing
    const top = (r: number) => y0 + (r + 0.5) * spacing
    const xCut = (lastCol - (cols - 1) / 2 + 0.5) * spacing
    const pts =
      lastCol === cols - 1
        ? [[xl, top(lastRow), 0.12] as [number, number, number], [xr, top(lastRow), 0.12] as [number, number, number]]
        : [
            [xl, top(lastRow), 0.12] as [number, number, number],
            [xCut, top(lastRow), 0.12] as [number, number, number],
            [xCut, top(lastRow - 1), 0.12] as [number, number, number],
            [xr, top(lastRow - 1), 0.12] as [number, number, number],
          ]
    return pts
  }, [cubes, cols, spacing, y0])
  const lastRow = Math.floor((cubes - 1) / cols)
  const xr = ((cols - 1) / 2 + 0.5) * spacing
  return (
    <group>
      <Line points={points} color="#f87171" lineWidth={2.5} dashed dashSize={0.2} gapSize={0.08} />
      <Label3D text="HWM (high-water mark)" position={[xr - 1.3, y0 + (lastRow + 1.6) * spacing + 0.15, 0.2]} size={0.3} color="#fecaca" border="#f87171" />
    </group>
  )
}
