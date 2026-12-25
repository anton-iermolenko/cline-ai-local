/**
 * Built-in provider IDs — local-first frozen canonical set (D2).
 *
 * Use BUILT_IN_PROVIDER_IDS for runtime operations (validation, iteration).
 * Use BuiltInProviderId for compile-time type safety.
 */
import { GENERATED_PROVIDER_IDS } from "./provider-ids.generated";

export enum BUILT_IN_PROVIDER {
	// Local/self-hosted
	NINFER_ALL = "ninfer-all",
	QENGINE = "qengine",
	SEPPIA = "seppia",
	OMLX = "omlx",
	VLLM = "vllm",
	LLAMACPP = "llamacpp",
	OLLAMA = "ollama",
	LMSTUDIO = "lmstudio",
	LITELLM = "litellm",
	OPENAI_COMPATIBLE = "openai-compatible",
	ANTHROPIC_COMPATIBLE = "anthropic-compatible",
}

/** Provider ID aliases normalized to canonical built-in IDs. */
export type GeneratedBuiltInProviderId =
	(typeof GENERATED_PROVIDER_IDS)[number];

export type BuiltInProviderId = BUILT_IN_PROVIDER | GeneratedBuiltInProviderId;

export const PROVIDER_ID_ALIASES: Record<string, BuiltInProviderId> = {
	ninfer: BUILT_IN_PROVIDER.NINFER_ALL,
	openai: BUILT_IN_PROVIDER.OPENAI_COMPATIBLE,
};

export const BUILT_IN_PROVIDER_IDS = [
	...new Set([...Object.values(BUILT_IN_PROVIDER), ...GENERATED_PROVIDER_IDS]),
] as readonly BuiltInProviderId[];

/** Check if a string is a valid built-in provider ID. */
export function isBuiltInProviderId(id: string): id is BuiltInProviderId {
	return BUILT_IN_PROVIDER_IDS.includes(id as BuiltInProviderId);
}

/** Normalize provider aliases to canonical IDs. */
export function normalizeProviderId(providerId: string): string {
	const normalized = providerId.trim();
	return PROVIDER_ID_ALIASES[normalized] ?? normalized;
}
