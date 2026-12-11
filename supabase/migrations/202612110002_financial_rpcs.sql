-- ============================================================================
-- KoraPay CI — Atomic Financial RPCs & Double-Entry Ledger Operations
-- Executed ONLY by trusted Edge Functions via service_role.
-- ============================================================================

-- Helper: Compute Wave-like Côte d'Ivoire P2P fee (1% rounded to nearest XOF, capped at 5,000 FCFA)
CREATE OR REPLACE FUNCTION fn_compute_p2p_fee_xof(p_amount_xof BIGINT)
RETURNS BIGINT
LANGUAGE sql
IMMUTABLE
AS $$
  SELECT LEAST(5000::BIGINT, GREATEST(0::BIGINT, ROUND(p_amount_xof * 0.01)::BIGINT));
$$;

-- Helper: Generate readable receipt reference (e.g. KP-20261211-8F3A1C90)
CREATE OR REPLACE FUNCTION fn_generate_reference_code(p_prefix TEXT DEFAULT 'KP')
RETURNS TEXT
LANGUAGE sql
VOLATILE
AS $$
  SELECT p_prefix || '-' || to_char(now() AT TIME ZONE 'UTC', 'YYYYMMDD') || '-' || upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 8));
$$;

-- ----------------------------------------------------------------------------
-- 1. Provision User + Main Wallet + Coffre Wallet + Ledger Accounts
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION rpc_provision_user_wallets(
  p_auth_user_id UUID,
  p_phone_e164 TEXT,
  p_full_name TEXT,
  p_language TEXT DEFAULT 'fr'
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_user_id UUID;
  v_main_wallet_id UUID;
  v_coffre_wallet_id UUID;
BEGIN
  SELECT id INTO v_user_id FROM users WHERE phone_e164 = p_phone_e164;

  IF v_user_id IS NULL THEN
    INSERT INTO users (auth_user_id, phone_e164, phone_hash)
    VALUES (
      p_auth_user_id,
      p_phone_e164,
      encode(digest(p_phone_e164, 'sha256'), 'hex')
    )
    RETURNING id INTO v_user_id;

    INSERT INTO user_profiles (user_id, full_name, preferred_language)
    VALUES (v_user_id, trim(p_full_name), COALESCE(p_language, 'fr'));

    -- Main Wallet
    INSERT INTO wallets (user_id, wallet_type)
    VALUES (v_user_id, 'MAIN')
    RETURNING id INTO v_main_wallet_id;

    INSERT INTO wallet_balances (wallet_id, available_xof, held_xof)
    VALUES (v_main_wallet_id, 0, 0);

    INSERT INTO ledger_accounts (wallet_id, account_code, account_type)
    VALUES (v_main_wallet_id, 'USR_MAIN_' || v_main_wallet_id::text, 'LIABILITY');

    -- Coffre Vault Wallet
    INSERT INTO wallets (user_id, wallet_type)
    VALUES (v_user_id, 'COFFRE')
    RETURNING id INTO v_coffre_wallet_id;

    INSERT INTO wallet_balances (wallet_id, available_xof, held_xof)
    VALUES (v_coffre_wallet_id, 0, 0);

    INSERT INTO ledger_accounts (wallet_id, account_code, account_type)
    VALUES (v_coffre_wallet_id, 'USR_COFFRE_' || v_coffre_wallet_id::text, 'LIABILITY');
  ELSE
    SELECT id INTO v_main_wallet_id FROM wallets WHERE user_id = v_user_id AND wallet_type = 'MAIN';
    SELECT id INTO v_coffre_wallet_id FROM wallets WHERE user_id = v_user_id AND wallet_type = 'COFFRE';
  END IF;

  RETURN jsonb_build_object(
    'user_id', v_user_id,
    'main_wallet_id', v_main_wallet_id,
    'coffre_wallet_id', v_coffre_wallet_id
  );
END;
$$;

-- ----------------------------------------------------------------------------
-- 2. Atomic P2P Transfer (Double-Entry + Sorted Row Locking + BCEAO Caps)
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION rpc_execute_p2p_transfer(
  p_initiator_user_id UUID,
  p_recipient_phone_e164 TEXT,
  p_amount_xof BIGINT,
  p_idempotency_key UUID,
  p_note TEXT DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_existing_tx transactions%ROWTYPE;
  v_sender_wallet_id UUID;
  v_recipient_user_id UUID;
  v_recipient_name TEXT;
  v_recipient_wallet_id UUID;
  v_fee_wallet_id UUID;
  v_sender_acct_id UUID;
  v_recipient_acct_id UUID;
  v_fee_acct_id UUID;
  v_fee_xof BIGINT;
  v_total_debit BIGINT;
  v_sender_avail BIGINT;
  v_sender_daily_spent BIGINT;
  v_sender_daily_limit BIGINT;
  v_recipient_total_bal BIGINT;
  v_recipient_max_bal BIGINT;
  v_tx_id UUID;
  v_ref_code TEXT;
  v_receipt_no TEXT;
  v_receipt_payload JSONB;
  v_lock_id UUID;
BEGIN
  -- 1. Idempotency check
  SELECT * INTO v_existing_tx FROM transactions WHERE idempotency_key = p_idempotency_key;
  IF FOUND THEN
    RETURN jsonb_build_object(
      'idempotent_replay', true,
      'transaction_id', v_existing_tx.id,
      'reference_code', v_existing_tx.reference_code,
      'status', v_existing_tx.status,
      'amount_xof', v_existing_tx.amount_xof,
      'fee_xof', v_existing_tx.fee_xof,
      'total_xof', v_existing_tx.total_xof
    );
  END IF;

  IF p_amount_xof IS NULL OR p_amount_xof <= 0 THEN
    RAISE EXCEPTION 'INVALID_AMOUNT';
  END IF;

  -- 2. Resolve wallets & limits
  SELECT id INTO v_sender_wallet_id
    FROM wallets WHERE user_id = p_initiator_user_id AND wallet_type = 'MAIN' AND status = 'ACTIVE';
  IF v_sender_wallet_id IS NULL THEN
    RAISE EXCEPTION 'SENDER_WALLET_UNAVAILABLE';
  END IF;

  SELECT u.id, p.full_name, p.max_balance_xof
    INTO v_recipient_user_id, v_recipient_name, v_recipient_max_bal
    FROM users u
    JOIN user_profiles p ON p.user_id = u.id
   WHERE u.phone_e164 = p_recipient_phone_e164 AND u.status = 'ACTIVE';

  IF v_recipient_user_id IS NULL THEN
    RAISE EXCEPTION 'RECIPIENT_NOT_FOUND';
  END IF;

  IF v_recipient_user_id = p_initiator_user_id THEN
    RAISE EXCEPTION 'SELF_TRANSFER_NOT_ALLOWED';
  END IF;

  SELECT id INTO v_recipient_wallet_id
    FROM wallets WHERE user_id = v_recipient_user_id AND wallet_type = 'MAIN' AND status = 'ACTIVE';
  IF v_recipient_wallet_id IS NULL THEN
    RAISE EXCEPTION 'RECIPIENT_WALLET_UNAVAILABLE';
  END IF;

  SELECT id INTO v_fee_wallet_id
    FROM wallets WHERE wallet_type = 'SYSTEM' AND system_code = 'SYS_FEE_REVENUE';
  IF v_fee_wallet_id IS NULL THEN
    RAISE EXCEPTION 'SYSTEM_FEE_WALLET_MISSING';
  END IF;

  -- 3. Deterministic ascending UUID row locking to prevent deadlocks
  FOR v_lock_id IN
    SELECT wallet_id FROM wallet_balances
     WHERE wallet_id IN (v_sender_wallet_id, v_recipient_wallet_id, v_fee_wallet_id)
     ORDER BY wallet_id ASC
     FOR UPDATE
  LOOP
    -- Locked in canonical order
  END LOOP;

  v_fee_xof := fn_compute_p2p_fee_xof(p_amount_xof);
  v_total_debit := p_amount_xof + v_fee_xof;

  -- 4. Balance & regulatory limit checks
  SELECT available_xof INTO v_sender_avail FROM wallet_balances WHERE wallet_id = v_sender_wallet_id;
  IF v_sender_avail < v_total_debit THEN
    RAISE EXCEPTION 'INSUFFICIENT_FUNDS';
  END IF;

  SELECT daily_tx_limit_xof INTO v_sender_daily_limit FROM user_profiles WHERE user_id = p_initiator_user_id;
  SELECT COALESCE(SUM(total_xof), 0) INTO v_sender_daily_spent
    FROM transactions
   WHERE initiator_user_id = p_initiator_user_id
     AND status = 'COMPLETED'
     AND tx_type IN ('P2P_TRANSFER', 'MERCHANT_PAYMENT', 'BILL_PAYMENT', 'AIRTIME', 'CASH_OUT')
     AND created_at >= date_trunc('day', now() AT TIME ZONE 'Africa/Abidjan');

  IF (v_sender_daily_spent + v_total_debit) > v_sender_daily_limit THEN
    RAISE EXCEPTION 'DAILY_LIMIT_EXCEEDED';
  END IF;

  -- Recipient combined MAIN + COFFRE balance check against BCEAO ceiling
  SELECT COALESCE(SUM(wb.available_xof + wb.held_xof), 0)
    INTO v_recipient_total_bal
    FROM wallets w
    JOIN wallet_balances wb ON wb.wallet_id = w.id
   WHERE w.user_id = v_recipient_user_id AND w.wallet_type IN ('MAIN', 'COFFRE');

  IF (v_recipient_total_bal + p_amount_xof) > v_recipient_max_bal THEN
    RAISE EXCEPTION 'RECIPIENT_BALANCE_LIMIT_EXCEEDED';
  END IF;

  -- 5. Resolve Ledger Accounts
  SELECT id INTO v_sender_acct_id FROM ledger_accounts WHERE wallet_id = v_sender_wallet_id;
  SELECT id INTO v_recipient_acct_id FROM ledger_accounts WHERE wallet_id = v_recipient_wallet_id;
  SELECT id INTO v_fee_acct_id FROM ledger_accounts WHERE wallet_id = v_fee_wallet_id;

  v_ref_code := fn_generate_reference_code('KP');
  v_receipt_no := fn_generate_reference_code('RCT');

  -- 6. Insert Transaction Header
  INSERT INTO transactions (
    reference_code, idempotency_key, tx_type, status,
    initiator_user_id, source_wallet_id, destination_wallet_id,
    amount_xof, fee_xof, metadata, completed_at
  ) VALUES (
    v_ref_code, p_idempotency_key, 'P2P_TRANSFER', 'COMPLETED',
    p_initiator_user_id, v_sender_wallet_id, v_recipient_wallet_id,
    p_amount_xof, v_fee_xof,
    jsonb_build_object('note', COALESCE(p_note, '')),
    now()
  )
  RETURNING id INTO v_tx_id;

  -- 7. Balanced Double-Entry Ledger Lines
  -- Principal leg: Debit Sender Liability, Credit Recipient Liability
  INSERT INTO ledger_entries (transaction_id, ledger_account_id, direction, amount_xof)
  VALUES
    (v_tx_id, v_sender_acct_id, 'DEBIT', p_amount_xof),
    (v_tx_id, v_recipient_acct_id, 'CREDIT', p_amount_xof);

  -- Fee leg (if > 0): Debit Sender Liability, Credit Platform Fee Revenue
  IF v_fee_xof > 0 THEN
    INSERT INTO ledger_entries (transaction_id, ledger_account_id, direction, amount_xof)
    VALUES
      (v_tx_id, v_sender_acct_id, 'DEBIT', v_fee_xof),
      (v_tx_id, v_fee_acct_id, 'CREDIT', v_fee_xof);
  END IF;

  -- 8. Update Materialized Wallet Balances
  UPDATE wallet_balances
     SET available_xof = available_xof - v_total_debit,
         version = version + 1,
         updated_at = now()
   WHERE wallet_id = v_sender_wallet_id;

  UPDATE wallet_balances
     SET available_xof = available_xof + p_amount_xof,
         version = version + 1,
         updated_at = now()
   WHERE wallet_id = v_recipient_wallet_id;

  IF v_fee_xof > 0 THEN
    UPDATE wallet_balances
       SET available_xof = available_xof + v_fee_xof,
           version = version + 1,
           updated_at = now()
     WHERE wallet_id = v_fee_wallet_id;
  END IF;

  -- 9. Recipient snapshot, Fee breakdown, Receipt, Notifications
  INSERT INTO transaction_recipients (transaction_id, recipient_type, recipient_phone, recipient_name)
  VALUES (v_tx_id, 'USER', p_recipient_phone_e164, v_recipient_name);

  INSERT INTO transaction_fees (transaction_id, fee_rule_code, payer_side, base_amount_xof, fee_rate_bps, fee_amount_xof)
  VALUES (v_tx_id, 'P2P_STD_1PCT_CAP5000', 'SENDER', p_amount_xof, 100, v_fee_xof);

  v_receipt_payload := jsonb_build_object(
    'receipt_number', v_receipt_no,
    'reference_code', v_ref_code,
    'tx_type', 'P2P_TRANSFER',
    'amount_xof', p_amount_xof,
    'fee_xof', v_fee_xof,
    'total_xof', v_total_debit,
    'recipient_name', v_recipient_name,
    'recipient_phone', p_recipient_phone_e164,
    'completed_at', now()
  );

  INSERT INTO transaction_receipts (transaction_id, receipt_number, payload_json, signature_hash)
  VALUES (
    v_tx_id,
    v_receipt_no,
    v_receipt_payload,
    encode(digest(v_receipt_payload::text || v_tx_id::text, 'sha256'), 'hex')
  );

  INSERT INTO notifications (user_id, transaction_id, channel, title, body)
  VALUES
    (p_initiator_user_id, v_tx_id, 'IN_APP', 'Transfert envoyé', format('Vous avez envoyé %s FCFA à %s.', p_amount_xof, v_recipient_name)),
    (v_recipient_user_id, v_tx_id, 'IN_APP', 'Transfert reçu', format('Vous avez reçu %s FCFA.', p_amount_xof));

  RETURN jsonb_build_object(
    'idempotent_replay', false,
    'transaction_id', v_tx_id,
    'reference_code', v_ref_code,
    'receipt_number', v_receipt_no,
    'status', 'COMPLETED',
    'amount_xof', p_amount_xof,
    'fee_xof', v_fee_xof,
    'total_xof', v_total_debit,
    'recipient_name', v_recipient_name
  );
END;
$$;

-- ----------------------------------------------------------------------------
-- 3. Coffre Vault Transfer (MAIN <-> COFFRE, 0 FCFA fee, respects lock)
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION rpc_execute_coffre_transfer(
  p_user_id UUID,
  p_direction TEXT, -- 'TO_COFFRE' or 'FROM_COFFRE'
  p_amount_xof BIGINT,
  p_idempotency_key UUID
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_existing_tx transactions%ROWTYPE;
  v_main_wallet wallets%ROWTYPE;
  v_coffre_wallet wallets%ROWTYPE;
  v_source_id UUID;
  v_dest_id UUID;
  v_source_acct UUID;
  v_dest_acct UUID;
  v_source_avail BIGINT;
  v_tx_id UUID;
  v_ref_code TEXT;
  v_lock_id UUID;
BEGIN
  SELECT * INTO v_existing_tx FROM transactions WHERE idempotency_key = p_idempotency_key;
  IF FOUND THEN
    RETURN jsonb_build_object('idempotent_replay', true, 'transaction_id', v_existing_tx.id, 'status', v_existing_tx.status);
  END IF;

  IF p_amount_xof IS NULL OR p_amount_xof <= 0 THEN
    RAISE EXCEPTION 'INVALID_AMOUNT';
  END IF;

  SELECT * INTO v_main_wallet FROM wallets WHERE user_id = p_user_id AND wallet_type = 'MAIN' AND status = 'ACTIVE';
  SELECT * INTO v_coffre_wallet FROM wallets WHERE user_id = p_user_id AND wallet_type = 'COFFRE' AND status = 'ACTIVE';

  IF v_main_wallet.id IS NULL OR v_coffre_wallet.id IS NULL THEN
    RAISE EXCEPTION 'WALLET_NOT_FOUND';
  END IF;

  IF p_direction = 'TO_COFFRE' THEN
    v_source_id := v_main_wallet.id;
    v_dest_id := v_coffre_wallet.id;
  ELSIF p_direction = 'FROM_COFFRE' THEN
    IF v_coffre_wallet.locked_until IS NOT NULL AND v_coffre_wallet.locked_until > now() THEN
      RAISE EXCEPTION 'COFFRE_IS_LOCKED';
    END IF;
    v_source_id := v_coffre_wallet.id;
    v_dest_id := v_main_wallet.id;
  ELSE
    RAISE EXCEPTION 'INVALID_COFFRE_DIRECTION';
  END IF;

  FOR v_lock_id IN
    SELECT wallet_id FROM wallet_balances WHERE wallet_id IN (v_source_id, v_dest_id) ORDER BY wallet_id ASC FOR UPDATE
  LOOP
  END LOOP;

  SELECT available_xof INTO v_source_avail FROM wallet_balances WHERE wallet_id = v_source_id;
  IF v_source_avail < p_amount_xof THEN
    RAISE EXCEPTION 'INSUFFICIENT_FUNDS';
  END IF;

  SELECT id INTO v_source_acct FROM ledger_accounts WHERE wallet_id = v_source_id;
  SELECT id INTO v_dest_acct FROM ledger_accounts WHERE wallet_id = v_dest_id;
  v_ref_code := fn_generate_reference_code('CF');

  INSERT INTO transactions (
    reference_code, idempotency_key, tx_type, status,
    initiator_user_id, source_wallet_id, destination_wallet_id,
    amount_xof, fee_xof, metadata, completed_at
  ) VALUES (
    v_ref_code, p_idempotency_key, 'COFFRE_TRANSFER', 'COMPLETED',
    p_user_id, v_source_id, v_dest_id,
    p_amount_xof, 0, jsonb_build_object('direction', p_direction), now()
  )
  RETURNING id INTO v_tx_id;

  INSERT INTO ledger_entries (transaction_id, ledger_account_id, direction, amount_xof)
  VALUES
    (v_tx_id, v_source_acct, 'DEBIT', p_amount_xof),
    (v_tx_id, v_dest_acct, 'CREDIT', p_amount_xof);

  UPDATE wallet_balances SET available_xof = available_xof - p_amount_xof, version = version + 1, updated_at = now() WHERE wallet_id = v_source_id;
  UPDATE wallet_balances SET available_xof = available_xof + p_amount_xof, version = version + 1, updated_at = now() WHERE wallet_id = v_dest_id;

  RETURN jsonb_build_object(
    'idempotent_replay', false,
    'transaction_id', v_tx_id,
    'reference_code', v_ref_code,
    'status', 'COMPLETED',
    'amount_xof', p_amount_xof,
    'fee_xof', 0
  );
END;
$$;

-- ----------------------------------------------------------------------------
-- 4. Coffre Lock & Early Unlock (Next-Month Re-lock Cooldown)
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION rpc_lock_coffre(p_user_id UUID, p_locked_until TIMESTAMPTZ)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_wallet wallets%ROWTYPE;
BEGIN
  IF p_locked_until <= now() THEN
    RAISE EXCEPTION 'LOCK_DATE_MUST_BE_FUTURE';
  END IF;

  SELECT * INTO v_wallet FROM wallets WHERE user_id = p_user_id AND wallet_type = 'COFFRE' FOR UPDATE;
  IF v_wallet.next_lock_allowed_at IS NOT NULL AND now() < v_wallet.next_lock_allowed_at THEN
    RAISE EXCEPTION 'COFFRE_RELOCK_COOLDOWN_ACTIVE';
  END IF;

  UPDATE wallets SET locked_until = p_locked_until WHERE id = v_wallet.id;
  RETURN jsonb_build_object('wallet_id', v_wallet.id, 'locked_until', p_locked_until);
END;
$$;

CREATE OR REPLACE FUNCTION rpc_unlock_coffre(p_user_id UUID)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_wallet wallets%ROWTYPE;
  v_next_month TIMESTAMPTZ;
BEGIN
  SELECT * INTO v_wallet FROM wallets WHERE user_id = p_user_id AND wallet_type = 'COFFRE' FOR UPDATE;
  v_next_month := date_trunc('month', now() AT TIME ZONE 'Africa/Abidjan') + interval '1 month';

  UPDATE wallets
     SET locked_until = NULL,
         next_lock_allowed_at = CASE WHEN v_wallet.locked_until IS NOT NULL AND v_wallet.locked_until > now() THEN v_next_month ELSE v_wallet.next_lock_allowed_at END
   WHERE id = v_wallet.id;

  RETURN jsonb_build_object('wallet_id', v_wallet.id, 'unlocked', true, 'next_lock_allowed_at', v_next_month);
END;
$$;

-- ----------------------------------------------------------------------------
-- 5. External Payment Hold & Finalize (Two-Phase Biller / Airtime / PSP)
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION rpc_hold_external_payment(
  p_user_id UUID,
  p_tx_type tx_type_enum,
  p_biller_code TEXT,
  p_biller_account_ref TEXT,
  p_amount_xof BIGINT,
  p_idempotency_key UUID
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_existing_tx transactions%ROWTYPE;
  v_user_wallet_id UUID;
  v_hold_wallet_id UUID;
  v_user_acct_id UUID;
  v_hold_acct_id UUID;
  v_avail BIGINT;
  v_tx_id UUID;
  v_ref_code TEXT;
  v_lock_id UUID;
BEGIN
  SELECT * INTO v_existing_tx FROM transactions WHERE idempotency_key = p_idempotency_key;
  IF FOUND THEN
    RETURN jsonb_build_object('idempotent_replay', true, 'transaction_id', v_existing_tx.id, 'status', v_existing_tx.status);
  END IF;

  IF p_tx_type NOT IN ('BILL_PAYMENT', 'AIRTIME') THEN
    RAISE EXCEPTION 'UNSUPPORTED_EXTERNAL_TX_TYPE';
  END IF;

  SELECT id INTO v_user_wallet_id FROM wallets WHERE user_id = p_user_id AND wallet_type = 'MAIN' AND status = 'ACTIVE';
  SELECT id INTO v_hold_wallet_id FROM wallets WHERE wallet_type = 'SYSTEM' AND system_code = 'SYS_PENDING_HOLD';

  FOR v_lock_id IN
    SELECT wallet_id FROM wallet_balances WHERE wallet_id IN (v_user_wallet_id, v_hold_wallet_id) ORDER BY wallet_id ASC FOR UPDATE
  LOOP
  END LOOP;

  SELECT available_xof INTO v_avail FROM wallet_balances WHERE wallet_id = v_user_wallet_id;
  IF v_avail < p_amount_xof THEN
    RAISE EXCEPTION 'INSUFFICIENT_FUNDS';
  END IF;

  SELECT id INTO v_user_acct_id FROM ledger_accounts WHERE wallet_id = v_user_wallet_id;
  SELECT id INTO v_hold_acct_id FROM ledger_accounts WHERE wallet_id = v_hold_wallet_id;
  v_ref_code := fn_generate_reference_code('EXT');

  INSERT INTO transactions (
    reference_code, idempotency_key, tx_type, status,
    initiator_user_id, source_wallet_id, destination_wallet_id,
    amount_xof, fee_xof, metadata
  ) VALUES (
    v_ref_code, p_idempotency_key, p_tx_type, 'PENDING_EXTERNAL',
    p_user_id, v_user_wallet_id, v_hold_wallet_id,
    p_amount_xof, 0, jsonb_build_object('biller_code', p_biller_code, 'biller_ref', p_biller_account_ref)
  )
  RETURNING id INTO v_tx_id;

  INSERT INTO ledger_entries (transaction_id, ledger_account_id, direction, amount_xof)
  VALUES
    (v_tx_id, v_user_acct_id, 'DEBIT', p_amount_xof),
    (v_tx_id, v_hold_acct_id, 'CREDIT', p_amount_xof);

  UPDATE wallet_balances SET available_xof = available_xof - p_amount_xof, version = version + 1, updated_at = now() WHERE wallet_id = v_user_wallet_id;
  UPDATE wallet_balances SET held_xof = held_xof + p_amount_xof, version = version + 1, updated_at = now() WHERE wallet_id = v_hold_wallet_id;

  INSERT INTO transaction_recipients (transaction_id, recipient_type, recipient_name, external_provider, biller_account_ref)
  VALUES (v_tx_id, CASE WHEN p_tx_type = 'AIRTIME' THEN 'TELCO' ELSE 'BILLER' END, p_biller_code, p_biller_code, p_biller_account_ref);

  RETURN jsonb_build_object('transaction_id', v_tx_id, 'reference_code', v_ref_code, 'status', 'PENDING_EXTERNAL');
END;
$$;

CREATE OR REPLACE FUNCTION rpc_finalize_external_payment(
  p_transaction_id UUID,
  p_outcome TEXT, -- 'COMPLETED' or 'FAILED'
  p_external_ref TEXT DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_tx transactions%ROWTYPE;
  v_hold_wallet_id UUID;
  v_clear_wallet_id UUID;
  v_user_acct_id UUID;
  v_hold_acct_id UUID;
  v_clear_acct_id UUID;
  v_lock_id UUID;
BEGIN
  SELECT * INTO v_tx FROM transactions WHERE id = p_transaction_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'TRANSACTION_NOT_FOUND';
  END IF;

  IF v_tx.status <> 'PENDING_EXTERNAL' THEN
    RETURN jsonb_build_object('transaction_id', v_tx.id, 'status', v_tx.status, 'already_finalized', true);
  END IF;

  SELECT id INTO v_hold_wallet_id FROM wallets WHERE wallet_type = 'SYSTEM' AND system_code = 'SYS_PENDING_HOLD';
  SELECT id INTO v_clear_wallet_id FROM wallets WHERE wallet_type = 'SYSTEM' AND system_code = 'SYS_PSP_CLEARING';

  FOR v_lock_id IN
    SELECT wallet_id FROM wallet_balances WHERE wallet_id IN (v_tx.source_wallet_id, v_hold_wallet_id, v_clear_wallet_id) ORDER BY wallet_id ASC FOR UPDATE
  LOOP
  END LOOP;

  SELECT id INTO v_user_acct_id FROM ledger_accounts WHERE wallet_id = v_tx.source_wallet_id;
  SELECT id INTO v_hold_acct_id FROM ledger_accounts WHERE wallet_id = v_hold_wallet_id;
  SELECT id INTO v_clear_acct_id FROM ledger_accounts WHERE wallet_id = v_clear_wallet_id;

  IF p_outcome = 'COMPLETED' THEN
    INSERT INTO ledger_entries (transaction_id, ledger_account_id, direction, amount_xof)
    VALUES
      (v_tx.id, v_hold_acct_id, 'DEBIT', v_tx.amount_xof),
      (v_tx.id, v_clear_acct_id, 'CREDIT', v_tx.amount_xof);

    UPDATE wallet_balances SET held_xof = held_xof - v_tx.amount_xof, version = version + 1, updated_at = now() WHERE wallet_id = v_hold_wallet_id;
    UPDATE wallet_balances SET available_xof = available_xof + v_tx.amount_xof, version = version + 1, updated_at = now() WHERE wallet_id = v_clear_wallet_id;
    UPDATE transactions SET status = 'COMPLETED', external_reference = p_external_ref, completed_at = now() WHERE id = v_tx.id;

    RETURN jsonb_build_object('transaction_id', v_tx.id, 'status', 'COMPLETED');
  ELSIF p_outcome = 'FAILED' THEN
    INSERT INTO ledger_entries (transaction_id, ledger_account_id, direction, amount_xof)
    VALUES
      (v_tx.id, v_hold_acct_id, 'DEBIT', v_tx.amount_xof),
      (v_tx.id, v_user_acct_id, 'CREDIT', v_tx.amount_xof);

    UPDATE wallet_balances SET held_xof = held_xof - v_tx.amount_xof, version = version + 1, updated_at = now() WHERE wallet_id = v_hold_wallet_id;
    UPDATE wallet_balances SET available_xof = available_xof + v_tx.amount_xof, version = version + 1, updated_at = now() WHERE wallet_id = v_tx.source_wallet_id;
    UPDATE transactions SET status = 'FAILED', external_reference = p_external_ref, completed_at = now() WHERE id = v_tx.id;

    RETURN jsonb_build_object('transaction_id', v_tx.id, 'status', 'FAILED');
  ELSE
    RAISE EXCEPTION 'INVALID_OUTCOME';
  END IF;
END;
$$;

-- ----------------------------------------------------------------------------
-- 6. Automated Ledger vs Materialized Balance Reconciliation Check
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION rpc_reconcile_ledger()
RETURNS TABLE (
  wallet_id UUID,
  materialized_total_xof BIGINT,
  ledger_net_xof BIGINT,
  discrepancy_xof BIGINT
)
LANGUAGE sql
SECURITY DEFINER
SET search_path = public
AS $$
  WITH ledger_sums AS (
    SELECT
      la.wallet_id,
      COALESCE(SUM(CASE WHEN le.direction = 'CREDIT' THEN le.amount_xof ELSE -le.amount_xof END), 0)::BIGINT AS net_xof
    FROM ledger_accounts la
    LEFT JOIN ledger_entries le ON le.ledger_account_id = la.id
    GROUP BY la.wallet_id
  )
  SELECT
    wb.wallet_id,
    (wb.available_xof + wb.held_xof)::BIGINT AS materialized_total_xof,
    COALESCE(ls.net_xof, 0)::BIGINT AS ledger_net_xof,
    ((wb.available_xof + wb.held_xof) - COALESCE(ls.net_xof, 0))::BIGINT AS discrepancy_xof
  FROM wallet_balances wb
  LEFT JOIN ledger_sums ls ON ls.wallet_id = wb.wallet_id
  WHERE (wb.available_xof + wb.held_xof) <> COALESCE(ls.net_xof, 0);
$$;

-- Lock down RPC execution from public/anon/authenticated roles (Edge Functions use service_role)
REVOKE ALL ON FUNCTION rpc_provision_user_wallets(UUID, TEXT, TEXT, TEXT) FROM PUBLIC;
REVOKE ALL ON FUNCTION rpc_execute_p2p_transfer(UUID, TEXT, BIGINT, UUID, TEXT) FROM PUBLIC;
REVOKE ALL ON FUNCTION rpc_execute_coffre_transfer(UUID, TEXT, BIGINT, UUID) FROM PUBLIC;
REVOKE ALL ON FUNCTION rpc_lock_coffre(UUID, TIMESTAMPTZ) FROM PUBLIC;
REVOKE ALL ON FUNCTION rpc_unlock_coffre(UUID) FROM PUBLIC;
REVOKE ALL ON FUNCTION rpc_hold_external_payment(UUID, tx_type_enum, TEXT, TEXT, BIGINT, UUID) FROM PUBLIC;
REVOKE ALL ON FUNCTION rpc_finalize_external_payment(UUID, TEXT, TEXT) FROM PUBLIC;
REVOKE ALL ON FUNCTION rpc_reconcile_ledger() FROM PUBLIC;
