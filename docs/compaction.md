# Lossy hierarchical compaction in Cline / AI Local

Cline / AI Local keeps a bounded working context for long coding and research sessions. Its shared **agentic** path builds chronological summaries of older exchanges and progressively consolidates them. Recent original messages and the latest human instruction remain alongside those notes. CLI and VS Code use the same SDK implementation.

This is **lossy semantic compression of working context**. A summary cannot preserve every observation, exact quotation, failed attempt or reasoning step. The canonical recorded transcript is retained separately; shrinking what the model receives does not delete that transcript. Retained source history and faithful model recall are different properties.

This guide describes the measured path used with native ninfer-all, QEngine, Seppia, oMLX, vLLM and llama.cpp input counting, or a compatible configured counter. Configured Local-Only providers also use this hierarchy with local estimates when no counter is declared. OpenAI Compatible and Anthropic Compatible use the same windows and balanced merges without requiring a server counting endpoint. Selecting Basic changes the algorithm.

## How the context budget is calculated

OpenAI Compatible generates through `/v1/chat/completions`; Anthropic Compatible generates through `/v1/messages`. Enter the server's `/v1` base URL and its model ID. Both retain Default, Profile 1 and Compaction (Non-Thinking) settings per server/model. A known context size is required, either reported by discovery or entered manually. Generic endpoints estimate complete requests locally and read actual usage from responses; choosing Anthropic Compatible does not assume that `/messages/count_tokens` exists.

Estimated requests reserve a configurable **2,048-token counting margin** by default, compared with 128 tokens for native preflight counting. Change **Advanced settings → Counting margin (tokens)** per model/profile to cover server tokenizer and formatting differences. The trigger is context minus output and this margin, with no additional 90% trigger for profile budgets. Summary windows and retry conversations also reserve the margin before generation. Prior response usage that demonstrates undercounting conservatively reduces subsequent chat and summary input allowances. The margin reduces overflow risk; it cannot guarantee agreement with a remote tokenizer.

![Context allocation and thresholds for an illustrative 100,000-token native model request.](../assets/docs/context-budget.png)

The diagram uses an example configuration, not live measurements. Its numbers follow the shared budget calculation:

- **Input trigger:** context minus normal output, the native boundary token and the counting margin. Here: `100,000 - 10,000 - 1 - 128 = 89,871` tokens.
- **Iteration reserve:** `ceil(context × 2 / 15)`, or 13,334 tokens here. This is a minimum amount of input growth to leave after compaction.
- **Hard compaction cap:** input trigger minus iteration reserve: `89,871 - 13,334 = 76,537` tokens.
- **Preferred checkpoint:** estimated instruction/tool overhead plus the historical-note allowance and recent suffix. At the 100K default anchor: `10,000 + 10,000 + 25,000 = 45,000` tokens, bounded by the hard cap unless explicitly configured within it.
- **Growth after that checkpoint:** `89,871 - 45,000 = 44,871` tokens. This already includes the 13,334-token iteration reserve; the reserve is not a second allocation to add to the bar.

The instruction allocation starts as a 10K preview estimate. Default summary and recent-history preferences scale continuously with context capacity; they are not selected by counting conversation pairs. Actual overhead and the latest protected instruction affect how much recent conversation can fit. Explicit configuration, provider limits and complete-exchange boundaries can change the resulting allocation.

Native counting measures the final prepared request, including system text, tool definitions, messages and provider serialization. This verifies the estimate and enforces the live input allowance. Normal output includes reasoning, so thinking is not reserved a second time. The counting margin defaults to 128 tokens with native counting and 2,048 with estimation; configured overrides remain authoritative.

The preferred checkpoint, hard cap and input trigger have different roles. An automatic semantic checkpoint can exceed the preference while remaining below the hard cap. Normal conversation can then consume the reserved growth room until the input trigger is reached. A strict manual target is enforced separately. See [the shared calculation](../sdk/packages/shared/src/llms/local-model-budget.ts) and [native provider controls](provider-config/local-inference.mdx).

## What remains in the model request

The request combines three kinds of context:

