import { useEffect, useRef } from 'react'
import { planAnim } from '../../animation/planAnim'
import { MBRC, type PlanSettings } from '../../simulation/planSimulator'
import { getCurrentStep, getPlanSettings, useExplorerStore } from '../../store/useExplorerStore'
import type { PlanStepSpec } from '../../types'
import { LEAF_Y, treeGeometry } from '../3d/plan/BTree'
import { cubePos, GRID_W, indexLayout, tableLayout } from '../3d/plan/planLayout'
import { execOrder, execState, planParents, planTreePositions } from '../3d/plan/planTreeLayout'
import { PlanOverlays, planLinesForStep, TreeSidePanel } from '../ui/PlanOverlays'

/** 2D fallback of the execution plans split view, drawn on a <canvas> from the same layout as 3D. */
export default function Plan2D() {
  const settings = useExplorerStore((s) => getPlanSettings(s))
  const spec = useExplorerStore((s) => getCurrentStep(s)?.plan)
  const ref = useRef<HTMLCanvasElement>(null)
  const tree = spec?.layout === 'tree'

  useEffect(() => {
    const canvas = ref.current
    if (!canvas) return
    let raf = 0
    let last = ''
    const draw = () => {
      raf = requestAnimationFrame(draw)
      const w = canvas.clientWidth
      const h = canvas.clientHeight
      const key = `${w}|${h}|${planAnim.left.toFixed(3)}|${planAnim.right.toFixed(3)}`
      if (key === last) return
      last = key
      const dpr = Math.min(2, window.devicePixelRatio || 1)
      canvas.width = w * dpr
      canvas.height = h * dpr
      const ctx = canvas.getContext('2d')!
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
      ctx.fillStyle = '#050817'
      ctx.fillRect(0, 0, w, h)
      if (tree) drawTree(ctx, spec, tree ? w * (w >= 768 ? 0.56 : 1) : w, h)
      else {
        drawFullScan(ctx, settings, 0, w / 2, h)
        drawIndex(ctx, settings, spec, w / 2, w / 2, h)
        ctx.strokeStyle = 'rgba(255,255,255,0.1)'
        ctx.beginPath()
        ctx.moveTo(w / 2, 0)
        ctx.lineTo(w / 2, h)
        ctx.stroke()
      }
    }
    draw()
    return () => cancelAnimationFrame(raf)
  }, [settings, spec, tree])

  return (
    <div className="absolute inset-0">
      <canvas ref={ref} className="h-full w-full" role="img" aria-label="Full table scan and index access, 2D view" />
      {tree ? <TreeSidePanel /> : <PlanOverlays settings={settings} />}
    </div>
  )
}

/** Map world units (x right, y up) of a region of `worldW` × `worldH` around (cx, cy) into a pixel box. */
function mapper(x0: number, w: number, h: number, worldW: number, worldH: number, cy: number) {
  const scale = Math.min((w - 24) / worldW, (h - 150) / worldH)
  return {
    scale,
    x: (wx: number) => x0 + w / 2 + wx * scale,
    y: (wy: number) => h / 2 + 10 - (wy - cy) * scale,
  }
}

function drawFullScan(ctx: CanvasRenderingContext2D, s: PlanSettings, x0: number, w: number, h: number) {
  const t = tableLayout(s)
  const sp = GRID_W / t.cols
  const totalRows = Math.ceil((t.cubes + t.emptyCubes) / t.cols)
  const y0 = -((totalRows - 1) * sp) / 2
  const m = mapper(x0, w, h, GRID_W + 1, totalRows * sp + 1, 0)
  const calls = Math.ceil(t.blocks / MBRC)
  const read = Math.min(t.blocks, Math.ceil(planAnim.left * calls - 1e-9) * MBRC)
  const lit = Math.ceil(read / t.blocksPerCube)
  const chunk = Math.max(1, Math.round(MBRC / t.blocksPerCube))
  const size = sp * 0.78 * m.scale
  for (let i = 0; i < t.cubes + t.emptyCubes; i++) {
    const [px, py] = cubePos(i, t.cols, sp, y0)
    const X = m.x(px) - size / 2
    const Y = m.y(py) - size / 2
    if (i >= t.cubes) {
      ctx.strokeStyle = 'rgba(100,116,139,0.5)'
      ctx.strokeRect(X, Y, size, size)
      continue
    }
    ctx.fillStyle = i < lit ? (planAnim.left < 1 && i >= lit - chunk ? '#fde68a' : '#38bdf8') : '#1f3a63'
    ctx.fillRect(X, Y, size, size)
  }
  // HWM
  const lastRow = Math.floor((t.cubes - 1) / t.cols)
  const lastCol = (t.cubes - 1) % t.cols
  const top = (r: number) => m.y(y0 + (r + 0.5) * sp)
  const xl = m.x((-(t.cols - 1) / 2 - 0.5) * sp)
  const xr = m.x(((t.cols - 1) / 2 + 0.5) * sp)
  const xc = m.x((lastCol - (t.cols - 1) / 2 + 0.5) * sp)
  ctx.strokeStyle = '#f87171'
  ctx.lineWidth = 2
  ctx.setLineDash([6, 3])
  ctx.beginPath()
  ctx.moveTo(xl, top(lastRow))
  if (lastCol === t.cols - 1) ctx.lineTo(xr, top(lastRow))
  else {
    ctx.lineTo(xc, top(lastRow))
    ctx.lineTo(xc, top(lastRow - 1))
    ctx.lineTo(xr, top(lastRow - 1))
  }
  ctx.stroke()
  ctx.setLineDash([])
  ctx.lineWidth = 1
  ctx.fillStyle = '#fecaca'
  ctx.font = '600 11px system-ui'
  ctx.textAlign = 'right'
  ctx.fillText('HWM', xr, top(lastRow + 1) - 4)
  ctx.textAlign = 'center'
  ctx.fillStyle = '#bae6fd'
  ctx.fillText(`EMP_BIG · ${t.blocks.toLocaleString('en-US')} blocks below the HWM`, x0 + w / 2, m.y(y0 - sp) + 12)
}

