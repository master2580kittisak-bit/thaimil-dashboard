-- งานที่มอบหมาย: งาน 1 ชิ้น -> ผู้รับหลายคน (รายชื่อถูกกำหนดตอนสั่งงาน)
CREATE TABLE assignments (
  id           INTEGER GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  title        TEXT NOT NULL,
  detail       TEXT NOT NULL,
  points       INTEGER NOT NULL CHECK (points BETWEEN 1 AND 500),
  due_at       TIMESTAMPTZ NOT NULL,
  audience     TEXT NOT NULL,  -- คำอธิบายผู้รับ ไว้แสดงผล
  created_by   INTEGER REFERENCES users(id) ON DELETE SET NULL,
  created_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
  cancelled_at TIMESTAMPTZ
);

CREATE TABLE assignment_members (
  id            INTEGER GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  assignment_id INTEGER NOT NULL REFERENCES assignments(id) ON DELETE CASCADE,
  user_id       INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  status        TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','submitted','approved','returned')),
  note          TEXT NOT NULL DEFAULT '',
  round         INTEGER NOT NULL DEFAULT 0,  -- ส่งครั้งที่เท่าไร กันตรวจงานฉบับที่ถูกแก้ไปแล้ว
  submitted_at  TIMESTAMPTZ,
  reviewed_by   INTEGER REFERENCES users(id) ON DELETE SET NULL,
  reviewed_at   TIMESTAMPTZ,
  review_note   TEXT,
  UNIQUE (assignment_id, user_id)
);
CREATE INDEX assignment_members_user ON assignment_members (user_id);
CREATE INDEX assignment_members_review ON assignment_members (submitted_at) WHERE status = 'submitted';

CREATE TABLE assignment_images (
  id         INTEGER GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  member_id  INTEGER NOT NULL REFERENCES assignment_members(id) ON DELETE CASCADE,
  data       BYTEA NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX assignment_images_member ON assignment_images (member_id);
