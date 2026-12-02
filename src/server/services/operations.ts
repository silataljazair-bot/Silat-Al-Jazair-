import type { DatabaseSync } from 'node:sqlite';
import {
  calculateCommissionSplit,
  canTransitionTicketStatus,
  detectUnitAnomaly,
} from '../../shared/finance.ts';
import type { TicketStatus } from '../../shared/wilayas.ts';
import { nextDocumentNumber, runInTransaction, writeAuditLog } from '../db.ts';
import { extractTicketNumberFromScan, signQrTicketToken } from '../security.ts';

export interface ActorContext {
  userId: number | null;
  name: string;
  role: string;
  agencyId?: number | null;
  providerId?: number | null;
}

export function rechargeClientUnits(
  db: DatabaseSync,
  params: {
    clientId: number;
    amountUnits: number;
    source: 'GUICHET_ESPECES' | 'CARTE_RECHARGE' | 'CODE_NUMERIQUE';
    agencyId?: number | null;
    cardSecretCode?: string;
    notes?: string;
    idempotencyKey?: string;
    actor: ActorContext;
  }
) {
  return runInTransaction(db, () => {
    if (params.idempotencyKey) {
      const dup = db
        .prepare('SELECT id, reference, balance_after FROM unit_transactions WHERE idempotency_key = ?')
        .get(params.idempotencyKey);
      if (dup) {
        return { duplicated: true, transaction: dup };
      }
    }

    const client = db
      .prepare('SELECT id, code, full_name, units_balance FROM clients WHERE id = ?')
      .get(params.clientId) as
      | { id: number; code: string; full_name: string; units_balance: number }
      | undefined;
    if (!client) {
      throw new Error('Client introuvable.');
    }

    let unitsToAdd = Math.round(params.amountUnits);
    let cardUsed: { id: number; card_number: string; units_amount: number } | null = null;

    if (params.source === 'CARTE_RECHARGE' || params.source === 'CODE_NUMERIQUE') {
      const code = (params.cardSecretCode || '').trim().toUpperCase();
      if (!code) {
        throw new Error('Code de carte ou code numérique requis.');
      }
      const card = db
        .prepare(
          `SELECT id, card_number, units_amount, status, agency_id FROM recharge_cards
           WHERE UPPER(secret_code) = ? OR UPPER(card_number) = ?`
        )
        .get(code, code) as
        | {
            id: number;
            card_number: string;
            units_amount: number;
            status: string;
            agency_id: number | null;
          }
        | undefined;
      if (!card) {
        throw new Error('Carte ou code de recharge introuvable.');
      }
      if (card.status === 'UTILISEE' || card.status === 'ANNULEE') {
        throw new Error(`Cette carte est déjà ${card.status.toLowerCase()}.`);
      }
      unitsToAdd = card.units_amount;
      cardUsed = card;

      const updCard = db
        .prepare(
          `UPDATE recharge_cards SET status = 'UTILISEE', redeemed_by_client_id = ?, redeemed_at = datetime('now')
           WHERE id = ? AND status IN ('EN_STOCK', 'DISTRIBUEE')`
        )
        .run(client.id, card.id);
      if (updCard.changes !== 1) {
        throw new Error('Conflit lors de la validation de la carte (double utilisation bloquée).');
      }
    }

    if (!Number.isFinite(unitsToAdd) || unitsToAdd <= 0) {
      throw new Error('Le montant de recharge doit être strictement positif.');
    }

    const newBalance = client.units_balance + unitsToAdd;
    db.prepare('UPDATE clients SET units_balance = ? WHERE id = ?').run(newBalance, client.id);

    const txRef = nextDocumentNumber(db, 'UNIT_TX', 'UTX');
    const txRes = db
      .prepare(
        `INSERT INTO unit_transactions (reference, client_id, direction, units_delta, balance_after, source, agency_id, idempotency_key, notes, created_by_user_id)
         VALUES (?, ?, 'CREDIT', ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(
        txRef,
        client.id,
        unitsToAdd,
        newBalance,
        params.source,
        params.agencyId ?? params.actor.agencyId ?? 1,
        params.idempotencyKey ?? null,
        params.notes || (cardUsed ? `Carte ${cardUsed.card_number}` : 'Recharge guichet SILAT'),
        params.actor.userId
      );

    // Record financial separation:
    // 1) Unit liability increases (RECHARGE_UNITES_PASSIF)
    // 2) If paid in cash at guichet, cash treasury increases separately (ENCAISSEMENT_ESPECES)
    const agencyId = params.agencyId ?? params.actor.agencyId ?? 1;
    const finRefPassif = nextDocumentNumber(db, 'FIN_ENTRY', 'FIN');
    db.prepare(
      `INSERT INTO financial_entries (reference, entry_type, direction, amount_dzd, agency_id, client_id, payment_method, proof_ref, description, created_by_user_id)
       VALUES (?, 'RECHARGE_UNITES_PASSIF', 'LIABILITY_IN', ?, ?, ?, ?, ?, ?, ?)`
    ).run(
      finRefPassif,
      unitsToAdd,
      agencyId,
      client.id,
      params.source,
      txRef,
      `Émission unités VOYAGEUR — ${client.full_name}`,
      params.actor.userId
    );

    if (params.source === 'GUICHET_ESPECES') {
      const finRefCash = nextDocumentNumber(db, 'FIN_ENTRY', 'FIN');
      db.prepare(
        `INSERT INTO financial_entries (reference, entry_type, direction, amount_dzd, agency_id, client_id, payment_method, proof_ref, description, created_by_user_id)
         VALUES (?, 'ENCAISSEMENT_ESPECES', 'IN', ?, ?, ?, 'ESPECES_GUICHET', ?, ?, ?)`
      ).run(
        finRefCash,
        unitsToAdd,
        agencyId,
        client.id,
        txRef,
        `Encaissement espèces recharge unités — ${client.full_name}`,
        params.actor.userId
      );

      db.prepare(
        `UPDATE cash_closures SET expected_cash_dzd = expected_cash_dzd + ?
         WHERE agency_id = ? AND status = 'OUVERTE'`
      ).run(unitsToAdd, agencyId);
    }

    const docNumber = nextDocumentNumber(db, 'JUSTIFICATIF_RECHARGE', 'JRC');
    db.prepare(
      `INSERT INTO documents (doc_number, doc_type, title, entity_type, entity_id, amount_dzd, status, payload_json, created_by_user_id)
       VALUES (?, 'JUSTIFICATIF_RECHARGE', ?, 'unit_transaction', ?, ?, 'EMIS', ?, ?)`
    ).run(
      docNumber,
      `Justificatif de recharge ${client.full_name}`,
      Number(txRes.lastInsertRowid),
      unitsToAdd,
      JSON.stringify({
        docNumber,
        txRef,
        clientCode: client.code,
        clientName: client.full_name,
        source: params.source,
        unitsCredited: unitsToAdd,
        newBalance,
        cardNumber: cardUsed?.card_number ?? null,
      }),
      params.actor.userId
    );

    db.prepare(
      `INSERT INTO notifications (client_id, title, message) VALUES (?, ?, ?)`
    ).run(
      client.id,
      'Unités VOYAGEUR créditées',
      `Votre portefeuille a été crédité de ${unitsToAdd.toLocaleString('fr-FR')} unités (${txRef}). Nouveau solde : ${newBalance.toLocaleString('fr-FR')} unités.`
    );

    writeAuditLog(db, {
      actorUserId: params.actor.userId,
      actorName: params.actor.name,
      actorRole: params.actor.role,
      action: 'RECHARGE_UNITES',
      targetType: 'client',
      targetId: String(client.id),
      details: { txRef, unitsToAdd, source: params.source, newBalance },
    });

    return {
      duplicated: false,
      txRef,
      docNumber,
      unitsCredited: unitsToAdd,
      newBalance,
    };
  });
}

export function executeSaleAndTicket(
  db: DatabaseSync,
  params: {
    clientId: number;
    offerId: number;
    quantity: number;
    paymentChannel: 'UNITES_VOYAGEUR' | 'ESPECES_GUICHET' | 'TPE_CARTE_CIB' | 'VIREMENT';
    agencyId?: number | null;
    reservationId?: number | null;
    idempotencyKey?: string;
    actor: ActorContext;
  }
) {
  return runInTransaction(db, () => {
    if (params.idempotencyKey) {
      const existingSale = db
        .prepare('SELECT id, reference, gross_amount_dzd FROM sales WHERE idempotency_key = ?')
        .get(params.idempotencyKey);
      if (existingSale) {
        return { duplicated: true, sale: existingSale };
      }
    }

    const qty = Math.max(1, Math.round(params.quantity || 1));
    const client = db
      .prepare('SELECT id, code, full_name, units_balance, wilaya_code FROM clients WHERE id = ?')
      .get(params.clientId) as
      | { id: number; code: string; full_name: string; units_balance: number; wilaya_code: string }
      | undefined;
    if (!client) throw new Error('Client introuvable.');

    const offer = db
      .prepare(
        `SELECT o.id, o.code, o.provider_id, o.title, o.price_dzd, o.units_price, o.commission_rate, o.available_slots, o.wilaya_code,
                p.name as provider_name, p.code as provider_code
         FROM offers o JOIN providers p ON p.id = o.provider_id
         WHERE o.id = ?`
      )
      .get(params.offerId) as
      | {
          id: number;
          code: string;
          provider_id: number;
          title: string;
          price_dzd: number;
          units_price: number;
          commission_rate: number;
          available_slots: number;
          wilaya_code: string;
          provider_name: string;
          provider_code: string;
        }
      | undefined;
    if (!offer) throw new Error('Prestation introuvable.');
    if (offer.available_slots < qty) {
      throw new Error(`Disponibilité insuffisante (${offer.available_slots} places restantes).`);
    }

    const grossAmount = offer.price_dzd * qty;
    const split = calculateCommissionSplit(grossAmount, offer.commission_rate);
    const agencyId = params.agencyId ?? params.actor.agencyId ?? 1;

    if (params.paymentChannel === 'UNITES_VOYAGEUR') {
      const recentCount = (
        db
          .prepare(
            `SELECT COUNT(*) as c FROM unit_transactions
             WHERE client_id = ? AND direction = 'DEBIT' AND created_at >= datetime('now', '-60 seconds')`
          )
          .get(client.id) as { c: number }
      ).c;
      const check = detectUnitAnomaly(client.units_balance, grossAmount, recentCount);
      if (check.anomaly) {
        throw new Error(check.reason || 'Anomalie détectée sur le portefeuille.');
      }
    }

    db.prepare('UPDATE offers SET available_slots = available_slots - ? WHERE id = ?').run(
      qty,
      offer.id
    );

    const saleRef = nextDocumentNumber(db, 'SALE', 'VNT');
    const saleInsert = db
      .prepare(
        `INSERT INTO sales (reference, client_id, offer_id, provider_id, agency_id, reservation_id, quantity, unit_price_dzd, gross_amount_dzd, commission_rate, commission_amount_dzd, provider_net_dzd, payment_channel, status, idempotency_key, created_by_user_id)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'CONFIRMEE', ?, ?)`
      )
      .run(
        saleRef,
        client.id,
        offer.id,
        offer.provider_id,
        agencyId,
        params.reservationId ?? null,
        qty,
        offer.price_dzd,
        split.grossAmountDzd,
        split.commissionRatePct,
        split.commissionDzd,
        split.providerNetDzd,
        params.paymentChannel,
        params.idempotencyKey ?? null,
        params.actor.userId
      );
    const saleId = Number(saleInsert.lastInsertRowid);

    if (params.reservationId) {
      db.prepare(`UPDATE reservations SET status = 'CONVERTIE' WHERE id = ?`).run(
        params.reservationId
      );
    }

    // Debit units if paid with UNITES_VOYAGEUR, otherwise record direct cash/electronic inflow
    if (params.paymentChannel === 'UNITES_VOYAGEUR') {
      const newBalance = client.units_balance - grossAmount;
      db.prepare('UPDATE clients SET units_balance = ? WHERE id = ?').run(newBalance, client.id);
      const utxRef = nextDocumentNumber(db, 'UNIT_TX', 'UTX');
      db.prepare(
        `INSERT INTO unit_transactions (reference, client_id, direction, units_delta, balance_after, source, related_sale_id, agency_id, notes, created_by_user_id)
         VALUES (?, ?, 'DEBIT', ?, ?, 'ACHAT_PRESTATION', ?, ?, ?, ?)`
      ).run(
        utxRef,
        client.id,
        -grossAmount,
        newBalance,
        saleId,
        agencyId,
        `Achat ${offer.title} (x${qty})`,
        params.actor.userId
      );
    } else if (params.paymentChannel === 'ESPECES_GUICHET') {
      const finCash = nextDocumentNumber(db, 'FIN_ENTRY', 'FIN');
      db.prepare(
        `INSERT INTO financial_entries (reference, entry_type, direction, amount_dzd, agency_id, client_id, sale_id, payment_method, proof_ref, description, created_by_user_id)
         VALUES (?, 'ENCAISSEMENT_ESPECES', 'IN', ?, ?, ?, ?, 'ESPECES_GUICHET', ?, ?, ?)`
      ).run(
        finCash,
        grossAmount,
        agencyId,
        client.id,
        saleId,
        saleRef,
        `Encaissement espèces vente ${offer.title}`,
        params.actor.userId
      );
      db.prepare(
        `UPDATE cash_closures SET expected_cash_dzd = expected_cash_dzd + ?
         WHERE agency_id = ? AND status = 'OUVERTE'`
      ).run(grossAmount, agencyId);
    } else {
      const finElec = nextDocumentNumber(db, 'FIN_ENTRY', 'FIN');
      db.prepare(
        `INSERT INTO financial_entries (reference, entry_type, direction, amount_dzd, agency_id, client_id, sale_id, payment_method, proof_ref, description, created_by_user_id)
         VALUES (?, 'ENCAISSEMENT_ELECTRONIQUE', 'IN', ?, ?, ?, ?, ?, ?, ?, ?)`
      ).run(
        finElec,
        grossAmount,
        agencyId,
        client.id,
        saleId,
        params.paymentChannel,
        saleRef,
        `Encaissement électronique vente ${offer.title}`,
        params.actor.userId
      );
    }

    const finSaleRef = nextDocumentNumber(db, 'FIN_ENTRY', 'FIN');
    db.prepare(
      `INSERT INTO financial_entries (reference, entry_type, direction, amount_dzd, agency_id, provider_id, client_id, sale_id, payment_method, proof_ref, description, created_by_user_id)
       VALUES (?, 'VENTE_CONSOMMATION', 'IN', ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    ).run(
      finSaleRef,
      grossAmount,
      agencyId,
      offer.provider_id,
      client.id,
      saleId,
      params.paymentChannel,
      saleRef,
      `Vente enregistrée : ${offer.title} (x${qty})`,
      params.actor.userId
    );

    const ticketNumber = nextDocumentNumber(db, 'TICKET', 'SL-TKT');
    const qrToken = signQrTicketToken(ticketNumber);
    const validUntil = new Date(Date.now() + 90 * 24 * 3600 * 1000).toISOString().slice(0, 10);
    const ticketRes = db
      .prepare(
        `INSERT INTO tickets (ticket_number, qr_token, sale_id, reservation_id, client_id, offer_id, provider_id, status, valid_until)
         VALUES (?, ?, ?, ?, ?, ?, ?, 'Disponible', ?)`
      )
      .run(
        ticketNumber,
        qrToken,
        saleId,
        params.reservationId ?? null,
        client.id,
        offer.id,
        offer.provider_id,
        validUntil
      );
    const ticketId = Number(ticketRes.lastInsertRowid);

    const invoiceNum = nextDocumentNumber(db, 'FACTURE_CLIENT', 'FAC');
    db.prepare(
      `INSERT INTO documents (doc_number, doc_type, title, entity_type, entity_id, amount_dzd, status, payload_json, created_by_user_id)
       VALUES (?, 'FACTURE_CLIENT', ?, 'sale', ?, ?, 'EMIS', ?, ?)`
    ).run(
      invoiceNum,
      `Facture client ${client.full_name} — ${offer.title}`,
      saleId,
      grossAmount,
      JSON.stringify({
        docNumber: invoiceNum,
        saleRef,
        ticketNumber,
        clientName: client.full_name,
        clientCode: client.code,
        offerTitle: offer.title,
        providerName: offer.provider_name,
        quantity: qty,
        unitPriceDzd: offer.price_dzd,
        grossAmountDzd: grossAmount,
        paymentChannel: params.paymentChannel,
      }),
      params.actor.userId
    );

    const receiptNum = nextDocumentNumber(db, 'RECU_ENCAISSEMENT', 'REC');
    db.prepare(
      `INSERT INTO documents (doc_number, doc_type, title, entity_type, entity_id, amount_dzd, status, payload_json, created_by_user_id)
       VALUES (?, 'RECU_ENCAISSEMENT', ?, 'sale', ?, ?, 'EMIS', ?, ?)`
    ).run(
      receiptNum,
      `Reçu ${saleRef} — ${client.full_name}`,
      saleId,
      grossAmount,
      JSON.stringify({
        docNumber: receiptNum,
        saleRef,
        ticketNumber,
        clientName: client.full_name,
        amountDzd: grossAmount,
        paymentChannel: params.paymentChannel,
      }),
      params.actor.userId
    );

    const ticketDocNum = nextDocumentNumber(db, 'BILLET_TOURISTIQUE', 'BLT');
    db.prepare(
      `INSERT INTO documents (doc_number, doc_type, title, entity_type, entity_id, amount_dzd, status, payload_json, created_by_user_id)
       VALUES (?, 'BILLET_TOURISTIQUE', ?, 'ticket', ?, ?, 'EMIS', ?, ?)`
    ).run(
      ticketDocNum,
      `Billet touristique ${ticketNumber}`,
      ticketId,
      grossAmount,
      JSON.stringify({
        docNumber: ticketDocNum,
        ticketNumber,
        qrToken,
        clientName: client.full_name,
        offerTitle: offer.title,
        providerName: offer.provider_name,
        validUntil,
      }),
      params.actor.userId
    );

    db.prepare(`INSERT INTO notifications (client_id, title, message) VALUES (?, ?, ?)`).run(
      client.id,
      'Billet QR disponible',
      `Votre billet ${ticketNumber} pour "${offer.title}" (${offer.provider_name}) est disponible jusqu'au ${validUntil}.`
    );

    writeAuditLog(db, {
      actorUserId: params.actor.userId,
      actorName: params.actor.name,
      actorRole: params.actor.role,
      action: 'VENTE_ET_BILLET',
      targetType: 'sale',
      targetId: String(saleId),
      details: {
        saleRef,
        ticketNumber,
        grossAmount,
        commissionDzd: split.commissionDzd,
        providerNetDzd: split.providerNetDzd,
        paymentChannel: params.paymentChannel,
      },
    });

    return {
      duplicated: false,
      saleId,
      saleRef,
      ticketId,
      ticketNumber,
      qrToken,
      invoiceNum,
      receiptNum,
      grossAmountDzd: grossAmount,
      commissionDzd: split.commissionDzd,
      providerNetDzd: split.providerNetDzd,
    };
  });
}

