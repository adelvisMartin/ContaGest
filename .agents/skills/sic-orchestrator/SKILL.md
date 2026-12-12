---
name: sic-orchestrator
description: Route ContaGest SIC work through the existing ERP ticket workflow and its evidence requirements.
---

Read AGENTS.md and docs/sic/ENGINEERING.md first. Confirm ticket, scope, HEAD, contracts, tests and CI. Use `scripts/agent-ticket-router.mjs` and follow `contagest-erp-orchestrator`. Preserve the 2–4 ACTIVE skills selected by Agent System v3 and all required specialists. Never start a second router.

For a material change assign one writer and independent read-only review where available. Consult the [existing advisory mapping](../../../docs/AGENT_SKILLS_AND_MCP.md#everything-claude-code-ecc) after routing. Use only the relevant pinned Markdown when available. No plugin, hooks, new permissions, production data or SOURCE access.

Trace the affected flow. Preserve ledger balance, tenant boundaries, dated fiscal authority, monetary precision and atomicity when relevant. Use isolated PostgreSQL for persistence and verify real UI at required viewports for visual changes. Review the diff, negative cases and acceptance evidence at the exact SHA. Stop on failed required gates. Report unexecuted reviews and tests honestly.
