-- ============================================================================
-- KoraPay CI — Core Fintech Schema & Double-Entry Immutable Ledger
-- Target: PostgreSQL 15+ (Supabase)
-- Currency: XOF (FCFA) — integer minor-free units
-- ============================================================================

CREATE EXTENSION IF NOT EXISTS "pgcrypto";

-- ----------------------------------------------------------------------------
-- Enums
-- ----------------------------------------------------------------------------
CREATE TYPE kyc_tier_enum AS ENUM ('TIER_0_BASIC', 'TIER_1_VERIFIED', 'TIER_2_MERCHANT');
CREATE TYPE wallet_type_enum AS ENUM ('MAIN', 'COFFRE', 'MERCHANT', 'AGENT', 'SYSTEM');
CREATE TYPE tx_type_enum AS ENUM (
  'P2P_TRANSFER',
  'MERCHANT_PAYMENT',
  'BILL_PAYMENT',
  'AIRTIME',
  'CASH_IN',
  'CASH_OUT',
  'COFFRE_TRANSFER',
  'REVERSAL'
);
CREATE TYPE tx_status_enum AS ENUM (
  'CREATED',
  'PENDING_AUTH',
  'PROCESSING',
  'PENDING_EXTERNAL',
  'COMPLETED',
  'FAILED',
  'REVERSED'
);
CREATE TYPE ledger_dir_enum AS ENUM ('DEBIT', 'CREDIT');
CREATE TYPE ledger_account_type_enum AS ENUM ('ASSET', 'LIABILITY', 'REVENUE', 'EXPENSE');

