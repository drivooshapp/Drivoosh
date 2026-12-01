CREATE TABLE IF NOT EXISTS google_identities (
    "userId" uuid PRIMARY KEY REFERENCES "Users"(id) ON DELETE CASCADE,
    subject varchar(255) NOT NULL UNIQUE
);
