import {
	applyLocalModelProfile,
	COMPACTION_MODEL_PROFILE_ID,
	DEFAULT_COMPACTION_BUFFER_TOKENS,
	DEFAULT_NATIVE_COMPACTION_BUFFER_TOKENS,
	LOCAL_MODEL_PROFILE_LABELS,
	type LocalInferenceOverrideField,
	type LocalInferenceSettings,
	type LocalModelBudget,
	type LocalModelProfileId,
	LocalModelProfileIdSchema,
	localInferenceUserOverrides,
	resolveLocalInferenceSettings,
	resolveLocalModelBudget,
} from "@cline/shared"
import type { ProviderConfigResponse } from "@shared/proto/cline/models"
import { type CSSProperties, useEffect, useState } from "react"

const samplingFields = [
	["temperature", "Temperature"],
	["topP", "Top P"],
	["topK", "Top K"],
	["minP", "Min P"],
	["repeatPenalty", "Repeat penalty"],
	["presencePenalty", "Presence penalty"],
	["frequencyPenalty", "Frequency penalty"],
] as const
const grid: CSSProperties = {
	display: "grid",
	gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, max(145px, calc(50% - 8px))), 1fr))",
	gap: "12px 16px",
}
const inputStyle: CSSProperties = {
	width: "100%",
	minWidth: 0,
	boxSizing: "border-box",
	color: "var(--vscode-input-foreground)",
	background: "var(--vscode-input-background)",
	border: "1px solid var(--vscode-input-border)",
	padding: 6,
}
const hint: CSSProperties = { color: "var(--vscode-descriptionForeground)", fontSize: 12, margin: "6px 0 12px" }
const format = (value: number) => Math.floor(value).toLocaleString()

function ContextBreakdown({ budget }: { budget: LocalModelBudget }) {
	const parts = [
		{ label: "Tools & instructions (estimate)", tokens: budget.overheadTokens, color: "#64748b" },
		{ label: "Summarized history (output allowance)", tokens: budget.summaryTokens, color: "#a78bfa" },
		{ label: "Raw recent history (estimate)", tokens: budget.recentTokens, color: "#2dd4bf" },
		{ label: "Next normal output (including thinking)", tokens: budget.maxOutputTokens, color: "#fb923c" },
		{ label: "Counting margin + boundary", tokens: budget.marginTokens + budget.boundaryTokens, color: "#f472b6" },
		{ label: "Minimum iteration reserve", tokens: budget.iterationReserveTokens, color: "#2563eb" },
		{ label: "Additional iteration space", tokens: budget.growthTokens - budget.iterationReserveTokens, color: "#60a5fa" },
	]
	return (
		<section aria-label="Context budget breakdown" style={{ marginTop: 16 }}>
			<h4 style={{ marginBottom: 8 }}>Context budget breakdown</h4>
			<div
				aria-label="Estimated allocation of maximum context"
				role="img"
				style={{ display: "flex", height: 12, overflow: "hidden", borderRadius: 3, marginBottom: 10 }}>
				{parts.map((part) => (
					<div
						key={part.label}
						style={{ width: `${(part.tokens / budget.contextWindow) * 100}%`, background: part.color }}
						title={`${part.label}: ${format(part.tokens)} tokens`}
					/>
				))}
			</div>
			<dl style={{ display: "grid", gridTemplateColumns: "minmax(0, 1fr) auto", gap: "5px 12px", margin: 0 }}>
				{parts.map((part) => (
					<div key={part.label} style={{ display: "contents" }}>
						<dt>{part.label}</dt>
						<dd style={{ margin: 0, fontVariantNumeric: "tabular-nums" }}>{format(part.tokens)}</dd>
					</div>
				))}
				<div style={{ display: "contents", fontWeight: 600 }}>
					<dt>Compaction target subtotal</dt>
					<dd style={{ margin: 0 }}>{format(budget.targetTokens)}</dd>
				</div>
				<div style={{ display: "contents", fontWeight: 600 }}>
					<dt>Total iteration space</dt>
					<dd style={{ margin: 0 }}>{format(budget.growthTokens)}</dd>
				</div>
				<div style={{ display: "contents", fontWeight: 600 }}>
					<dt>Compaction trigger (input)</dt>
					<dd style={{ margin: 0 }}>{format(budget.inputCapTokens)}</dd>
				</div>
				<div style={{ display: "contents", fontWeight: 600 }}>
					<dt>Hard compaction cap</dt>
					<dd style={{ margin: 0 }}>{format(budget.hardCapTokens)}</dd>
				</div>
				<div style={{ display: "contents", fontWeight: 600 }}>
					<dt>Maximum context size</dt>
					<dd style={{ margin: 0 }}>{format(budget.contextWindow)}</dd>
				</div>
			</dl>
			{budget.targetTokens < budget.overheadTokens + budget.summaryTokens && (
				<p role="status">
					This target leaves no raw recent history under the 10K overhead estimate. Increase the target or reduce the
					summary budget.
				</p>
			)}
		</section>
	)
}