function drawIndex(ctx: CanvasRenderingContext2D, s: PlanSettings, spec: PlanStepSpec | undefined, x0: number, w: number, h: number) {
  const L = indexLayout(s)
  const g = treeGeometry(L)
  const t = tableLayout(s)
  const m = mapper(x0, w, h, GRID_W + 1.4, 9.4, 0.45)
  const lab = useExplorerStore.getState().scenarioId === 'index-lab'
  const dim = !L.usable || spec?.right === 'ignored'
  const show = !dim && (lab || (spec?.right ?? 'idle') !== 'idle')
  const r = show ? planAnim.right : 0
  const n = g.path.length
  const reached = r <= 0 ? -1 : n === 1 ? 0 : Math.min(n - 1, Math.floor(Math.min(1, r) * (n - 1) + 1e-6))
  const q = Math.max(0, Math.min(1, r - 1))
  const [a, b] = L.leafRange
  const lastLeaf = !L.unique && q > 0 ? a + Math.floor(q * (b - a) + 1e-6) : -1
  const box = (x: number, y: number, bw: number, bh: number, color: string) => {
    ctx.fillStyle = color
    ctx.fillRect(m.x(x) - (bw * m.scale) / 2, m.y(y) - (bh * m.scale) / 2, bw * m.scale, bh * m.scale)
  }
  // edges
  ctx.strokeStyle = dim ? '#334155' : 'rgba(124,141,181,0.55)'
  ctx.beginPath()
  const rows = [...g.levels.map((l) => l.xs.map((x) => [x, l.y] as const)), g.leafXs.map((x) => [x, LEAF_Y] as const)]
  let parents: (readonly [number, number])[] = [[g.root[0], g.root[1]]]
  if (L.height > 1)
    for (const row of rows) {
      row.forEach((c, i) => {
        const p = parents[Math.min(parents.length - 1, Math.floor((i * parents.length) / row.length))]
        ctx.moveTo(m.x(p[0]), m.y(p[1] - 0.2))
        ctx.lineTo(m.x(c[0]), m.y(c[1] + 0.2))
      })
      parents = row
    }
  ctx.stroke()
  const col = (pathIndex: number, base: string) => (dim ? '#334155' : pathIndex >= 0 && pathIndex <= reached ? '#fbbf24' : base)
  if (L.height > 1) box(g.root[0], g.root[1], 1.1, 0.42, col(0, '#a78bfa'))
  g.levels.forEach((l, li) => l.xs.forEach((x, i) => box(x, l.y, Math.min(0.95, (GRID_W / l.xs.length) * 0.7), 0.42, col(i === L.pathBranches[li] ? li + 1 : -1, '#818cf8'))))
  g.leafXs.forEach((x, i) => {
    let c = dim ? '#334155' : '#3b82f6'
    if (reached >= n - 1 && i === L.pathLeaf) c = '#fbbf24'
    if (lastLeaf >= 0 && i >= a && i <= lastLeaf) c = '#fde68a'
    box(x, LEAF_Y, g.leafW, 0.34, c)
  })
  // mini table
  const sp = GRID_W / t.cols
  const rowsT = Math.ceil(t.cubes / t.cols)
  const ySp = Math.min(sp, 3.25 / Math.max(1, rowsT))
  const y0 = -3.8 + ySp / 2
  const targets = L.tableTargets.map((blk) => Math.min(t.cubes - 1, Math.floor(blk / t.blocksPerCube)))
  const litTargets = !show ? 0 : L.unique ? (q >= 0.98 ? 1 : 0) : Math.floor(q * targets.length + 1e-6)
  const litSet = new Set(targets.slice(0, litTargets))
  for (let i = 0; i < t.cubes; i++) {
    const [px, py] = cubePos(i, t.cols, sp, y0, ySp)
    box(px, py, sp * 0.78, ySp * 0.78, litSet.has(i) ? '#fbbf24' : '#16233f')
  }
  // arrows
  const arrows = r <= 1 ? 0 : L.unique ? 1 : Math.min(targets.length, Math.ceil(q * targets.length - 1e-6))
  ctx.strokeStyle = 'rgba(251,191,36,0.8)'
  ctx.beginPath()
  for (let i = 0; i < arrows; i++) {
    const lx = g.leafXs[Math.round(a + ((b - a) * i) / Math.max(1, targets.length - 1))]
    const [tx, ty] = cubePos(targets[i], t.cols, sp, y0, ySp)
    ctx.moveTo(m.x(lx), m.y(LEAF_Y - 0.18))
    ctx.lineTo(m.x(tx), m.y(ty))
  }
  ctx.stroke()
  // packet
  if (r > 0 && r < 1.999) {
    let p: [number, number]
    if (r <= 1) {
      const f = Math.min(1, r) * (n - 1)
      const i = Math.min(Math.max(0, n - 2), Math.floor(f))
      const tt = f - i
      p = n === 1 ? [g.path[0][0], g.path[0][1]] : [g.path[i][0] + (g.path[i + 1][0] - g.path[i][0]) * tt, g.path[i][1] + (g.path[i + 1][1] - g.path[i][1]) * tt]
    } else if (L.unique) {
      const [tx, ty] = cubePos(targets[0], t.cols, sp, y0, ySp)
      const lx = g.leafXs[L.pathLeaf]
      p = [lx + (tx - lx) * q, LEAF_Y + (ty - LEAF_Y) * q]
    } else p = [g.leafXs[a] + (g.leafXs[b] - g.leafXs[a]) * q, LEAF_Y + 0.3]
    ctx.fillStyle = '#fde68a'
    ctx.beginPath()
    ctx.arc(m.x(p[0]), m.y(p[1]), 6, 0, Math.PI * 2)
    ctx.fill()
  }
  ctx.fillStyle = '#ddd6fe'
  ctx.font = '600 11px system-ui'
  ctx.textAlign = 'center'
  ctx.fillText(`${L.indexName} · height ${L.height}`, x0 + w / 2, m.y(5.1))
  ctx.fillStyle = '#bfdbfe'
  ctx.fillText(`leaf blocks (${L.leafBlocks}) ⇄ doubly linked`, x0 + w / 2, m.y(LEAF_Y - 0.55))
  if (r >= 0.999 && show) {
    ctx.fillStyle = '#fef3c7'
    ctx.fillText(L.unique ? `KEY ${L.keyLabel} | ROWID AAAR3s...` : `KEY ${s.column === 'sal' ? '3000' : '…'} | ROWID AAAR3s...  (${L.matchRows.toLocaleString('en-US')} entries)`, m.x(Math.max(-3, Math.min(3, g.leafXs[L.pathLeaf]))), m.y(LEAF_Y + 0.65))
  }
}

