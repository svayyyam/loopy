CREATE TABLE campaign_plans(
 campaign_id TEXT NOT NULL REFERENCES campaigns(id) ON DELETE CASCADE,
 version INTEGER NOT NULL,
 brief TEXT NOT NULL,
 calendar TEXT NOT NULL,
 created_at TEXT NOT NULL,
 PRIMARY KEY(campaign_id,version)
);
