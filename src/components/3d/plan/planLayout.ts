import {
  COLUMN_INFO, LEAF_ENTRIES, indexIgnoredReason, indexShape, scatteredBlocks, selectivityOf, tableBlocks, type PlanSettings,
} from '../../../simulation/planSimulator'

/** Geometry shared by the 3D split view and the 2D fallback. Pure: easy to reason about and test. */

export const GRID_W = 11
export const MAX_CUBES = 2500
export const MAX_LEAVES = 50
export const MAX_BRANCHES = 12
export const MAX_ARROWS = 30

export interface TableLayout {
  blocks: number
  cubes: number
  blocksPerCube: number
  cols: number
  rows: number
  /** Unformatted blocks above the HWM (drawn as empty wireframes). */
  emptyCubes: number
}

export function tableLayout(s: PlanSettings): TableLayout {
  const blocks = tableBlocks(s.tableRows, s.rowsPerBlock)
  const blocksPerCube = Math.max(1, Math.ceil(blocks / MAX_CUBES))
  const cubes = Math.ceil(blocks / blocksPerCube)
  const cols = Math.min(50, Math.max(8, Math.ceil(Math.sqrt(cubes * 2))))
  const rows = Math.ceil(cubes / cols)
  // The rest of the last row plus a few extra blocks are allocated but above the HWM.
  const emptyCubes = rows * cols - cubes + cols
  return { blocks, cubes, blocksPerCube, cols, rows, emptyCubes }
}

/** Position of a cube in a grid of `cols` columns, `spacing`, centred on x = 0, rising from y0. */
export function cubePos(i: number, cols: number, spacing: number, y0: number, ySpacing = spacing): [number, number, number] {
  const c = i % cols
  const r = Math.floor(i / cols)
  return [(c - (cols - 1) / 2) * spacing, y0 + r * ySpacing, 0]
}

export interface IndexLayout {
  usable: boolean
  indexName: string
  height: number
  leafBlocks: number
  dispLeaves: number
  leavesPerCube: number
  /** Branch levels below the root, top → down, with real and displayed counts. */
  branchLevels: { real: number; disp: number }[]
  /** Displayed path: index per branch level (top → down), then the leaf. */
  pathBranches: number[]
  pathLeaf: number
  /** Displayed leaves the range scan walks along. */
  leafRange: [number, number]
  matchRows: number
  /** Real table blocks the ROWIDs point to (capped at MAX_ARROWS). */
  tableTargets: number[]
  keyLabel: string
  unique: boolean
}

/** Where on the key range the predicate starts (0..1). */
function keyFraction(s: PlanSettings): number {
  if (s.column === 'empno' || s.column === 'emp_code') return 7839 / Math.max(7840, s.tableRows)
  if (s.operator === 'between') return 0.42
  if (s.column === 'ename') return 0.47
  return 0.3
}

export function indexLayout(s: PlanSettings): IndexLayout {
  const shape = indexShape(s.tableRows)
  const blocks = tableBlocks(s.tableRows, s.rowsPerBlock)
  const leafBlocks = shape.leafBlocks
  const leavesPerCube = Math.max(1, Math.ceil(leafBlocks / MAX_LEAVES))
  const dispLeaves = Math.ceil(leafBlocks / leavesPerCube)
  const realLevels = shape.branchLevels.slice(0, -1).reverse()
  const branchLevels = realLevels.map((real) => ({ real, disp: Math.min(real, MAX_BRANCHES) }))
  const frac = keyFraction(s)
  const unique = COLUMN_INFO[s.column].unique && s.operator === '='
  const matchRows = Math.max(1, Math.round(selectivityOf(s) * s.tableRows))
  const realLeaf = Math.min(leafBlocks - 1, Math.floor(frac * leafBlocks))
  const pathLeaf = Math.floor(realLeaf / leavesPerCube)
  const pathBranches = branchLevels.map((l) => Math.min(l.disp - 1, Math.floor(frac * l.disp)))
  const leavesSpanned = unique ? 1 : Math.max(1, Math.ceil(matchRows / LEAF_ENTRIES))
  const leafEnd = Math.min(dispLeaves - 1, pathLeaf + Math.max(0, Math.ceil(leavesSpanned / leavesPerCube) - 1))
  const arrows = Math.min(matchRows, MAX_ARROWS)
  let tableTargets: number[]
  if (unique && (s.column === 'empno' || s.column === 'emp_code')) tableTargets = [Math.min(blocks - 1, Math.floor((7839 - 1) / s.rowsPerBlock))]
  else if (s.clustering === 'good') {
    // Rows in index order sit next to each other in the table: a few neighbouring blocks.
    const first = Math.min(blocks - 1, Math.floor(frac * blocks))
    const span = Math.max(1, Math.ceil(matchRows / s.rowsPerBlock))
    tableTargets = Array.from({ length: arrows }, (_, i) => Math.min(blocks - 1, first + Math.floor((i * span) / arrows)))
  } else tableTargets = scatteredBlocks(arrows, blocks)
  const keyLabel =
    s.operator === 'upper-eq' ? "UPPER(ENAME) 'KING'" : s.column === 'empno' || s.column === 'emp_code' ? '7839' : s.operator === 'between' ? 'SAL :lo…:hi' : COLUMN_INFO[s.column].label
  return {
    usable: indexIgnoredReason(s) === null,
    indexName: s.operator === 'upper-eq' && s.fbiUpper ? 'EMP_BIG_UPPER_ENAME' : COLUMN_INFO[s.column].index,
    height: shape.height,
    leafBlocks,
    dispLeaves,
    leavesPerCube,
    branchLevels,
    pathBranches,
    pathLeaf,
    leafRange: [pathLeaf, leafEnd],
    matchRows,
    tableTargets,
    keyLabel,
    unique,
  }
}

/** Key range text for a displayed leaf / branch block (hover tooltip). */
export function keyRangeText(s: PlanSettings, level: 'root' | 'branch' | 'leaf', index: number, count: number): string {
  const col = s.operator === 'upper-eq' ? 'UPPER(ENAME)' : COLUMN_INFO[s.column].label
  const span = (lo: number, hi: number) => {
    if (s.column === 'empno' || s.column === 'emp_code') return `${Math.round(lo * s.tableRows) + 1} – ${Math.round(hi * s.tableRows)}`
    if (s.column === 'sal') return `${Math.round(800 + lo * 4200)} – ${Math.round(800 + hi * 4200)}`
    if (s.column === 'deptno') return lo < 0.34 ? '10' : lo < 0.67 ? '20' : '30'
    const a = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ'
    return `${a[Math.min(25, Math.floor(lo * 26))]}… – ${a[Math.min(25, Math.floor(hi * 26 - 1e-6))]}…`
  }
  const lo = index / count
  const hi = (index + 1) / count
  const what = level === 'root' ? 'Root block' : level === 'branch' ? 'Branch block' : 'Leaf block'
  const holds = level === 'leaf' ? 'entries: key + ROWID, linked to the previous and next leaf' : 'entries: lowest key of each child + pointer to the child block'
  return `${what} · ${col} ${span(lo, hi)} · ${holds}`
}