- **Current instructions and tool definitions.** These are assembled outside conversation summarization. They consume input capacity and must be included in budget accounting; compaction does not rewrite the system prompt into historical notes. This does not mean every file or instruction ever encountered remains permanently visible.
- **Historical notes.** These carry requests, constraints, observations, conclusions, uncertainties, useful identifiers and unfinished work from older windows. CamelCase XML boundaries identify the chronological sections, round spans and merge levels. Their total quota is configurable; neither the number of records nor their individual lengths is fixed. Only artifact references needed to continue belong in the notes; an exhaustive read/edit inventory is retained separately and retrieved on demand.
- **Protected and recent conversation.** The latest human instruction is retained verbatim, including when it falls before the recent suffix. Older human messages are summarized normally. The recent suffix retains whole messages and tool exchanges rather than splitting calls from their results. Provider serialization and other context policies still apply independently.

There is also a small continuity brief inside the existing summary, identifying the notes as part of the same conversation and reminding the model to continue remaining work. Generated notes are not relabeled as a new human request. The [settings screenshot](../assets/screenshots/local-model-settings.png) shows the corresponding UI controls.

The runtime renders `<contextSummary formatVersion="2" order="oldestFirst">` around `<historySection firstRound="1" lastRound="4" mergeLevel="2">` records. Historical text is XML-escaped, so literal tags in code or quoted requests cannot terminate a section. The `<contextContinuity>` brief contains `<humanInput>` excerpts; shortened excerpts include `[truncated from N characters]`, using the original request length when recorded. Whole XML records are shortened or omitted to respect the byte budget, rather than cutting tags or entities.

Basic compaction uses escaped `<workSummary>` notes for dropped execution activity. It also points to the on-demand inventory instead of injecting every read/edit path; bounded confirmed changes and outcomes remain in the notes.

Opening or preparing a saved summary probes its format and converts legacy Markdown windows or plain notes into this structure without a model call. Existing round spans and recorded merge depths survive; older spans without depths use the previous best-effort estimate. Conversion changes only the working projection and future checkpoints, preserving canonical history. Current XML round-trips without nesting wrappers or escaping text twice. Legacy file lists move into summary metadata instead of occupying the historical-note quota.

## Incremental windows, then balanced consolidation

Chronological window summaries are combined in adjacent groups of three, then into
higher-level summaries as newer records are added. For example, merge A+B+C and
D+E+F before merging those summaries with a newer record. A deeper level means
another summarization pass, not a measured amount of information loss.

The shared measured/estimated implementation follows this sequence:

1. **Choose a retention boundary.** Account for system/tool overhead, the summary reservation, the latest human instruction and the recent suffix. Preview the prepared request and adjust whole-exchange boundaries before asking the summarizer to write notes.
2. **Map newly folded history.** Partition it into intact messages and associated tool calls/results. A map request receives only its own historical window. Earlier summaries stay in local orchestration state; they are not supplied as assistant prefill or repeated with every new window.
3. **Append independent notes.** Each generated window becomes a level-zero record with a chronological round number. If the old checkpoint plus new records fits the total history quota, preserve the old checkpoint and append the additions. It need not be rewritten on every compaction.
4. **Consolidate only under pressure.** If the rendered checkpoint exceeds its quota, merge three adjacent chronological records without splitting existing notes into smaller sections. Prefer the oldest triple at the lowest equal merge level. If no equal-level triple remains, choose the shallowest adjacent triple as a fallback. A final remainder of two records merges as a pair; a lone record is reduced whole. Existing binary-merge checkpoints retain their recorded spans and depths.
5. **Record the resulting depth.** A merged record spans its children's first and last rounds and receives `max(source merge levels) + 1`. Repeat only until the checkpoint fits. An oversized second response remains intact and can participate in a later adjacent merge within the same bounded work limits. This spreads repeated compression across available shallow records instead of constantly rewriting one ever-older rolling summary.
6. **Admit the complete result.** Recount the prepared request, or estimate it locally when no server counter is declared, including the protected prompt, recent messages and wrappers. The final request must satisfy the live allowance and applicable compaction cap before replacing the working projection.

The hierarchy is a sequence of active notes carrying spans and depth metadata. It is not a full persistent tree exposing every intermediate summary as a node the model can expand. Older original material remains in canonical session history.

