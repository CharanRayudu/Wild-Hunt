-- Phase 5A follow-up (P1): exact historical knowledge-version provenance.
ALTER TABLE knowledge_versions ADD COLUMN IF NOT EXISTS source_refs JSONB NOT NULL DEFAULT '[]';
ALTER TABLE knowledge_versions ADD COLUMN IF NOT EXISTS approval_status_at_version TEXT;
