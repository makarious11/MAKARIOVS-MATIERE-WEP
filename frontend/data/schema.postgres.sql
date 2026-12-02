-- L'VENUS — PostgreSQL Production Schema Reference
-- Matches the SQLite WAL relational engine in frontend/src/lib/sqlDatabase.ts

CREATE TABLE IF NOT EXISTS categories (
  slug TEXT PRIMARY KEY,
  id TEXT NOT NULL,
  sort_order INTEGER NOT NULL DEFAULT 1,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  data_json JSONB NOT NULL,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS products (
  id BIGINT PRIMARY KEY,
  slug TEXT UNIQUE NOT NULL,
  category_slug TEXT NOT NULL DEFAULT 'parfums',
  is_hidden BOOLEAN NOT NULL DEFAULT FALSE,
  featured_on_home BOOLEAN NOT NULL DEFAULT TRUE,
  data_json JSONB NOT NULL,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS orders (
  id TEXT PRIMARY KEY,
  phone TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'Processing',
  payment_method TEXT NOT NULL DEFAULT 'COD',
  payment_status TEXT NOT NULL DEFAULT 'pending',
  payment_ref TEXT,
  total NUMERIC(12, 2) NOT NULL DEFAULT 0,
  order_date TEXT NOT NULL DEFAULT '',
  created_seq BIGINT NOT NULL,
  data_json JSONB NOT NULL
);

CREATE TABLE IF NOT EXISTS patrons (
  id TEXT PRIMARY KEY,
  norm_phone TEXT NOT NULL DEFAULT '',
  email_lower TEXT NOT NULL DEFAULT '',
  data_json JSONB NOT NULL,
  updated_seq BIGINT NOT NULL
);

CREATE TABLE IF NOT EXISTS coupons (
  id BIGINT PRIMARY KEY,
  code TEXT UNIQUE NOT NULL,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  used_count INTEGER NOT NULL DEFAULT 0,
  data_json JSONB NOT NULL
);

CREATE TABLE IF NOT EXISTS payment_claims (
  order_number TEXT PRIMARY KEY REFERENCES orders(id) ON DELETE CASCADE,
  method TEXT NOT NULL,
  expected_amount NUMERIC(12, 2) NOT NULL,
  screenshot_hash TEXT UNIQUE,
  reference_id TEXT NOT NULL DEFAULT '',
  sender_phone TEXT NOT NULL DEFAULT '',
  verification_status TEXT NOT NULL,
  stock_deducted BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  data_json JSONB NOT NULL
);

CREATE TABLE IF NOT EXISTS payment_sms_ledger (
  id TEXT PRIMARY KEY,
  sms_hash TEXT UNIQUE NOT NULL,
  channel TEXT NOT NULL,
  amount NUMERIC(12, 2) NOT NULL,
  sender_phone TEXT NOT NULL DEFAULT '',
  reference_id TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL,
  matched_order_number TEXT,
  received_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  data_json JSONB NOT NULL
);

CREATE TABLE IF NOT EXISTS payment_audit (
  seq BIGINT PRIMARY KEY,
  id TEXT UNIQUE NOT NULL,
  timestamp TIMESTAMPTZ NOT NULL,
  event TEXT NOT NULL,
  order_number TEXT NOT NULL,
  method TEXT NOT NULL,
  amount NUMERIC(12, 2) NOT NULL,
  actor TEXT NOT NULL,
  ip TEXT NOT NULL,
  details TEXT NOT NULL,
  prev_hash TEXT NOT NULL,
  entry_hash TEXT NOT NULL
);
