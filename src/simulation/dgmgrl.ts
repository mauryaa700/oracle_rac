import {
  applyDgAction, applyLagSec, archiveGap, dbByName, fmtSec, linkOk, primaryDb, transportLagSec,
  type DgAction, type DgDatabase, type DgState, type ProtectionMode,
} from './dataGuardSimulator'

/** A simulated Data Guard broker command line (DGMGRL) on top of the Data Guard simulator. */

export interface DgmgrlResult {
  state: DgState
  lines: string[]
  error: boolean
}

export const DGMGRL_HELP = [
  'SHOW CONFIGURATION',
  "SHOW DATABASE 'hyd'",
  "VALIDATE DATABASE 'hyd'",
  "SWITCHOVER TO 'hyd'",
  "FAILOVER TO 'hyd'",
  "REINSTATE DATABASE 'mum'",
  'ENABLE FAST_START FAILOVER',
  'DISABLE FAST_START FAILOVER',
  'START OBSERVER / STOP OBSERVER',
  'EDIT CONFIGURATION SET PROTECTION MODE AS MaxAvailability',
  "EDIT DATABASE 'hyd' SET PROPERTY LogXptMode='SYNC'",
  "EDIT DATABASE 'hyd' SET STATE='APPLY-OFF'",
]

const MODES: Record<string, ProtectionMode> = { maxperformance: 'MaxPerformance', maxavailability: 'MaxAvailability', maxprotection: 'MaxProtection' }

const roleText = (d: DgDatabase) => (d.role === 'PRIMARY' ? 'Primary database' : d.role === 'SNAPSHOT STANDBY' ? 'Snapshot standby database' : 'Physical standby database')

function memberWarnings(s: DgState, d: DgDatabase): string[] {
  const out: string[] = []
  if (d.needsReinstate) out.push('Error: ORA-16661: the standby database needs to be reinstated')
  else if (!d.siteUp || d.openMode === 'DOWN') out.push(`Error: ORA-1034: ORACLE not available`, `Error: ORA-16625: cannot reach member "${d.name}"`)
  else if (d.role !== 'PRIMARY') {
    if (!s.netUp) out.push('Warning: ORA-16857: member disconnected from redo source for longer than specified threshold')
    if (transportLagSec(s) > 30) out.push('Warning: ORA-16855: transport lag has exceeded specified threshold')
    if (applyLagSec(s) > 30 && d.role === 'PHYSICAL STANDBY') out.push('Warning: ORA-16853: apply lag has exceeded specified threshold')
    if (archiveGap(s)) out.push('Warning: ORA-16856: transport lag could not be determined')
  } else if (d.role === 'PRIMARY' && s.unprotected) out.push('Warning: ORA-16629: database reports a different protection level from the protection mode')
  return out
}

export function showConfiguration(s: DgState): string[] {
  const p = s.dbs.find((d) => d.role === 'PRIMARY' && !d.needsReinstate) ?? s.dbs[0]
  const others = s.dbs.filter((d) => d !== p)
  const warnings = s.dbs.flatMap((d) => memberWarnings(s, d))
  const status = warnings.some((w) => w.startsWith('Error')) ? 'ERROR' : warnings.length ? 'WARNING' : 'SUCCESS'
  return [
    'Configuration - dg_config',
    '',
    `  Protection Mode: ${s.mode}`,
    '  Members:',
    `  ${p.name.padEnd(4)}- ${roleText(p)}${s.observer.fsfo ? ' (fast-start failover)' : ''}`,
    ...memberWarnings(s, p).map((w) => `      ${w}`),
    ...others.flatMap((d) => [`    ${d.name.padEnd(4)}- ${roleText(d)}${d.needsReinstate ? ' (disabled)' : ''}`, ...memberWarnings(s, d).map((w) => `      ${w}`)]),
    '',
    `Fast-Start Failover: ${s.observer.fsfo ? `Enabled in Zero Data Loss Mode (Threshold ${s.observer.threshold} seconds)` : 'Disabled'}`,
    ...(s.observer.fsfo ? [`  Observer: ${s.observer.enabled ? 'bangalore (connected)' : '(none)'}`] : []),
    '',
    'Configuration Status:',
    `${status}   (status updated 3 seconds ago)`,
  ]
}

