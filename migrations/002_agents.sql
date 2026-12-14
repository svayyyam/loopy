CREATE TABLE IF NOT EXISTS agent_preferences (
 owner TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
 content TEXT NOT NULL DEFAULT ''
);
CREATE TABLE IF NOT EXISTS agent_runs (
 id TEXT PRIMARY KEY,
 owner TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
 agent TEXT NOT NULL CHECK(agent IN ('spark','cue','kin')),
 request_key TEXT NOT NULL,
 prompt TEXT NOT NULL,
 context_refs TEXT NOT NULL,
 state TEXT NOT NULL CHECK(state IN ('running','completed','failed')),
 response TEXT NOT NULL DEFAULT '',
 error TEXT NOT NULL DEFAULT '',
 consultations TEXT NOT NULL DEFAULT '[]',
 created_at TEXT NOT NULL,
 updated_at TEXT NOT NULL,
 UNIQUE(owner, request_key)
);
CREATE INDEX IF NOT EXISTS agent_run_owner ON agent_runs(owner, agent, created_at);
CREATE UNIQUE INDEX IF NOT EXISTS one_active_agent_run ON agent_runs(owner,agent) WHERE state='running';
CREATE TABLE IF NOT EXISTS agreement_guidance (
 agreement_id TEXT PRIMARY KEY REFERENCES agreements(id) ON DELETE CASCADE,
 content TEXT NOT NULL,
 updated_at TEXT NOT NULL
);
