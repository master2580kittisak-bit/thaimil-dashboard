-- เข้าเว็บด้วยชื่อ Roblox + รหัสผ่านของเว็บ: สมาชิกไม่จำเป็นต้องมี Discord อีกต่อไป
ALTER TABLE users ALTER COLUMN discord_id DROP NOT NULL;

CREATE TABLE roblox_credentials (
  user_id       INTEGER PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  password_hash TEXT NOT NULL,                 -- scrypt$salt$hash
  failed        INTEGER NOT NULL DEFAULT 0,
  locked_until  TIMESTAMPTZ,
  updated_at    TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- รหัสคำสำหรับคนที่ยังไม่ได้ล็อกอิน ผูกกับ cookie ของเบราว์เซอร์ที่ขอ
CREATE TABLE roblox_login_codes (
  token_hash TEXT PRIMARY KEY,
  roblox_id  TEXT NOT NULL,
  username   TEXT NOT NULL,
  code       TEXT NOT NULL,
  expires_at TIMESTAMPTZ NOT NULL
);