export function showDatabase(s: DgState, d: DgDatabase): string[] {
  const standby = d.role !== 'PRIMARY'
  const intended = !standby ? 'TRANSPORT-ON' : d.applyOn ? 'APPLY-ON' : 'APPLY-OFF'
  const lines = [
    `Database - ${d.name}`,
    '',
    `  Role:               ${d.role}`,
    `  Intended State:     ${d.needsReinstate ? 'OFFLINE' : intended}`,
  ]
  if (standby && !d.needsReinstate) {
    lines.push(
      `  Transport Lag:      ${linkOk(s) ? fmtSec(transportLagSec(s)) : `${fmtSec(transportLagSec(s))} (computed ${s.netUp ? 1 : Math.round(transportLagSec(s))} seconds ago)`}`,
      `  Apply Lag:          ${fmtSec(applyLagSec(s))}`,
      `  Average Apply Rate: ${d.applyOn ? '1.82 MByte/s' : '(unknown)'}`,
      `  Real Time Query:    ${d.openMode === 'READ ONLY WITH APPLY' ? 'ON' : 'OFF'}`,
    )
  }
  lines.push(`  Instance(s):\n    ${d.name}1`, '', '  Properties:', `    LogXptMode = '${s.transport}'`, `    NetTimeout = '${s.netTimeout}'`, '')
  const w = memberWarnings(s, d)
  lines.push('Database Status:', w.length ? w.join('\n') : 'SUCCESS')
  return lines
}

export function validateDatabase(s: DgState, d: DgDatabase): string[] {
  const p = primaryDb(s)
  if (d.role === 'PRIMARY') return ['', `  Database Role:    Primary database`, '', `  Ready for Switchover:  Yes`, '', `  Flashback Database Status:`, `    ${d.name}:  ${d.flashback ? 'On' : 'Off'}`]
  const readySw = !!p && p.siteUp && p.openMode === 'READ WRITE' && linkOk(s) && d.role === 'PHYSICAL STANDBY' && !d.needsReinstate
  const readyFo = d.role === 'PHYSICAL STANDBY' && d.siteUp && !d.needsReinstate
  return [
    '',
    `  Database Role:     ${roleText(d)}`,
    `  Primary Database:  ${p?.name ?? '(none)'}`,
    '',
    `  Ready for Switchover:  ${readySw ? 'Yes' : 'No'}`,
    `  Ready for Failover:    ${readyFo ? `Yes (Primary ${p && p.siteUp && p.openMode !== 'DOWN' ? 'Running' : 'Not Running'})` : 'No'}`,
    '',
    '  Flashback Database Status:',
    ...s.dbs.map((x) => `    ${x.name}:  ${x.flashback ? 'On' : 'Off'}`),
    '',
    `  Managed by Clusterware:  NO`,
    ...(archiveGap(s) ? ['', `  Standby has an archive gap: sequences ${archiveGap(s)!.low} to ${archiveGap(s)!.high} missing.`] : []),
  ]
}

