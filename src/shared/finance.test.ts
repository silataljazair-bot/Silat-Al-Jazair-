import test from 'node:test';
import assert from 'node:assert/strict';
import {
  calculateCommissionSplit,
  calculateFinancialSummary,
  canTransitionTicketStatus,
  validateCashClosureVariance,
  detectUnitAnomaly,
} from './finance.ts';

test('calculateCommissionSplit preserves gross = commission + providerNet', () => {
  const split = calculateCommissionSplit(4500, 15);
  assert.equal(split.commissionDzd, 675);
  assert.equal(split.providerNetDzd, 3825);
  assert.equal(split.commissionDzd + split.providerNetDzd, 4500);

  const odd = calculateCommissionSplit(3333, 12.5);
  assert.equal(odd.commissionDzd + odd.providerNetDzd, 3333);
});

test('calculateFinancialSummary keeps cash treasury, unit liability, and provider debt strictly separated', () => {
  const entries = [
    // Client recharges 10,000 DA in cash at Mostaganem guichet
    { entry_type: 'ENCAISSEMENT_ESPECES', direction: 'IN', amount_dzd: 10000 },
    // Client buys 4,500 DA jet-ski using VOYAGEUR units
    { entry_type: 'VENTE_CONSOMMATION', direction: 'IN', amount_dzd: 4500 },
    // Provider verifies ticket -> commission (675) and provider debt (3825) recognized
    { entry_type: 'COMMISSION_ACQUISE', direction: 'IN', amount_dzd: 675 },
    { entry_type: 'DETTE_PRESTATAIRE', direction: 'PAYABLE_IN', amount_dzd: 3825 },
    // Operating expense 200 DA
    { entry_type: 'DEPENSE_FONCTIONNEMENT', direction: 'OUT', amount_dzd: 200 },
  ];
  const unitTxs = [
    { direction: 'CREDIT', units_delta: 10000 },
    { direction: 'DEBIT', units_delta: -4500 },
  ];
  const settlementsBeforePay: { amount_dzd: number }[] = [];

  const beforePay = calculateFinancialSummary(entries, unitTxs, settlementsBeforePay);
  assert.equal(beforePay.cashTreasuryNetDzd, 9800);
  assert.equal(beforePay.unitsLiabilityOutstandingDzd, 5500);
  assert.equal(beforePay.providerDebtsOutstandingDzd, 3825);
  assert.equal(beforePay.providerSettlementsPaidDzd, 0);
  assert.equal(beforePay.commissionsEarnedDzd, 675);
  assert.equal(beforePay.netOperatingResultDzd, 475);

  // Now SILAT executes real payment to provider
  const entriesAfterPay = [
    ...entries,
    { entry_type: 'REGLEMENT_PRESTATAIRE', direction: 'PAYABLE_OUT', amount_dzd: 3825 },
  ];
  const afterPay = calculateFinancialSummary(entriesAfterPay, unitTxs, [{ amount_dzd: 3825 }]);
  assert.equal(afterPay.providerDebtsOutstandingDzd, 0);
  assert.equal(afterPay.providerSettlementsPaidDzd, 3825);
  assert.equal(afterPay.cashTreasuryNetDzd, 5975);
});

test('ticket state machine blocks double-scan or invalid transitions', () => {
  assert.equal(canTransitionTicketStatus('Disponible', 'Utilisé'), true);
  assert.equal(canTransitionTicketStatus('Utilisé', 'Utilisé'), false);
  assert.equal(canTransitionTicketStatus('Utilisé', 'Remboursé'), false);
  assert.equal(canTransitionTicketStatus('Annulé', 'Disponible'), false);
  assert.equal(canTransitionTicketStatus('Disponible', 'Remboursé'), true);
});

test('cash closure requires written justification for non-zero variance', () => {
  const zeroVar = validateCashClosureVariance(15000, 15000, '');
  assert.equal(zeroVar.valid, true);
  assert.equal(zeroVar.varianceDzd, 0);

  const missingJustification = validateCashClosureVariance(15000, 14500, 'ok');
  assert.equal(missingJustification.valid, false);
  assert.equal(missingJustification.varianceDzd, -500);

  const validJustification = validateCashClosureVariance(
    15000,
    14500,
    'Billet de 500 DA remis en monnaie erreur vérifiée'
  );
  assert.equal(validJustification.valid, true);
});

test('unit anomaly detector prevents overdraft and rapid duplicate debits', () => {
  assert.equal(detectUnitAnomaly(1000, 1500, 0).anomaly, true);
  assert.equal(detectUnitAnomaly(5000, 1000, 3).anomaly, true);
  assert.equal(detectUnitAnomaly(5000, 1000, 0).anomaly, false);
});
