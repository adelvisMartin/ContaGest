# Workflow inventory and consolidation — issue #654

## Owner and scope

The canonical live workflow source remains `.github/workflows/`. The explicit classification and primary functional owner of each currently observed workflow are versioned in `config/workflow-inventory-v654.json`. The local, read-only inventory auditor is `scripts/workflow-inventory-v654.mjs`.

The baseline snapshot `main@d9b3d9d9f44a5be84d44fdd23740882cbb3c368b` contains **82** YAML workflows: 10 AUTHORITATIVE, 62 ADAPTER, 4 SCHEDULED, 5 PROVIDER_SPECIFIC and 1 TEMPORARY. Classification is an operational ownership decision, **not** proof of successful CI or of an unused workflow.

## Read-only local gates

From a Node 22 checkout of the **candidate SHA**:

```bash
node scripts/workflow-inventory-v654.mjs
node --test tests/workflow_inventory_issue_654.test.mjs
```

The audit rejects unclassified newly-added YAML workflows, entries referring to removed paths, duplicate manifest entries, invalid category/owner/status, missing top-level name/triggers/jobs, and temporary/superseded retirement without consumer proof. The emitted JSON includes triggers, job IDs/check names, declared permissions, dependencies and artifact retention when parsable.

This is a deliberately low-noise, deterministic static parser for repository conventions. It does **not** replace full YAML parsing, executing the jobs, checking GitHub branch-protection rulesets, security assessment of third-party Actions, or end-to-end browser/PostgreSQL validation. A warning is not a PASS; missing explicit permissions and temporary owners must be reviewed.

## Deferred retirement / safety

The file `.github/workflows/temp-typecheck-repair.yml` contains a temporary, branch-specific GitHub Actions bot commit-and-push repair. It remains `TEMPORARY / REVIEW_REQUIRED`. Do **not** delete it just because its target branch may be old. Before removal, check branch/PR activity, uses/consumers, workflow invocations, required status check names, GitHub rulesets and the active HEAD. Record consumer-proof and rollback.

Preserve scheduled work, browser projects, PostgreSQL fixture isolation, artifact-retention intent and provider-exclusive jobs. Changes to shared gates should go through existing local script owners (#630/#632/#640), not through additional copy-pasted YAML logic. Consolidation beyond this inventory requires explicit source evidence and its own characterisation run.

## Exact-SHA evidence status

The new deterministic Node fixtures were executed in an isolated local directory before GitHub publication. Full repository checkout, lint/typecheck/build, browser/DB suites and the remote exact-SHA pipeline have **NOT** been verified for this branch. They must not be relabeled PASS. Keep #654 OPEN until redundant workflows are proved unconsumed and safely retired, reusable steps are consolidated, rulesets/check names are reconciled and candidate-specific validation is recorded.

## #1410 — Historical repair write authority removed (2026-12-15 UTC)

Baseline `66ba63fa99465a7272682d16f265cb5a3d0fe470`. The original branch `fix/toolchain-lock-v26-finalize` remains at `fda346c0d4f928ee5f1b7393ca9da4d02f5e5cf0`; its PR #220 merged on 2026-09-03 and that commit is an ancestor of this baseline. The typed account narrowing is already present in `backend/src/modules/imports/imports.routes.ts` (lines 167–170). Run 49428362567 reports failure with no jobs returned by the connector; its root cause remains unknown.

Keep the historical workflow name, trigger, branch restriction, job identifier and TEMPORARY/REVIEW_REQUIRED inventory entry. Replace its privileged commit-and-push operation with a read-only, exact-head verification of the already reviewed source repair. The verifier is deliberately narrow; it does not replace canonical TypeScript or application QA. If the repair is missing, duplicated or obsolete code remains, fail closed without editing files. The checkout does not persist credentials.

Consumer review: branch protection summary reports required-status enforcement off and empty contexts; visible rulesets are empty, historical PR #220 is closed and code search returned no consumers (search completeness is not established). The detailed required-status endpoint returned HTTP 403. Removal of the workflow is deferred until authorized consumer and protection review is complete.

Evidence before publication: exact baseline blobs reconstructed for workflow and test suite; Node 22.16.0 RED on missing read-only permission, then 8/8 focused tests PASS (seven source verification fixtures in the new test), syntax and YAML structure PASS. Full local suite: 8 PASS, 1 FAIL because the full inventory manifest was absent from the partial checkout. Full Git checkout blocked by DNS; native ticket router CLI, npm ci, global lint/typecheck/build, PostgreSQL and browser gates not executed locally. The router source and exact configuration were evaluated with read-only JS adapters for risk routing; this is not native CLI execution. No canonical gate, product code, deployment setting or database was changed. Rollback: revert this PR; restoring the old workflow would restore write authority and requires separate review. No deployment authorized. Keep #1410 open until its material exact-SHA gates and independent review are complete.
