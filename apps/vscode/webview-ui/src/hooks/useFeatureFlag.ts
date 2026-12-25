/**
 * Feature-flag evaluation uses static local defaults in this build; no remote
 * flag service or reporting client is consulted.
 */
export const useHasFeatureFlag = (_flagName: string): boolean => false