export function LocalInferenceSettingsForm({
	config,
	selectedModelId,
	write,
}: {
	config: ProviderConfigResponse | undefined
	selectedModelId: string
	write: (patch: {
		localInferenceJson?: string
		localInferenceModelId: string
		localInferenceScope: string
		localInferenceProfile?: string
	}) => Promise<unknown>
}) {
	const [settings, setSettings] = useState<LocalInferenceSettings>({})
	const [error, setError] = useState<string>()
	const [saving, setSaving] = useState(false)
	const [fieldDrafts, setFieldDrafts] = useState<Partial<Record<LocalInferenceOverrideField, string>>>({})
	// biome-ignore lint/correctness/useExhaustiveDependencies: Reset drafts/errors on server/model changes even if JSON is identical.
	useEffect(() => {
		setSettings(config?.localInferenceJson ? JSON.parse(config.localInferenceJson) : {})
		setError(undefined)
		setFieldDrafts({})
	}, [config?.localInferenceJson, config?.localInferenceModelId, config?.localInferenceScope, config?.localInferenceProfile])
	const estimated = ["ollama", "lmstudio", "litellm", "openai", "openai-compatible", "anthropic-compatible"].includes(
		config?.providerId ?? "",
	)
	const generic = ["lmstudio", "litellm", "openai", "openai-compatible"].includes(config?.providerId ?? "")
	const messagesCompatible = config?.providerId === "anthropic-compatible"
	const disabled = saving || !config?.localInferenceModelId || config.localInferenceModelId !== selectedModelId
	const profile = LocalModelProfileIdSchema.parse(config?.localInferenceProfile ?? "default")
	const thinkingLocked = profile === COMPACTION_MODEL_PROFILE_ID
	const effective = resolveLocalInferenceSettings(
		applyLocalModelProfile({ ...(estimated ? { inputTokenCounting: false } : {}), ...settings }, profile),
	)
	const editedFields = localInferenceUserOverrides(settings)
	const active = (key: LocalInferenceOverrideField) =>
		!(settings.disabledOverrides ?? []).includes(key) &&
		(editedFields.includes(key) ||
			(key.startsWith("compaction.") &&
				settings.compaction?.[key.slice(11) as keyof NonNullable<LocalInferenceSettings["compaction"]>] !== undefined))
	let budget: LocalModelBudget | undefined
	let budgetError: string | undefined
	try {
		budget = resolveLocalModelBudget({ ...(estimated ? { inputTokenCounting: false } : {}), ...settings })
		if (
			effective.supportsReasoning !== false &&
			effective.thinking !== false &&
			effective.thinkingBudgetTokens &&
			effective.thinkingBudgetTokens >= budget.maxOutputTokens
		)
			throw new Error("Thinking must leave room for the answer within normal output tokens.")
	} catch (e) {
		budgetError = e instanceof Error ? e.message : String(e)
	}
	const save = async (next: LocalInferenceSettings) => {
		if (disabled || !config?.localInferenceModelId) return
		setError(undefined)
		try {
			next = applyLocalModelProfile({ ...(estimated ? { inputTokenCounting: false } : {}), ...next }, profile)
			resolveLocalModelBudget(next)
			setSaving(true)
			await write({
				localInferenceJson: JSON.stringify(next),
				localInferenceProfile: profile,
				localInferenceModelId: config.localInferenceModelId,
				localInferenceScope: config.localInferenceScope ?? "",
			})
		} catch (e) {
			setError(e instanceof Error ? e.message : String(e))
		} finally {
			setSaving(false)
		}
	}
	const activateProfile = async (selected: LocalModelProfileId) => {
		if (disabled || selected === profile || !config?.localInferenceModelId) return
		setError(undefined)
		setSaving(true)
		try {
			const scope = {
				localInferenceModelId: config.localInferenceModelId,
				localInferenceScope: config.localInferenceScope ?? "",
			}
			if (Object.keys(fieldDrafts).length) {
				resolveLocalModelBudget(settings)
				await write({ ...scope, localInferenceJson: JSON.stringify(settings), localInferenceProfile: profile })
			}
			await write({ ...scope, localInferenceProfile: selected })
			setFieldDrafts({})
		} catch (e) {
			setError(e instanceof Error ? e.message : String(e))
		} finally {
			setSaving(false)
		}
	}
	const mark = (next: LocalInferenceSettings, key: LocalInferenceOverrideField, enabled = true): LocalInferenceSettings => {
		const fields = new Set(editedFields)
		const inactive = new Set(next.disabledOverrides ?? [])
		if (enabled) {
			fields.add(key)
			inactive.delete(key)
		} else fields.delete(key)
		return { ...next, userOverrides: [...fields], disabledOverrides: [...inactive] }
	}
	const commitField = (key: LocalInferenceOverrideField) => {
		if (fieldDrafts[key] === undefined) return
		setFieldDrafts((drafts) => {
			const next = { ...drafts }
			delete next[key]
			return next
		})
		void save(settings)
	}
	const numeric = (key: LocalInferenceOverrideField, label: string, value: number | undefined, caption?: string) => {
		const custom = active(key)
		return (
			<label key={key} style={{ display: "grid", gap: 4, alignContent: "start", minWidth: 0 }}>
				<input
					aria-label={label}
					disabled={disabled || (thinkingLocked && key === "thinkingBudgetTokens")}
					onBlur={() => commitField(key)}
					onChange={(event) => {
						const text = event.target.value
						setFieldDrafts((drafts) => ({ ...drafts, [key]: text }))
						const value = text === "" ? undefined : Number(text)
						const restoreDefault =
							value === undefined &&
							(key === "contextWindow" || key === "maxOutputTokens" || key.startsWith("compaction."))
						// Clearing a budget restores its default while retaining the old
						// number in storage; the next explicit edit activates its new value.
						const next = restoreDefault
							? { ...settings, disabledOverrides: [...new Set([...(settings.disabledOverrides ?? []), key])] }
							: key.startsWith("compaction.")
								? { ...settings, compaction: { ...settings.compaction, [key.slice(11)]: value } }
								: { ...settings, [key]: value }
						setSettings(mark(next, key, value !== undefined))
					}}
					placeholder={key === "contextWindow" ? "Required" : "Server default"}
					step={samplingFields.some(([field]) => field === key) ? "any" : "1"}
					style={{
						...inputStyle,
						color: custom ? "var(--vscode-input-foreground)" : "var(--vscode-descriptionForeground)",
						fontStyle: custom ? "normal" : "italic",
					}}
					type="number"
					value={fieldDrafts[key] ?? value ?? ""}
				/>
				<span>{caption ?? label}</span>
			</label>
		)
	}
	const select = (
		key: "supportsVision" | "supportsTools" | "supportsReasoning" | "thinking" | "preserveThinking" | "useServerTokenCounter",
		label: string,
	) => (
		<label key={key} style={{ display: "grid", gap: 4 }}>
			<select
				aria-label={label}
				disabled={disabled || (thinkingLocked && key === "thinking")}
				onChange={(event) => {
					const next = mark(
						{ ...settings, [key]: event.target.value === "" ? undefined : event.target.value === "true" },
						key,
						event.target.value !== "",
					)
					setSettings(next)
					void save(next)
				}}
				style={{
					...inputStyle,
					fontStyle: active(key) ? "normal" : "italic",
					color: active(key) ? "var(--vscode-input-foreground)" : "var(--vscode-descriptionForeground)",
				}}
				value={effective[key] === undefined ? "" : String(effective[key])}>
				<option value="">Server default / unknown</option>
				<option value="true">{key === "thinking" || key === "preserveThinking" ? "On" : "Supported"}</option>
				<option value="false">{key === "thinking" || key === "preserveThinking" ? "Off" : "Unsupported"}</option>
			</select>
			<span>{label}</span>
		</label>
	)
	return (
		<fieldset disabled={disabled} style={{ border: "none", padding: 0, marginTop: 16, minWidth: 0 }}>
			<legend style={{ fontWeight: 600 }}>Model context & compaction</legend>
			<div
				aria-label="Model profiles"
				role="group"
				style={{ display: "flex", flexWrap: "wrap", gap: 8, margin: "8px 0 12px" }}>
				{(
					[
						["default", "Default"],
						["p1", "Profile 1"],
						["p2", LOCAL_MODEL_PROFILE_LABELS.p2],
					] as const
				).map(([id, label]) => (
					<button
						aria-pressed={profile === id}
						disabled={disabled || profile === id}
						key={id}
						onClick={() => void activateProfile(id)}
						onMouseDown={(event) => event.preventDefault()}
						style={{
							flex: "1 1 100px",
							padding: "6px 8px",
							cursor: "pointer",
							border: "1px solid var(--vscode-button-border, transparent)",
							background:
								profile === id ? "var(--vscode-button-background)" : "var(--vscode-button-secondaryBackground)",
							color:
								profile === id ? "var(--vscode-button-foreground)" : "var(--vscode-button-secondaryForeground)",
						}}
						title={
							id === "default"
								? "Use this model's Default settings"
								: "Activate saved settings; first use copies Default"
						}
						type="button">
						{label}
					</button>
				))}
			</div>
			{thinkingLocked && (
				<p style={hint}>
					Thinking is always off in this profile. Compaction uses it automatically; you can also select it for normal
					conversation.
				</p>
			)}
			<p style={hint}>Grey italic: server/calculated defaults. Normal: your overrides. Clear a value to use its default.</p>
			<div style={grid}>
				{numeric("contextWindow", "Maximum context size (tokens)", effective.contextWindow)}
				{numeric("maxOutputTokens", "Normal output tokens (including thinking)", effective.maxOutputTokens)}
				{numeric(
					"compaction.targetTokens",
					"Compaction: Target Tokens",
					effective.compaction?.targetTokens ?? budget?.targetTokens,
				)}
				{numeric(
					"compaction.summaryTokens",
					"Compaction: Summarized History Budget",
					effective.compaction?.summaryTokens ?? budget?.summaryTokens,
				)}
			</div>
			{budget && <ContextBreakdown budget={budget} />}
			<details style={{ marginTop: 16 }}>
				<summary style={{ cursor: "pointer", fontWeight: 600 }}>Advanced settings</summary>
				{effective.supportsReasoning !== false && (
					<>
						<h4>Thinking for normal conversation</h4>
						<div style={grid}>
							{select("thinking", "Thinking")}
							{config?.providerId !== "ollama" &&
								numeric("thinkingBudgetTokens", "Thinking token budget", effective.thinkingBudgetTokens)}
							{config?.providerId !== "seppia" && (
								<label style={{ display: "grid", gap: 4 }}>
									<input
										aria-label="Reasoning effort"
										disabled={disabled || thinkingLocked}
										onBlur={() => commitField("reasoningEffort")}
										onChange={(event) => {
											const value = event.target.value
											setFieldDrafts((drafts) => ({ ...drafts, reasoningEffort: value }))
											setSettings(
												mark(
													{ ...settings, reasoningEffort: value || undefined },
													"reasoningEffort",
													!!value,
												),
											)
										}}
										placeholder="Server default"
										style={{
											...inputStyle,
											fontStyle: active("reasoningEffort") ? "normal" : "italic",
											color: active("reasoningEffort")
												? "var(--vscode-input-foreground)"
												: "var(--vscode-descriptionForeground)",
										}}
										value={effective.reasoningEffort ?? ""}
									/>
									<span>Reasoning effort</span>
								</label>
							)}
						</div>
						<p style={hint}>Thinking consumes part of normal output. Compaction summaries request thinking off.</p>
					</>
				)}
				{config?.providerId === "ollama" && (
					<p style={hint}>
						Ollama supports thinking on/off and model-specific effort levels, but has no thinking token budget. Some
						models cannot disable thinking; Ollama uses their lowest supported level.
					</p>
				)}
				{config?.providerId === "litellm" && (
					<>
						<div style={grid}>{select("useServerTokenCounter", "LiteLLM server token counter")}</div>
						<p style={hint}>
							Uses /utils/token_counter for complete messages and tools. LiteLLM can estimate counts; conservative
							margins remain enabled. A failed declared counter stops the request.
						</p>
					</>
				)}
				{config?.providerId === "ninfer" && (
					<div style={grid}>{select("preserveThinking", "Preserve thinking history")}</div>
				)}
				{(generic || messagesCompatible) && (
					<>
						<h4>Provider-specific reasoning transport</h4>
						<p style={hint}>
							Choose the reasoning fields your server accepts for this endpoint.
							{messagesCompatible
								? " The thinking format uses Messages thinking.budget_tokens and supports adaptive thinking. The reasoning-effort format uses output_config.effort."
								: " The thinking format requires a token budget when enabled. The reasoning-effort format requires an effort."}
						</p>
						{effective.reasoningFormat === "reasoning-max-tokens" && (
							<p style={hint}>
								Sends reasoning.max_tokens or reasoning.effort. Choose a token budget or an effort, not both.
								OpenRouter may translate token budgets to effort levels for models without a hard token cap.
							</p>
						)}
						<div style={grid}>
							{(
								[
									[
										"reasoningFormat",
										"Thinking request format",
										messagesCompatible
											? ["thinking", "reasoning-effort", "none"]
											: ["chat-template", "thinking", "reasoning-effort", "reasoning-max-tokens", "none"],
									],
									[
										"thinkingBudgetField",
										"Thinking budget field",
										["none", "thinking_budget", "thinking_token_budget", "reasoning_budget_tokens"],
									],
								] as const
							)
								.filter(([key]) => !messagesCompatible || key === "reasoningFormat")
								.map(([key, label, values]) => (
									<label key={key}>
										<select
											aria-label={label}
											disabled={
												disabled ||
												(key === "thinkingBudgetField" &&
													effective.reasoningFormat === "reasoning-max-tokens")
											}
											onChange={(event) => {
												const next = mark({ ...settings, [key]: event.target.value }, key)
												setSettings(next)
												void save(next)
											}}
											style={inputStyle}
											value={
												effective[key] ??
												(key === "reasoningFormat"
													? messagesCompatible || config?.providerId === "litellm"
														? "thinking"
														: "chat-template"
													: "none")
											}>
											{values.map((value) => (
												<option key={value} value={value}>
													{value === "reasoning-max-tokens"
														? "reasoning.max_tokens"
														: messagesCompatible && value === "thinking"
															? "thinking.budget_tokens"
															: messagesCompatible && value === "reasoning-effort"
																? "output_config.effort"
																: value}
												</option>
											))}
										</select>
										<span>{label}</span>
									</label>
								))}
						</div>
					</>
				)}
				<h4>Counting margin</h4>
				{numeric(
					"compaction.bufferTokens",
					"Counting margin (tokens)",
					effective.compaction?.bufferTokens ??
						(estimated || effective.inputTokenCounting === false
							? DEFAULT_COMPACTION_BUFFER_TOKENS
							: DEFAULT_NATIVE_COMPACTION_BUFFER_TOKENS),
					estimated || effective.inputTokenCounting === false
						? "Tokens reserved in case the server counts more input than the local estimate. Default: 2,048."
						: "Adjustment if preflight and final token counts differ.",
				)}
				<h4>Sampling & penalties</h4>
				<div style={grid}>
					{samplingFields
						.filter(([key]) => config?.providerId !== "omlx" || ["temperature", "topP", "topK"].includes(key))
						.filter(([key]) =>
							config?.providerId === "anthropic-compatible"
								? ["temperature", "topP", "topK"].includes(key)
								: !["qengine", "ninfer"].includes(config?.providerId ?? "") || key !== "repeatPenalty",
						)
						.map(([key, label]) => numeric(key, label, effective[key]))}
				</div>
				<h4 style={{ marginTop: 32 }}>Model capabilities</h4>
				<div style={grid}>
					{select("supportsVision", "Image inputs")}
					{select("supportsTools", "Tool calling")}
					{select("supportsReasoning", "Reasoning support")}
				</div>
			</details>
			<p style={hint}>
				Input counting:{" "}
				{effective.inputTokenCounting === false
					? "estimated; 2,048 tokens per image. Estimation can trigger compaction earlier."
					: "native preflight; counting errors stop the request."}
			</p>
			{(error ?? budgetError) && (
				<p role="alert" style={{ color: "var(--vscode-errorForeground)" }}>
					{error ?? budgetError}
				</p>
			)}
		</fieldset>
	)
}
