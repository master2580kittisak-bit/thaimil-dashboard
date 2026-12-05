-- Title/หน่วยงานที่เจ้าของอนุญาตให้บอร์ดบริหารมอบ ถอด และแก้ได้
CREATE TABLE exec_grants (
  kind    TEXT NOT NULL CHECK (kind IN ('title','unit')),
  item_id TEXT NOT NULL,
  PRIMARY KEY (kind, item_id)
);

-- คำขอสร้าง Title ใหม่ รอบอร์ดบริหารหรือเจ้าของอนุมัติ แล้วจึงบันทึกเข้าคลังในเกม
CREATE TABLE title_requests (
  id           INTEGER GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  requester_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  text         TEXT NOT NULL,
  bg           TEXT NOT NULL,
  fg           TEXT NOT NULL,
  icon_id      TEXT NOT NULL DEFAULT '',
  reason       TEXT NOT NULL,
  status       TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','sending','approved','rejected','cancelled')),
  decided_by   INTEGER REFERENCES users(id) ON DELETE SET NULL,
  decided_at   TIMESTAMPTZ,
  note         TEXT NOT NULL DEFAULT '',
  created_at   TIMESTAMPTZ NOT NULL DEFAULT now()
);

INSERT INTO permissions (key,label,category) VALUES
  ('unit.request','ขอตั้งหน่วยใหม่','คำสั่ง'),
  ('title.request','ขอสร้าง Title ใหม่','คำสั่ง')
ON CONFLICT (key) DO NOTHING;
INSERT INTO role_permissions (role_id,permission_key)
  SELECT r.id, p.key FROM roles r, permissions p
   WHERE r.key IN ('owner','scoutchief') AND p.key IN ('unit.request','title.request')
ON CONFLICT DO NOTHING;
