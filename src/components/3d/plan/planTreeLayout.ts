import type { PlanLine } from '../../../simulation/planSimulator'

/** Parent of each plan line, from the indentation (depth) like DBMS_XPLAN shows it. */
export function planParents(lines: PlanLine[]): (number | null)[] {
  return lines.map((l, i) => {
    for (let j = i - 1; j >= 0; j--) if (lines[j].depth === l.depth - 1) return lines[j].id
    return null
  })
}

/** Execution order: children (first to last) before their parent = post-order. */
export function execOrder(lines: PlanLine[]): number[] {
  const parents = planParents(lines)
  const children = (id: number) => lines.filter((_, i) => parents[i] === id).map((l) => l.id)
  const out: number[] = []
  const visit = (id: number) => {
    children(id).forEach(visit)
    out.push(id)
  }
  if (lines.length) visit(lines[0].id)
  return out
}

/** x, y of every plan line drawn as a tree (root on top). */
export function planTreePositions(lines: PlanLine[]): Record<number, [number, number]> {
  const parents = planParents(lines)
  const children = (id: number) => lines.filter((_, i) => parents[i] === id).map((l) => l.id)
  const pos: Record<number, [number, number]> = {}
  let slot = 0
  const depthOf = Object.fromEntries(lines.map((l) => [l.id, l.depth]))
  const place = (id: number): number => {
    const kids = children(id)
    const x = kids.length ? kids.map(place).reduce((a, b) => a + b, 0) / kids.length : slot++ * 3.6
    pos[id] = [x, 3.6 - depthOf[id] * 1.9]
    return x
  }
  if (lines.length) place(lines[0].id)
  const xs = Object.values(pos).map((p) => p[0])
  const mid = (Math.min(...xs) + Math.max(...xs)) / 2
  for (const k of Object.keys(pos)) pos[Number(k)][0] -= mid
  return pos
}

/** How many lines have finished executing at progress 0..1 (and which one is running). */
export function execState(order: number[], progress: number): { done: number; current: number | null } {
  const n = order.length
  const doneCount = Math.min(n, Math.floor(progress * n + 1e-6))
  return { done: doneCount, current: doneCount < n && progress > 0 ? order[doneCount] : null }
}
