import { OrbitControls, PerspectiveCamera } from '@react-three/drei'
import { useFrame, useThree } from '@react-three/fiber'
import { useEffect, useRef, type RefObject } from 'react'
import * as THREE from 'three'
import type { OrbitControls as OrbitControlsImpl } from 'three-stdlib'
import { useExplorerStore } from '../../../store/useExplorerStore'

export interface Fit {
  w: number
  h: number
  cx: number
  cy: number
}

const FOV = 42
type Side = 'left' | 'right'
const rigs: Partial<Record<Side, { controls: OrbitControlsImpl; camera: THREE.Camera }>> = {}
let applying = false

/** Camera + OrbitControls of one viewport. Fits the content to the viewport; optionally mirrors the other viewport's orbit. */
export function ViewRig({ track, fit, side }: { track: RefObject<HTMLDivElement | null>; fit: Fit; side: Side }) {
  const camera = useThree((s) => s.camera)
  const controls = useRef<OrbitControlsImpl>(null)
  const camNonce = useExplorerStore((s) => s.planCamNonce)
  const lastAspect = useRef(0)

  const fitNow = () => {
    const el = track.current
    const c = controls.current
    if (!el || !c || !(camera instanceof THREE.PerspectiveCamera)) return
    const aspect = Math.max(0.2, el.clientWidth / Math.max(1, el.clientHeight))
    lastAspect.current = aspect
    const t = Math.tan(THREE.MathUtils.degToRad(FOV / 2))
    const dist = Math.max(fit.h / 2 / t, fit.w / 2 / (t * aspect)) * 1.06
    camera.position.set(fit.cx + dist * 0.1, fit.cy + dist * 0.12, dist)
    c.target.set(fit.cx, fit.cy, 0)
    c.update()
  }

  useEffect(fitNow, [camNonce, fit.w, fit.h, fit.cx, fit.cy, camera]) // eslint-disable-line react-hooks/exhaustive-deps
  useFrame(() => {
    const el = track.current
    if (!el) return
    const aspect = el.clientWidth / Math.max(1, el.clientHeight)
    if (lastAspect.current && Math.abs(aspect - lastAspect.current) / lastAspect.current > 0.04) fitNow()
  })

  useEffect(() => {
    const c = controls.current
    if (!c) return
    rigs[side] = { controls: c, camera }
    const onChange = () => {
      if (applying || !useExplorerStore.getState().planSync) return
      const other = rigs[side === 'left' ? 'right' : 'left']
      if (!other) return
      applying = true
      const offset = camera.position.clone().sub(c.target)
      const dist = other.camera.position.distanceTo(other.controls.target)
      other.camera.position.copy(other.controls.target).add(offset.normalize().multiplyScalar(dist))
      other.controls.update()
      applying = false
    }
    c.addEventListener('change', onChange)
    return () => {
      c.removeEventListener('change', onChange)
      if (rigs[side]?.controls === c) delete rigs[side]
    }
  }, [camera, side])

  return (
    <>
      <PerspectiveCamera makeDefault fov={FOV} near={0.1} far={300} position={[0, 0, 20]} />
      <OrbitControls ref={controls} enableDamping dampingFactor={0.12} minDistance={3} maxDistance={60} />
    </>
  )
}
