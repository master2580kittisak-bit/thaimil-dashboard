-- อยู่ในเซิร์ฟเวอร์ Discord ไหม ณ ล็อกอินล่าสุด (NULL = ยังไม่เคยตรวจ)
ALTER TABLE users ADD COLUMN in_guild BOOLEAN;