function drawTree(ctx: CanvasRenderingContext2D, spec: PlanStepSpec | undefined, w: number, h: number) {
  const lines = planLinesForStep(spec)
  const pos = planTreePositions(lines)
  const parents = planParents(lines)
  const order = execOrder(lines)
  const { done, current } = execState(order, planAnim.left)
  const xs = Object.values(pos).map((p) => p[0])
  const ys = Object.values(pos).map((p) => p[1])
  const m = mapper(0, w, h, Math.max(...xs) - Math.min(...xs) + 4, Math.max(...ys) - Math.min(...ys) + 2, (Math.max(...ys) + Math.min(...ys)) / 2)
  ctx.strokeStyle = '#7c8db5'
  ctx.beginPath()
  lines.forEach((l, i) => {
    const p = parents[i]
    if (p === null) return
    ctx.moveTo(m.x(pos[l.id][0]), m.y(pos[l.id][1]))
    ctx.lineTo(m.x(pos[p][0]), m.y(pos[p][1]))
  })
  ctx.stroke()
  ctx.textAlign = 'center'
  for (const l of lines) {
    const [x, y] = pos[l.id]
    const idx = order.indexOf(l.id)
    ctx.fillStyle = idx < done ? '#047857' : l.id === current ? '#b45309' : '#334a7a'
    const bw = 3.2 * m.scale
    const bh = 0.6 * m.scale
    ctx.fillRect(m.x(x) - bw / 2, m.y(y) - bh / 2, bw, bh)
    ctx.fillStyle = '#f8fafc'
    ctx.font = `600 ${Math.max(9, Math.min(12, m.scale * 0.22))}px system-ui`
    ctx.fillText(`${l.id} ${l.operation} ${l.name}`, m.x(x), m.y(y) + 4)
  }
}
