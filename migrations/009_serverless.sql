-- กันหลายอินสแตนซ์อัปโหลดตรา/ส่งรายชื่อหน่วยพร้อมกัน
ALTER TABLE unit_sync ADD COLUMN locked_until TIMESTAMPTZ;
