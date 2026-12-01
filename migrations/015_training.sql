-- หลักสูตรและการฝึก
CREATE TABLE courses (
  id         INTEGER GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  name       TEXT NOT NULL UNIQUE,
  detail     TEXT NOT NULL,
  points     INTEGER NOT NULL CHECK (points BETWEEN 0 AND 500),  -- คะแนนแนะนำตอนตรวจ
  active     BOOLEAN NOT NULL DEFAULT true,
  created_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- ยศต้นทาง/ปลายทางเก็บเป็นลำดับ+ชื่อ ไม่อ้าง ranks.id เพราะการซิงก์กลุ่มลบ/รวมยศได้
-- (ถ้าอ้างแล้วถูกลบ เงื่อนไขยศจะหายเงียบ ๆ กลายเป็นใครก็สมัครได้)
CREATE TABLE trainings (
  id           INTEGER GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  course_id    INTEGER NOT NULL REFERENCES courses(id),
  title        TEXT NOT NULL,
  detail       TEXT NOT NULL,
  from_order   INTEGER,
  from_name    TEXT,
  to_order     INTEGER,
  to_name      TEXT,
  starts_at    TIMESTAMPTZ NOT NULL,
  ends_at      TIMESTAMPTZ NOT NULL,
  capacity     INTEGER NOT NULL CHECK (capacity BETWEEN 1 AND 100),
  status       TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open','review','approved','rejected','cancelled')),
  created_by   INTEGER REFERENCES users(id) ON DELETE SET NULL,
  created_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
  closed_by    INTEGER REFERENCES users(id) ON DELETE SET NULL,
  closed_at    TIMESTAMPTZ,
  close_note   TEXT,            -- สรุปผลตอนปิด หรือเหตุผลที่ยกเลิก
  reviewed_by  INTEGER REFERENCES users(id) ON DELETE SET NULL,
  reviewed_at  TIMESTAMPTZ,
  review_note  TEXT,
  -- ข้อความประกาศใน Discord: dirty = ต้องส่ง/แก้ใหม่, lock กันหลายอินสแตนซ์แก้ชนกัน
  discord_channel_id TEXT,
  discord_message_id TEXT,
  discord_dirty      BOOLEAN NOT NULL DEFAULT true,
  discord_lock_until TIMESTAMPTZ,
  discord_attempts   INTEGER NOT NULL DEFAULT 0,
  discord_started    BOOLEAN NOT NULL DEFAULT false,  -- อัปเดตปุ่มหลังถึงเวลาเริ่มแล้วหรือยัง
  CHECK (ends_at > starts_at)
);
CREATE INDEX trainings_status ON trainings (status, starts_at);
CREATE INDEX trainings_discord ON trainings (id) WHERE discord_dirty;

CREATE TABLE training_trainers (
  training_id INTEGER NOT NULL REFERENCES trainings(id) ON DELETE CASCADE,
  user_id     INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  PRIMARY KEY (training_id, user_id)
);

CREATE TABLE training_applications (
  id          INTEGER GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  training_id INTEGER NOT NULL REFERENCES trainings(id) ON DELETE CASCADE,
  user_id     INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  status      TEXT NOT NULL DEFAULT 'applied' CHECK (status IN ('applied','withdrawn')),
  reason      TEXT NOT NULL,
  experience  TEXT NOT NULL DEFAULT '',
  note        TEXT NOT NULL DEFAULT '',
  rank_name   TEXT,                -- ข้อมูล ณ วันที่สมัคร
  points      INTEGER NOT NULL DEFAULT 0,
  conduct     INTEGER NOT NULL DEFAULT 100,
  is_student  BOOLEAN NOT NULL DEFAULT false,
  source      TEXT NOT NULL DEFAULT 'web' CHECK (source IN ('web','bot')),
  applied_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  attendance  TEXT CHECK (attendance IN ('present','absent')),  -- absent = ถูกถอนเพราะไม่มา
  checked_by  INTEGER REFERENCES users(id) ON DELETE SET NULL,
  checked_at  TIMESTAMPTZ,
  result      TEXT CHECK (result IN ('passed','failed')),
  awarded     INTEGER,
  UNIQUE (training_id, user_id)
);
CREATE INDEX training_applications_user ON training_applications (user_id);

CREATE TABLE training_images (
  id          INTEGER GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  training_id INTEGER NOT NULL REFERENCES trainings(id) ON DELETE CASCADE,
  data        BYTEA NOT NULL,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX training_images_training ON training_images (training_id);
