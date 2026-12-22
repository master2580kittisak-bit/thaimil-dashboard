-- บัญชีเงินในเกม: การโอนระหว่างผู้เล่น และเงินที่รอเข้ากระเป๋าในเกม
CREATE TABLE bank_transfers (
  id          UUID PRIMARY KEY,           -- เกมสร้าง id ก่อนหักเงินผู้โอน ส่งซ้ำได้ไม่โอนซ้ำ
  from_id     TEXT NOT NULL,
  from_name   TEXT NOT NULL,
  to_id       TEXT NOT NULL,
  to_name     TEXT NOT NULL,
  amount      INTEGER NOT NULL CHECK (amount > 0),
  status      TEXT NOT NULL CHECK (status IN ('ok','rejected')),  -- คำตอบแรกเป็นคำตอบถาวร
  reason      TEXT,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX bank_transfers_from_idx ON bank_transfers (from_id, created_at DESC);
CREATE INDEX bank_transfers_to_idx ON bank_transfers (to_id, created_at DESC);

CREATE TABLE bank_credits (
  id          UUID PRIMARY KEY,           -- เกมจำ id นี้คู่กับยอดเงิน จึงจ่ายครั้งเดียว
  roblox_id   TEXT NOT NULL,
  username    TEXT NOT NULL,
  amount      INTEGER NOT NULL CHECK (amount > 0),
  kind        TEXT NOT NULL CHECK (kind IN ('transfer','prize')),
  note        TEXT NOT NULL,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  paid_at     TIMESTAMPTZ                 -- เกมยืนยันว่าเงินเข้าและบันทึกแล้ว
);
CREATE INDEX bank_credits_wait_idx ON bank_credits (roblox_id) WHERE paid_at IS NULL;
CREATE INDEX bank_credits_user_idx ON bank_credits (roblox_id, created_at DESC);

-- จับรางวัลประจำสัปดาห์: สิทธิ์ฟรีเท่านั้น ไม่มีการซื้อด้วยเงินจริงหรือเงินในเกม (กฎ Roblox)
CREATE TABLE prize_rounds (
  id            INTEGER GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  starts_at     TIMESTAMPTZ NOT NULL,
  draws_at      TIMESTAMPTZ NOT NULL UNIQUE,
  drawn_at      TIMESTAMPTZ,
  announced_at  TIMESTAMPTZ,
  announce_tries SMALLINT NOT NULL DEFAULT 0
);
CREATE UNIQUE INDEX prize_rounds_open_idx ON prize_rounds ((true)) WHERE drawn_at IS NULL;

-- หนึ่งบัญชี Roblox และหนึ่งบัญชี Discord ต่องวด
CREATE TABLE prize_players (
  round_id    INTEGER NOT NULL REFERENCES prize_rounds(id),
  roblox_id   TEXT NOT NULL,
  username    TEXT NOT NULL,
  discord_id  TEXT,
  PRIMARY KEY (round_id, roblox_id),
  UNIQUE (round_id, discord_id)
);
CREATE TABLE prize_entries (
  id          INTEGER GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  round_id    INTEGER NOT NULL,
  roblox_id   TEXT NOT NULL,
  number      CHAR(6) NOT NULL CHECK (number ~ '^[0-9]{6}$'),
  tier        SMALLINT,                   -- รางวัลที่ได้ NULL = ไม่ได้
  amount      INTEGER,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (round_id, number),
  FOREIGN KEY (round_id, roblox_id) REFERENCES prize_players(round_id, roblox_id)
);
CREATE INDEX prize_entries_player_idx ON prize_entries (round_id, roblox_id);

-- ชื่อในเกมที่คน Discord พิมพ์ไว้ (ใช้เมื่อยังไม่ได้ผูกบัญชีกับเว็บ)
CREATE TABLE prize_names (
  discord_id  TEXT PRIMARY KEY,
  roblox_id   TEXT NOT NULL,
  username    TEXT NOT NULL
);

-- แผงปุ่มใน Discord แถวเดียว
CREATE TABLE prize_board (
  id          BOOLEAN PRIMARY KEY DEFAULT true CHECK (id),
  channel_id  TEXT,
  message_id  TEXT,
  hash        TEXT,
  synced_at   TIMESTAMPTZ NOT NULL DEFAULT 'epoch',
  game_at     TIMESTAMPTZ                 -- แมพเรียกระบบธนาคารครั้งแรก (NULL = แมพยังไม่อัปเดต)
);
INSERT INTO prize_board (id) VALUES (true);
