-- ห้องโหลดแอปใน Discord (บอทสร้างห้องเองครั้งแรก)
CREATE TABLE app_board (
  id         BOOLEAN PRIMARY KEY DEFAULT true CHECK (id),
  channel_id TEXT,
  message_id TEXT,
  hash       TEXT,
  synced_at  TIMESTAMPTZ NOT NULL DEFAULT 'epoch'
);
INSERT INTO app_board VALUES (true);
