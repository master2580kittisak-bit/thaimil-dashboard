-- บัตรประจำตัวทหารสยาม (ใช้ในเกม): บัตรหลัก และบัตรดิสคอร์ด คนละ 1 ใบต่อประเภท
CREATE TABLE id_cards (
  id           INTEGER GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  user_id      INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  kind         TEXT NOT NULL CHECK (kind IN ('main','discord')),
  number       TEXT NOT NULL UNIQUE CHECK (number ~ '^9[0-9]{12}$'), -- เลขเดิมตลอด แม้ทำบัตรใหม่
  first_name   TEXT NOT NULL DEFAULT '',
  last_name    TEXT NOT NULL DEFAULT '',
  birth_date   DATE,
  gender       TEXT NOT NULL DEFAULT '',
  blood        TEXT NOT NULL DEFAULT '',
  province     TEXT NOT NULL DEFAULT '',
  member_since TIMESTAMPTZ,              -- บัตรดิสคอร์ด: วันที่เข้าเซิร์ฟเวอร์
  photo        BYTEA NOT NULL,
  photo_at     TIMESTAMPTZ NOT NULL DEFAULT now(),
  requested_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  ready_at     TIMESTAMPTZ NOT NULL,     -- พิมพ์บัตรเสร็จเมื่อถึงเวลานี้
  issued_at    TIMESTAMPTZ,              -- ลงทะเบียนและแจ้งแมพแล้ว
  expires_at   TIMESTAMPTZ NOT NULL,
  revoked_at   TIMESTAMPTZ,
  revoke_note  TEXT NOT NULL DEFAULT '',
  UNIQUE (user_id, kind)
);
CREATE INDEX id_cards_waiting ON id_cards (ready_at) WHERE issued_at IS NULL;

-- รหัสล็อกบัตร 6 หลัก (เก็บเฉพาะค่าแฮช)
CREATE TABLE id_card_pins (
  user_id      INTEGER PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  hash         TEXT NOT NULL,
  failed       SMALLINT NOT NULL DEFAULT 0,
  locked_until TIMESTAMPTZ
);

-- ใบคำขอที่ยังทำไม่เสร็จ: การตรวจตัวในแมพ และรูปที่เลือกไว้
CREATE TABLE id_card_drafts (
  user_id    INTEGER PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  started_at TIMESTAMPTZ,
  map_at     TIMESTAMPTZ,
  photo      BYTEA,
  photo_at   TIMESTAMPTZ
);

-- แผงบัตรประจำตัวใน Discord (บอทสร้างห้องเองครั้งแรก)
CREATE TABLE id_card_board (
  id         BOOLEAN PRIMARY KEY DEFAULT true CHECK (id),
  channel_id TEXT,
  message_id TEXT,
  hash       TEXT,
  synced_at  TIMESTAMPTZ NOT NULL DEFAULT 'epoch'
);
INSERT INTO id_card_board VALUES (true);