-- ----------------------------------------------------------------------------
-- 1. Users & Profiles
-- ----------------------------------------------------------------------------
CREATE TABLE users (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  auth_user_id UUID UNIQUE, -- Maps to auth.users(id) in Supabase Auth
  phone_e164 TEXT NOT NULL UNIQUE CHECK (phone_e164 ~ '^\+225[0-9]{10}$'),
  phone_hash TEXT NOT NULL UNIQUE, -- SHA-256 of normalized E.164 for contact discovery
  pin_hash TEXT, -- Argon2id hash stored server-side only
  pin_failed_attempts INT NOT NULL DEFAULT 0 CHECK (pin_failed_attempts >= 0),
  pin_locked_until TIMESTAMPTZ,
  status TEXT NOT NULL DEFAULT 'ACTIVE' CHECK (status IN ('ACTIVE', 'SUSPENDED', 'CLOSED')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE user_profiles (
  user_id UUID PRIMARY KEY REFERENCES users(id) ON DELETE RESTRICT,
  full_name TEXT NOT NULL CHECK (char_length(trim(full_name)) >= 2),
  preferred_language TEXT NOT NULL DEFAULT 'fr' CHECK (preferred_language IN ('fr', 'en')),
  kyc_tier kyc_tier_enum NOT NULL DEFAULT 'TIER_0_BASIC',
  daily_tx_limit_xof BIGINT NOT NULL DEFAULT 200000 CHECK (daily_tx_limit_xof > 0),
  max_balance_xof BIGINT NOT NULL DEFAULT 200000 CHECK (max_balance_xof > 0),
  monthly_topup_limit_xof BIGINT NOT NULL DEFAULT 200000 CHECK (monthly_topup_limit_xof > 0),
  avatar_url TEXT,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- ----------------------------------------------------------------------------
-- 2. Devices & Anti-Replay Nonces
-- ----------------------------------------------------------------------------
CREATE TABLE devices (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  device_fingerprint TEXT NOT NULL,
  device_name TEXT,
  platform TEXT CHECK (platform IN ('ios', 'android', 'web')),
  push_token TEXT,
  is_trusted BOOLEAN NOT NULL DEFAULT true,
  last_seen_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  revoked_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (user_id, device_fingerprint)
);

CREATE TABLE request_nonces (
  nonce TEXT PRIMARY KEY,
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  expires_at TIMESTAMPTZ NOT NULL
);

-- ----------------------------------------------------------------------------
-- 3. KYC Records
-- ----------------------------------------------------------------------------
CREATE TABLE kyc_records (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  document_type TEXT NOT NULL CHECK (document_type IN ('CNI', 'PASSPORT', 'RESIDENCE_CARD')),
  document_number_enc BYTEA NOT NULL,
  document_front_path TEXT NOT NULL,
  document_back_path TEXT,
  selfie_path TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'PENDING' CHECK (status IN ('PENDING', 'APPROVED', 'REJECTED')),
  rejection_reason TEXT,
  reviewed_by UUID,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  reviewed_at TIMESTAMPTZ
);

-- ----------------------------------------------------------------------------
-- 4. Wallets & Materialized Locked Balances
-- ----------------------------------------------------------------------------
CREATE TABLE wallets (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID REFERENCES users(id) ON DELETE RESTRICT, -- NULL for system wallets
  wallet_type wallet_type_enum NOT NULL,
  system_code TEXT UNIQUE, -- e.g. 'SYS_FEE_REVENUE', 'SYS_PENDING_HOLD', 'SYS_PSP_CLEARING'
  currency CHAR(3) NOT NULL DEFAULT 'XOF' CHECK (currency = 'XOF'),
  status TEXT NOT NULL DEFAULT 'ACTIVE' CHECK (status IN ('ACTIVE', 'FROZEN', 'CLOSED')),
  locked_until TIMESTAMPTZ, -- Used by COFFRE vault
  next_lock_allowed_at TIMESTAMPTZ, -- Cooldown after early COFFRE unlock
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT chk_wallet_owner CHECK (
    (wallet_type = 'SYSTEM' AND user_id IS NULL AND system_code IS NOT NULL) OR
    (wallet_type <> 'SYSTEM' AND user_id IS NOT NULL)
  )
);

CREATE UNIQUE INDEX uq_user_wallet_type
  ON wallets (user_id, wallet_type)
  WHERE user_id IS NOT NULL AND wallet_type IN ('MAIN', 'COFFRE');

CREATE TABLE wallet_balances (
  wallet_id UUID PRIMARY KEY REFERENCES wallets(id) ON DELETE RESTRICT,
  available_xof BIGINT NOT NULL DEFAULT 0 CHECK (available_xof >= 0),
  held_xof BIGINT NOT NULL DEFAULT 0 CHECK (held_xof >= 0),
  version BIGINT NOT NULL DEFAULT 1,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- ----------------------------------------------------------------------------
-- 5. Double-Entry Immutable Financial Ledger
-- ----------------------------------------------------------------------------
CREATE TABLE ledger_accounts (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  wallet_id UUID UNIQUE REFERENCES wallets(id) ON DELETE RESTRICT,
  account_code TEXT NOT NULL UNIQUE,
  account_type ledger_account_type_enum NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE transactions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  reference_code TEXT NOT NULL UNIQUE,
  idempotency_key UUID NOT NULL UNIQUE,
  parent_transaction_id UUID REFERENCES transactions(id) ON DELETE RESTRICT,
  tx_type tx_type_enum NOT NULL,
  status tx_status_enum NOT NULL DEFAULT 'CREATED',
  initiator_user_id UUID NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  source_wallet_id UUID REFERENCES wallets(id) ON DELETE RESTRICT,
  destination_wallet_id UUID REFERENCES wallets(id) ON DELETE RESTRICT,
  amount_xof BIGINT NOT NULL CHECK (amount_xof > 0),
  fee_xof BIGINT NOT NULL DEFAULT 0 CHECK (fee_xof >= 0),
  total_xof BIGINT GENERATED ALWAYS AS (amount_xof + fee_xof) STORED,
  external_reference TEXT,
  metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  completed_at TIMESTAMPTZ
);

CREATE TABLE ledger_entries (
  id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  transaction_id UUID NOT NULL REFERENCES transactions(id) ON DELETE RESTRICT,
  ledger_account_id UUID NOT NULL REFERENCES ledger_accounts(id) ON DELETE RESTRICT,
  direction ledger_dir_enum NOT NULL,
  amount_xof BIGINT NOT NULL CHECK (amount_xof > 0),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Immutability guard: ledger_entries can NEVER be updated or deleted
CREATE OR REPLACE FUNCTION fn_prevent_ledger_mutation()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
BEGIN
  RAISE EXCEPTION 'ledger_entries is append-only and immutable; post a compensating reversal transaction instead';
END;
$$;

CREATE TRIGGER trg_ledger_immutable
  BEFORE UPDATE OR DELETE ON ledger_entries
  FOR EACH ROW
  EXECUTE FUNCTION fn_prevent_ledger_mutation();

-- Double-entry zero-sum guard enforced at transaction COMMIT
CREATE OR REPLACE FUNCTION fn_assert_balanced_tx()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
DECLARE
  v_net BIGINT;
  v_count INT;
BEGIN
  SELECT
    COALESCE(SUM(CASE WHEN direction = 'CREDIT' THEN amount_xof ELSE -amount_xof END), 0),
    COUNT(*)
  INTO v_net, v_count
  FROM ledger_entries
  WHERE transaction_id = NEW.transaction_id;

  IF v_count < 2 THEN
    RAISE EXCEPTION 'Transaction % must have at least 2 ledger entries (found %)', NEW.transaction_id, v_count;
  END IF;

  IF v_net <> 0 THEN
    RAISE EXCEPTION 'Unbalanced ledger entries for transaction % (net=%)', NEW.transaction_id, v_net;
  END IF;

  RETURN NULL;
END;
$$;

CREATE CONSTRAINT TRIGGER trg_assert_balanced_tx
  AFTER INSERT ON ledger_entries
  DEFERRABLE INITIALLY DEFERRED
  FOR EACH ROW
  EXECUTE FUNCTION fn_assert_balanced_tx();

-- ----------------------------------------------------------------------------
-- 6. Transaction Details, Fees, Receipts & Merchants
-- ----------------------------------------------------------------------------
CREATE TABLE transaction_recipients (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  transaction_id UUID NOT NULL REFERENCES transactions(id) ON DELETE RESTRICT,
  recipient_type TEXT NOT NULL CHECK (recipient_type IN ('USER', 'MERCHANT', 'BILLER', 'TELCO', 'AGENT', 'BANK_OR_PISPI')),
  recipient_phone TEXT,
  recipient_name TEXT NOT NULL,
  external_provider TEXT,
  biller_account_ref TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE transaction_fees (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  transaction_id UUID NOT NULL REFERENCES transactions(id) ON DELETE RESTRICT,
  fee_rule_code TEXT NOT NULL,
  payer_side TEXT NOT NULL CHECK (payer_side IN ('SENDER', 'MERCHANT', 'PLATFORM')),
  base_amount_xof BIGINT NOT NULL CHECK (base_amount_xof > 0),
  fee_rate_bps INT NOT NULL CHECK (fee_rate_bps >= 0),
  fee_amount_xof BIGINT NOT NULL CHECK (fee_amount_xof >= 0),
  tax_amount_xof BIGINT NOT NULL DEFAULT 0 CHECK (tax_amount_xof >= 0),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE transaction_receipts (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  transaction_id UUID NOT NULL UNIQUE REFERENCES transactions(id) ON DELETE RESTRICT,
  receipt_number TEXT NOT NULL UNIQUE,
  payload_json JSONB NOT NULL,
  signature_hash TEXT NOT NULL,
  generated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE merchants (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_user_id UUID NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  wallet_id UUID NOT NULL UNIQUE REFERENCES wallets(id) ON DELETE RESTRICT,
  merchant_code TEXT NOT NULL UNIQUE,
  business_name TEXT NOT NULL,
  category TEXT NOT NULL,
  fee_bps INT NOT NULL DEFAULT 100 CHECK (fee_bps >= 0 AND fee_bps <= 500),
  webhook_url TEXT,
  webhook_secret_enc BYTEA,
  status TEXT NOT NULL DEFAULT 'PENDING' CHECK (status IN ('PENDING', 'ACTIVE', 'SUSPENDED')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE payment_requests (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  requester_wallet_id UUID NOT NULL REFERENCES wallets(id) ON DELETE RESTRICT,
  payer_user_id UUID REFERENCES users(id) ON DELETE RESTRICT,
  amount_xof BIGINT NOT NULL CHECK (amount_xof > 0),
  description TEXT,
  status TEXT NOT NULL DEFAULT 'PENDING' CHECK (status IN ('PENDING', 'PAID', 'EXPIRED', 'CANCELLED')),
  transaction_id UUID REFERENCES transactions(id) ON DELETE RESTRICT,
  expires_at TIMESTAMPTZ NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE qr_payment_sessions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  qr_token TEXT NOT NULL UNIQUE,
  merchant_id UUID REFERENCES merchants(id) ON DELETE RESTRICT,
  wallet_id UUID NOT NULL REFERENCES wallets(id) ON DELETE RESTRICT,
  session_type TEXT NOT NULL CHECK (session_type IN ('STATIC', 'DYNAMIC')),
  amount_xof BIGINT CHECK (amount_xof > 0),
  nonce TEXT NOT NULL UNIQUE,
  status TEXT NOT NULL DEFAULT 'ACTIVE' CHECK (status IN ('ACTIVE', 'USED', 'EXPIRED', 'REVOKED')),
  expires_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- ----------------------------------------------------------------------------
-- 7. Notifications, Disputes & Audit Logs
-- ----------------------------------------------------------------------------
CREATE TABLE notifications (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  transaction_id UUID REFERENCES transactions(id) ON DELETE RESTRICT,
  channel TEXT NOT NULL CHECK (channel IN ('PUSH', 'SMS', 'IN_APP')),
  title TEXT NOT NULL,
  body TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'QUEUED' CHECK (status IN ('QUEUED', 'SENT', 'FAILED')),
  read_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE dispute_records (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  transaction_id UUID NOT NULL REFERENCES transactions(id) ON DELETE RESTRICT,
  reporter_user_id UUID NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  reason_code TEXT NOT NULL CHECK (reason_code IN ('WRONG_RECIPIENT', 'UNRECEIVED_SERVICE', 'DUPLICATE_DEBIT', 'UNAUTHORIZED', 'OTHER')),
  description TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'OPEN' CHECK (status IN ('OPEN', 'INVESTIGATING', 'RESOLVED_REVERSED', 'RESOLVED_REJECTED')),
  resolution_notes TEXT,
  resolved_by UUID,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE audit_logs (
  id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  actor_type TEXT NOT NULL CHECK (actor_type IN ('USER', 'SYSTEM', 'ADMIN', 'PSP_WEBHOOK')),
  actor_id UUID,
  action TEXT NOT NULL,
  resource_type TEXT NOT NULL,
  resource_id TEXT NOT NULL,
  ip_address INET,
  device_id UUID,
  diff_json JSONB,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TRIGGER trg_audit_immutable
  BEFORE UPDATE OR DELETE ON audit_logs
  FOR EACH ROW
  EXECUTE FUNCTION fn_prevent_ledger_mutation();

-- ----------------------------------------------------------------------------
-- 8. Biller & Provider Catalog (Non-secret reference metadata)
-- ----------------------------------------------------------------------------
CREATE TABLE biller_catalog (
  code TEXT PRIMARY KEY,
  display_name TEXT NOT NULL,
  category TEXT NOT NULL CHECK (category IN ('ELECTRICITY', 'WATER', 'TV', 'AIRTIME', 'TRANSPORT')),
  fee_bps INT NOT NULL DEFAULT 0,
  min_amount_xof BIGINT NOT NULL DEFAULT 100,
  max_amount_xof BIGINT NOT NULL DEFAULT 2000000,
  requires_lookup BOOLEAN NOT NULL DEFAULT true,
  is_active BOOLEAN NOT NULL DEFAULT true
);

-- ----------------------------------------------------------------------------
-- 9. Performance Indexes
-- ----------------------------------------------------------------------------
CREATE INDEX idx_users_phone_hash ON users (phone_hash);
CREATE INDEX idx_devices_user_active ON devices (user_id) WHERE revoked_at IS NULL;
CREATE INDEX idx_wallets_user ON wallets (user_id);
CREATE INDEX idx_tx_initiator_created ON transactions (initiator_user_id, created_at DESC);
CREATE INDEX idx_tx_source_created ON transactions (source_wallet_id, created_at DESC);
CREATE INDEX idx_tx_dest_created ON transactions (destination_wallet_id, created_at DESC);
CREATE INDEX idx_tx_status_pending ON transactions (status, created_at) WHERE status IN ('PROCESSING', 'PENDING_EXTERNAL');
CREATE INDEX idx_ledger_tx ON ledger_entries (transaction_id);
CREATE INDEX idx_ledger_acct_created ON ledger_entries (ledger_account_id, created_at DESC);
CREATE INDEX idx_notif_user_unread ON notifications (user_id, created_at DESC) WHERE read_at IS NULL;
CREATE INDEX idx_disputes_user ON dispute_records (reporter_user_id, created_at DESC);
CREATE INDEX idx_nonces_expires ON request_nonces (expires_at);

-- ----------------------------------------------------------------------------
-- 10. Row-Level Security (Zero-Trust Client Policy)
-- ----------------------------------------------------------------------------
ALTER TABLE users ENABLE ROW LEVEL SECURITY;
ALTER TABLE user_profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE devices ENABLE ROW LEVEL SECURITY;
ALTER TABLE kyc_records ENABLE ROW LEVEL SECURITY;
ALTER TABLE wallets ENABLE ROW LEVEL SECURITY;
ALTER TABLE wallet_balances ENABLE ROW LEVEL SECURITY;
ALTER TABLE transactions ENABLE ROW LEVEL SECURITY;
ALTER TABLE ledger_entries ENABLE ROW LEVEL SECURITY;
ALTER TABLE transaction_recipients ENABLE ROW LEVEL SECURITY;
ALTER TABLE transaction_fees ENABLE ROW LEVEL SECURITY;
ALTER TABLE transaction_receipts ENABLE ROW LEVEL SECURITY;
ALTER TABLE notifications ENABLE ROW LEVEL SECURITY;
ALTER TABLE dispute_records ENABLE ROW LEVEL SECURITY;

-- Helper mapping Supabase auth.uid() -> internal users.id
CREATE OR REPLACE FUNCTION fn_current_app_user_id()
RETURNS UUID
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT id FROM users WHERE auth_user_id = auth.uid() LIMIT 1;
$$;

-- Read-only policies for authenticated users on their own data; NO direct client writes to financial tables.
CREATE POLICY users_select_own ON users
  FOR SELECT USING (id = fn_current_app_user_id());

CREATE POLICY profiles_select_own ON user_profiles
  FOR SELECT USING (user_id = fn_current_app_user_id());

CREATE POLICY devices_select_own ON devices
  FOR SELECT USING (user_id = fn_current_app_user_id());

CREATE POLICY kyc_select_own ON kyc_records
  FOR SELECT USING (user_id = fn_current_app_user_id());

CREATE POLICY wallets_select_own ON wallets
  FOR SELECT USING (user_id = fn_current_app_user_id());

CREATE POLICY wallet_balances_select_own ON wallet_balances
  FOR SELECT USING (
    wallet_id IN (SELECT id FROM wallets WHERE user_id = fn_current_app_user_id())
  );

CREATE POLICY transactions_select_own ON transactions
  FOR SELECT USING (
    initiator_user_id = fn_current_app_user_id()
    OR source_wallet_id IN (SELECT id FROM wallets WHERE user_id = fn_current_app_user_id())
    OR destination_wallet_id IN (SELECT id FROM wallets WHERE user_id = fn_current_app_user_id())
  );

CREATE POLICY recipients_select_own ON transaction_recipients
  FOR SELECT USING (
    transaction_id IN (SELECT id FROM transactions)
  );

CREATE POLICY fees_select_own ON transaction_fees
  FOR SELECT USING (
    transaction_id IN (SELECT id FROM transactions)
  );

CREATE POLICY receipts_select_own ON transaction_receipts
  FOR SELECT USING (
    transaction_id IN (SELECT id FROM transactions)
  );

CREATE POLICY notifications_select_own ON notifications
  FOR SELECT USING (user_id = fn_current_app_user_id());

CREATE POLICY notifications_mark_read_own ON notifications
  FOR UPDATE USING (user_id = fn_current_app_user_id())
  WITH CHECK (user_id = fn_current_app_user_id());

CREATE POLICY disputes_select_own ON dispute_records
  FOR SELECT USING (reporter_user_id = fn_current_app_user_id());
