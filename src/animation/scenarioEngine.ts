import gsap from 'gsap'
import type { ScenarioStep } from '../types'
import { packetState } from './packetState'

/** Seconds the packet takes per hop between two components (at 1x speed). */
const SECONDS_PER_HOP = 1.1
/** Base reading time after the packet arrives, plus time per character of explanation. */
const HOLD_BASE = 2.5
const HOLD_PER_CHAR = 0.018

/** Data Guard: one-way WAN latency set by the slider (packets that cross the WAN take longer). */
export const dgTiming = { latencyMs: 10 }

export function travelDuration(step: ScenarioStep): number {
  if (step.dg?.wan) return (step.travelSeconds ?? 0.6 + (step.packetPath.length - 1) * SECONDS_PER_HOP) + dgTiming.latencyMs / 25
  if (step.travelSeconds) return step.travelSeconds
  const hops = step.packetPath.length - 1
  return hops > 0 ? 0.6 + hops * SECONDS_PER_HOP : 1.2
}

export function holdDuration(step: ScenarioStep): number {
  return HOLD_BASE + step.explanation.length * HOLD_PER_CHAR
}

/**
 * Generic step timeline: packet travels along the path, then a hold so the
 * learner can read the explanation. Any scenario step works, because
 * everything comes from the step data.
 */
export function createStepTimeline(step: ScenarioStep, speed: number, onComplete: () => void): gsap.core.Timeline {
  packetState.progress = 0
  const tl = gsap.timeline({ paused: true, onComplete })
  tl.to(packetState, { progress: 1, duration: travelDuration(step), ease: 'power1.inOut' })
  tl.to({}, { duration: holdDuration(step) })
  tl.timeScale(speed)
  return tl
}
