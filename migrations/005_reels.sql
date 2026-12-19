CREATE TABLE reel_assets(
 id TEXT PRIMARY KEY, owner TEXT NOT NULL REFERENCES users ON DELETE CASCADE,
 duration_ms INTEGER NOT NULL, media BLOB NOT NULL, UNIQUE(owner,id)
);
CREATE TABLE reels(
 project TEXT PRIMARY KEY REFERENCES projects ON DELETE CASCADE,
 selected INTEGER, approved INTEGER
);
CREATE TABLE reel_jobs(
 id TEXT PRIMARY KEY, owner TEXT NOT NULL REFERENCES users ON DELETE CASCADE,
 request_key TEXT NOT NULL, payload TEXT NOT NULL,
 project TEXT NOT NULL REFERENCES reels ON DELETE CASCADE,
 version INTEGER NOT NULL, cuts TEXT NOT NULL, caption TEXT NOT NULL,
 state TEXT NOT NULL CHECK(state IN ('running','ready','failed')),
 error TEXT, mp4 BLOB, srt TEXT, UNIQUE(owner,request_key)
);
CREATE UNIQUE INDEX reel_versions ON reel_jobs(project,version) WHERE state!='failed';
CREATE TABLE reel_exports(
 job TEXT PRIMARY KEY REFERENCES reel_jobs ON DELETE CASCADE,
 created_at TEXT NOT NULL
);