export function verifyAndRealizeTicket(
  db: DatabaseSync,
  params: {
    codeOrToken: string;
    channel: 'SMART_CAISSE_PRESTATAIRE' | 'SMART_SCAN_CORE';
    actor: ActorContext;
  }
) {
  return runInTransaction(db, () => {
    const ticketNumber = extractTicketNumberFromScan(params.codeOrToken);
    const ticket = db
      .prepare(
        `SELECT t.id, t.ticket_number, t.qr_token, t.sale_id, t.client_id, t.offer_id, t.provider_id, t.status, t.valid_until,
                s.reference as sale_ref, s.gross_amount_dzd, s.commission_rate, s.commission_amount_dzd, s.provider_net_dzd, s.agency_id,
                o.title as offer_title, p.name as provider_name, c.full_name as client_name
         FROM tickets t
         JOIN sales s ON s.id = t.sale_id
         JOIN offers o ON o.id = t.offer_id
         JOIN providers p ON p.id = t.provider_id
         JOIN clients c ON c.id = t.client_id
         WHERE t.ticket_number = ? OR t.qr_token = ?`
      )
      .get(ticketNumber, params.codeOrToken.trim()) as
      | {
          id: number;
          ticket_number: string;
          qr_token: string;
          sale_id: number;
          client_id: number;
          offer_id: number;
          provider_id: number;
          status: TicketStatus;
          valid_until: string;
          sale_ref: string;
          gross_amount_dzd: number;
          commission_rate: number;
          commission_amount_dzd: number;
          provider_net_dzd: number;
          agency_id: number | null;
          offer_title: string;
          provider_name: string;
          client_name: string;
        }
      | undefined;

    if (!ticket) {
      throw new Error(`Billet introuvable pour le code "${params.codeOrToken}".`);
    }

    if (
      params.actor.role === 'PRESTATAIRE' &&
      params.actor.providerId &&
      ticket.provider_id !== params.actor.providerId
    ) {
      throw new Error('Accès refusé : ce billet appartient à un autre prestataire du réseau.');
    }

    if (!canTransitionTicketStatus(ticket.status, 'Utilisé')) {
      throw new Error(
        `Validation impossible : le billet ${ticket.ticket_number} est déjà au statut "${ticket.status}".`
      );
    }

    const upd = db
      .prepare(
        `UPDATE tickets
         SET status = 'Utilisé', verified_at = datetime('now'), verified_by_user_id = ?, verification_channel = ?
         WHERE id = ? AND status IN ('Disponible', 'Confirmé')`
      )
      .run(params.actor.userId, params.channel, ticket.id);

    if (upd.changes !== 1) {
      throw new Error('Conflit de validation : le billet a déjà été validé.');
    }

    // Recognize earned SILAT commission and provider payable debt (unpaid until real settlement!)
    const finCommRef = nextDocumentNumber(db, 'FIN_ENTRY', 'FIN');
    db.prepare(
      `INSERT INTO financial_entries (reference, entry_type, direction, amount_dzd, agency_id, provider_id, client_id, sale_id, payment_method, proof_ref, description, created_by_user_id)
       VALUES (?, 'COMMISSION_ACQUISE', 'IN', ?, ?, ?, ?, ?, 'RECONNAISSANCE', ?, ?, ?)`
    ).run(
      finCommRef,
      ticket.commission_amount_dzd,
      ticket.agency_id ?? 1,
      ticket.provider_id,
      ticket.client_id,
      ticket.sale_id,
      ticket.ticket_number,
      `Commission SILAT (${ticket.commission_rate}%) — ${ticket.offer_title}`,
      params.actor.userId
    );

    const finDebtRef = nextDocumentNumber(db, 'FIN_ENTRY', 'FIN');
    db.prepare(
      `INSERT INTO financial_entries (reference, entry_type, direction, amount_dzd, agency_id, provider_id, client_id, sale_id, payment_method, proof_ref, description, created_by_user_id)
       VALUES (?, 'DETTE_PRESTATAIRE', 'PAYABLE_IN', ?, ?, ?, ?, ?, 'A_REGLER', ?, ?, ?)`
    ).run(
      finDebtRef,
      ticket.provider_net_dzd,
      ticket.agency_id ?? 1,
      ticket.provider_id,
      ticket.client_id,
      ticket.sale_id,
      ticket.ticket_number,
      `Montant dû à ${ticket.provider_name} — billet ${ticket.ticket_number}`,
      params.actor.userId
    );

    const bonNum = nextDocumentNumber(db, 'BON_PRESTATION', 'BPR');
    db.prepare(
      `INSERT INTO documents (doc_number, doc_type, title, entity_type, entity_id, amount_dzd, status, payload_json, created_by_user_id)
       VALUES (?, 'BON_PRESTATION', ?, 'ticket', ?, ?, 'EMIS', ?, ?)`
    ).run(
      bonNum,
      `Bon de prestation réalisée ${ticket.ticket_number}`,
      ticket.id,
      ticket.gross_amount_dzd,
      JSON.stringify({
        docNumber: bonNum,
        ticketNumber: ticket.ticket_number,
        providerName: ticket.provider_name,
        clientName: ticket.client_name,
        offerTitle: ticket.offer_title,
        grossAmountDzd: ticket.gross_amount_dzd,
        commissionDzd: ticket.commission_amount_dzd,
        providerNetDzd: ticket.provider_net_dzd,
      }),
      params.actor.userId
    );

    db.prepare(`INSERT INTO notifications (client_id, title, message) VALUES (?, ?, ?)`).run(
      ticket.client_id,
      'Prestation confirmée',
      `Votre billet ${ticket.ticket_number} (${ticket.offer_title}) a été validé par ${ticket.provider_name}.`
    );

    writeAuditLog(db, {
      actorUserId: params.actor.userId,
      actorName: params.actor.name,
      actorRole: params.actor.role,
      action: 'VALIDATION_BILLET_QR',
      targetType: 'ticket',
      targetId: String(ticket.id),
      details: {
        ticketNumber: ticket.ticket_number,
        providerId: ticket.provider_id,
        commissionDzd: ticket.commission_amount_dzd,
        providerNetDzd: ticket.provider_net_dzd,
      },
    });

    return {
      ticketId: ticket.id,
      ticketNumber: ticket.ticket_number,
      status: 'Utilisé',
      offerTitle: ticket.offer_title,
      providerName: ticket.provider_name,
      clientName: ticket.client_name,
      grossAmountDzd: ticket.gross_amount_dzd,
      commissionDzd: ticket.commission_amount_dzd,
      providerNetDzd: ticket.provider_net_dzd,
      bonNum,
    };
  });
}

