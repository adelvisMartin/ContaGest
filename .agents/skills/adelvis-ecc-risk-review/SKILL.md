---
name: adelvis-ecc-risk-review
description: Review ContaGest tickets for domain correctness, security, regression and release evidence before implementation or PR closure.
---
# ContaGest — ECC risk review
Read AGENTS.md and existing router first; they remain authoritative. Original procedure inspired by [ECC pinned reference](https://github.com/affaan-m/ECC/tree/4adeee6732a12d1540f49a4d50a38ce8c97f9a53) (MIT, Affaan Mustafa). Use installed ECC verification-loop/security-review selectively if available; never blindly run examples or install hooks.

## Route by risk
One writer; independent read-only reviewer for material changes. Domain: ERP multi-tenant: double-entry ledger, tenant/RBAC, tax authority and dated official sources, monetary precision, atomicity, imports and file safety; preserve six CSS owners and product boundaries.
QA: Run repository-declared gates and isolated PostgreSQL when persistence changes; exact SHA, money/tenant negative cases, mobile 360/390/430 and actual UI.
Record ticket, base/head, real commands, failures, acceptance criteria, diff and residual risk.

## MCP policy
GitHub this repo only, read by default; writes only authorized branch/PR. Browser local synthetic fixtures; DB isolated ephemeral only when required and authorized; design read-only on authorized files. No production, secrets, personal data, deployments or new connections. Existing MCP policies take precedence.

## Exit
Exact-SHA CI and negative cases; report VERIFIED/INFERRED/NOT VERIFIED/BLOCKED/OUT OF SCOPE. No bypass or unapproved merge. If plugin not loaded mark NOT VERIFIED.
