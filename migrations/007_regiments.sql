-- สังกัดหลัก คนละไม่เกิน 1 กรม
ALTER TABLE users ADD COLUMN primary_team TEXT;
CREATE INDEX users_primary_team ON users (primary_team) WHERE primary_team IS NOT NULL;

-- ประกาศเฉพาะกรม (NULL = ประกาศรวม)
ALTER TABLE announcements ADD COLUMN team TEXT;

CREATE TABLE team_emblems (
  team       TEXT PRIMARY KEY,
  data       BYTEA NOT NULL,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- กันชนกับบทบาทที่สร้างเองไว้ก่อน: บทบาทระบบใหม่ต้องใช้ชื่อเหล่านี้
UPDATE roles SET name = name || ' (เดิม)' WHERE key IS NULL AND name IN ('ผู้บัญชาการสูงสุด','เจ้ากรม');

INSERT INTO permissions (key,label,category) VALUES
  ('regiment.assign','กำหนดสังกัดหลักของกำลังพล','คำสั่ง'),
  ('regiment.announce','โพสต์ประกาศประจำกรม','คำสั่ง')
ON CONFLICT (key) DO NOTHING;
INSERT INTO role_permissions (role_id,permission_key)
  SELECT r.id, p.key FROM roles r, permissions p
   WHERE r.key IN ('owner','board') AND p.key IN ('regiment.assign','regiment.announce')
ON CONFLICT DO NOTHING;
