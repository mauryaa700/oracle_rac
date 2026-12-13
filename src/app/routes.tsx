import { lazy, Suspense, useEffect, useRef } from 'react'
import { Navigate, Route, Routes, useLocation, useNavigate } from 'react-router'
import { LabPage } from '../pages/LabPage'
import { LearnPage } from '../pages/LearnPage'
import { useExplorerStore, type View } from '../store/useExplorerStore'

const DataGuardPage = lazy(() => import('../pages/DataGuardPage').then((m) => ({ default: m.DataGuardPage })))
const DataGuardCases = lazy(() => import('../pages/DataGuardPage').then((m) => ({ default: m.DataGuardCases })))
const RacPage = lazy(() => import('../pages/RacPage').then((m) => ({ default: m.RacPage })))
const RacCases = lazy(() => import('../pages/RacPage').then((m) => ({ default: m.RacCases })))
const TroubleshootLibrary = lazy(() => import('../pages/TroubleshootLibrary').then((m) => ({ default: m.TroubleshootLibrary })))
const TroubleshootCase = lazy(() => import('../pages/TroubleshootCase').then((m) => ({ default: m.TroubleshootCase })))
const LearningPathPage = lazy(() => import('../components/pages/LearningPathPage').then((m) => ({ default: m.LearningPathPage })))
const ComparePage = lazy(() => import('../components/pages/ComparePage').then((m) => ({ default: m.ComparePage })))
const GlossaryPage = lazy(() => import('../components/pages/GlossaryPage').then((m) => ({ default: m.GlossaryPage })))

/**
 * Routes. The app uses a hash router (#/learn, #/lab/undo, #/troubleshoot/<case>) so it
 * works from any static host and inside the preview frame without server rewrites.
 *
 *   /                       landing page (hero) over the Learn scene
 *   /learn                  Learn: guided scenarios          (scene mode "learn")
 *   /lab/undo | /lab/lock | /lab/index   Lab: Undo / Lock / Index Lab   (scene mode "lab")
 *   /troubleshoot           case library
 *   /troubleshoot/:caseId   one case                          (scene mode "troubleshoot")
 *   /dataguard | /dataguard/sandbox | /dataguard/cases[/:caseId]   Data Guard tab
 *   /rac | /rac/sandbox | /rac/cases[/:caseId]                     RAC tab
 *   /learning-path, /compare, /glossary
 */
export function AppRoutes() {
  return (
    <>
      <RouteSync />
      <Suspense fallback={<PageLoader />}>
        <Routes>
          <Route path="/" element={<LearnPage hero />} />
          <Route path="/learn" element={<LearnPage />} />
          <Route path="/explorer" element={<Navigate to="/learn" replace />} />
          <Route path="/lab" element={<LabPage />} />
          <Route path="/lab/:kind" element={<LabPage />} />
          <Route path="/troubleshoot" element={<TroubleshootLibrary />} />
          <Route path="/troubleshoot/:caseId" element={<TroubleshootCase />} />
          <Route path="/dataguard" element={<DataGuardPage sub="learn" />} />
          <Route path="/dataguard/sandbox" element={<DataGuardPage sub="sandbox" />} />
          <Route path="/dataguard/cases" element={<DataGuardCases />} />
          <Route path="/dataguard/cases/:caseId" element={<TroubleshootCase />} />
          <Route path="/rac" element={<RacPage sub="learn" />} />
          <Route path="/rac/sandbox" element={<RacPage sub="sandbox" />} />
          <Route path="/rac/cases" element={<RacCases />} />
          <Route path="/rac/cases/:caseId" element={<TroubleshootCase />} />
          <Route path="/learning-path" element={<LearningPathPage />} />
          <Route path="/compare" element={<ComparePage />} />
          <Route path="/glossary" element={<GlossaryPage />} />
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      </Suspense>
    </>
  )
}

export const VIEW_PATH: Record<View, string> = {
  home: '/',
  explorer: '/learn',
  lab: '/lab',
  troubleshoot: '/troubleshoot',
  dataguard: '/dataguard',
  rac: '/rac',
  'learning-path': '/learning-path',
  compare: '/compare',
  glossary: '/glossary',
}

export function viewForPath(path: string): View {
  if (path.startsWith('/learn') || path.startsWith('/explorer')) return 'explorer'
  if (path.startsWith('/lab')) return 'lab'
  if (path.startsWith('/troubleshoot')) return 'troubleshoot'
  if (path.startsWith('/dataguard')) return 'dataguard'
  if (path.startsWith('/rac')) return 'rac'
  if (path.startsWith('/learning-path')) return 'learning-path'
  if (path.startsWith('/compare')) return 'compare'
  if (path.startsWith('/glossary')) return 'glossary'
  return 'home'
}

/**
 * Keeps the store's `view` and the URL in step. The URL is the source of truth; older
 * code that calls setView / openScenario (glossary "Show in 3D", quiz links) still
 * works because a view change made in code navigates to the matching route.
 */
function RouteSync() {
  const location = useLocation()
  const navigate = useNavigate()
  const pathRef = useRef(location.pathname)
  pathRef.current = location.pathname

  useEffect(() => {
    const v = viewForPath(location.pathname)
    if (v !== useExplorerStore.getState().view) useExplorerStore.getState().setView(v)
  }, [location.pathname])

  useEffect(
    () =>
      useExplorerStore.subscribe((s, prev) => {
        if (s.view !== prev.view && viewForPath(pathRef.current) !== s.view) navigate(VIEW_PATH[s.view])
      }),
    [navigate],
  )
  return null
}

function PageLoader() {
  return (
    <div className="flex flex-1 items-center justify-center text-sm text-slate-400" role="status">
      Loading…
    </div>
  )
}
