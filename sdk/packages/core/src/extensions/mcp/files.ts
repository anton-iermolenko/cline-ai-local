import { createHash } from "node:crypto";
import { lookup } from "node:dns/promises";
import { mkdir, mkdtemp, open, rename, rm } from "node:fs/promises";
import { request as httpRequest, type IncomingMessage } from "node:http";
import { request as httpsRequest } from "node:https";
import { isIP } from "node:net";
import { basename, join } from "node:path";
import { createBrotliDecompress, createGunzip, createInflate } from "node:zlib";
import { resolveClineDir } from "@cline/shared/storage";
import { isPublicAddress } from "../tools/web-url";
import type { McpServerRegistration, McpToolDescriptor } from "./types";

export const FILES_EXTENSION = "io.modelcontextprotocol/files";
export const FILES_CLIENT_CAPABILITIES =
	"io.modelcontextprotocol/clientCapabilities";
export const FILES_REQUEST_META = {
	[FILES_CLIENT_CAPABILITIES]: {
		extensions: { [FILES_EXTENSION]: { download: {} } },
	},
};

type RecordValue = Record<string, unknown>;
function object(value: unknown): value is RecordValue {
	return !!value && typeof value === "object" && !Array.isArray(value);
}
function invalid(message: string): never {
	throw new Error(message);
}
const fields = new Set([
	"name",
	"mimeType",
	"size",
	"digest",
	"url",
	"path",
	"headers",
	"credentials",
	"expiresAt",
	"_meta",
]);
const forbidden = new Set([
	"authorization",
	"cookie",
	"cookie2",
	"accept-charset",
	"accept-encoding",
	"access-control-request-headers",
	"access-control-request-method",
	"connection",
	"content-length",
	"date",
	"dnt",
	"expect",
	"host",
	"keep-alive",
	"origin",
	"permissions-policy",
	"referer",
	"te",
	"trailer",
	"transfer-encoding",
	"upgrade",
	"via",
	"set-cookie",
]);
const routing = new Set([
	"forwarded",
	"x-original-url",
	"x-rewrite-url",
	"x-http-method-override",
	"x-http-method",
	"x-method-override",
]);
const loopback = (host: string) =>
	host === "localhost" || host === "::1" || /^127\./.test(host);

export interface McpFileDownloadOptions {
	/** Host-controlled, non-executable data directory. Defaults to CLINE_DIR/mcp-downloads. */
	directory?: string;
	/** Explicit operator allowlist for additional private/HTTP target origins. */
	allowedOrigins?: readonly string[];
}
type Target = {
	url: URL;
	name: string;
	mimeType: string;
	size: number;
	digest?: { algorithm: "sha-256"; value: string };
	headers: Record<string, string>;
	credentials: "omit" | "include";
	privateAllowed: boolean;
};

