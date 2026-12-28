-- HORSE canonical schema (ADR-002: relational, typed authority columns; §13/Table 17)
CREATE EXTENSION IF NOT EXISTS pgcrypto;
CREATE TABLE IF NOT EXISTS engagements(
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(), owner TEXT NOT NULL, fixture_id TEXT NOT NULL,
  policy_revision INT NOT NULL DEFAULT 1, status TEXT NOT NULL DEFAULT 'authorized',
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(), stopped_at TIMESTAMPTZ);
CREATE TABLE IF NOT EXISTS scope_items(
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(), engagement_id UUID NOT NULL REFERENCES engagements(id),
  name TEXT NOT NULL, disposition TEXT NOT NULL CHECK (disposition IN ('included','excluded','unknown','conflict')),
  reason TEXT, policy_revision INT NOT NULL);
CREATE TABLE IF NOT EXISTS requirements(
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(), engagement_id UUID NOT NULL REFERENCES engagements(id),
  req_code TEXT NOT NULL, version TEXT NOT NULL DEFAULT '1', owner TEXT, applicability TEXT NOT NULL DEFAULT 'applicable');
CREATE TABLE IF NOT EXISTS observations(
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(), engagement_id UUID NOT NULL REFERENCES engagements(id),
  source_id TEXT NOT NULL, fixture_revision TEXT, suite_version TEXT, digest TEXT NOT NULL,
  sanitization_status TEXT NOT NULL DEFAULT 'quarantined', summary TEXT,
  artifact_ref TEXT, created_at TIMESTAMPTZ NOT NULL DEFAULT now(), supersedes UUID);
CREATE TABLE IF NOT EXISTS claims(
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(), engagement_id UUID NOT NULL REFERENCES engagements(id),
  requirement_id UUID NOT NULL REFERENCES requirements(id), observation_ids UUID[] NOT NULL,
  status TEXT NOT NULL DEFAULT 'unreviewed' CHECK (status IN ('unreviewed','confirmed','rejected','inconclusive')),
  uncertainty TEXT, alternative_explanation TEXT, source TEXT, model_version TEXT,
  revision INT NOT NULL DEFAULT 1, created_at TIMESTAMPTZ NOT NULL DEFAULT now());
CREATE TABLE IF NOT EXISTS reviews(
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(), claim_id UUID NOT NULL REFERENCES claims(id),
  reviewer_id TEXT NOT NULL, decision TEXT NOT NULL, rationale TEXT,
  evidence_snapshot JSONB, claim_revision INT NOT NULL, created_at TIMESTAMPTZ NOT NULL DEFAULT now());
CREATE TABLE IF NOT EXISTS coverage(
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(), engagement_id UUID NOT NULL REFERENCES engagements(id),
  requirement_id UUID NOT NULL, scope_item TEXT,
  status TEXT NOT NULL DEFAULT 'not_assessed' CHECK (status IN ('not_assessed','assessed','inconclusive','excluded')),
  reason TEXT, updated_at TIMESTAMPTZ NOT NULL DEFAULT now(), UNIQUE(engagement_id, requirement_id));
CREATE TABLE IF NOT EXISTS runs(
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(), engagement_id UUID NOT NULL REFERENCES engagements(id),
  profile_ref TEXT NOT NULL, status TEXT NOT NULL DEFAULT 'authorized',
  resources JSONB, created_at TIMESTAMPTZ NOT NULL DEFAULT now(), ended_at TIMESTAMPTZ);
CREATE TABLE IF NOT EXISTS memory_lessons(
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(), engagement_id UUID, text TEXT NOT NULL,
  source_ids UUID[] NOT NULL, permitted_use TEXT, model_version TEXT, expires_at TIMESTAMPTZ,
  revoked BOOLEAN NOT NULL DEFAULT FALSE);
CREATE TABLE IF NOT EXISTS audit_events(
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(), actor TEXT NOT NULL, role TEXT, operation TEXT NOT NULL,
  object_id TEXT, outcome TEXT NOT NULL, correlation_id UUID, created_at TIMESTAMPTZ NOT NULL DEFAULT now());
