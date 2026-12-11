# KoraPay CI — Independent Côte d'Ivoire Digital Wallet

An original React Native + Expo (TypeScript) mobile & web wallet paired with a Supabase PostgreSQL double-entry financial ledger and Edge Functions, designed for the Côte d'Ivoire (`XOF` / `+225`) digital payment market.

## Architecture Overview

- **Mobile & Web App (`app/`, `src/`):**
  - Expo SDK 58 + Expo Router + TypeScript
  - Original emerald/ivory/gold design system (`src/theme/tokens.ts`), French-first (`fr`) with English (`en`) toggle (`src/i18n/translations.ts`)
  - Pure financial domain rules (`src/domain/finance.ts`): `+225` 10-digit normalization, 1% P2P fee calculation capped at `5,000 FCFA`, BCEAO tier ceilings, and QR payload parsing
  - Offline UI Preview mode when `EXPO_PUBLIC_SUPABASE_URL` / `EXPO_PUBLIC_SUPABASE_ANON_KEY` are unset — **never** simulates real money transfers as successful
- **Database & Double-Entry Ledger (`supabase/migrations/`):**
  - `202612110001_core_schema.sql`: All 16 core fintech entities + immutable `ledger_entries` & `ledger_accounts` with `UPDATE/DELETE` prevention triggers, `DEFERRABLE INITIALLY DEFERRED` zero-sum balance verification, and strict Row-Level Security
  - `202612110002_financial_rpcs.sql`: Atomic `SECURITY DEFINER` RPCs (`rpc_provision_user_wallets`, `rpc_execute_p2p_transfer`, `rpc_execute_coffre_transfer`, `rpc_lock_coffre`, `rpc_unlock_coffre`, `rpc_hold_external_payment`, `rpc_finalize_external_payment`, `rpc_reconcile_ledger`) with sorted-UUID row locking (`FOR UPDATE`) and `Idempotency-Key` protection
  - `seed.sql`: System chart of accounts (`SYS_FEE_REVENUE`, `SYS_PENDING_HOLD`, `SYS_PSP_CLEARING`) and Côte d'Ivoire biller catalog (`CIE_CI`, `SODECI_CI`, `CANAL_PLUS_CI`, `ORANGE_CI`, `MTN_CI`, `MOOV_CI`)
- **Edge Functions (`supabase/functions/`):**
  - `auth-pin`, `transfers-p2p`, `billers-pay`, `vault`, `webhooks-psp`
  - Shared security middleware (`_shared/security.ts`): JWT auth, `X-Device-Id` binding, `±120s` timestamp + single-use nonce anti-replay, PBKDF2 PIN hashing with 5-attempt lockout, and constant-time HMAC verification
  - Authorized PSP adapter (`_shared/psp-adapter.ts`): Fails closed (`503 PSP_NOT_CONFIGURED`) if live provider credentials are absent

## Local Verification

```bash
npm install
npm run typecheck
npm test
npm run build
```

## Live Backend Setup

1. Copy `.env.example` to `.env` and populate `EXPO_PUBLIC_SUPABASE_URL` and `EXPO_PUBLIC_SUPABASE_ANON_KEY`.
2. Apply migrations and seed data in your Supabase project:
   `supabase/migrations/202612110001_core_schema.sql`, `202612110002_financial_rpcs.sql`, and `supabase/seed.sql`.
3. Configure Edge Function secrets (`SUPABASE_SERVICE_ROLE_KEY`, `PIN_PEPPER`, `PSP_BASE_URL`, `PSP_API_KEY`, `PSP_WEBHOOK_SECRET`) and deploy `supabase/functions/*`.
