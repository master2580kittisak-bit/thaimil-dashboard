-- ภารกิจอัตโนมัติ ผู้ช่วยตรวจการ ศาลทหาร และห้อง Discord สองห้อง

-- เวลาประจำการต่อวัน นับจากรายชื่อคนออนไลน์ที่เกมส่งมา
CREATE TABLE duty_days (
  user_id     INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  day         DATE NOT NULL,
  seconds     INTEGER NOT NULL DEFAULT 0,
  unit_secs   INTEGER NOT NULL DEFAULT 0,   -- อยู่ในสังกัดทหาร
  squad_secs  INTEGER NOT NULL DEFAULT 0,   -- อยู่พร้อมคนสังกัดเดียวกัน 3 คนขึ้นไป
  evening_secs INTEGER NOT NULL DEFAULT 0,  -- ช่วง 19:00-22:00
  seen_at     TIMESTAMPTZ,
  briefed_at  TIMESTAMPTZ,                  -- แจ้งคำสั่งประจำวันแล้ว
  reported_at TIMESTAMPTZ,                  -- กดรายงานตัวบนเว็บ
  PRIMARY KEY (user_id, day)
);
CREATE INDEX duty_days_day ON duty_days (day);

CREATE TABLE court_state (
  id           BOOLEAN PRIMARY KEY DEFAULT true CHECK (id),
  started_at   TIMESTAMPTZ NOT NULL DEFAULT now(),  -- เหตุก่อนเวลานี้ไม่เอาผิด
  swept_at     TIMESTAMPTZ NOT NULL DEFAULT 'epoch',
  paused_until TIMESTAMPTZ                          -- พักการตรวจเหตุยิงในแมพระหว่างกิจกรรม
);
INSERT INTO court_state DEFAULT VALUES;

CREATE TABLE cases (
  id              INTEGER GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  user_id         INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  offence         TEXT NOT NULL,
  source          TEXT NOT NULL CHECK (source IN ('system','complaint')),
  complainant_id  INTEGER REFERENCES users(id) ON DELETE SET NULL,
  stage           TEXT NOT NULL,
  stage_at        TIMESTAMPTZ NOT NULL DEFAULT now(),
  due_at          TIMESTAMPTZ,
  plea            TEXT CHECK (plea IN ('confess','deny','silent')),
  lawyer_id       INTEGER REFERENCES users(id) ON DELETE SET NULL,
  investigator_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
  prosecutor_id   INTEGER REFERENCES users(id) ON DELETE SET NULL,
  judge_id        INTEGER REFERENCES users(id) ON DELETE SET NULL,
  hearing_at      TIMESTAMPTZ,
  room_id         TEXT,
  room_name       TEXT,
  postponed       BOOLEAN NOT NULL DEFAULT false,
  reminded_at     TIMESTAMPTZ,
  outcome         TEXT CHECK (outcome IN ('guilty','probation','acquitted','dismissed')),
  penalty         SMALLINT NOT NULL DEFAULT 0 CHECK (penalty BETWEEN 0 AND 100),
  probation_until TIMESTAMPTZ,
  conduct_id      INTEGER REFERENCES conduct_entries(id) ON DELETE SET NULL,
  created_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
  closed_at       TIMESTAMPTZ
);
CREATE INDEX cases_user ON cases (user_id, id DESC);
CREATE INDEX cases_due ON cases (due_at) WHERE closed_at IS NULL;
CREATE UNIQUE INDEX cases_one_system ON cases (user_id, offence) WHERE closed_at IS NULL AND source = 'system';

-- สำนวนคดี: ทุกขั้นตอนเพิ่มได้อย่างเดียว
CREATE TABLE case_events (
  id         INTEGER GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  case_id    INTEGER NOT NULL REFERENCES cases(id) ON DELETE CASCADE,
  stage      TEXT NOT NULL,
  actor_id   INTEGER REFERENCES users(id) ON DELETE SET NULL,
  title      TEXT NOT NULL,
  text       TEXT NOT NULL DEFAULT '',
  private    BOOLEAN NOT NULL DEFAULT false,  -- เฉพาะเจ้าหน้าที่
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX case_events_case ON case_events (case_id, id);

-- เหตุที่ใช้ไปแล้ว กันนำเหตุเดิมมาเปิดคดีซ้ำ
CREATE TABLE case_refs (
  ref     TEXT PRIMARY KEY,
  case_id INTEGER NOT NULL REFERENCES cases(id) ON DELETE CASCADE,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  offence TEXT NOT NULL,
  at      TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX case_refs_user ON case_refs (user_id, offence, at DESC);

-- โทษจากคำพิพากษามีสำนวนคดีเป็นหลักฐานแทนรูป
ALTER TABLE conduct_entries ALTER COLUMN evidence DROP NOT NULL;

CREATE TABLE finance_board (
  id BOOLEAN PRIMARY KEY DEFAULT true CHECK (id), channel_id TEXT, message_id TEXT, hash TEXT,
  synced_at TIMESTAMPTZ NOT NULL DEFAULT 'epoch'
);
INSERT INTO finance_board DEFAULT VALUES;
CREATE TABLE court_board (
  id BOOLEAN PRIMARY KEY DEFAULT true CHECK (id), channel_id TEXT, message_id TEXT, hash TEXT,
  synced_at TIMESTAMPTZ NOT NULL DEFAULT 'epoch'
);
INSERT INTO court_board DEFAULT VALUES;
