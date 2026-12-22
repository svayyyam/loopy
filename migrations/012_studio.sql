CREATE TABLE studio_defaults(
 owner TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
 version INTEGER NOT NULL,
 settings TEXT
);
