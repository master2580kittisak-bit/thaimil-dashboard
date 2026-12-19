-- ในแมพ: ล็อกโซนลานฝึก ประกาศกลางจอ และสถานะที่ส่งเข้าเกมล่าสุด
CREATE TABLE zone_locks (
  zone_id     TEXT PRIMARY KEY,
  training_id INTEGER REFERENCES trainings(id) ON DELETE CASCADE,  -- NULL = ทุกการฝึกที่อยู่ในช่วงเวลาล็อก
  locked_by   INTEGER REFERENCES users(id) ON DELETE SET NULL,
  locked_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
  expires_at  TIMESTAMPTZ NOT NULL
);

CREATE TABLE game_announcements (
  id      INTEGER GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  text    TEXT NOT NULL,
  sent_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
  sent_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- แถวเดียว: lease กันหลายอินสแตนซ์เขียนสถานะเข้าเกมสลับลำดับกัน
CREATE TABLE game_stage (
  id          BOOLEAN PRIMARY KEY DEFAULT true CHECK (id),
  pushed_hash TEXT,
  pushed_at   TIMESTAMPTZ,
  lease_until TIMESTAMPTZ NOT NULL DEFAULT '-infinity',
  error       TEXT
);
INSERT INTO game_stage (id) VALUES (true);
