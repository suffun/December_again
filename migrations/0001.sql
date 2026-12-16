CREATE TABLE letters (
 id TEXT PRIMARY KEY, body TEXT NOT NULL, country TEXT NOT NULL,
 shareable INTEGER NOT NULL, author TEXT NOT NULL, digest TEXT UNIQUE NOT NULL,
 token TEXT NOT NULL, status TEXT NOT NULL DEFAULT 'pending',
 createdAt INTEGER NOT NULL, expiresAt INTEGER NOT NULL
);
CREATE INDEX letters_status ON letters(status, expiresAt);
CREATE TABLE reactions (
 letter TEXT NOT NULL REFERENCES letters(id) ON DELETE CASCADE,
 author TEXT NOT NULL, kind TEXT NOT NULL,
 PRIMARY KEY(letter, author, kind)
);
CREATE TABLE presence (
 tab TEXT PRIMARY KEY, author TEXT NOT NULL, playing INTEGER NOT NULL, expires INTEGER NOT NULL
);
CREATE INDEX presence_expiry ON presence(expires);
CREATE TABLE limits (key TEXT PRIMARY KEY, count INTEGER NOT NULL, expires INTEGER NOT NULL);
