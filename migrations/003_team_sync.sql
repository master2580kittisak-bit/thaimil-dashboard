-- ค่าที่เว็บ "ต้องการให้เป็น" ต่อผู้เล่นต่อสังกัด และสถานะการซิงก์เข้าแมพ (คำสั่งล่าสุดชนะ)
CREATE TABLE team_unlocks (
  roblox_id   TEXT NOT NULL,
  team_name   TEXT NOT NULL,
  unlocked    BOOLEAN NOT NULL,
  user_id     INTEGER REFERENCES users(id) ON DELETE SET NULL,
  changed_by  INTEGER REFERENCES users(id) ON DELETE SET NULL,
  status      TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','synced','failed')),
  stage       INTEGER NOT NULL DEFAULT 0,   -- 0 = ยังไม่เคยเขียนสำเร็จ, 1+ = รอบตรวจซ้ำ
  attempts    INTEGER NOT NULL DEFAULT 0,
  next_run_at TIMESTAMPTZ,                  -- NULL = ไม่ต้องทำอะไรแล้ว
  last_error  TEXT,
  version     INTEGER NOT NULL DEFAULT 1,   -- กันผลของคำสั่งเก่าทับคำสั่งใหม่
  updated_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (roblox_id, team_name)
);
CREATE INDEX team_unlocks_due ON team_unlocks (next_run_at) WHERE next_run_at IS NOT NULL;

-- คิวส่ง Log เข้า Discord
ALTER TABLE audit_logs ADD COLUMN notified_at TIMESTAMPTZ;
ALTER TABLE audit_logs ADD COLUMN notify_attempts INTEGER NOT NULL DEFAULT 0;
UPDATE audit_logs SET notified_at = now(); -- ไม่ส่งประวัติเก่าย้อนหลัง