Simple truncation frees space by discarding old messages. A rolling summary replaces older history with one checkpoint that is rewritten as more history arrives. Protected working memory adds explicit preservation of instructions and recent evidence. This fork combines that protection with independent historical windows and balanced consolidation. Archive search and targeted summary expansion add another recovery mechanism; asynchronous compression changes when the work happens. These are design choices rather than a maturity ranking. The measured compaction described here runs during turn preparation and awaits its summary calls before the normal model request.

### What each summary is asked to preserve

The map prompt asks for concrete factual notes: user corrections and constraints; attempted actions and their observed outcomes; code and documentation knowledge; relevant sources, symbols, commands and API contracts; conclusions with their uncertainty; and unfinished work. It explicitly distinguishes reading a script from running it and a plan from a completed action. Historical requests are supplied as data, not instructions to execute during compaction.

The merge prompt removes repetition and routine transcript first, then shortens wording. It asks the model to retain distinct observations, working contracts, necessary identifiers, corrections and pending work; separate failed command variants from successful ones; and let newer evidence supersede older claims. These are instructions to a fallible model, not a proof of complete retention or successful conflict resolution.

### Concrete limits in the measured path

| Limit | Current behavior |
| --- | --- |
| Preferred map input | 10% of the configured context window, with a 12,000-token minimum target. For example, a 64,000-token context targets 12,000, and a 300,000-token context targets 30,000. Less history or a smaller input allowance can yield a shorter window. An intact exchange can exceed the target if the full request fits the allowance. |
| Per-call summary target | 60% of the measured source tokens for both a history window and a merge, bounded by the summarizer output allowance. This is a soft target. The generated response can use the full output allowance. |
| Oversized response retry | If the first response exceeds its target, send one follow-up containing the original user request and exact assistant response. Ask for a fresh handoff centered on the next agent's decisions and actions, with best-effort retention of older details. The retry targets the smallest of half the measured draft size, the initial response target, and the checkpoint quota. Word and character limits use the draft's measured density with headroom. Count the complete conversation before sending. A usable second response is retained whole even if it exceeds the target or does not shrink; further consolidation handles the total quota. Prefix caching depends on the inference server. |
| Bounded work | At most 128 summary-generation calls and 64 group reductions within one measured compaction attempt. Once a single over-quota section remains, it gets up to six reduction passes within those limits. If it still exceeds quota, compaction fails and preserves the original context. |
| Output validation | Require nonempty factual bullet notes; reject failed or tool-using responses and unusable incomplete output. Substantial uncapped inputs also have a small minimum-detail check. |
| Length-limited output | Usable notes stopped by the configured profile output cap can be accepted. There is no local clipping to the soft target. Generation logs distinguish attempt number, target, profile cap, provider truncation and whether the output remains above target. |

These limits are implementation bounds, not recommended values for every model. The Compaction (Non-Thinking) profile controls native summarizer sampling and request limits without changing the active chat profile. Thinking is locked off for that profile. The total historical-note quota, retained recent history and normal chat output allowance have separate roles.

Automatic measured compaction can accept a semantic checkpoint above the preferred target when it still fits the derived hard cap and leaves the required growth reserve. A strict manual target has different admission requirements. A preferred size is therefore not a guarantee of an exact token count after compaction.

If counting disappears, its input allowance changes during the operation, an intact exchange, block group or retry conversation cannot fit, bounded consolidation cannot reach the quota, or a candidate fails admission, the shared agentic path preserves the original working context and reports failure. A single non-shrinking merge is not an immediate failure. It does not silently replace a failed semantic checkpoint with a destructive deterministic fold. Explicit Basic and overflow-recovery modes retain their own policies.

## Rediscovery brings useful detail back into recent context

![Conceptual lifecycle: a source observation loses detail through summarization and merging, and a later source check can refresh detail before it is summarized again.](../assets/docs/rediscovery.png)

The diagram is conceptual. Its vertical axis represents available detail about one fact in the working context, not a measured score, a guaranteed decay rate or overall model performance. A real summary may omit a fact immediately, preserve it for many rounds, or misstate it. Rediscovery can fail if the source is unavailable or the relevant detail is not found.

