CREATE TABLE agent_loops (
 id TEXT PRIMARY KEY,
 owner TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
 agent TEXT NOT NULL CHECK(agent IN ('spark','kin')),
 name TEXT NOT NULL,
 prompt TEXT NOT NULL,
 context_refs TEXT NOT NULL,
 trigger_kind TEXT NOT NULL CHECK(trigger_kind IN ('manual','daily','weekly','project','campaign')),
 zone TEXT NOT NULL,
 at_time TEXT NOT NULL,
 weekday INTEGER NOT NULL CHECK(weekday BETWEEN 0 AND 6),
 next_local TEXT,
 paused INTEGER NOT NULL DEFAULT 0,
 error TEXT NOT NULL DEFAULT '',
 created_at TEXT NOT NULL
);
CREATE INDEX loops_by_owner ON agent_loops(owner,trigger_kind);
ALTER TABLE agent_runs ADD COLUMN loop_id TEXT REFERENCES agent_loops(id) ON DELETE SET NULL;
ALTER TABLE agent_runs ADD COLUMN loop_name TEXT;
ALTER TABLE agent_runs ADD COLUMN trigger_kind TEXT;
ALTER TABLE agent_runs ADD COLUMN review TEXT;
CREATE INDEX runs_by_loop ON agent_runs(loop_id,created_at);

-- Queue the record ID in the same transaction as the save. Read fresh data at dispatch.
CREATE TABLE loop_events (
 id INTEGER PRIMARY KEY AUTOINCREMENT,
 loop_id TEXT NOT NULL REFERENCES agent_loops(id) ON DELETE CASCADE,
 record_id TEXT NOT NULL,
 UNIQUE(loop_id,record_id)
);
CREATE TRIGGER loop_new_project AFTER INSERT ON projects BEGIN
 INSERT OR IGNORE INTO loop_events(loop_id,record_id)
 SELECT id,NEW.id FROM agent_loops WHERE owner=NEW.owner AND trigger_kind='project' AND paused=0;
END;
CREATE TRIGGER loop_saved_project AFTER UPDATE ON projects BEGIN
 INSERT OR IGNORE INTO loop_events(loop_id,record_id)
 SELECT id,NEW.id FROM agent_loops WHERE owner=NEW.owner AND trigger_kind='project' AND paused=0;
END;
CREATE TRIGGER loop_new_campaign AFTER INSERT ON campaigns BEGIN
 INSERT OR IGNORE INTO loop_events(loop_id,record_id)
 SELECT id,NEW.id FROM agent_loops WHERE owner=NEW.brand AND trigger_kind='campaign' AND paused=0;
END;
