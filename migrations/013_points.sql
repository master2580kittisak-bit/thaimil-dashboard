-- สมุดคะแนน: ทุกคะแนนมีที่มา และนับแยกตาม "รอบยศ" (ได้ยศใหม่ = เริ่มรอบใหม่)
CREATE TABLE point_entries (
  id         INTEGER GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  user_id    INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  epoch      INTEGER NOT NULL,
  amount     INTEGER NOT NULL CHECK (amount <> 0),
  reason     TEXT NOT NULL,
  source     TEXT NOT NULL DEFAULT 'manual',
  source_ref TEXT UNIQUE,                       -- กันงาน/การฝึกเดิมให้คะแนนซ้ำ
  given_by   INTEGER REFERENCES users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX point_entries_user ON point_entries (user_id, epoch);

-- หักคะแนนความประพฤติ (เต็ม 100 นับเฉพาะเดือนปัจจุบัน) พร้อมรูปหลักฐาน
CREATE TABLE conduct_entries (
  id         INTEGER GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  user_id    INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  amount     INTEGER NOT NULL CHECK (amount BETWEEN 1 AND 100),
  reason     TEXT NOT NULL,
  evidence   BYTEA NOT NULL,
  given_by   INTEGER REFERENCES users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  revoked_at TIMESTAMPTZ,
  revoked_by INTEGER REFERENCES users(id) ON DELETE SET NULL
);
CREATE INDEX conduct_entries_user ON conduct_entries (user_id, created_at);

-- คะแนนที่ต้องใช้เพื่อ "เลื่อนขึ้นมาเป็น" ยศนี้ (NULL = ค่าตั้งต้น, 0 = ไม่เลื่อนอัตโนมัติ)
ALTER TABLE ranks ADD COLUMN points_required INTEGER CHECK (points_required BETWEEN 0 AND 100000);

ALTER TABLE users ADD COLUMN points_epoch INTEGER NOT NULL DEFAULT 0;
ALTER TABLE users ADD COLUMN points_rank_id INTEGER;       -- ยศที่กำลังสะสมคะแนนอยู่
ALTER TABLE users ADD COLUMN promoting_until TIMESTAMPTZ;  -- กันเลื่อนยศซ้อนกัน
ALTER TABLE users ADD COLUMN promote_error TEXT;
UPDATE users SET points_rank_id=rank_id WHERE rank_from_group;

-- ได้ยศใหม่จากกลุ่ม (ทางไหนก็ตาม) ให้เริ่มนับคะแนนใหม่ ออกจากกลุ่มแล้วกลับมายศเดิมไม่ถูกรีเซ็ต
CREATE FUNCTION points_reset() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.rank_from_group AND NEW.rank_id IS NOT NULL AND NEW.rank_id IS DISTINCT FROM NEW.points_rank_id THEN
    IF NEW.points_rank_id IS NOT NULL THEN
      NEW.points_epoch := NEW.points_epoch + 1;
    END IF;
    NEW.points_rank_id := NEW.rank_id;
    NEW.promote_error := NULL;
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER users_points_reset BEFORE UPDATE ON users FOR EACH ROW EXECUTE FUNCTION points_reset();

-- ถ้ามีบทบาทชื่อ "ครูฝึก" ที่สร้างเองอยู่แล้ว ใช้อันนั้นเป็นบทบาทระบบ
UPDATE roles SET key='trainer', is_system=true
 WHERE name='ครูฝึก' AND key IS NULL AND NOT EXISTS (SELECT 1 FROM roles WHERE key='trainer');
