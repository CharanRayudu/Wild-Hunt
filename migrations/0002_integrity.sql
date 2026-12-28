-- Phase 1-3 integrity (review §4.3): versioned scope, engagement membership,
-- immutable history, same-engagement constraints enforced by the database.
ALTER TABLE scope_items ADD COLUMN IF NOT EXISTS created_at TIMESTAMPTZ NOT NULL DEFAULT now();

CREATE TABLE IF NOT EXISTS engagement_members(
  engagement_id UUID NOT NULL REFERENCES engagements(id),
  actor TEXT NOT NULL, engagement_role TEXT NOT NULL,
  added_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (engagement_id, actor));

DO $$ BEGIN
  ALTER TABLE coverage ADD CONSTRAINT coverage_requirement_fk
    FOREIGN KEY (requirement_id) REFERENCES requirements(id);
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

-- Immutable history: observations, scope history, reviews and audit cannot be
-- updated or deleted (corrections are new records, spec §4.1/§13).
CREATE OR REPLACE FUNCTION horse_reject_mutation() RETURNS trigger AS $$
BEGIN RAISE EXCEPTION 'immutable record: % cannot be modified', TG_TABLE_NAME; END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS observations_immutable ON observations;
CREATE TRIGGER observations_immutable BEFORE UPDATE OR DELETE ON observations
  FOR EACH ROW EXECUTE FUNCTION horse_reject_mutation();
DROP TRIGGER IF EXISTS scope_items_immutable ON scope_items;
CREATE TRIGGER scope_items_immutable BEFORE UPDATE OR DELETE ON scope_items
  FOR EACH ROW EXECUTE FUNCTION horse_reject_mutation();
DROP TRIGGER IF EXISTS reviews_immutable ON reviews;
CREATE TRIGGER reviews_immutable BEFORE UPDATE OR DELETE ON reviews
  FOR EACH ROW EXECUTE FUNCTION horse_reject_mutation();
DROP TRIGGER IF EXISTS audit_immutable ON audit_events;
CREATE TRIGGER audit_immutable BEFORE UPDATE OR DELETE ON audit_events
  FOR EACH ROW EXECUTE FUNCTION horse_reject_mutation();

-- Same-engagement integrity for claims (service checks remain; DB is authoritative).
CREATE OR REPLACE FUNCTION horse_check_claim_engagement() RETURNS trigger AS $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM requirements r WHERE r.id = NEW.requirement_id AND r.engagement_id = NEW.engagement_id) THEN
    RAISE EXCEPTION 'requirement not in claim engagement';
  END IF;
  IF EXISTS (SELECT 1 FROM unnest(NEW.observation_ids) oid
             WHERE NOT EXISTS (SELECT 1 FROM observations o WHERE o.id = oid AND o.engagement_id = NEW.engagement_id)) THEN
    RAISE EXCEPTION 'observation not in claim engagement';
  END IF;
  RETURN NEW;
END; $$ LANGUAGE plpgsql;
DROP TRIGGER IF EXISTS claims_engagement_check ON claims;
CREATE TRIGGER claims_engagement_check BEFORE INSERT ON claims
  FOR EACH ROW EXECUTE FUNCTION horse_check_claim_engagement();

CREATE OR REPLACE FUNCTION horse_check_coverage_engagement() RETURNS trigger AS $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM requirements r WHERE r.id = NEW.requirement_id AND r.engagement_id = NEW.engagement_id) THEN
    RAISE EXCEPTION 'requirement not in coverage engagement';
  END IF;
  RETURN NEW;
END; $$ LANGUAGE plpgsql;
DROP TRIGGER IF EXISTS coverage_engagement_check ON coverage;
CREATE TRIGGER coverage_engagement_check BEFORE INSERT OR UPDATE ON coverage
  FOR EACH ROW EXECUTE FUNCTION horse_check_coverage_engagement();