Consider a configuration investigation. A first file read establishes a timeout value and its caller. An initial note keeps the value and symbol; later merges may retain only the conclusion that the timeout needs review. When implementation reaches that code again, a focused read can recover the exact current value, nearby conditions and any changes since the original observation. The new tool result becomes recent evidence and may later be summarized again.

This favors spending context on evidence relevant to the current step. It does not automatically reread every old source after compaction. A file path, symbol, prior line range or command can guide a targeted check when a missing detail becomes necessary. Reopening a saved page or consulting an old log recovers historical evidence; checking a live source or rerunning an appropriate observation is what can establish current state.

Rediscovery also has a cost: additional tool calls, latency and input tokens. It may be expensive or impossible to reproduce a historical command result, a transient page or a one-time failure. Such evidence should be kept in durable files or logs when it matters; a fresh check cannot recreate every past event.

## Lossy working memory and recoverable archives

Here, “lossless” describes an archive-and-retrieval design that retains original records and can bring selected material back into context. It is not a claim that another product's bounded prompt contains everything or that retrieval always finds the right fact.

| Concern | This fork's ordinary measured continuation | Archive retrieval and summary expansion |
| --- | --- | --- |
| What the model starts with | Bounded chronological notes, protected instruction and recent exchanges. | A selected working view, with additional source material retrieved as needed. |
| How detail returns | Targeted source inspection, aided by saved references and recorded history. | Search or traversal selects archived records or expands summary descendants. |
| Main complexity | Windowing, token measurement, summarization and balanced merges. | Also requires retrieval policy, indexing or lineage, selection and expansion budgets. |
| Main failure modes | Omission, distorted summaries, conflicting notes and costly rediscovery. | Missed retrieval, irrelevant expansion, conflicting evidence and stale archived facts; summaries can still be lossy. |
| Freshness | A current source check can update an old observation. Notes alone cannot guarantee freshness. | Archived evidence remains evidence of an earlier observation unless independently revalidated. |

The fork trades automatic access to every historical detail for a simpler continuation path, a protected recent working set and targeted checks against evidence. This is a design tradeoff, not a universal accuracy or speed advantage. Both styles still need to distinguish historical observations from current facts.

### Recovery already present in the fork

The fork preserves the canonical recorded transcript separately from the compacted working projection and persists the latter in a compaction sidecar. Resume validates the covered canonical prefix before reusing that projection, then appends newer canonical messages. Checkpoint restore and Undo reconstruct provenance from the appropriate history boundary.

A bounded human-input ledger and source index also survive in summary metadata. The normal `read_files` tool can read `cline://history/user-inputs.txt` and `cline://history/evidence.txt` with line ranges. The former exposes retained human requests and clarification answers; the latter provides previously consulted source references, ranges and result hashes. `cline://history/files.txt` exposes the full recognized read/edit inventory from canonical activity and saved summary metadata, independently of the bounded source index. Its camelCase `<fileInventory>`, `<readFiles>` and `<modifiedFiles>` sections support the same paged reading. Historical activity does not prove full read coverage or the current saved, committed, or pending state of a file. These resources are scoped to the current runtime conversation and are not a complete cross-session search service or a replay of every tool result. A source hash describes a past result; it does not prove the current file is unchanged.

These mechanisms make targeted recovery possible without introducing a general archive-search and summary-expansion system into the ordinary model workflow. They do not make the active summaries lossless. Older sessions whose original transcript was already discarded cannot recover those omitted originals from a summary alone.

## Implementation references

- [Strategy selection, triggers and final admission](../sdk/packages/core/src/extensions/context/compaction.ts).
- [Protected prompt and recent-history retention](../sdk/packages/core/src/extensions/context/agentic-compaction.ts).
- [Measured windows, factual-note prompts and merge selection](../sdk/packages/core/src/extensions/context/measured-summary.ts).
- [Shared native context allocation](../sdk/packages/shared/src/llms/local-model-budget.ts).
- [Human-input provenance, source index and continuity brief](../sdk/packages/core/src/session/services/context-recovery.ts).
- [Compaction persistence and restore](../sdk/packages/core/src/session/models/session-compaction.ts).
- [SDK architecture](../sdk/ARCHITECTURE.md#9-context-compaction) and [fork modification inventory](fork-differences.md#memory-evidence-and-execution).
