import { useEffect } from 'react'
import { useExplorerStore } from '../store/useExplorerStore'
import { ScenarioWorkspace } from './LearnPage'
import { TroubleshootLibrary } from './TroubleshootLibrary'

/**
 * RAC tab. Sub-tabs: Learn (/rac, scenarios RAC1–RAC6), Sandbox (/rac/sandbox) and Cases
 * (/rac/cases). The scene, HUD and side panel are the shared workspace; the scene switches to
 * the cluster view because the scenarios' module is 'rac'.
 */
export function RacPage({ sub }: { sub: 'learn' | 'sandbox' }) {
  useEffect(() => {
    const st = useExplorerStore.getState()
    st.enterMode('rac', { scenarioId: sub === 'sandbox' ? 'rac-sandbox' : st.racScenarioId })
  }, [sub])
  return <ScenarioWorkspace mode="rac" />
}

/** RAC cases (they are also listed in the main Troubleshoot tab under the RAC filter). */
export function RacCases() {
  return <TroubleshootLibrary only="rac" basePath="/rac/cases" embedded />
}
