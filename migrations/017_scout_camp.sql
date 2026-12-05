-- ค่ายลูกเสือ: เวลาฐานผจญภัย 12 ฐาน (แมพส่งผ่าน game-link)
CREATE TABLE scout_runs (
  event_id    UUID PRIMARY KEY,
  roblox_id   TEXT NOT NULL,
  seconds     DOUBLE PRECISION NOT NULL CHECK (seconds > 0),
  splits      JSONB NOT NULL,
  finished_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX scout_runs_best ON scout_runs (roblox_id, seconds);

-- กันชนกับบทบาทที่สร้างเองไว้ก่อน: ตำแหน่งค่ายเป็นบทบาทระบบ (ใส่โดย seed)
UPDATE roles SET name = name || ' (เดิม)' WHERE key IS NULL AND name IN
  ('ผู้อำนวยการค่าย','รองผู้อำนวยการค่าย','ผู้กำกับกอง','รองผู้กำกับ','นายหมู่ลูกเสือ','ลูกเสือผู้เข้าค่าย');

-- หลักสูตรตั้งต้นของค่าย (แก้ชื่อ/คะแนนบนเว็บได้ภายหลัง)
INSERT INTO courses (name, detail, points) VALUES
  ('เข้าค่ายพักแรม 3 วัน 2 คืน', 'ค่ายลูกเสือชีวิตทหารไทย: พิธีเปิดค่าย ระเบียบแถว การอยู่ค่ายพักแรม และพิธีรอบกองไฟ', 100),
  ('ฝึกฐานผจญภัย 12 ฐาน', 'ผ่านฐานผจญภัยฐานที่ 01 ถึง 12 ตามลำดับ พร้อมบันทึกเวลา', 80),
  ('อบรมนายหมู่ลูกเสือ', 'การนำหมู่ สัญญาณนกหวีด การใช้ธงประจำหมู่ และการรายงานผู้กำกับ', 60)
ON CONFLICT (name) DO NOTHING;
