import {
	listLocalProviders as internalListLocalProviders,
	isLocalOnlyProvidersEnabledGlobally,
	type ProviderSettingsManager,
} from "@cline/core";
import { isLocalHostingProvider } from "@cline/shared";

export async function listLocalProviders(
	manager: ProviderSettingsManager,
): ReturnType<typeof internalListLocalProviders> {
	return await internalListLocalProviders(manager, {
		isClinePassEnabled: true,
	});
}

export async function listSelectableProviders(
	manager: ProviderSettingsManager,
): ReturnType<typeof internalListLocalProviders> {
	const catalog = await listLocalProviders(manager);
	const localOnly = isLocalOnlyProvidersEnabledGlobally();
	return {
		...catalog,
		providers: catalog.providers.filter(
			(p) => !localOnly || isLocalHostingProvider(p.id),
		),
	};
}
