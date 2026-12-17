-- Signed grants and their usage. Deleting a match must not restore spent credit.
CREATE TABLE match_credit_grants (
  grant_id TEXT PRIMARY KEY,
  device_code TEXT NOT NULL,
  quantity INTEGER NOT NULL CHECK (quantity > 0),
  issued_at TEXT NOT NULL,
  expires_at TEXT NOT NULL,
  imported_at TEXT NOT NULL
);
CREATE TABLE match_credit_spends (
  match_id TEXT PRIMARY KEY,
  grant_id TEXT NOT NULL REFERENCES match_credit_grants(grant_id),
  spent_at TEXT NOT NULL
);
CREATE INDEX idx_credit_grants_expiry ON match_credit_grants(expires_at, issued_at);
CREATE INDEX idx_credit_spends_grant ON match_credit_spends(grant_id);
