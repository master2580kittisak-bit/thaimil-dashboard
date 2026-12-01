-- ข้อมูลที่เกมส่งมาหาเว็บ: id ไม่ซ้ำ ทำให้เกมส่งซ้ำได้โดยไม่ถูกนับสองครั้ง
CREATE TABLE game_events (
  id          UUID PRIMARY KEY,
  type        TEXT NOT NULL,
  place_id    TEXT NOT NULL,
  job_id      TEXT NOT NULL,
  data        JSONB NOT NULL DEFAULT '{}',
  received_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX game_events_type_idx ON game_events (type, received_at DESC);
