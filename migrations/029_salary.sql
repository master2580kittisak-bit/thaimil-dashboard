-- กองทุนและเงินเดือน: กองทุนหลัก > บอร์ดบริหาร > ลำดับ 800+ > กระเป๋าเงินในเกม
CREATE TABLE treasury (
  id       BOOLEAN PRIMARY KEY DEFAULT true CHECK (id),
  balance  BIGINT NOT NULL CHECK (balance >= 0),
  weekly   BIGINT NOT NULL CHECK (weekly > 0),
  next_at  TIMESTAMPTZ NOT NULL,
  payee_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
  blocked  TEXT                                    -- เหตุที่งวดล่าสุดยังจ่ายไม่ได้
);
INSERT INTO treasury (balance, weekly, next_at, payee_id)
VALUES (71000000, 10000000, '2026-12-24 00:00+07',
        (SELECT user_id FROM roblox_accounts WHERE lower(username)='kingrin009' LIMIT 1));

-- เจ้าของแมพสั่ง (23 ธ.ค. 2569): KingRin009 มีสิทธิ์เท่าเจ้าของทุกอย่าง
WITH added AS (
  INSERT INTO user_roles (user_id, role_id)
  SELECT a.user_id, r.id FROM roblox_accounts a, roles r WHERE lower(a.username)='kingrin009' AND r.key='owner'
  ON CONFLICT DO NOTHING RETURNING user_id
)
INSERT INTO audit_logs (source, action, target_user_id, detail)
SELECT 'system', 'role.assign', user_id, '{"role":"เจ้าของเว็บ","reason":"คำสั่งเจ้าของแมพ"}' FROM added;

CREATE TABLE fund_accounts (
  user_id INTEGER PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  balance BIGINT NOT NULL DEFAULT 0 CHECK (balance >= 0)
);

-- สมุดกองทุน: เพิ่มได้อย่างเดียว แก้ได้เฉพาะรายการที่รอผู้อนุมัติ
CREATE TABLE fund_entries (
  id          INTEGER GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  receipt     TEXT UNIQUE,
  request_id  UUID,
  kind        TEXT NOT NULL CHECK (kind IN ('weekly','topup','cut','fund','salary','bonus')),
  from_id     INTEGER REFERENCES users(id) ON DELETE SET NULL,
  from_name   TEXT NOT NULL,
  to_id       INTEGER REFERENCES users(id) ON DELETE SET NULL,
  to_name     TEXT NOT NULL,
  to_roblox   TEXT,
  amount      BIGINT NOT NULL CHECK (amount > 0),
  category    TEXT NOT NULL,
  reason      TEXT NOT NULL DEFAULT '',
  document    TEXT NOT NULL DEFAULT '',
  period      DATE,
  status      TEXT NOT NULL DEFAULT 'done' CHECK (status IN ('waiting','done','rejected')),
  decided_by  INTEGER REFERENCES users(id) ON DELETE SET NULL,
  decide_note TEXT NOT NULL DEFAULT '',
  from_after  BIGINT,
  to_after    BIGINT,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  done_at     TIMESTAMPTZ
);
CREATE UNIQUE INDEX fund_entries_request ON fund_entries (request_id, to_id);
CREATE UNIQUE INDEX fund_entries_week ON fund_entries (period) WHERE kind='weekly';
-- เงินเดือนคนละงวดเดียวต่อสัปดาห์
CREATE UNIQUE INDEX fund_entries_salary ON fund_entries (to_id, period) WHERE kind='salary' AND status <> 'rejected';
CREATE INDEX fund_entries_from ON fund_entries (from_id, created_at);
CREATE INDEX fund_entries_to ON fund_entries (to_id, created_at);

CREATE TABLE salary_rates (
  tier   TEXT PRIMARY KEY CHECK (tier IN ('private','nco','officer','field','general')),
  amount INTEGER NOT NULL CHECK (amount BETWEEN 0 AND 1000000)
);
INSERT INTO salary_rates VALUES ('private',5000), ('nco',10000), ('officer',20000), ('field',35000), ('general',60000);

-- รายการเงินที่ระบบตรวจพบว่าผิดปกติ และคำชี้แจง
CREATE TABLE money_alerts (
  id           INTEGER GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  roblox_id    TEXT,
  user_id      INTEGER REFERENCES users(id) ON DELETE CASCADE,
  name         TEXT NOT NULL,
  rule         TEXT NOT NULL,
  detail       TEXT NOT NULL,
  froze        BOOLEAN NOT NULL DEFAULT false,
  status       TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open','explained','cleared','upheld')),
  explanation  TEXT NOT NULL DEFAULT '',
  explained_at TIMESTAMPTZ,
  decided_by   INTEGER REFERENCES users(id) ON DELETE SET NULL,
  decided_at   TIMESTAMPTZ,
  note         TEXT NOT NULL DEFAULT '',
  created_at   TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX money_alerts_who ON money_alerts (roblox_id, created_at);
CREATE INDEX money_alerts_open ON money_alerts (created_at) WHERE status IN ('open','explained');

ALTER TABLE bank_credits DROP CONSTRAINT bank_credits_kind_check;
ALTER TABLE bank_credits ADD CONSTRAINT bank_credits_kind_check CHECK (kind IN ('transfer','prize','salary'));
