-- รูปที่สมาชิกอัปโหลด (ย่อและแปลงเป็น WebP แล้ว)
CREATE TABLE profile_images (
  user_id    INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  kind       TEXT NOT NULL CHECK (kind IN ('banner','cover','background')),
  data       BYTEA NOT NULL,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, kind)
);

CREATE TABLE profile_settings (
  user_id INTEGER PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  frame   TEXT NOT NULL DEFAULT 'none',
  effect  TEXT NOT NULL DEFAULT 'none',
  layout  JSONB NOT NULL DEFAULT '["cover","roblox","teams","history"]'
);

-- กิจกรรมทั่วไป (เข้าระบบ ใช้บอท ฯลฯ) แยกจาก audit_logs เพื่อไม่ให้ไปเด้งในห้อง Discord
CREATE TABLE activity_events (
  id         INTEGER GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  user_id    INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  type       TEXT NOT NULL,
  source     TEXT NOT NULL CHECK (source IN ('web','bot')),
  detail     JSONB NOT NULL DEFAULT '{}',
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX activity_events_user ON activity_events (user_id, created_at DESC);

ALTER TABLE users ADD COLUMN avatar_hidden BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE users ADD COLUMN last_seen_at TIMESTAMPTZ;

INSERT INTO permissions (key,label,category) VALUES
  ('member.activity','ดูความเคลื่อนไหวรายบุคคล','คำสั่ง'),
  ('profile.moderate','ลบรูปโปรไฟล์/ปกของสมาชิก','คำสั่ง')
ON CONFLICT (key) DO NOTHING;
INSERT INTO role_permissions (role_id,permission_key)
  SELECT r.id, p.key FROM roles r, permissions p
   WHERE r.key IN ('owner','board') AND p.key IN ('member.activity','profile.moderate')
ON CONFLICT DO NOTHING;
