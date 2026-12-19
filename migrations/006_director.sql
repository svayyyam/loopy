ALTER TABLE reel_jobs ADD COLUMN grade TEXT NOT NULL DEFAULT 'Neutral' CHECK(grade IN ('Neutral','Warm'));
ALTER TABLE reel_jobs ADD COLUMN parent TEXT REFERENCES reel_jobs(id);
ALTER TABLE reel_jobs ADD COLUMN action TEXT NOT NULL DEFAULT 'cut' CHECK(action IN ('cut','apply','undo'));

CREATE TABLE reel_proposals(
 id TEXT PRIMARY KEY,
 project TEXT NOT NULL REFERENCES reels ON DELETE CASCADE,
 base TEXT NOT NULL REFERENCES reel_jobs(id) ON DELETE CASCADE,
 inputs TEXT NOT NULL,
 state TEXT NOT NULL CHECK(state IN ('running','ready','failed')),
 mp4 BLOB,
 applied TEXT UNIQUE REFERENCES reel_jobs(id),
 CHECK(state!='ready' OR mp4 IS NOT NULL)
);
