import { create } from 'zustand'

/** Text of the block under the pointer in the split view (shown as a DOM tooltip). */
export const usePlanHover = create<{ left: string | null; right: string | null }>(() => ({ left: null, right: null }))
