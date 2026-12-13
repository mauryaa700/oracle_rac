import type { ConsoleResult } from '../engine/caseTypes'

/** A tiny SELECT parser over generated datasets, shared by the Troubleshoot console and the RAC sandbox console. */

export interface Dataset {
  columns: string[]
  rows: string[][]
  note?: string
}

export interface SelectResult {
  source: string
  result: ConsoleResult
  matched: Record<string, string>[]
}

type Cond = (row: Record<string, string>) => boolean

function parseValue(raw: string): string {
  const v = raw.trim()
  if (/^'.*'$/.test(v)) return v.slice(1, -1).replace(/''/g, "'")
  return v
}

function compare(a: string, b: string): number {
  const na = Number(a)
  const nb = Number(b)
  if (a !== '' && b !== '' && !Number.isNaN(na) && !Number.isNaN(nb)) return na - nb
  return a.toLowerCase().localeCompare(b.toLowerCase())
}

function likeToRegex(pattern: string): RegExp {
  const esc = pattern.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/%/g, '.*').replace(/_/g, '.')
  return new RegExp(`^${esc}$`, 'i')
}

function parseWhere(where: string, columns: string[]): Cond | string {
  const parts = where.split(/\s+and\s+/i)
  const conds: Cond[] = []
  for (const part of parts) {
    const p = part.trim().replace(/^\(|\)$/g, '')
    let m = /^([\w#$.]+)\s+is\s+(not\s+)?null$/i.exec(p)
    if (m) {
      const col = colName(m[1], columns)
      if (!col) return invalidId(m[1])
      const not = !!m[2]
      conds.push((r) => (not ? r[col] !== '' : r[col] === ''))
      continue
    }
    m = /^([\w#$.]+)\s+(not\s+)?like\s+('.*')$/i.exec(p)
    if (m) {
      const col = colName(m[1], columns)
      if (!col) return invalidId(m[1])
      const re = likeToRegex(parseValue(m[3]))
      const not = !!m[2]
      conds.push((r) => re.test(r[col]) !== not)
      continue
    }
    m = /^([\w#$.]+)\s+in\s*\((.*)\)$/i.exec(p)
    if (m) {
      const col = colName(m[1], columns)
      if (!col) return invalidId(m[1])
      const vals = m[2].split(',').map(parseValue)
      conds.push((r) => vals.some((v) => compare(r[col], v) === 0))
      continue
    }
    m = /^([\w#$.]+)\s*(=|!=|<>|>=|<=|>|<)\s*(.+)$/i.exec(p)
    if (m) {
      const col = colName(m[1], columns)
      if (!col) return invalidId(m[1])
      const v = parseValue(m[3])
      const op = m[2]
      conds.push((r) => {
        const c = compare(r[col], v)
        return op === '=' ? c === 0 : op === '>' ? c > 0 : op === '<' ? c < 0 : op === '>=' ? c >= 0 : op === '<=' ? c <= 0 : c !== 0
      })
      continue
    }
    return `ORA-00920: invalid relational operator near "${p}". Supported: =, <>, >, <, LIKE, IN (…), IS [NOT] NULL joined with AND.`
  }
  return (r) => conds.every((c) => c(r))
}

function colName(raw: string, columns: string[]): string | null {
  const bare = raw.includes('.') ? raw.split('.').pop()! : raw
  return columns.find((c) => c.toLowerCase() === bare.toLowerCase()) ?? null
}

const invalidId = (id: string) => `ORA-00904: "${id.toUpperCase()}": invalid identifier`

/** Runs SELECT <cols> FROM <view> [WHERE …] [ORDER BY col [ASC|DESC]]. Returns null when the text is not a SELECT on a known view. */
export function selectFrom(sql: string, lookup: (source: string) => Dataset | null): SelectResult | null {
  const m = /^select\s+(.+?)\s+from\s+([\w$#]+)(?:\s+\w+)??(?:\s+where\s+(.+?))?(?:\s+order\s+by\s+([\w#$.]+)(\s+(?:asc|desc))?)?$/i.exec(sql)
  if (!m) return null
  const [, selectList, fromRaw, where, orderCol, orderDir] = m
  const source = fromRaw.toLowerCase()
  const data = lookup(source)
  if (!data) return null
  let records = data.rows.map((r) => Object.fromEntries(data.columns.map((col, i) => [col, r[i]])))
  if (where) {
    const cond = parseWhere(where, data.columns)
    if (typeof cond === 'string') return { source, result: { message: cond, error: true }, matched: [] }
    records = records.filter(cond)
  }
  if (orderCol) {
    const col = colName(orderCol, data.columns)
    if (!col) return { source, result: { message: invalidId(orderCol), error: true }, matched: [] }
    const dir = /desc/i.test(orderDir ?? '') ? -1 : 1
    records = [...records].sort((a, b) => compare(a[col], b[col]) * dir)
  }
  let columns = data.columns
  if (selectList.trim() !== '*') {
    const wanted = selectList.split(',').map((x) => x.trim())
    const out: string[] = []
    for (const w of wanted) {
      const col = colName(w, data.columns)
      if (!col) return { source, result: { message: invalidId(w), error: true }, matched: [] }
      out.push(col)
    }
    columns = out
  }
  const rows = records.map((r) => columns.map((col) => r[col]))
  return {
    source,
    result: { columns, rows, message: rows.length === 0 ? 'no rows selected' : `${rows.length} row${rows.length === 1 ? '' : 's'} selected. ${data.note ?? ''}`.trim() },
    matched: records,
  }
}

