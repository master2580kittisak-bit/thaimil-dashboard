CREATE TABLE ranks (
  id         INTEGER GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  name       TEXT NOT NULL UNIQUE,
  sort_order INTEGER NOT NULL
);

CREATE TABLE users (
  id            INTEGER GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  discord_id    TEXT NOT NULL UNIQUE,
  discord_name  TEXT NOT NULL,
  avatar        TEXT,
  status        TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','active','suspended')),
  rank_id       INTEGER REFERENCES ranks(id) ON DELETE SET NULL,
  created_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
  last_login_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE sessions (
  token_hash TEXT PRIMARY KEY,
  user_id    INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  expires_at TIMESTAMPTZ NOT NULL
);

CREATE TABLE roles (
  id        INTEGER GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  key       TEXT UNIQUE,                 -- เฉพาะบทบาทระบบ: owner / board / member
  name      TEXT NOT NULL UNIQUE,
  level     INTEGER NOT NULL,
  color     TEXT NOT NULL DEFAULT '#8a8f7a',
  is_system BOOLEAN NOT NULL DEFAULT false
);

CREATE TABLE permissions (
  key      TEXT PRIMARY KEY,
  label    TEXT NOT NULL,
  category TEXT NOT NULL
);

CREATE TABLE role_permissions (
  role_id        INTEGER NOT NULL REFERENCES roles(id) ON DELETE CASCADE,
  permission_key TEXT NOT NULL REFERENCES permissions(key) ON DELETE CASCADE,
  PRIMARY KEY (role_id, permission_key)
);

CREATE TABLE user_roles (
  user_id    INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  role_id    INTEGER NOT NULL REFERENCES roles(id) ON DELETE CASCADE,
  team_scope TEXT NOT NULL DEFAULT '',   -- '' = ทุกสังกัด
  granted_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
  granted_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, role_id, team_scope)
);

CREATE TABLE audit_logs (
  id             INTEGER GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  actor_id       INTEGER REFERENCES users(id) ON DELETE SET NULL,
  source         TEXT NOT NULL CHECK (source IN ('web','bot','system')),
  action         TEXT NOT NULL,
  target_user_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
  detail         JSONB NOT NULL DEFAULT '{}',
  created_at     TIMESTAMPTZ NOT NULL DEFAULT now()
);

INSERT INTO ranks (name, sort_order) VALUES
  ('พลทหาร',1),('สิบตรี',2),('สิบโท',3),('สิบเอก',4),
  ('จ่าสิบตรี',5),('จ่าสิบโท',6),('จ่าสิบเอก',7),
  ('ร้อยตรี',8),('ร้อยโท',9),('ร้อยเอก',10),
  ('พันตรี',11),('พันโท',12),('พันเอก',13),
  ('พลตรี',14),('พลโท',15),('พลเอก',16);
