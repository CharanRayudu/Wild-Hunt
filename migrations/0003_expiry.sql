-- Phase 4.1 (P2): scope and engagement expiration, enforced by policy authority.
ALTER TABLE engagements ADD COLUMN IF NOT EXISTS expires_at TIMESTAMPTZ;
ALTER TABLE scope_items ADD COLUMN IF NOT EXISTS expires_at TIMESTAMPTZ;
CREATE INDEX IF NOT EXISTS scope_items_latest_idx ON scope_items(engagement_id, name, policy_revision DESC);
