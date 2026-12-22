-- เข้าสู่ระบบด้วยสแกนหน้า/ลายนิ้วมือ (Passkey / WebAuthn)
-- เว็บเก็บแค่กุญแจสาธารณะของอุปกรณ์ ไม่เคยได้รับรูปหน้าหรือลายนิ้วมือ
CREATE TABLE passkeys (
  id           TEXT PRIMARY KEY,               -- credential id (base64url)
  user_id      INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  public_key   BYTEA NOT NULL,
  counter      BIGINT NOT NULL DEFAULT 0,
  transports   TEXT[] NOT NULL DEFAULT '{}',
  name         TEXT NOT NULL,
  backed_up    BOOLEAN NOT NULL DEFAULT false,
  created_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
  last_used_at TIMESTAMPTZ
);
CREATE INDEX passkeys_user ON passkeys (user_id);

-- โจทย์ที่ส่งให้อุปกรณ์เซ็น ใช้ได้ครั้งเดียว อายุ 5 นาที
CREATE TABLE passkey_challenges (
  token_hash TEXT PRIMARY KEY,
  challenge  TEXT NOT NULL,
  user_id    INTEGER REFERENCES users(id) ON DELETE CASCADE,
  expires_at TIMESTAMPTZ NOT NULL
);
