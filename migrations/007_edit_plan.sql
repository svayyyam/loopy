-- The original cuts remain the audio timeline. Picture overrides are revision-local.
ALTER TABLE reel_jobs ADD COLUMN picture TEXT NOT NULL DEFAULT '{"scale":100,"opening":null}';
ALTER TABLE reel_proposals ADD COLUMN prior TEXT REFERENCES reel_proposals(id);
