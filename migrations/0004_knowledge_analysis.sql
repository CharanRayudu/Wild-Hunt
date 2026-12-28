-- Phase 5A: governed knowledge + offline analysis (read-only over evidence).
-- Distinct concepts: observations (authoritative), reviews (human decisions),
-- interpretations (model output), knowledge (approved persistent), analysis
-- runs (historical records). Knowledge has provenance, versions, approval,
-- engagement isolation and revocation.
ALTER TABLE observations ADD COLUMN IF NOT EXISTS evidence_disposition TEXT NOT NULL DEFAULT 'available';

CREATE TABLE IF NOT EXISTS knowledge_items(
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  engagement_id UUID NOT NULL REFERENCES engagements(id),
  title TEXT NOT NULL, body TEXT NOT NULL, category TEXT NOT NULL DEFAULT 'interpretation_guidance',
  provenance_type TEXT NOT NULL, source_refs JSONB NOT NULL DEFAULT '[]',
  version INT NOT NULL DEFAULT 1,
  approval_status TEXT NOT NULL DEFAULT 'proposed' CHECK (approval_status IN ('proposed','approved','rejected','revoked','expired')),
  created_by TEXT NOT NULL, approved_by TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(), updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  revoked_at TIMESTAMPTZ, revocation_reason TEXT, expires_at TIMESTAMPTZ,
  supersedes_id UUID REFERENCES knowledge_items(id));
CREATE TABLE IF NOT EXISTS knowledge_versions(
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(), knowledge_id UUID NOT NULL REFERENCES knowledge_items(id),
  version INT NOT NULL, body TEXT NOT NULL, changed_by TEXT NOT NULL, change_reason TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(), UNIQUE(knowledge_id, version));
CREATE TABLE IF NOT EXISTS analysis_runs(
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(), engagement_id UUID NOT NULL REFERENCES engagements(id),
  observation_ids JSONB NOT NULL DEFAULT '[]', model_name TEXT NOT NULL, model_config JSONB NOT NULL DEFAULT '{}',
  knowledge_ids JSONB NOT NULL DEFAULT '[]', status TEXT NOT NULL DEFAULT 'completed',
  created_by TEXT NOT NULL, created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  token_estimate INT NOT NULL DEFAULT 0, latency_ms INT NOT NULL DEFAULT 0);
CREATE TABLE IF NOT EXISTS interpretations(
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(), analysis_run_id UUID NOT NULL REFERENCES analysis_runs(id),
  engagement_id UUID NOT NULL REFERENCES engagements(id), observation_id UUID NOT NULL REFERENCES observations(id),
  interpretation TEXT NOT NULL, uncertainty TEXT, evidence_refs JSONB NOT NULL DEFAULT '[]',
  status TEXT NOT NULL DEFAULT 'proposed' CHECK (status IN ('proposed','accepted','rejected','superseded')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now());

DROP TRIGGER IF EXISTS knowledge_versions_immutable ON knowledge_versions;
CREATE TRIGGER knowledge_versions_immutable BEFORE UPDATE OR DELETE ON knowledge_versions
  FOR EACH ROW EXECUTE FUNCTION horse_reject_mutation();
