# ADR: verificación bancaria de Pago Móvil por tenant (#1423)

Status: proposed, BLOCKED_PROVIDER_CONTRACT. Baseline main e07104a493717bcc13a52a584f8c85dc335d3b36. No live endpoint or credentials verified.

## Decision
Use existing bank/AR reconciliation, not a second ledger. A tenant administrator selects an approved provider and account, supplies bank-issued connection details through secure credential onboarding, and requests sandbox validation. Never fetch arbitrary URLs from a profile. Provider endpoint allowlist belongs to platform administration. Validate TLS, exact scheme/host/path/port, DNS and connection IP, prohibit redirects, restrict worker network egress, bound responses and retries. Store only secret references in tenant data, never tokens in logs or URLs.

## Workflow
Configure -> approved sandbox -> active connection -> request confirmation -> normalized evidence -> deterministic account/amount/currency/reference/date match -> existing reconciliation transaction with unique tenant/account/provider transaction identifier -> audit. Unknown, timeout, ambiguous or reversed transactions remain reviewable, not paid. Do not initiate transfers or debit funds. A webhook, if available in a provider contract, requires authentication, replay protection and deduplication. Polling/recovery must use provider-specific limits.

## Public evidence
- Banesco official API catalogue: https://www.banesco.com/empresas/soluciones-digitales/apis-banesco/
- Banesco payment button and reconciliation: https://www.banesco.com/empresas/soluciones-digitales/boton-de-pagos-banescopagos/
- OWASP SSRF prevention: https://cheatsheetseries.owasp.org/cheatsheets/Server_Side_Request_Forgery_Prevention_Cheat_Sheet.html
- Odoo bank synchronization: https://www.odoo.com/documentation/master/applications/finance/accounting/bank/bank_synchronization.html

Public product pages establish capability, not the bank-specific authentication/schema or merchant's entitlement. Do not infer a universal bank API. No live provider adapter or mock production connector in this ADR.

## Release gates
Approved merchant contract, secret vault/rotation, sandbox proof, real isolated PG17 reconciliation and replay/reversal tests, SSRF and tenant denial tests, accessible browser workflow and exact SHA required checks. Network infrastructure and regulatory applicability require separate verification. No production financial writes.
