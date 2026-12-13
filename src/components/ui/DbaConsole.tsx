import { useEffect, useRef, useState, type KeyboardEvent } from 'react'
import { QUERY_LIBRARY, suggest } from '../../data/consoleQueries'
import { useCaseStore } from '../../engine/caseEngine'
import type { ConsoleResult } from '../../engine/caseTypes'

/** Simulated SQL console: diagnostic queries only, results generated from the live case state. */
export function DbaConsole() {
  const entries = useCaseStore((s) => s.console)
  const query = useCaseStore((s) => s.query)
  const [input, setInput] = useState('')
  const [sel, setSel] = useState(0)
  const [libOpen, setLibOpen] = useState(true)
  const [hist, setHist] = useState(-1)
  const outRef = useRef<HTMLDivElement>(null)
  const inputRef = useRef<HTMLInputElement>(null)
  const suggestions = suggest(input)

  useEffect(() => {
    outRef.current?.scrollTo({ top: outRef.current.scrollHeight })
  }, [entries.length])

  const run = (sql: string) => {
    if (!sql.trim()) return
    query(sql)
    setInput('')
    setHist(-1)
    setSel(0)
  }

  const onKey = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Enter') {
      e.preventDefault()
      run(input)
    } else if (e.key === 'Tab' && suggestions.length) {
      e.preventDefault()
      setInput(suggestions[sel] ?? suggestions[0])
      setSel(0)
    } else if (e.key === 'ArrowDown' && suggestions.length) {
      e.preventDefault()
      setSel((sel + 1) % suggestions.length)
    } else if (e.key === 'ArrowUp') {
      e.preventDefault()
      if (suggestions.length && input) setSel((sel - 1 + suggestions.length) % suggestions.length)
      else if (entries.length) {
        const h = hist < 0 ? entries.length - 1 : Math.max(0, hist - 1)
        setHist(h)
        setInput(entries[h].input)
      }
    } else if (e.key === 'Escape') setInput('')
  }

  return (
    <section aria-label="DBA Console" className="flex h-full min-h-0 border-t border-white/10 bg-[#05070f]/95">
      {libOpen && (
        <aside aria-label="Query library" className="scroll-thin hidden w-64 shrink-0 overflow-y-auto border-r border-white/10 p-2 md:block">
          <div className="mb-1 flex items-center justify-between">
            <h3 className="text-[11px] font-semibold uppercase tracking-wider text-slate-300">Query library</h3>
            <button type="button" onClick={() => setLibOpen(false)} className="text-[11px] text-slate-500 hover:text-slate-200" aria-label="Hide query library">
              hide
            </button>
          </div>
          {QUERY_LIBRARY.map((g) => (
            <div key={g.group} className="mb-2">
              <div className="mb-0.5 text-[10px] uppercase tracking-wider text-slate-500">{g.group}</div>
              {g.queries.map((q) => (
                <button
                  key={q.sql}
                  type="button"
                  title={q.sql}
                  onClick={() => {
                    setInput(q.sql)
                    inputRef.current?.focus()
                  }}
                  className="block w-full truncate rounded px-1.5 py-0.5 text-left text-[11px] text-slate-300 hover:bg-white/10 hover:text-white"
                >
                  {q.label}
                </button>
              ))}
            </div>
          ))}
          <p className="mt-1 text-[10px] leading-snug text-slate-500">Click to load a query into the prompt, edit the WHERE clause if you like, then press Enter.</p>
        </aside>
      )}
      <div className="flex min-w-0 flex-1 flex-col">
        <div className="flex items-center gap-2 border-b border-white/10 px-3 py-1">
          <h3 className="text-[11px] font-semibold uppercase tracking-wider text-emerald-300">DBA Console</h3>
          <span className="text-[10px] text-slate-500">sqlplus / as sysdba · diagnostic queries only · each query = 1 investigation step</span>
          {!libOpen && (
            <button type="button" onClick={() => setLibOpen(true)} className="ml-auto text-[11px] text-slate-400 hover:text-white">
              Query library
            </button>
          )}
        </div>
        <div ref={outRef} className="scroll-thin min-h-0 flex-1 overflow-auto px-3 py-2 font-mono text-[11px]" aria-live="polite">
          {entries.length === 0 && <p className="text-slate-500">Connected to ORCL. Type a query, or pick one from the Query library. Tab completes, ↑ recalls history.</p>}
          {entries.map((e, i) => (
            <div key={i} className="mb-2">
              <div className="text-sky-200">
                <span className="text-slate-500">{e.at} SQL&gt; </span>
                {e.input}
              </div>
              <ResultView result={e.result} />
              {e.added.length > 0 && <div className="text-[10px] text-sky-300">+ {e.added.length} clue{e.added.length === 1 ? '' : 's'} added to your notebook</div>}
            </div>
          ))}
        </div>
        <div className="relative border-t border-white/10 px-3 py-1.5">
          {suggestions.length > 0 && (
            <ul role="listbox" aria-label="Suggestions" className="absolute bottom-full left-3 right-3 mb-1 overflow-hidden rounded-md border border-white/15 bg-[#0d1430] text-[11px] shadow-xl">
              {suggestions.map((s, i) => (
                <li key={s} role="option" aria-selected={i === sel}>
                  <button
                    type="button"
                    onMouseDown={(e) => {
                      e.preventDefault()
                      setInput(s)
                    }}
                    className={`block w-full truncate px-2 py-1 text-left font-mono ${i === sel ? 'bg-sky-500/25 text-sky-100' : 'text-slate-300 hover:bg-white/10'}`}
                  >
                    {s}
                  </button>
                </li>
              ))}
            </ul>
          )}
          <label className="flex items-center gap-2 font-mono text-xs">
            <span className="text-emerald-300">SQL&gt;</span>
            <input
              ref={inputRef}
              value={input}
              onChange={(e) => {
                setInput(e.target.value)
                setSel(0)
              }}
              onKeyDown={onKey}
              spellCheck={false}
              autoComplete="off"
              aria-label="SQL query"
              placeholder="SELECT sid, status, event FROM v$session"
              className="min-w-0 flex-1 bg-transparent text-slate-100 placeholder:text-slate-600 outline-none"
            />
            <button type="button" onClick={() => run(input)} className="rounded border border-emerald-400/40 px-2 py-0.5 text-[11px] text-emerald-200 hover:bg-emerald-400/15">
              Run
            </button>
          </label>
        </div>
      </div>
    </section>
  )
}

function ResultView({ result }: { result: ConsoleResult }) {
  if (result.text)
    return <pre className="mt-1 whitespace-pre-wrap rounded bg-white/[0.03] p-2 text-slate-200">{result.text.join('\n')}</pre>
  return (
    <div className="mt-1">
      {result.columns && result.rows && result.rows.length > 0 && (
        <div className="overflow-x-auto">
          <table className="border-collapse">
            <thead>
              <tr className="text-emerald-300">
                {result.columns.map((c) => (
                  <th key={c} className="border-b border-white/15 pr-4 text-left font-semibold">
                    {c}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {result.rows.map((r, i) => (
                <tr key={i} className="text-slate-200">
                  {r.map((cell, j) => (
                    <td key={j} className="whitespace-nowrap pr-4">
                      {cell}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {result.message && <div className={result.error ? 'text-amber-300' : 'text-slate-500'}>{result.message}</div>}
    </div>
  )
}
