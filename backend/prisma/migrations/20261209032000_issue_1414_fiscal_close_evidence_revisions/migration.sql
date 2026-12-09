-- #1414: one immutable historical evidence row per successful close cycle.
-- Existing rows are revision 1. Never edit the deployed #561 migration.
BEGIN;
ALTER TABLE public."FiscalCloseEvidence"
  ADD COLUMN "closeRevision" integer NOT NULL DEFAULT 1
  CHECK ("closeRevision" > 0);
ALTER TABLE public."FiscalCloseEvidence"
  ADD CONSTRAINT "FiscalCloseEvidence_period_revision_key"
  UNIQUE ("tenantId", "period", "module", "closingPeriodId", "closeRevision");
ALTER TABLE public."FiscalCloseEvidence"
  DROP CONSTRAINT "FiscalCloseEvidence_period_once_key";
COMMIT;