const unq = (x: string) => x.trim().replace(/^['"]|['"]$/g, '')

/** Runs one DGMGRL command. Unknown commands give a friendly syntax error. */
export function runDgmgrl(state: DgState, input: string): DgmgrlResult {
  const cmd = input.trim().replace(/;+\s*$/, '').replace(/\s+/g, ' ')
  const out = (lines: string[], s: DgState = state, error = false): DgmgrlResult => ({ state: s, lines, error })
  const act = (a: DgAction, okLines: (s: DgState, msg: string | null) => string[]): DgmgrlResult => {
    const r = applyDgAction(state, a)
    return r.error ? out([r.error], state, true) : out(okLines(r.state, r.message), r.state)
  }
  if (!cmd) return out([])
  if (/^help$/i.test(cmd)) return out(['Commands this simulator supports:', ...DGMGRL_HELP.map((c) => `  ${c}`)])
  if (/^show configuration$/i.test(cmd)) return out(showConfiguration(state))
  let m = /^show database (?:verbose )?(\S+)$/i.exec(cmd)
  if (m) {
    const d = dbByName(state, unq(m[1]))
    return d ? out(showDatabase(state, d)) : out([`Object "${unq(m[1])}" was not found`], state, true)
  }
  m = /^validate database (\S+)$/i.exec(cmd)
  if (m) {
    const d = dbByName(state, unq(m[1]))
    return d ? out(validateDatabase(state, d)) : out([`Object "${unq(m[1])}" was not found`], state, true)
  }
  m = /^switchover to (\S+)$/i.exec(cmd)
  if (m)
    return act({ type: 'switchover', to: unq(m[1]) }, (_s, msg) => [
      'Performing switchover NOW, please wait...',
      `Operation requires a connection to database "${unq(m![1])}"`,
      'Connecting ...',
      'Connected.',
      msg ?? 'Switchover succeeded.',
    ])
  m = /^failover to (\S+)(?: immediate)?$/i.exec(cmd)
  if (m)
    return act({ type: 'failover', to: unq(m[1]) }, (s, msg) => [
      'Performing failover NOW, please wait...',
      msg ?? 'Failover succeeded.',
      ...(s.lastFailover && s.lastFailover.lostSec > 0 ? [`(simulator) Redo the standby never received is lost: about ${fmtSec(s.lastFailover.lostSec)} of transactions.`] : ['(simulator) No data lost: the standby had received all redo.']),
    ])
  m = /^reinstate database (\S+)$/i.exec(cmd)
  if (m)
    return act({ type: 'reinstate', name: unq(m[1]) }, (_s, msg) => [
      `Reinstating database "${unq(m![1])}", please wait...`,
      msg ?? 'Reinstatement succeeded.',
    ])
  if (/^enable fast_start failover$/i.test(cmd)) return act({ type: 'setFsfo', on: true }, () => ['Enabled in Zero Data Loss Mode.'])
  if (/^disable fast_start failover( force)?$/i.test(cmd)) return act({ type: 'setFsfo', on: false }, () => ['Disabled.'])
  if (/^start observer.*$/i.test(cmd)) return act({ type: 'setObserver', on: true }, () => ['[W000] Observer started at bangalore.', 'Observer "bangalore" started'])
  if (/^stop observer.*$/i.test(cmd)) return act({ type: 'setObserver', on: false }, () => ['Observer stopped.'])
  m = /^edit configuration set protection mode as (\w+)$/i.exec(cmd)
  if (m) {
    const mode = MODES[m[1].toLowerCase()]
    if (!mode) return out([`Syntax error before or at "${m[1]}". Use MaxPerformance, MaxAvailability or MaxProtection.`], state, true)
    return act({ type: 'setMode', mode }, () => ['Succeeded.'])
  }
  m = /^edit database (\S+) set property logxptmode ?= ?'?(sync|async|fastsync)'?$/i.exec(cmd)
  if (m) {
    const d = dbByName(state, unq(m[1]))
    if (!d) return out([`Object "${unq(m[1])}" was not found`], state, true)
    const t = m[2].toUpperCase()
    if (t === 'FASTSYNC') return out(['(simulator) FASTSYNC (SYNC + NOAFFIRM: acknowledge on receipt, before the standby write) behaves like SYNC here.'], applyDgAction(state, { type: 'setTransport', transport: 'SYNC' }).state)
    return act({ type: 'setTransport', transport: t as 'SYNC' | 'ASYNC' }, () => [`Property "LogXptMode" updated`])
  }
  m = /^edit database (\S+) set state ?= ?'?(apply-on|apply-off)'?$/i.exec(cmd)
  if (m) {
    const d = dbByName(state, unq(m[1]))
    if (!d) return out([`Object "${unq(m[1])}" was not found`], state, true)
    if (d.role === 'PRIMARY') return out([`Error: ORA-16516: current state is invalid for the attempted operation (${d.name} is the primary)`], state, true)
    return act({ type: m[2].toLowerCase() === 'apply-on' ? 'startApply' : 'stopApply' }, () => ['Succeeded.'])
  }
  if (/^(convert database \S+ to snapshot standby)$/i.test(cmd)) return act({ type: 'convertSnapshot' }, (_s, msg) => [msg ?? 'Succeeded.'])
  if (/^(convert database \S+ to physical standby)$/i.test(cmd)) return act({ type: 'convertPhysical' }, (_s, msg) => [msg ?? 'Succeeded.'])
  return out([`Syntax error before or at "${cmd.split(' ')[0]}". Type HELP for the commands this simulator supports.`], state, true)
}

