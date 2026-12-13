import type { Badge } from '../../engine/scoring'

const STYLE: Record<Badge, string> = {
  'Junior DBA': 'border-slate-400/40 bg-slate-500/15 text-slate-200',
  DBA: 'border-sky-400/50 bg-sky-500/15 text-sky-100',
  'Senior DBA': 'border-violet-400/50 bg-violet-500/15 text-violet-100',
  'Oracle Ace': 'border-amber-300/70 bg-amber-400/20 text-amber-100 shadow-[0_0_18px_rgba(251,191,36,0.35)]',
}
const ICON: Record<Badge, string> = { 'Junior DBA': '●', DBA: '◆', 'Senior DBA': '★', 'Oracle Ace': '♛' }

/** Grade badge: Junior DBA (<50), DBA (50-79), Senior DBA (80-94), Oracle Ace (95+). */
export function RankBadge({ badge, size = 'sm' }: { badge: Badge; size?: 'sm' | 'lg' }) {
  return (
    <span
      className={`inline-flex items-center gap-1.5 rounded-full border font-semibold ${STYLE[badge]} ${size === 'lg' ? 'px-4 py-1.5 text-base' : 'px-2 py-0.5 text-[11px]'}`}
    >
      <span aria-hidden="true">{ICON[badge]}</span>
      {badge}
    </span>
  )
}
