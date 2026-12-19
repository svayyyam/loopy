-- A brand must write a separate public summary. Private briefs stay private.
ALTER TABLE campaigns ADD COLUMN listing TEXT NOT NULL DEFAULT '';
