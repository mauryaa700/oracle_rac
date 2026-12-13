import type { PlanLine } from '../../simulation/planSimulator'

const fmt = (n: number) => (n >= 10_000 ? `${Math.round(n / 1000)}K` : n.toLocaleString('en-US'))

/**
 * An execution plan in DBMS_XPLAN layout: Id, Operation (indented by depth), Name, Rows, Bytes, Cost
 * (+ A-Rows for DISPLAY_CURSOR with runtime statistics). Lines with a predicate get a *.
 */
export function PlanTable({
  lines,
  title,
  highlightId = null,
  doneIds = [],
  actual = false,
  compact = false,
}: {
  lines: PlanLine[]
  title?: string
  highlightId?: number | null
  doneIds?: number[]
  actual?: boolean
  compact?: boolean
}) {
  const preds = lines.filter((l) => l.predicate)
  return (
    <figure className="min-w-0">
      {title && <figcaption className="mb-1 text-[11px] font-semibold uppercase tracking-wider text-slate-400">{title}</figcaption>}
      <div className="scroll-thin overflow-x-auto rounded-md border border-white/10 bg-black/50">
        <table className={`w-full font-mono ${compact ? 'text-[10px]' : 'text-[11px]'} text-slate-200`}>
          <thead>
            <tr className="border-b border-white/10 text-left text-slate-400">
              <th className="px-1.5 py-1 font-medium">Id</th>
              <th className="px-1.5 py-1 font-medium">Operation</th>
              <th className="px-1.5 py-1 font-medium">Name</th>
              <th className="px-1.5 py-1 text-right font-medium">{actual ? 'E-Rows' : 'Rows'}</th>
              {actual ? <th className="px-1.5 py-1 text-right font-medium">A-Rows</th> : <th className="px-1.5 py-1 text-right font-medium">Bytes</th>}
              <th className="px-1.5 py-1 text-right font-medium">Cost</th>
            </tr>
          </thead>
          <tbody>
            {lines.map((l) => {
              const hi = l.id === highlightId
              const done = doneIds.includes(l.id)
              const off = actual && l.aRows !== undefined && (l.aRows > l.rows * 10 || l.rows > l.aRows * 10)
              return (
                <tr
                  key={l.id}
                  className={`border-b border-white/5 ${hi ? 'bg-amber-400/25 text-amber-50' : done ? 'bg-emerald-500/10' : ''}`}
                  aria-current={hi ? 'step' : undefined}
                >
                  <td className="px-1.5 py-0.5 whitespace-nowrap">
                    {l.predicate ? '*' : ' '}
                    {l.id}
                  </td>
                  <td className="px-1.5 py-0.5 whitespace-pre">{`${' '.repeat(l.depth)}${l.operation}`}</td>
                  <td className="px-1.5 py-0.5 whitespace-nowrap">{l.name}</td>
                  <td className={`px-1.5 py-0.5 text-right tabular-nums ${off ? 'text-red-300' : ''}`}>{fmt(l.rows)}</td>
                  {actual ? (
                    <td className={`px-1.5 py-0.5 text-right tabular-nums ${off ? 'text-red-300' : ''}`}>{l.aRows !== undefined ? fmt(l.aRows) : ''}</td>
                  ) : (
                    <td className="px-1.5 py-0.5 text-right tabular-nums">{l.bytes ? fmt(l.bytes) : ''}</td>
                  )}
                  <td className="px-1.5 py-0.5 text-right tabular-nums">{l.cost}</td>
                </tr>
              )
            })}
          </tbody>
        </table>
        {preds.length > 0 && (
          <div className="border-t border-white/10 px-1.5 py-1 font-mono text-[10px] text-slate-400">
            <div className="text-slate-500">Predicate Information (identified by operation id):</div>
            {preds.map((l) => (
              <div key={l.id}>
                {'  '}
                {l.id} - {l.predicate}
              </div>
            ))}
          </div>
        )}
      </div>
    </figure>
  )
}

/** Small SVG drawing of a plan as a tree (Index Lab). */
export function PlanTreeSvg({ lines }: { lines: PlanLine[] }) {
  const parents = lines.map((l, i) => {
    for (let j = i - 1; j >= 0; j--) if (lines[j].depth === l.depth - 1) return j
    return null
  })
  const W = 300
  const rowH = 30
  const H = lines.length * rowH + 6
  return (
    <svg viewBox={`0 0 ${W} ${H}`} className="w-full" role="img" aria-label="Plan drawn as a tree">
      {lines.map((l, i) => {
        const p = parents[i]
        const x = 8 + l.depth * 26
        const y = 4 + i * rowH
        return (
          <g key={l.id}>
            {p !== null && <path d={`M ${8 + lines[p].depth * 26 + 10} ${4 + p * rowH + 22} V ${y + 11} H ${x}`} fill="none" stroke="#7c8db5" />}
            <rect x={x} y={y} width={W - x - 4} height={22} rx={4} fill={l.operation.includes('FULL') ? '#0c4a6e' : l.operation.includes('INDEX') ? '#4c1d95' : '#1e293b'} />
            <text x={x + 6} y={y + 15} fontSize={10} fill="#f1f5f9" fontFamily="ui-monospace, monospace">
              {l.id} {l.operation} {l.name}
            </text>
          </g>
        )
      })}
    </svg>
  )
}
