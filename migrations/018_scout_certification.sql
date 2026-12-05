-- ยืนยันการผ่านอบรมค่ายลูกเสือ และกฎยศ (OR-3 ถึง OF-7 ต้องผ่านอบรม)
CREATE TABLE scout_submissions (
  id          INTEGER GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  user_id     INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  status      TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft','pending','approved','rejected')),
  detail      TEXT NOT NULL DEFAULT '',
  trained_on  TEXT NOT NULL DEFAULT '',
  trainer     TEXT NOT NULL DEFAULT '',
  roblox_id   TEXT,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  sent_at     TIMESTAMPTZ,
  reviewed_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
  reviewed_at TIMESTAMPTZ,
  review_note TEXT
);
-- คนละหนึ่งรายการที่ยังค้าง (ร่างหรือรอตรวจ)
CREATE UNIQUE INDEX scout_submissions_open ON scout_submissions (user_id) WHERE status IN ('draft','pending');

CREATE TABLE scout_submission_images (
  id            INTEGER GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  submission_id INTEGER NOT NULL REFERENCES scout_submissions(id) ON DELETE CASCADE,
  data          BYTEA NOT NULL
);
CREATE INDEX scout_submission_images_owner ON scout_submission_images (submission_id);

-- ผ่านอบรมแล้ว ผูกกับบัญชี Roblox ที่ใช้ตอนส่งหลักฐาน (เปลี่ยนบัญชีแล้วการรับรองไม่ตามไป)
CREATE TABLE scout_certifications (
  user_id     INTEGER PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  roblox_id   TEXT NOT NULL,
  approved_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
  approved_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- เส้นตาย 7 วัน เริ่มนับเมื่อเจ้าตัวเห็นคำเตือนครั้งแรก
CREATE TABLE scout_deadlines (
  user_id     INTEGER PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  roblox_id   TEXT NOT NULL,
  warned_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
  deadline    TIMESTAMPTZ NOT NULL,
  demoted_at  TIMESTAMPTZ,
  from_name   TEXT,
  error       TEXT,
  lease_until TIMESTAMPTZ NOT NULL DEFAULT '-infinity'
);

-- แถวเดียว: เปิดบังคับใช้กฎหรือยัง (ค่าเริ่มต้นปิด เจ้าของเว็บเป็นคนเปิด)
CREATE TABLE scout_rule (
  id         BOOLEAN PRIMARY KEY DEFAULT true CHECK (id),
  enforced   BOOLEAN NOT NULL DEFAULT false,
  changed_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
  changed_at TIMESTAMPTZ
);
INSERT INTO scout_rule (id) VALUES (true);

UPDATE roles SET name = name || ' (เดิม)' WHERE key IS NULL AND name = 'ผู้บัญชาการลูกเสือ';
INSERT INTO permissions (key,label,category) VALUES ('scout.review','ตรวจและอนุมัติการอบรมค่ายลูกเสือ','คำสั่ง')
ON CONFLICT (key) DO NOTHING;
INSERT INTO role_permissions (role_id,permission_key)
  SELECT id,'scout.review' FROM roles WHERE key IN ('owner','board')
ON CONFLICT DO NOTHING;
