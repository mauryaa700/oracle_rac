import { lazy, Suspense, useEffect, useState, type ReactNode } from 'react'
import { usePlanDriver } from '../../animation/planAnim'
import { scenarioById } from '../../data/scenarios'
import { useExplorerStore, type SceneMode } from '../../store/useExplorerStore'
import { ErrorBoundary } from './ErrorBoundary'

// The 3D scene (three.js + R3F + drei) is its own chunk and is never downloaded on the 2D/mobile path.
const ArchitectureScene = lazy(() => import('../3d/ArchitectureScene'))
const Diagram2D = lazy(() => import('../2d/Diagram2D'))
const SplitPlanView = lazy(() => import('../3d/plan/SplitPlanView'))
const Plan2D = lazy(() => import('../2d/Plan2D'))
const DataGuardScene = lazy(() => import('../3d/dg/DataGuardScene'))
const DataGuard2D = lazy(() => import('../2d/DataGuard2D'))
const RacScene = lazy(() => import('../3d/rac/RacScene'))
const Rac2D = lazy(() => import('../2d/Rac2D'))

/** The shared scene (3D, or the 2D diagram fallback) plus whatever overlays a page puts on top. */
export function SceneViewport({ mode, children }: { mode: SceneMode; children?: ReactNode }) {
  const renderMode = useExplorerStore((s) => s.renderMode)
  const plans = useExplorerStore((s) => scenarioById[s.scenarioId].module === 'plans')
  const dataguard = useExplorerStore((s) => scenarioById[s.scenarioId].module === 'dataguard')
  const rac = useExplorerStore((s) => scenarioById[s.scenarioId].module === 'rac')
  const [keep3d, setKeep3d] = useState(renderMode === '3d')
  useEffect(() => {
    if (renderMode === '3d') setKeep3d(true)
  }, [renderMode])

  if (rac)
    return (
      <div className="relative min-h-0 flex-1 overflow-hidden">
        {renderMode === '3d' ? (
          <ErrorBoundary
            onError={() => useExplorerStore.getState().setRenderMode('2d', '3D graphics could not start on this device', false)}
            fallback={<SceneLoader text="Switching to the 2D view…" />}
          >
            <Suspense fallback={<SceneLoader text="Loading the cluster…" />}>
              <RacScene mode={mode} />
            </Suspense>
          </ErrorBoundary>
        ) : (
          <Suspense fallback={<SceneLoader text="Loading the diagram…" />}>
            <Rac2D />
          </Suspense>
        )}
        {children}
      </div>
    )

  if (dataguard)
    return (
      <div className="relative min-h-0 flex-1 overflow-hidden">
        {renderMode === '3d' ? (
          <ErrorBoundary
            onError={() => useExplorerStore.getState().setRenderMode('2d', '3D graphics could not start on this device', false)}
            fallback={<SceneLoader text="Switching to the 2D view…" />}
          >
            <Suspense fallback={<SceneLoader text="Loading the Data Guard sites…" />}>
              <DataGuardScene mode={mode} />
            </Suspense>
          </ErrorBoundary>
        ) : (
          <Suspense fallback={<SceneLoader text="Loading the diagram…" />}>
            <DataGuard2D />
          </Suspense>
        )}
        {children}
      </div>
    )

  if (plans)
    return (
      <div className="relative min-h-0 flex-1 overflow-hidden">
        <PlanViewport />
        {children}
      </div>
    )

  return (
    <div className="relative min-h-0 flex-1 overflow-hidden">
      {/* Once the 3D scene has mounted it stays mounted (hidden) when switching to 2D,
          because tearing down a WebGL canvas with HTML labels mid-frame is fragile. */}
      {(renderMode === '3d' || keep3d) && (
        <div className={renderMode === '3d' ? 'absolute inset-0' : 'hidden'}>
          <ErrorBoundary
            onError={() => useExplorerStore.getState().setRenderMode('2d', '3D graphics could not start on this device', false)}
            fallback={<SceneLoader text="Switching to the 2D view…" />}
          >
            <Suspense fallback={<SceneLoader text="Loading the 3D architecture…" />}>
              <ArchitectureScene mode={mode} />
            </Suspense>
          </ErrorBoundary>
        </div>
      )}
      {renderMode === '2d' && (
        <Suspense fallback={<SceneLoader text="Loading the diagram…" />}>
          <Diagram2D />
        </Suspense>
      )}
      {children}
    </div>
  )
}

export function SceneLoader({ text }: { text: string }) {
  return (
    <div className="flex h-full items-center justify-center text-sm text-slate-400" role="status">
      <div className="flex items-center gap-3">
        <span className="h-3 w-3 animate-ping rounded-full bg-sky-400" />
        {text}
      </div>
    </div>
  )
}

/** Execution plans module: the split view (one canvas, two viewports) or its 2D fallback. */
function PlanViewport() {
  usePlanDriver()
  const renderMode = useExplorerStore((s) => s.renderMode)
  if (renderMode === '2d')
    return (
      <Suspense fallback={<SceneLoader text="Loading the diagram…" />}>
        <Plan2D />
      </Suspense>
    )
  return (
    <ErrorBoundary
      onError={() => useExplorerStore.getState().setRenderMode('2d', '3D graphics could not start on this device', false)}
      fallback={<SceneLoader text="Switching to the 2D view…" />}
    >
      <Suspense fallback={<SceneLoader text="Loading the split view…" />}>
        <SplitPlanView />
      </Suspense>
    </ErrorBoundary>
  )
}
