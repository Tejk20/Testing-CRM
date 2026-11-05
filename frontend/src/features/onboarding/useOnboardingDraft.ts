import { useOutletContext } from 'react-router'
import type { DemoOnboardingContext } from './types.ts'

/** Scoped to AuthLayout; leaving the preview flow or reloading discards the draft. */
export function useOnboardingDraft() {
  return useOutletContext<DemoOnboardingContext>()
}
