ALTER TABLE campaign_plans ADD COLUMN intake TEXT NOT NULL DEFAULT '{}';
ALTER TABLE agreements ADD COLUMN plan_version INTEGER;
ALTER TABLE agreements ADD COLUMN invitation TEXT REFERENCES interests(id) ON DELETE CASCADE;
ALTER TABLE submissions ADD COLUMN reel_job TEXT REFERENCES reel_jobs(id) ON DELETE CASCADE;
CREATE UNIQUE INDEX submitted_cut ON submissions(agreement_id,reel_job);
CREATE UNIQUE INDEX offer_interest ON agreements(invitation);
