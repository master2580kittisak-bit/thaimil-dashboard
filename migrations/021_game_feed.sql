-- บันทึกในเกม: ใครฆ่าใคร, ใครถูกใส่กุญแจมือ/ปล่อยตัว, ใครเข้า/ออกเกม
CREATE TABLE game_feed (
  id            BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  event_id      UUID NOT NULL,          -- game_events.id ของชุดที่ส่งมา
  seq           SMALLINT NOT NULL,      -- ลำดับในชุด กันบันทึกซ้ำ
  kind          TEXT NOT NULL CHECK (kind IN ('kill','arrest','release','join','leave')),
  job_id        TEXT NOT NULL,
  actor_id      TEXT,                   -- Roblox user id ของผู้กระทำ (คนฆ่า/คนจับ/คนเข้าออก)
  actor_name    TEXT,
  actor_team    TEXT,
  target_id     TEXT,                   -- ผู้ถูกกระทำ
  target_name   TEXT,
  target_team   TEXT,
  detail        JSONB NOT NULL DEFAULT '{}',
  occurred_at   TIMESTAMPTZ NOT NULL,
  posted_at     TIMESTAMPTZ,            -- ส่งเข้า Discord แล้ว
  post_attempts SMALLINT NOT NULL DEFAULT 0,
  UNIQUE (event_id, seq)
);
CREATE INDEX game_feed_time_idx ON game_feed (occurred_at DESC);
CREATE INDEX game_feed_kind_idx ON game_feed (kind, occurred_at DESC);
CREATE INDEX game_feed_unposted_idx ON game_feed (id) WHERE posted_at IS NULL;
CREATE INDEX game_feed_actor_idx ON game_feed (actor_id, occurred_at DESC);

-- ห้อง Discord ที่ใช้ (ตั้งจากปุ่มบนเว็บ) แถวเดียว
CREATE TABLE game_feed_channels (
  id            BOOLEAN PRIMARY KEY DEFAULT true CHECK (id),
  category_id   TEXT,
  kill_id       TEXT,
  arrest_id     TEXT,
  presence_id   TEXT,
  updated_at    TIMESTAMPTZ NOT NULL DEFAULT now()
);
INSERT INTO game_feed_channels (id) VALUES (true);

-- เซิร์ฟเวอร์ในเกมที่ส่งรายชื่อคนออนไลน์มาล่าสุด (เงียบเกิน 5 นาที = ถือว่าปิดไปแล้ว)
CREATE TABLE game_servers (
  job_id   TEXT PRIMARY KEY,
  place_id TEXT NOT NULL,
  players  JSONB NOT NULL DEFAULT '[]',
  seen_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);
