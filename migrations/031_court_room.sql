-- ห้องเสียง Discord สำหรับนัดพิจารณาคดี บอทสร้างครั้งเดียว
ALTER TABLE court_state ADD COLUMN room_id TEXT, ADD COLUMN room_at TIMESTAMPTZ NOT NULL DEFAULT 'epoch';