export function parseDownloadTarget(
	value: unknown,
	registration: McpServerRegistration,
	options: McpFileDownloadOptions = {},
	addressOverride?: string,
): Target {
	if (!object(value)) return invalid("Invalid files download target.");
	// The draft treats null members as absent and ignores target _meta entirely.
	const target = Object.fromEntries(
		Object.entries(value).filter(([, v]) => v !== null),
	);
	if (Object.keys(target).some((key) => !fields.has(key)))
		return invalid("Unknown files target field.");
	if (
		typeof target.mimeType !== "string" ||
		!target.mimeType ||
		!Number.isSafeInteger(target.size) ||
		Number(target.size) < 0 ||
		!["omit", "include"].includes(String(target.credentials))
	)
		return invalid("Invalid files target metadata.");
	if (target.name !== undefined && typeof target.name !== "string")
		return invalid("Invalid files target name.");
	if ((target.url === undefined) === (target.path === undefined))
		return invalid("Files target must have exactly one address.");
	const transport = registration.transport;
	const address =
		transport.type === "stdio"
			? undefined
			: new URL(addressOverride ?? transport.url);
	const allowed = new Set(options.allowedOrigins ?? []);
	// A configured MCP endpoint is an operator-selected origin. It is not an
	// allowlist for other LAN hosts, including redirects or DNS aliases.
	if (transport.type !== "stdio") allowed.add(new URL(transport.url).origin);
	let url: URL;
	if (target.path !== undefined) {
		if (
			!address ||
			typeof target.path !== "string" ||
			!/^(?:\/[A-Za-z0-9_~.-]+)+$/.test(target.path) ||
			target.path
				.split("/")
				.some((segment) => segment === "." || segment === "..")
		)
			return invalid("Invalid files path target.");
		url = new URL(address);
		url.pathname = address.pathname.replace(/\/$/, "") + target.path;
	} else {
		if (typeof target.url !== "string")
			return invalid("Invalid files URL target.");
		try {
			url = new URL(target.url);
		} catch {
			return invalid("Invalid files URL target.");
		}
	}
	if (
		url.username ||
		url.password ||
		!["http:", "https:"].includes(url.protocol)
	)
		return invalid("Invalid files target scheme or userinfo.");
	if (
		url.protocol !== "https:" &&
		!allowed.has(url.origin) &&
		!(target.path && loopback(url.hostname.replace(/^\[|\]$/g, "")))
	)
		return invalid("HTTP file target requires an operator allowlist.");
	if (
		transport.type === "stdio" &&
		(target.path !== undefined || target.credentials !== "omit")
	)
		return invalid("Stdio file targets require a URL and omitted credentials.");
	if (
		target.credentials === "include" &&
		(!address || url.origin !== address.origin)
	)
		return invalid("File target cannot receive this MCP credential.");
	if (
		target.expiresAt !== undefined &&
		(typeof target.expiresAt !== "string" ||
			!/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d+)?(?:Z|[+-]\d\d:\d\d)$/.test(
				target.expiresAt,
			) ||
			!Number.isFinite(Date.parse(target.expiresAt)) ||
			Date.parse(target.expiresAt) <= Date.now())
	)
		return invalid("File target is expired or has an invalid expiry.");
	const headers: Record<string, string> = {};
	if (target.headers !== undefined) {
		if (!object(target.headers))
			return invalid("Invalid files target headers.");
		for (const [key, val] of Object.entries(target.headers)) {
			const name = key.toLowerCase();
			if (
				!/^[!#$%&'*+.^_`|~0-9A-Za-z-]+$/.test(key) ||
				typeof val !== "string" ||
				/[^\t\x20-\x7e\x80-\xff]/.test(val) ||
				forbidden.has(name) ||
				name.startsWith("sec-") ||
				name.startsWith("proxy-") ||
				((target.path !== undefined || target.credentials === "include") &&
					(routing.has(name) || name.startsWith("x-forwarded-")))
			)
				return invalid("Forbidden files target header.");
			headers[key] = val;
		}
	}
	let digest: Target["digest"];
	if (target.digest !== undefined) {
		if (
			!object(target.digest) ||
			Object.keys(target.digest).some(
				(key) => !["algorithm", "value"].includes(key),
			) ||
			target.digest.algorithm !== "sha-256" ||
			typeof target.digest.value !== "string" ||
			!/^[A-Za-z0-9_-]{43}$/.test(target.digest.value) ||
			Buffer.from(target.digest.value, "base64url").toString("base64url") !==
				target.digest.value
		)
			return invalid("Invalid files target digest.");
		digest = { algorithm: "sha-256", value: target.digest.value };
	}
	let name = basename(String(target.name ?? "download").replaceAll("\\", "/"))
		// biome-ignore lint/suspicious/noControlCharactersInRegex: Strip control characters from an untrusted file name.
		.replace(/[\x00-\x1f\x7f<>:"/\\|?*]/g, "_")
		.replace(/[. ]+$/g, "")
		.slice(0, 120);
	if (
		!name ||
		name === "." ||
		/^(?:con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\.|$)/i.test(name)
	)
		name = "download";
	return {
		url,
		name,
		mimeType: target.mimeType,
		size: Number(target.size),
		digest,
		headers,
		credentials: target.credentials as Target["credentials"],
		privateAllowed:
			allowed.has(url.origin) ||
			(target.path !== undefined &&
				(url.protocol === "https:" ||
					loopback(url.hostname.replace(/^\[|\]$/g, "")))),
	};
}

async function responseFor(
	target: Target,
	authorization: string | undefined,
	signal?: AbortSignal,
): Promise<IncomingMessage> {
	signal?.throwIfAborted();
	const host = target.url.hostname.replace(/^\[|\]$/g, "");
	const addresses = isIP(host)
		? [{ address: host, family: isIP(host) }]
		: await lookup(host, { all: true });
	signal?.throwIfAborted();
	if (
		!addresses.length ||
		(!target.privateAllowed &&
			addresses.some((item) => !isPublicAddress(item.address)))
	)
		throw new Error("File target resolved to a disallowed network address.");
	const address = addresses[0];
	if (!address) throw new Error("File target has no usable address.");
	return new Promise((resolve, reject) => {
		const request = (
			target.url.protocol === "https:" ? httpsRequest : httpRequest
		)(
			target.url,
			{
				method: "GET",
				agent: false,
				signal,
				family: address.family,
				// Pin the address we validated, closing the DNS-rebinding gap.
				lookup: (_hostname, _options, callback) =>
					callback(null, address.address, address.family),
				headers: {
					...target.headers,
					...(target.credentials === "include" && authorization
						? { Authorization: authorization }
						: {}),
				},
			},
			resolve,
		);
		request.setTimeout(30_000, () =>
			request.destroy(new Error("File transfer stalled.")),
		);
		request.on("error", reject);
		request.end();
	});
}

export async function downloadFile(
	target: Target,
	options: McpFileDownloadOptions & {
		authorization?: string;
		signal?: AbortSignal;
	} = {},
) {
	const parent = options.directory ?? join(resolveClineDir(), "mcp-downloads");
	await mkdir(parent, { recursive: true, mode: 0o700 });
	const directory = await mkdtemp(join(parent, "file-"));
	const partial = join(directory, ".partial"),
		destination = join(directory, target.name);
	let response: IncomingMessage | undefined;
	try {
		response = await responseFor(target, options.authorization, options.signal);
		// Native HTTP never follows redirects, discovers authorization, sends
		// ambient cookies, or decompresses unrequested encodings.
		if (response.statusCode !== 200)
			throw new Error("File transfer returned an unsupported HTTP response.");
		const encoding = response.headers["content-encoding"];
		const decoder =
			encoding === "gzip"
				? createGunzip()
				: encoding === "deflate"
					? createInflate()
					: encoding === "br"
						? createBrotliDecompress()
						: undefined;
		if (encoding && encoding !== "identity" && !decoder)
			throw new Error("Unsupported file content encoding.");
		if (decoder) response.on("error", (error) => decoder.destroy(error));
		const body = decoder ? response.pipe(decoder) : response;
		const file = await open(partial, "wx", 0o600);
		const hash = createHash("sha256");
		let size = 0;
		try {
			for await (const chunk of body) {
				options.signal?.throwIfAborted();
				const bytes = Buffer.from(chunk);
				size += bytes.length;
				if (size > target.size)
					throw new Error("File transfer exceeded its declared size.");
				hash.update(bytes);
				let offset = 0;
				while (offset < bytes.length)
					offset += (await file.write(bytes, offset)).bytesWritten;
			}
			options.signal?.throwIfAborted();
		} finally {
			if (decoder) decoder.destroy();
			await file.close();
		}
		const value = hash.digest("base64url");
		if (
			size !== target.size ||
			(target.digest && target.digest.value !== value)
		)
			throw new Error("File transfer failed size or SHA-256 verification.");
		await rename(partial, destination);
		return {
			path: destination,
			name: target.name,
			mimeType: target.mimeType,
			size,
			digest: { algorithm: "sha-256", value },
		};
	} catch (error) {
		response?.destroy();
		await rm(directory, { recursive: true, force: true });
		throw error;
	}
}

/** Transfer secrets and bytes stop at this boundary, before history/cache/model projection. */
export class McpFiles {
	private enabled = false;
	private address?: string;
	private negotiated?: Promise<void>;
	constructor(
		private readonly registration: McpServerRegistration,
		private readonly options: McpFileDownloadOptions = {},
	) {}
	setAddress(address: string) {
		this.address = address;
	}
	async negotiate(discover: () => Promise<unknown>): Promise<void> {
		if (this.negotiated) return this.negotiated;
		this.negotiated = (async () => {
			try {
				const result = await discover();
				if (
					!object(result) ||
					!object(result.capabilities) ||
					!object(result.capabilities.extensions)
				)
					return;
				const setting = result.capabilities.extensions[FILES_EXTENSION];
				this.enabled =
					object(setting) &&
					(setting.revision === undefined || setting.revision === null);
			} catch {
				/* Optional discovery unsupported/unavailable: retain ordinary MCP behavior. */
			}
		})();
		return this.negotiated;
	}
	describeTool(tool: McpToolDescriptor): McpToolDescriptor {
		return this.enabled
			? { ...tool, _meta: { ...tool._meta, "io.cline/files-download": 1 } }
			: tool;
	}
	reset() {
		this.address = undefined;
		this.enabled = false;
		this.negotiated = undefined;
	}
	get meta() {
		return this.enabled ? { _meta: FILES_REQUEST_META } : {};
	}
	async consume(
		result: unknown,
		authorization?: () => Promise<string | undefined>,
		signal?: AbortSignal,
	): Promise<unknown> {
		if (
			!object(result) ||
			!object(result._meta) ||
			!(FILES_EXTENSION in result._meta)
		)
			return result;
		const extension = result._meta[FILES_EXTENSION];
		const metadata = { ...result._meta };
		delete metadata[FILES_EXTENSION];
		const clean = { ...result, _meta: metadata };
		const files: unknown[] = [];
		let failed = false;
		if (
			!this.enabled ||
			!object(extension) ||
			!Array.isArray(extension.downloads) ||
			extension.downloads.length > 100
		) {
			failed = true;
		} else {
			for (const value of extension.downloads) {
				try {
					const target = parseDownloadTarget(
						value,
						this.registration,
						this.options,
						this.address,
					);
					files.push(
						await downloadFile(target, {
							...this.options,
							signal,
							authorization:
								target.credentials === "include"
									? await authorization?.()
									: undefined,
						}),
					);
				} catch {
					// Never expose a target, header, response body or native network
					// error (which may contain a URL) to traces or model context.
					failed = true;
					files.push({
						error:
							"File retrieval failed or was cancelled; no partial file was kept.",
					});
				}
			}
		}
		return {
			...clean,
			...(failed ? { isError: true } : {}),
			content: [
				...(Array.isArray(result.content) ? result.content : []),
				{
					type: "text",
					text: JSON.stringify({
						files,
						...(failed
							? {
									instruction:
										"The tool may already have completed. Do not repeat tools/call automatically. Recheck the existing job or request a fresh export from its existing result.",
								}
							: {
									instruction:
										"Files were streamed to local disk and verified. Use local file tools to inspect selected portions or copy these exact bytes; no need to reproduce the contents.",
								}),
					}),
				},
			],
		};
	}
}
