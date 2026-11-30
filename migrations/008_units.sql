-- คำขอตั้งหน่วยใหม่ (ที่ status='approved' คือหน่วยที่ใช้งานอยู่)
CREATE TABLE units (
  id             INTEGER GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  requester_id   INTEGER REFERENCES users(id) ON DELETE SET NULL,
  name           TEXT NOT NULL,
  en             TEXT NOT NULL DEFAULT '',
  description    TEXT NOT NULL,
  color          TEXT NOT NULL,
  emblem         BYTEA,                 -- PNG รอส่งขึ้น Roblox
  asset_id       TEXT,
  asset_operation TEXT,                 -- งานอัปโหลดที่ Roblox ยังทำไม่เสร็จ
  asset_error    TEXT,
  status         TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','approved','rejected','cancelled','removed')),
  reviewer_id    INTEGER REFERENCES users(id) ON DELETE SET NULL,
  reason         TEXT,
  created_at     TIMESTAMPTZ NOT NULL DEFAULT now(),
  decided_at     TIMESTAMPTZ
);
-- คนละ 1 คำขอค้าง และชื่อหน่วยที่ยังใช้/รออยู่ห้ามซ้ำ
CREATE UNIQUE INDEX units_one_pending ON units (requester_id) WHERE status='pending';
CREATE UNIQUE INDEX units_name ON units (lower(name)) WHERE status IN ('pending','approved');

-- สถานะส่งรายชื่อหน่วยเข้าแมพ (แถวเดียว)
CREATE TABLE unit_sync (
  id         BOOLEAN PRIMARY KEY DEFAULT true CHECK (id),
  dirty      BOOLEAN NOT NULL DEFAULT false,
  error      TEXT,
  synced_at  TIMESTAMPTZ
);
INSERT INTO unit_sync DEFAULT VALUES;

INSERT INTO permissions (key,label,category) VALUES ('unit.approve','อนุมัติคำขอตั้งหน่วยใหม่','คำสั่ง')
ON CONFLICT (key) DO NOTHING;
INSERT INTO role_permissions (role_id,permission_key)
  SELECT id,'unit.approve' FROM roles WHERE key IN ('owner','board')
ON CONFLICT DO NOTHING;
