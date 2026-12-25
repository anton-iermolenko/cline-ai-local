import * as os from "node:os";
import type {
	ClientContext,
	ExtensionContext,
	UserContext,
} from "@cline/shared";
import { version } from "../package.json";

/** Shared identity for request headers and Hub attribution. */
export const DESKTOP_CLIENT_CONTEXT = {
	name: "cline-desktop",
	version,
	platform: "Cline Desktop",
	platformVersion: version,
	isMultiRoot: false,
} as const satisfies ClientContext;

export function resolveDesktopUserContext(input?: {
	accountId?: string;
	email?: string;
	organizationId?: string;
}): UserContext {
	const accountId = input?.accountId?.trim();
	return accountId
		? {
				distinctId: accountId,
				accountId,
				email: input?.email,
				organizationId: input?.organizationId,
			}
		: {
				distinctId: "local",
				accountId: null,
			};
}

/** Serializable context attached to every Desktop session sent to the Hub. */
export function createDesktopExtensionContext(
	user?: UserContext,
): ExtensionContext {
	return {
		client: DESKTOP_CLIENT_CONTEXT,
		...(user ? { user: { ...user } } : {}),
	};
}
