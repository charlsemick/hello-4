-- ============================================================================
-- KoraPay CI — Merchant QR Payment RPC, Dispute Helpers & KYC Storage Policy
-- ============================================================================

-- 1. Atomic Merchant QR Payment (0% consumer fee, merchant fee deducted on settlement)
CREATE OR REPLACE FUNCTION rpc_execute_merchant_payment(
  p_payer_user_id UUID,
  p_qr_token TEXT,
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
  v_session qr_payment_sessions%ROWTYPE;
  v_merchant merchants%ROWTYPE;
  v_payer_wallet_id UUID;
  v_merchant_wallet_id UUID;
  v_fee_wallet_id UUID;
  v_payer_acct_id UUID;
  v_merchant_acct_id UUID;
  v_fee_acct_id UUID;
  v_payer_avail BIGINT;
  v_effective_amount BIGINT;
  v_merchant_fee_xof BIGINT;
  v_merchant_net_xof BIGINT;
  v_tx_id UUID;
  v_ref_code TEXT;
  v_receipt_no TEXT;
  v_receipt_payload JSONB;
  v_lock_id UUID;
BEGIN
  SELECT * INTO v_existing_tx FROM transactions WHERE idempotency_key = p_idempotency_key;
  IF FOUND THEN
    RETURN jsonb_build_object(
      'idempotent_replay', true,
      'transaction_id', v_existing_tx.id,
      'reference_code', v_existing_tx.reference_code,
      'status', v_existing_tx.status,
      'amount_xof', v_existing_tx.amount_xof
    );
  END IF;

  SELECT * INTO v_session FROM qr_payment_sessions WHERE qr_token = p_qr_token FOR UPDATE;
  IF NOT FOUND OR v_session.status <> 'ACTIVE' THEN
    RAISE EXCEPTION 'QR_SESSION_INVALID';
  END IF;
  IF v_session.expires_at IS NOT NULL AND v_session.expires_at < now() THEN
    UPDATE qr_payment_sessions SET status = 'EXPIRED' WHERE id = v_session.id;
    RAISE EXCEPTION 'QR_SESSION_EXPIRED';
  END IF;

  SELECT * INTO v_merchant FROM merchants WHERE id = v_session.merchant_id AND status = 'ACTIVE';
  IF NOT FOUND THEN
    RAISE EXCEPTION 'MERCHANT_INACTIVE';
  END IF;

  v_effective_amount := COALESCE(v_session.amount_xof, p_amount_xof);
  IF v_effective_amount IS NULL OR v_effective_amount <= 0 THEN
    RAISE EXCEPTION 'INVALID_AMOUNT';
  END IF;

  SELECT id INTO v_payer_wallet_id
    FROM wallets WHERE user_id = p_payer_user_id AND wallet_type = 'MAIN' AND status = 'ACTIVE';
  IF v_payer_wallet_id IS NULL THEN
    RAISE EXCEPTION 'PAYER_WALLET_UNAVAILABLE';
  END IF;

  v_merchant_wallet_id := v_merchant.wallet_id;
  IF v_payer_wallet_id = v_merchant_wallet_id THEN
    RAISE EXCEPTION 'SELF_PAYMENT_NOT_ALLOWED';
  END IF;

  SELECT id INTO v_fee_wallet_id
    FROM wallets WHERE wallet_type = 'SYSTEM' AND system_code = 'SYS_FEE_REVENUE';

  -- Deterministic sorted-UUID row locking
  FOR v_lock_id IN
    SELECT wallet_id FROM wallet_balances
     WHERE wallet_id IN (v_payer_wallet_id, v_merchant_wallet_id, v_fee_wallet_id)
     ORDER BY wallet_id ASC
     FOR UPDATE
  LOOP
  END LOOP;

  SELECT available_xof INTO v_payer_avail FROM wallet_balances WHERE wallet_id = v_payer_wallet_id;
  IF v_payer_avail < v_effective_amount THEN
    RAISE EXCEPTION 'INSUFFICIENT_FUNDS';
  END IF;

  -- Consumer fee = 0; merchant fee = fee_bps (e.g. 100 bps = 1%)
  v_merchant_fee_xof := GREATEST(0::BIGINT, ROUND((v_effective_amount * v_merchant.fee_bps)::numeric / 10000)::BIGINT);
  v_merchant_net_xof := v_effective_amount - v_merchant_fee_xof;

  SELECT id INTO v_payer_acct_id FROM ledger_accounts WHERE wallet_id = v_payer_wallet_id;
  SELECT id INTO v_merchant_acct_id FROM ledger_accounts WHERE wallet_id = v_merchant_wallet_id;
  SELECT id INTO v_fee_acct_id FROM ledger_accounts WHERE wallet_id = v_fee_wallet_id;

  v_ref_code := fn_generate_reference_code('MR');
  v_receipt_no := fn_generate_reference_code('RCT');

  INSERT INTO transactions (
    reference_code, idempotency_key, tx_type, status,
    initiator_user_id, source_wallet_id, destination_wallet_id,
    amount_xof, fee_xof, metadata, completed_at
  ) VALUES (
    v_ref_code, p_idempotency_key, 'MERCHANT_PAYMENT', 'COMPLETED',
    p_payer_user_id, v_payer_wallet_id, v_merchant_wallet_id,
    v_effective_amount, 0,
    jsonb_build_object('merchant_code', v_merchant.merchant_code, 'merchant_fee_xof', v_merchant_fee_xof),
    now()
  )
  RETURNING id INTO v_tx_id;

  -- Balanced double-entry: Debit Payer full amount; Credit Merchant net + Fee Revenue
  INSERT INTO ledger_entries (transaction_id, ledger_account_id, direction, amount_xof)
  VALUES
    (v_tx_id, v_payer_acct_id, 'DEBIT', v_effective_amount),
    (v_tx_id, v_merchant_acct_id, 'CREDIT', v_merchant_net_xof);

  IF v_merchant_fee_xof > 0 THEN
    INSERT INTO ledger_entries (transaction_id, ledger_account_id, direction, amount_xof)
    VALUES (v_tx_id, v_fee_acct_id, 'CREDIT', v_merchant_fee_xof);
  END IF;

  UPDATE wallet_balances
     SET available_xof = available_xof - v_effective_amount, version = version + 1, updated_at = now()
   WHERE wallet_id = v_payer_wallet_id;

  UPDATE wallet_balances
     SET available_xof = available_xof + v_merchant_net_xof, version = version + 1, updated_at = now()
   WHERE wallet_id = v_merchant_wallet_id;

  IF v_merchant_fee_xof > 0 THEN
    UPDATE wallet_balances
       SET available_xof = available_xof + v_merchant_fee_xof, version = version + 1, updated_at = now()
     WHERE wallet_id = v_fee_wallet_id;
  END IF;

  IF v_session.session_type = 'DYNAMIC' THEN
    UPDATE qr_payment_sessions SET status = 'USED' WHERE id = v_session.id;
  END IF;

  INSERT INTO transaction_recipients (transaction_id, recipient_type, recipient_name, external_provider)
  VALUES (v_tx_id, 'MERCHANT', v_merchant.business_name, v_merchant.merchant_code);

  INSERT INTO transaction_fees (transaction_id, fee_rule_code, payer_side, base_amount_xof, fee_rate_bps, fee_amount_xof)
  VALUES (v_tx_id, 'MERCHANT_MDR', 'MERCHANT', v_effective_amount, v_merchant.fee_bps, v_merchant_fee_xof);

  v_receipt_payload := jsonb_build_object(
    'receipt_number', v_receipt_no,
    'reference_code', v_ref_code,
    'tx_type', 'MERCHANT_PAYMENT',
    'merchant_name', v_merchant.business_name,
    'amount_xof', v_effective_amount,
    'consumer_fee_xof', 0,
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
    (p_payer_user_id, v_tx_id, 'IN_APP', 'Paiement marchand effectué', format('Vous avez payé %s FCFA chez %s.', v_effective_amount, v_merchant.business_name)),
    (v_merchant.owner_user_id, v_tx_id, 'IN_APP', 'Encaissement reçu', format('Paiement de %s FCFA reçu (net %s FCFA).', v_effective_amount, v_merchant_net_xof));

  RETURN jsonb_build_object(
    'idempotent_replay', false,
    'transaction_id', v_tx_id,
    'reference_code', v_ref_code,
    'receipt_number', v_receipt_no,
    'status', 'COMPLETED',
    'amount_xof', v_effective_amount,
    'merchant_name', v_merchant.business_name
  );
END;
$$;

REVOKE ALL ON FUNCTION rpc_execute_merchant_payment(UUID, TEXT, BIGINT, UUID) FROM PUBLIC;