export function getProviderPayableBalance(db: DatabaseSync, providerId: number): {
  recognizedPayablesDzd: number;
  settledPaidDzd: number;
  outstandingDebtDzd: number;
} {
  const recognized = (
    db
      .prepare(
        `SELECT COALESCE(SUM(amount_dzd), 0) as total FROM financial_entries
         WHERE provider_id = ? AND entry_type = 'DETTE_PRESTATAIRE'`
      )
      .get(providerId) as { total: number }
  ).total;
  const settled = (
    db
      .prepare(
        `SELECT COALESCE(SUM(amount_dzd), 0) as total FROM provider_settlements
         WHERE provider_id = ?`
      )
      .get(providerId) as { total: number }
  ).total;
  return {
    recognizedPayablesDzd: recognized,
    settledPaidDzd: settled,
    outstandingDebtDzd: Math.max(0, recognized - settled),
  };
}

export function recordProviderSettlement(
  db: DatabaseSync,
  params: {
    providerId: number;
    amountDzd: number;
    paymentMethod: 'VIREMENT_BANCAIRE' | 'CHEQUE' | 'ESPECES_AGENCE';
    proofRef: string;
    periodLabel?: string;
    notes?: string;
    actor: ActorContext;
  }
) {
  return runInTransaction(db, () => {
    const provider = db
      .prepare('SELECT id, code, name, rib FROM providers WHERE id = ?')
      .get(params.providerId) as { id: number; code: string; name: string; rib: string } | undefined;
    if (!provider) throw new Error('Prestataire introuvable.');

    const amount = Math.round(params.amountDzd);
    if (!Number.isFinite(amount) || amount <= 0) {
      throw new Error('Le montant du règlement doit être positif.');
    }
    if (!params.proofRef || params.proofRef.trim().length < 3) {
      throw new Error('Une référence de preuve de règlement réelle est obligatoire.');
    }

    const bal = getProviderPayableBalance(db, provider.id);
    if (amount > bal.outstandingDebtDzd) {
      throw new Error(
        `Montant supérieur à la dette exigible (${bal.outstandingDebtDzd.toLocaleString('fr-FR')} DA).`
      );
    }

    const settlementRef = nextDocumentNumber(db, 'SETTLEMENT', 'REG');
    const stRes = db
      .prepare(
        `INSERT INTO provider_settlements (reference, provider_id, amount_dzd, payment_method, proof_ref, period_label, notes, status, created_by_user_id)
         VALUES (?, ?, ?, ?, ?, ?, ?, 'REGLE', ?)`
      )
      .run(
        settlementRef,
        provider.id,
        amount,
        params.paymentMethod,
        params.proofRef.trim(),
        params.periodLabel || new Date().toISOString().slice(0, 7),
        params.notes || '',
        params.actor.userId
      );
    const settlementId = Number(stRes.lastInsertRowid);

    const finRef = nextDocumentNumber(db, 'FIN_ENTRY', 'FIN');
    db.prepare(
      `INSERT INTO financial_entries (reference, entry_type, direction, amount_dzd, agency_id, provider_id, payment_method, proof_ref, description, created_by_user_id)
       VALUES (?, 'REGLEMENT_PRESTATAIRE', 'PAYABLE_OUT', ?, 1, ?, ?, ?, ?, ?)`
    ).run(
      finRef,
      amount,
      provider.id,
      params.paymentMethod,
      params.proofRef.trim(),
      `Règlement prestataire ${provider.name} — Preuve ${params.proofRef.trim()}`,
      params.actor.userId
    );

    const bordereauNum = nextDocumentNumber(db, 'BORDEREAU_REGLEMENT', 'BRD');
    db.prepare(
      `INSERT INTO documents (doc_number, doc_type, title, entity_type, entity_id, amount_dzd, status, payload_json, created_by_user_id)
       VALUES (?, 'BORDEREAU_REGLEMENT', ?, 'settlement', ?, ?, 'EMIS', ?, ?)`
    ).run(
      bordereauNum,
      `Bordereau de règlement ${provider.name}`,
      settlementId,
      amount,
      JSON.stringify({
        docNumber: bordereauNum,
        settlementRef,
        providerCode: provider.code,
        providerName: provider.name,
        rib: provider.rib,
        amountDzd: amount,
        paymentMethod: params.paymentMethod,
        proofRef: params.proofRef.trim(),
        remainingDebtDzd: bal.outstandingDebtDzd - amount,
      }),
      params.actor.userId
    );

    writeAuditLog(db, {
      actorUserId: params.actor.userId,
      actorName: params.actor.name,
      actorRole: params.actor.role,
      action: 'REGLEMENT_PRESTATAIRE',
      targetType: 'provider',
      targetId: String(provider.id),
      details: {
        settlementRef,
        bordereauNum,
        amount,
        paymentMethod: params.paymentMethod,
        proofRef: params.proofRef.trim(),
      },
    });

    return {
      settlementId,
      settlementRef,
      bordereauNum,
      amountDzd: amount,
      remainingDebtDzd: bal.outstandingDebtDzd - amount,
    };
  });
}

