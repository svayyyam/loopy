ALTER TABLE agent_runs ADD COLUMN tool_result TEXT;
ALTER TABLE agent_preferences ADD COLUMN spark_style TEXT NOT NULL DEFAULT '';
-- Forgetting a style must also prevent retrieval of earlier style-influenced answers.
ALTER TABLE agent_preferences ADD COLUMN style_version INTEGER NOT NULL DEFAULT 0;
ALTER TABLE agent_runs ADD COLUMN style_version INTEGER NOT NULL DEFAULT 0;
ALTER TABLE agent_preferences ADD COLUMN edit_style TEXT NOT NULL DEFAULT 'clean';
ALTER TABLE reel_proposals ADD COLUMN srt TEXT;
