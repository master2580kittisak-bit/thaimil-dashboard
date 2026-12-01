-- แคชบทบาทของกลุ่ม Roblox
CREATE TABLE group_roles (
  id     TEXT PRIMARY KEY,
  name   TEXT NOT NULL,
  rank   INTEGER NOT NULL,
  ladder BOOLEAN NOT NULL            -- true = เป็นยศทหารที่ปรับจากเว็บได้
);
CREATE TABLE group_sync (
  id         BOOLEAN PRIMARY KEY DEFAULT true CHECK (id),
  fetched_at TIMESTAMPTZ
);
INSERT INTO group_sync DEFAULT VALUES;

-- ยศของเว็บผูกกับยศในกลุ่มได้ และมีชั้นยศไว้จัดกลุ่มในทำเนียบ
ALTER TABLE ranks ADD COLUMN group_role_id TEXT UNIQUE;
ALTER TABLE ranks ADD COLUMN tier TEXT NOT NULL DEFAULT 'private'
  CHECK (tier IN ('general','field','officer','nco','private'));
UPDATE ranks SET tier = CASE
  WHEN sort_order >= 14 THEN 'general' WHEN sort_order >= 11 THEN 'field'
  WHEN sort_order >= 8 THEN 'officer' WHEN sort_order >= 2 THEN 'nco' ELSE 'private' END;

-- true = ยศของสมาชิกมาจากกลุ่ม Roblox (แก้ที่เว็บอย่างเดียวไม่ได้)
ALTER TABLE users ADD COLUMN rank_from_group BOOLEAN NOT NULL DEFAULT false;

INSERT INTO permissions (key,label,category) VALUES ('group.rank','เลื่อน/ลดยศในกลุ่ม Roblox','คำสั่ง')
ON CONFLICT (key) DO NOTHING;
INSERT INTO role_permissions (role_id,permission_key)
  SELECT id,'group.rank' FROM roles WHERE key IN ('owner','board')
ON CONFLICT DO NOTHING;
