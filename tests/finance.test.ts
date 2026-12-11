import assert from 'node:assert/strict';
import test from 'node:test';
import {
  BCEAO_TIER_LIMITS,
  CI_BILLERS,
  buildPersonalQrUri,
  calculateP2pFeeXof,
  formatIvorianPhone,
  formatXof,
  normalizeIvorianPhone,
  parseKoraPayQr,
} from '../src/domain/finance.ts';

test('normalizeIvorianPhone validates 10-digit +225 CI numbers', () => {
  assert.equal(normalizeIvorianPhone('0701234567'), '+2250701234567');
  assert.equal(normalizeIvorianPhone('+225 05 11 22 33 44'), '+2250511223344');
  assert.equal(normalizeIvorianPhone('01 99 88 77 66'), '+2250199887766');
  assert.equal(normalizeIvorianPhone('07012345'), null); // old 8-digit rejected
  assert.equal(normalizeIvorianPhone('0901234567'), null); // unsupported prefix
});

test('formatIvorianPhone formats E.164 cleanly', () => {
  assert.equal(formatIvorianPhone('+2250701234567'), '+225 07 01 23 45 67');
});

test('calculateP2pFeeXof computes 1% capped at 5000 FCFA', () => {
  assert.deepEqual(calculateP2pFeeXof(10_000), {
    amountXof: 10_000,
    feeXof: 100,
    totalDebitXof: 10_100,
  });
  assert.deepEqual(calculateP2pFeeXof(1_000_000), {
    amountXof: 1_000_000,
    feeXof: 5_000,
    totalDebitXof: 1_005_000,
  });
  assert.deepEqual(calculateP2pFeeXof(0), {
    amountXof: 0,
    feeXof: 0,
    totalDebitXof: 0,
  });
});

test('formatXof formats FCFA with French space separators', () => {
  assert.equal(formatXof(150000), '150 000 FCFA');
  assert.equal(formatXof(500, false), '500');
});

test('QR build and parse round-trip validates structure', () => {
  const uri = buildPersonalQrUri({
    userId: 'user-123',
    phoneE164: '+2250701234567',
    displayName: 'Awa Koné',
  });
  const parsed = parseKoraPayQr(uri);
  assert.deepEqual(parsed, {
    kind: 'p2p',
    targetId: 'user-123',
    phoneE164: '+2250701234567',
    label: 'Awa Koné',
    amountXof: undefined,
    sig: undefined,
  });
  assert.equal(parseKoraPayQr('https://evil.example/pay'), null);
  assert.equal(parseKoraPayQr('korapay://v1/pay?t=p2p&uid=1&amt=-500'), null);
});

test('BCEAO tier limits align with Côte dIvoire caps', () => {
  assert.equal(BCEAO_TIER_LIMITS.TIER_0_BASIC.maxBalanceXof, 200_000);
  assert.equal(BCEAO_TIER_LIMITS.TIER_1_VERIFIED.maxBalanceXof, 4_000_000);
  assert.equal(BCEAO_TIER_LIMITS.TIER_1_VERIFIED.monthlyTopupMaxXof, 15_000_000);
});

test('Merchant QR payload parses fixed amount and label', () => {
  const merchantQr =
    'korapay://v1/pay?t=merchant&uid=qr_tok_abc123&name=Boulangerie%20Plateau&amt=3500';
  assert.deepEqual(parseKoraPayQr(merchantQr), {
    kind: 'merchant',
    targetId: 'qr_tok_abc123',
    phoneE164: undefined,
    label: 'Boulangerie Plateau',
    amountXof: 3500,
    sig: undefined,
  });
});

test('CI_BILLERS covers CIE, SODECI, Canal+, Orange, MTN, Moov at 0 FCFA fee', () => {
  const codes = new Set(CI_BILLERS.map((b) => b.code));
  for (const expected of ['CIE_CI', 'SODECI_CI', 'CANAL_PLUS_CI', 'ORANGE_CI', 'MTN_CI', 'MOOV_CI']) {
    assert.ok(codes.has(expected), `Missing biller ${expected}`);
  }
  for (const b of CI_BILLERS) {
    assert.equal(b.feeXof, 0);
  }
});
