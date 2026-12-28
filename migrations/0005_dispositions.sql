-- Phase 5A residual: legacy unavailable-evidence dispositions are separate
-- records (observations themselves stay immutable).
CREATE TABLE IF NOT EXISTS evidence_dispositions(
  observation_id UUID PRIMARY KEY REFERENCES observations(id),
  disposition TEXT NOT NULL CHECK (disposition IN ('available','unavailable_legacy','expired','withheld')),
  reason TEXT, marked_by TEXT NOT NULL, marked_at TIMESTAMPTZ NOT NULL DEFAULT now());
