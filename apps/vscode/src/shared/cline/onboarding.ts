import type { OnboardingModel } from "../proto/cline/state"

/**
 * The list of models available to new users during the onboarding flow.
 * NOTE: Can be overridden by feature flag onboarding models payload.
 */
export const CLINE_ONBOARDING_MODELS: OnboardingModel[] = []
