-- Consistency/provenance pass: governance transitions tied to versions,
-- per-interpretation knowledge association.
CREATE TABLE IF NOT EXISTS knowledge_transitions(
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(), knowledge_id UUID NOT NULL REFERENCES knowledge_items(id),
  from_status TEXT, to_status TEXT NOT NULL, from_version INT, to_version INT,
  actor TEXT NOT NULL, reason TEXT, created_at TIMESTAMPTZ NOT NULL DEFAULT now());
DROP TRIGGER IF EXISTS knowledge_transitions_immutable ON knowledge_transitions;
CREATE TRIGGER knowledge_transitions_immutable BEFORE UPDATE OR DELETE ON knowledge_transitions
  FOR EACH ROW EXECUTE FUNCTION horse_reject_mutation();
ALTER TABLE interpretations ADD COLUMN IF NOT EXISTS knowledge_refs JSONB NOT NULL DEFAULT '[]';
-- Label (never fabricate) pre-0007 history: one explicit legacy baseline per item.
INSERT INTO knowledge_transitions(knowledge_id, from_status, to_status, actor, reason)
SELECT id, NULL, approval_status, 'system', 'legacy baseline: pre-0007 transitions are recorded in audit_events only'
FROM knowledge_items ki
WHERE NOT EXISTS (SELECT 1 FROM knowledge_transitions kt WHERE kt.knowledge_id = ki.id);
