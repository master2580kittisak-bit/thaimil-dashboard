CREATE TABLE roblox_accounts (
  user_id        INTEGER PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  roblox_id      TEXT NOT NULL UNIQUE,
  username       TEXT NOT NULL,
  display_name   TEXT NOT NULL,
  verified_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
  -- สำเนาจาก DataStore ของแมพ ณ เวลา synced_at (NULL = ยังไม่เคยอ่านได้)
  training_done  BOOLEAN NOT NULL DEFAULT false,
  unlocked_teams JSONB NOT NULL DEFAULT '[]',
  synced_at      TIMESTAMPTZ
);

CREATE TABLE roblox_link_codes (
  user_id    INTEGER PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  roblox_id  TEXT NOT NULL,
  username   TEXT NOT NULL,
  code       TEXT NOT NULL,
  expires_at TIMESTAMPTZ NOT NULL
);
