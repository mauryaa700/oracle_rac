import { useEffect, useRef } from 'react'
import { SESSIONS } from '../simulation/lockSimulator'
import { getLockState, useExplorerStore } from '../store/useExplorerStore'
import { scenarioById } from '../data/scenarios'

let ctx: AudioContext | null = null
function tone(freq: number, duration: number, type: OscillatorType, volume: number) {
  try {
    ctx ??= new AudioContext()
    const osc = ctx.createOscillator()
    const gain = ctx.createGain()
    osc.type = type
    osc.frequency.value = freq
    gain.gain.setValueAtTime(volume, ctx.currentTime)
    gain.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + duration)
    osc.connect(gain).connect(ctx.destination)
    osc.start()
    osc.stop(ctx.currentTime + duration)
  } catch {
    // Audio is optional.
  }
}

/** Soft click when a row lock is taken, low tone when a session starts waiting (off by default). */
export function useLockSounds() {
  const prev = useRef<{ held: number; waiting: number } | null>(null)
  useEffect(
    () =>
      useExplorerStore.subscribe((s) => {
        if (scenarioById[s.scenarioId].module !== 'locks') {
          prev.current = null
          return
        }
        const lock = getLockState(s)
        const held = SESSIONS.reduce((n, x) => n + lock.sessions[x].held.length, 0)
        const waiting = SESSIONS.filter((x) => lock.sessions[x].status === 'waiting').length
        const p = prev.current
        prev.current = { held, waiting }
        if (!p || !s.sound) return
        if (held > p.held) tone(1800, 0.06, 'square', 0.05)
        if (waiting > p.waiting) tone(180, 0.45, 'sine', 0.12)
      }),
    [],
  )
}
