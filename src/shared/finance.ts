import type { TicketStatus } from './wilayas.ts';

export interface CommissionSplit {
  grossAmountDzd: number;
  commissionRatePct: number;
  commissionDzd: number;
  providerNetDzd: number;
}

/**
 * Computes exact integer DZD split between SILAT commission and provider payable net.
 * Invariant: commissionDzd + providerNetDzd === grossAmountDzd.
 */
export function calculateCommissionSplit(
  grossAmountDzd: number,
  commissionRatePct: number
): CommissionSplit {
  if (!Number.isFinite(grossAmountDzd) || grossAmountDzd < 0) {
    throw new Error('Le montant brut doit être positif.');
  }
  if (!Number.isFinite(commissionRatePct) || commissionRatePct < 0 || commissionRatePct > 100) {
    throw new Error('Le taux de commission doit être compris entre 0 et 100%.');
  }
  const gross = Math.round(grossAmountDzd);
  const commissionDzd = Math.round((gross * commissionRatePct) / 100);
  const providerNetDzd = gross - commissionDzd;
  return {
    grossAmountDzd: gross,
    commissionRatePct,
    commissionDzd,
    providerNetDzd,
  };
}

export interface FinancialEntryInput {
  entry_type: string;
  direction: string;
  amount_dzd: number;
}

export interface UnitTxInput {
  direction: string;
  units_delta: number;
}

export interface SettlementInput {
  amount_dzd: number;
}

export interface FinancialSummary {
  cashCollectedDzd: number;
  electronicCollectedDzd: number;
  cashTreasuryNetDzd: number;
  unitsIssuedDzd: number;
  unitsConsumedDzd: number;
  unitsRefundedDzd: number;
  unitsLiabilityOutstandingDzd: number;
  grossSalesDzd: number;
  commissionsEarnedDzd: number;
  providerPayablesRecognizedDzd: number;
  providerSettlementsPaidDzd: number;
  providerDebtsOutstandingDzd: number;
  refundsOutDzd: number;
  operatingExpensesDzd: number;
  commercialMarginDzd: number;
  netOperatingResultDzd: number;
}

/**
 * Aggregates SILAT financial ledgers while enforcing strict separation between:
 * 1) Physical Cash & Electronic Treasury
 * 2) Client VOYAGEUR Units Liability (not cash/revenue until consumed)
 * 3) SILAT Earned Commissions (commercial margin)
 * 4) Provider Payables vs Actual Settlements Paid (recorded debt != paid)
 */
