-- การ์ดลิงก์บนหน้าหลัก (ใต้ภาพใหญ่) ที่ผู้ดูแลเพิ่มเองจากในเว็บ
CREATE TABLE site_links (
  id          serial PRIMARY KEY,
  title       text NOT NULL,
  description text NOT NULL DEFAULT '',
  url         text NOT NULL,
  image       bytea,
  image_at    timestamptz,
  closed      boolean NOT NULL DEFAULT false,
  closed_note text NOT NULL DEFAULT '',
  created_by  integer REFERENCES users(id) ON DELETE SET NULL,
  created_at  timestamptz NOT NULL DEFAULT now(),
  updated_at  timestamptz NOT NULL DEFAULT now()
);
