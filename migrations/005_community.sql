CREATE TABLE announcements (
  id         INTEGER GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  title      TEXT NOT NULL,
  body       TEXT NOT NULL,
  category   TEXT NOT NULL CHECK (category IN ('news','event','knowledge')),
  pinned     BOOLEAN NOT NULL DEFAULT false,
  event_at   TIMESTAMPTZ,
  author_id  INTEGER REFERENCES users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- สิทธิ์ใหม่สำหรับฐานข้อมูลเดิม (ฐานข้อมูลใหม่ยังไม่มีบทบาทตอนนี้ seed() จะใส่ให้เอง)
INSERT INTO permissions (key,label,category) VALUES
  ('page.roster','เข้าทำเนียบกำลังพล','หน้า'),
  ('announcement.manage','โพสต์/แก้ไข/ปักหมุดประกาศ','คำสั่ง')
ON CONFLICT (key) DO NOTHING;

INSERT INTO role_permissions (role_id,permission_key)
  SELECT id,'page.roster' FROM roles WHERE key IN ('owner','board','member')
ON CONFLICT DO NOTHING;
INSERT INTO role_permissions (role_id,permission_key)
  SELECT id,'announcement.manage' FROM roles WHERE key IN ('owner','board')
ON CONFLICT DO NOTHING;
