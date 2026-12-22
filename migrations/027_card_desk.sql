-- QR บนบัตร อายัดบัตรและเงินธนาคาร คำร้องเรื่องรหัส 6 หลัก แจ้งเตือนผู้เล่น และเอกสารเชื่อม Discord
ALTER TABLE id_cards
  ADD COLUMN qr          TEXT,                 -- รหัสสุ่มใน QR (ไม่ใช่เลขบัตร) เปลี่ยนทุกครั้งที่ทำบัตรใหม่
  ADD COLUMN frozen_at   TIMESTAMPTZ,
  ADD COLUMN frozen_by   INTEGER REFERENCES users(id) ON DELETE SET NULL,
  ADD COLUMN freeze_note TEXT NOT NULL DEFAULT '';
UPDATE id_cards SET qr = replace(gen_random_uuid()::text, '-', '');
ALTER TABLE id_cards ALTER COLUMN qr SET DEFAULT replace(gen_random_uuid()::text, '-', ''), ALTER COLUMN qr SET NOT NULL;
CREATE UNIQUE INDEX id_cards_qr ON id_cards (qr);

-- รหัสเริ่มต้นที่ระบบออกให้: ต้องตั้งใหม่ก่อนใช้
ALTER TABLE id_card_pins ADD COLUMN must_change BOOLEAN NOT NULL DEFAULT false;

CREATE TABLE bank_freezes (
  roblox_id TEXT PRIMARY KEY,
  reason    TEXT NOT NULL,
  frozen_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
  frozen_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- access = เจ้าหน้าที่ขอรหัสเปิดบัตรคนอื่น, reset = เจ้าของบัตรลืมรหัส
CREATE TABLE pin_requests (
  id           INTEGER GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  kind         TEXT NOT NULL CHECK (kind IN ('access','reset')),
  requester_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  target_id    INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  category     TEXT NOT NULL,
  reason       TEXT NOT NULL,
  matched      BOOLEAN,                        -- reset: วันเกิดที่กรอกตรงกับบัตรไหม
  status       TEXT NOT NULL CHECK (status IN ('review','owner','approved','done','rejected','cancelled','expired')),
  endorsed_by  INTEGER REFERENCES users(id) ON DELETE SET NULL,
  endorsed_at  TIMESTAMPTZ,
  decided_by   INTEGER REFERENCES users(id) ON DELETE SET NULL,
  decided_at   TIMESTAMPTZ,
  note         TEXT NOT NULL DEFAULT '',
  expires_at   TIMESTAMPTZ NOT NULL,
  opened_at    TIMESTAMPTZ,
  created_at   TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX pin_requests_open ON pin_requests (kind, requester_id, target_id) WHERE status IN ('review','owner','approved');
CREATE INDEX pin_requests_status ON pin_requests (status, id DESC);

-- รหัสชั่วคราวจากคำร้องที่อนุมัติแล้ว ใช้แทนรหัสเจ้าของได้เฉพาะตอนเปิดเลขบัตร
CREATE TABLE id_card_temp_codes (
  user_id    INTEGER PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  holder_id  INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE, -- ใครใช้รหัสนี้ได้
  hash       TEXT NOT NULL,
  expires_at TIMESTAMPTZ NOT NULL
);

CREATE TABLE player_notices (
  id         INTEGER GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  user_id    INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  text       TEXT NOT NULL,                    -- ข้อความจากระบบ แสดงในเกมได้
  detail     TEXT NOT NULL DEFAULT '',         -- เหตุผลที่คนพิมพ์ แสดงบนเว็บเท่านั้น
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  read_at    TIMESTAMPTZ
);
CREATE INDEX player_notices_unread ON player_notices (user_id, id DESC) WHERE read_at IS NULL;

-- เชื่อมบัตรทั้งสองใบกับ Discord: ขอรหัส > สแกนในดิส > ยืนยัน > ลงลายมือชื่อรับเอกสาร
CREATE TABLE id_links (
  user_id      INTEGER PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  doc          INTEGER GENERATED ALWAYS AS IDENTITY UNIQUE,
  stage        TEXT NOT NULL CHECK (stage IN ('code','scanned','ready','signed')),
  code         TEXT NOT NULL,
  tries        SMALLINT NOT NULL DEFAULT 0,
  code_expires TIMESTAMPTZ NOT NULL,
  main_qr      TEXT,
  discord_qr   TEXT,
  data         JSONB,
  signature    BYTEA,
  scanned_at   TIMESTAMPTZ,
  ready_at     TIMESTAMPTZ,
  signed_at    TIMESTAMPTZ
);
