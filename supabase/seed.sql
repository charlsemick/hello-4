-- ============================================================================
-- KoraPay CI — System Chart of Accounts & Côte d'Ivoire Biller Catalog
-- ============================================================================

-- 1. System Wallets (Fee Revenue, Pending External Hold, PSP Clearing)
INSERT INTO wallets (id, user_id, wallet_type, system_code, currency, status)
VALUES
  ('00000000-0000-0000-0000-000000000001', NULL, 'SYSTEM', 'SYS_FEE_REVENUE', 'XOF', 'ACTIVE'),
  ('00000000-0000-0000-0000-000000000002', NULL, 'SYSTEM', 'SYS_PENDING_HOLD', 'XOF', 'ACTIVE'),
  ('00000000-0000-0000-0000-000000000003', NULL, 'SYSTEM', 'SYS_PSP_CLEARING', 'XOF', 'ACTIVE')
ON CONFLICT (system_code) DO NOTHING;

INSERT INTO wallet_balances (wallet_id, available_xof, held_xof)
VALUES
  ('00000000-0000-0000-0000-000000000001', 0, 0),
  ('00000000-0000-0000-0000-000000000002', 0, 0),
  ('00000000-0000-0000-0000-000000000003', 0, 0)
ON CONFLICT (wallet_id) DO NOTHING;

INSERT INTO ledger_accounts (wallet_id, account_code, account_type)
VALUES
  ('00000000-0000-0000-0000-000000000001', 'SYS_FEE_REVENUE', 'REVENUE'),
  ('00000000-0000-0000-0000-000000000002', 'SYS_PENDING_HOLD', 'LIABILITY'),
  ('00000000-0000-0000-0000-000000000003', 'SYS_PSP_CLEARING', 'ASSET')
ON CONFLICT (account_code) DO NOTHING;

-- 2. Côte d'Ivoire Billers & Telcos (0 FCFA consumer fee)
INSERT INTO biller_catalog (code, display_name, category, fee_bps, min_amount_xof, max_amount_xof, requires_lookup, is_active)
VALUES
  ('CIE_CI', 'CIE (Électricité)', 'ELECTRICITY', 0, 500, 2000000, true, true),
  ('SODECI_CI', 'SODECI (Eau)', 'WATER', 0, 500, 2000000, true, true),
  ('CANAL_PLUS_CI', 'Canal+ Côte d''Ivoire', 'TV', 0, 1000, 500000, true, true),
  ('ORANGE_CI', 'Orange Côte d''Ivoire', 'AIRTIME', 0, 100, 100000, false, true),
  ('MTN_CI', 'MTN Côte d''Ivoire', 'AIRTIME', 0, 100, 100000, false, true),
  ('MOOV_CI', 'Moov Africa Côte d''Ivoire', 'AIRTIME', 0, 100, 100000, false, true)
ON CONFLICT (code) DO UPDATE SET
  display_name = EXCLUDED.display_name,
  is_active = EXCLUDED.is_active;
