import test from 'node:test';
import assert from 'node:assert/strict';
import { getDb, nextDocumentNumber } from './db.ts';
import {
  executeSaleAndTicket,
  getProviderPayableBalance,
  processRefundOrCancellation,
  rechargeClientUnits,
  recordProviderSettlement,
  verifyAndRealizeTicket,
} from './services/operations.ts';

test('end-to-end SQLite lifecycle: Oran provider, units recharge, QR sale, provider realization, and settlement', () => {
  const db = getDb(':memory:');
  const actor = { userId: null, name: 'Abdelaaziz Bendjebour', role: 'SUPER_ADMIN', agencyId: 1 };

  // 1. Create Oran Jet-Ski provider
  const pCode = nextDocumentNumber(db, 'PROVIDER', 'PRV-31');
  const pIns = db
    .prepare(
      `INSERT INTO providers (code, name, category, wilaya_code, commune, address, contact_name, phone, email, commission_rate)
       VALUES (?, 'Oran Jet Test', 'Jet-ski', '31', 'Oran', 'Corniche', 'Karim', '0555000001', 'k@oran.dz', 15)`
    )
    .run(pCode);
  const providerId = Number(pIns.lastInsertRowid);

  // 2. Create Jet-Ski offer at 4500 DA with 15% commission
  const oCode = nextDocumentNumber(db, 'OFFER', 'OFR-31');
  const oIns = db
    .prepare(
      `INSERT INTO offers (code, provider_id, title, category, wilaya_code, commune, description, duration_label, price_dzd, units_price, commission_rate, available_slots, image_url)
       VALUES (?, ?, 'Jet-Ski Oran 30m', 'Jet-ski', '31', 'Oran', 'Test', '30 min', 4500, 4500, 15, 10, '/img.jpg')`
    )
    .run(oCode, providerId);
  const offerId = Number(oIns.lastInsertRowid);

  // 3. Create client
  const cIns = db
    .prepare(
      `INSERT INTO clients (code, full_name, phone, email, wilaya_code)
       VALUES ('CLI-TEST-1', 'Client Test', '0770000000', 'c@test.dz', '27')`
    )
    .run();
  const clientId = Number(cIns.lastInsertRowid);

  // 4. Recharge 5000 units at Mostaganem guichet
  const rech = rechargeClientUnits(db, {
    clientId,
    amountUnits: 5000,
    source: 'GUICHET_ESPECES',
    agencyId: 1,
    actor,
  });
  assert.equal(rech.newBalance, 5000);

  // 5. Purchase offer with units -> balance becomes 500, ticket generated
  const sale = executeSaleAndTicket(db, {
    clientId,
    offerId,
    quantity: 1,
    paymentChannel: 'UNITES_VOYAGEUR',
    actor,
  });
  assert.equal(sale.grossAmountDzd, 4500);
  assert.equal(sale.commissionDzd, 675);
  assert.equal(sale.providerNetDzd, 3825);

  const clientAfter = db.prepare('SELECT units_balance FROM clients WHERE id = ?').get(clientId) as {
    units_balance: number;
  };
  assert.equal(clientAfter.units_balance, 500);

  // 6. Provider verifies QR ticket -> debt 3825 DA recognized (not paid yet!)
  const scan = verifyAndRealizeTicket(db, {
    codeOrToken: sale.qrToken!,
    channel: 'SMART_CAISSE_PRESTATAIRE',
    actor: { userId: null, name: 'Karim', role: 'PRESTATAIRE', providerId },
  });
  assert.equal(scan.status, 'Utilisé');

  // Double-scan must be blocked
  assert.throws(() => {
    verifyAndRealizeTicket(db, {
      codeOrToken: sale.qrToken!,
      channel: 'SMART_CAISSE_PRESTATAIRE',
      actor: { userId: null, name: 'Karim', role: 'PRESTATAIRE', providerId },
    });
  });

  const balBefore = getProviderPayableBalance(db, providerId);
  assert.equal(balBefore.outstandingDebtDzd, 3825);
  assert.equal(balBefore.settledPaidDzd, 0);

  // 7. Record real settlement -> debt becomes 0
  const settle = recordProviderSettlement(db, {
    providerId,
    amountDzd: 3825,
    paymentMethod: 'VIREMENT_BANCAIRE',
    proofRef: 'VIR-TEST-991',
    actor,
  });
  assert.equal(settle.remainingDebtDzd, 0);

  const balAfter = getProviderPayableBalance(db, providerId);
  assert.equal(balAfter.outstandingDebtDzd, 0);
  assert.equal(balAfter.settledPaidDzd, 3825);

  // 8. Refund flow test on a second purchase
  const sale2 = executeSaleAndTicket(db, {
    clientId,
    offerId,
    quantity: 1,
    paymentChannel: 'ESPECES_GUICHET',
    actor,
  });
  const refund = processRefundOrCancellation(db, {
    ticketId: sale2.ticketId!,
    kind: 'REMBOURSEMENT',
    reason: 'Météo défavorable',
    actor,
  });
  assert.equal(refund.newStatus, 'Remboursé');
});