export function calculateFinancialSummary(
  entries: FinancialEntryInput[],
  unitTxs: UnitTxInput[],
  settlements: SettlementInput[]
): FinancialSummary {
  let cashCollectedDzd = 0;
  let electronicCollectedDzd = 0;
  let cashDisbursedDzd = 0;
  let grossSalesDzd = 0;
  let commissionsEarnedDzd = 0;
  let providerPayablesRecognizedDzd = 0;
  let refundsOutDzd = 0;
  let operatingExpensesDzd = 0;

  for (const e of entries) {
    const amt = Math.round(e.amount_dzd);
    switch (e.entry_type) {
      case 'ENCAISSEMENT_ESPECES':
        cashCollectedDzd += amt;
        break;
      case 'ENCAISSEMENT_ELECTRONIQUE':
        electronicCollectedDzd += amt;
        break;
      case 'VENTE_CONSOMMATION':
        grossSalesDzd += amt;
        break;
      case 'COMMISSION_ACQUISE':
        commissionsEarnedDzd += amt;
        break;
      case 'DETTE_PRESTATAIRE':
        providerPayablesRecognizedDzd += amt;
        break;
      case 'REGLEMENT_PRESTATAIRE':
        cashDisbursedDzd += amt;
        break;
      case 'REMBOURSEMENT_CLIENT':
        refundsOutDzd += amt;
        cashDisbursedDzd += amt;
        break;
      case 'DEPENSE_FONCTIONNEMENT':
        operatingExpensesDzd += amt;
        cashDisbursedDzd += amt;
        break;
      default:
        break;
    }
  }

  let unitsIssuedDzd = 0;
  let unitsConsumedDzd = 0;
  let unitsRefundedDzd = 0;
  let unitsExpiredDzd = 0;

  for (const tx of unitTxs) {
    const absDelta = Math.abs(Math.round(tx.units_delta));
    if (tx.direction === 'CREDIT') {
      unitsIssuedDzd += absDelta;
    } else if (tx.direction === 'DEBIT') {
      unitsConsumedDzd += absDelta;
    } else if (tx.direction === 'REMBOURSEMENT') {
      unitsRefundedDzd += absDelta;
    } else if (tx.direction === 'EXPIRATION') {
      unitsExpiredDzd += absDelta;
    }
  }

  const providerSettlementsPaidDzd = settlements.reduce(
    (acc, s) => acc + Math.round(s.amount_dzd),
    0
  );

  const unitsLiabilityOutstandingDzd = Math.max(
    0,
    unitsIssuedDzd + unitsRefundedDzd - unitsConsumedDzd - unitsExpiredDzd
  );

  const providerDebtsOutstandingDzd = Math.max(
    0,
    providerPayablesRecognizedDzd - providerSettlementsPaidDzd
  );

  const cashTreasuryNetDzd = cashCollectedDzd + electronicCollectedDzd - cashDisbursedDzd;
  const commercialMarginDzd = commissionsEarnedDzd;
  const netOperatingResultDzd = commissionsEarnedDzd - operatingExpensesDzd;

  return {
    cashCollectedDzd,
    electronicCollectedDzd,
    cashTreasuryNetDzd,
    unitsIssuedDzd,
    unitsConsumedDzd,
    unitsRefundedDzd,
    unitsLiabilityOutstandingDzd,
    grossSalesDzd,
    commissionsEarnedDzd,
    providerPayablesRecognizedDzd,
    providerSettlementsPaidDzd,
    providerDebtsOutstandingDzd,
    refundsOutDzd,
    operatingExpensesDzd,
    commercialMarginDzd,
    netOperatingResultDzd,
  };
}

const ALLOWED_TICKET_TRANSITIONS: Record<TicketStatus, TicketStatus[]> = {
  'En attente': ['Confirmé', 'Disponible', 'Annulé'],
  'Confirmé': ['Disponible', 'Utilisé', 'Annulé', 'Remboursé', 'Expiré'],
  'Disponible': ['Utilisé', 'Annulé', 'Remboursé', 'Expiré'],
  'Utilisé': [],
  'Annulé': ['Remboursé'],
  'Remboursé': [],
  'Expiré': [],
};

export function canTransitionTicketStatus(
  current: TicketStatus,
  next: TicketStatus
): boolean {
  return ALLOWED_TICKET_TRANSITIONS[current]?.includes(next) ?? false;
}

export function validateCashClosureVariance(
  expectedCashDzd: number,
  countedCashDzd: number,
  justification: string
): { varianceDzd: number; valid: boolean; error?: string } {
  const varianceDzd = Math.round(countedCashDzd) - Math.round(expectedCashDzd);
  if (varianceDzd !== 0 && justification.trim().length < 5) {
    return {
      varianceDzd,
      valid: false,
      error: 'Un écart de caisse non nul exige une justification écrite d’au moins 5 caractères.',
    };
  }
  return { varianceDzd, valid: true };
}

export function detectUnitAnomaly(
  clientBalance: number,
  requestedDebit: number,
  recentDebitsSameOfferCount: number
): { anomaly: boolean; reason?: string } {
  if (requestedDebit <= 0) {
    return { anomaly: true, reason: 'Montant de débit invalide ou nul.' };
  }
  if (clientBalance < requestedDebit) {
    return { anomaly: true, reason: 'Solde unités VOYAGEUR insuffisant.' };
  }
  if (recentDebitsSameOfferCount >= 3) {
    return {
      anomaly: true,
      reason: 'Fréquence inhabituelle détectée : 3 achats identiques en moins de 60 secondes.',
    };
  }
  return { anomaly: false };
}
