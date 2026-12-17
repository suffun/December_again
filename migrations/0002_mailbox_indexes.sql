-- Support hourly cleanup and leave the existing status/expiry index for delivery.
CREATE INDEX IF NOT EXISTS letters_expiry ON letters(expiresAt);
CREATE INDEX IF NOT EXISTS limits_expiry ON limits(expires);
CREATE INDEX IF NOT EXISTS reactions_by_kind ON reactions(letter,kind);