export function processRefundOrCancellation(
  db: DatabaseSync,
  params: {
    ticketId: number;
    kind: 'ANNULATION' | 'REMBOURSEMENT';
    reason: string;
    actor: ActorContext;
  }
) {
  return runInTransaction(db, () => {
    const ticket = db
      .prepare(
        `SELECT t.id, t.ticket_number, t.sale_id, t.client_id, t.offer_id, t.status,
                s.gross_amount_dzd, s.payment_channel, s.quantity, s.agency_id,
                c.full_name as client_name, c.units_balance
         FROM tickets t
         JOIN sales s ON s.id = t.sale_id
         JOIN clients c ON c.id = t.client_id
         WHERE t.id = ?`
      )
      .get(params.ticketId) as
      | {
          id: number;
          ticket_number: string;
          sale_id: number;
          client_id: number;
          offer_id: number;
          status: TicketStatus;
          gross_amount_dzd: number;
          payment_channel: string;
          quantity: number;
          agency_id: number | null;
          client_name: string;
          units_balance: number;
        }
      | undefined;

    if (!ticket) throw new Error('Billet introuvable.');
    const targetStatus: TicketStatus =
      params.kind === 'REMBOURSEMENT' ? 'Remboursé' : 'Annulé';
    if (!canTransitionTicketStatus(ticket.status, targetStatus)) {
      throw new Error(
        `Opération impossible sur un billet au statut "${ticket.status}".`
      );
    }

    db.prepare('UPDATE tickets SET status = ? WHERE id = ?').run(targetStatus, ticket.id);
    db.prepare('UPDATE sales SET status = ? WHERE id = ?').run(
      params.kind === 'REMBOURSEMENT' ? 'REMBOURSEE' : 'ANNULEE',
      ticket.sale_id
    );
    db.prepare('UPDATE offers SET available_slots = available_slots + ? WHERE id = ?').run(
      ticket.quantity,
      ticket.offer_id
    );

    let unitsRestored = 0;
    if (params.kind === 'REMBOURSEMENT') {
      if (ticket.payment_channel === 'UNITES_VOYAGEUR') {
        unitsRestored = ticket.gross_amount_dzd;
        const newBal = ticket.units_balance + unitsRestored;
        db.prepare('UPDATE clients SET units_balance = ? WHERE id = ?').run(
          newBal,
          ticket.client_id
        );
        const utxRef = nextDocumentNumber(db, 'UNIT_TX', 'UTX');
        db.prepare(
          `INSERT INTO unit_transactions (reference, client_id, direction, units_delta, balance_after, source, related_sale_id, agency_id, notes, created_by_user_id)
           VALUES (?, ?, 'REMBOURSEMENT', ?, ?, 'REMBOURSEMENT_BILLET', ?, ?, ?, ?)`
        ).run(
          utxRef,
          ticket.client_id,
          unitsRestored,
          newBal,
          ticket.sale_id,
          ticket.agency_id ?? 1,
          `Remboursement billet ${ticket.ticket_number} : ${params.reason}`,
          params.actor.userId
        );
      } else {
        const finRef = nextDocumentNumber(db, 'FIN_ENTRY', 'FIN');
        db.prepare(
          `INSERT INTO financial_entries (reference, entry_type, direction, amount_dzd, agency_id, client_id, sale_id, payment_method, proof_ref, description, created_by_user_id)
           VALUES (?, 'REMBOURSEMENT_CLIENT', 'OUT', ?, ?, ?, ?, 'ESPECES_GUICHET', ?, ?, ?)`
        ).run(
          finRef,
          ticket.gross_amount_dzd,
          ticket.agency_id ?? 1,
          ticket.client_id,
          ticket.sale_id,
          ticket.ticket_number,
          `Remboursement client ${ticket.client_name} (${ticket.ticket_number})`,
          params.actor.userId
        );
      }
    }

    const ref = nextDocumentNumber(
      db,
      params.kind === 'REMBOURSEMENT' ? 'REMBOURSEMENT' : 'ANNULATION',
      params.kind === 'REMBOURSEMENT' ? 'RMB' : 'ANN'
    );
    db.prepare(
      `INSERT INTO refunds_cancellations (reference, ticket_id, sale_id, client_id, kind, amount_dzd, units_restored, reason, status, created_by_user_id)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'APPROUVE', ?)`
    ).run(
      ref,
      ticket.id,
      ticket.sale_id,
      ticket.client_id,
      params.kind,
      ticket.gross_amount_dzd,
      unitsRestored,
      params.reason || 'Demande client',
      params.actor.userId
    );

    writeAuditLog(db, {
      actorUserId: params.actor.userId,
      actorName: params.actor.name,
      actorRole: params.actor.role,
      action: params.kind,
      targetType: 'ticket',
      targetId: String(ticket.id),
      details: { ref, ticketNumber: ticket.ticket_number, unitsRestored, reason: params.reason },
    });

    return {
      reference: ref,
      ticketNumber: ticket.ticket_number,
      newStatus: targetStatus,
      unitsRestored,
    };
  });
}
