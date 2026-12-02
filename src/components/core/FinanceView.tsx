import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { Download } from 'lucide-react';
import { apiFetch } from '../../lib/api.ts';
import { exportRowsToCsv } from '../../lib/documents.ts';
import type { FinancialSummary } from '../../shared/finance.ts';
import { formatDzd } from '../../shared/wilayas.ts';

type FinTab = 'summary' | 'inflows' | 'outflows' | 'providers' | 'suppliers' | 'ledger';

interface FinanceResponse {
  summary: FinancialSummary;
  entries: Record<string, unknown>[];
  settlements: Record<string, unknown>[];
  providerAccounts: {
    id: number;
    code: string;
    name: string;
    wilaya_code: string;
    rib: string;
    recognizedPayablesDzd: number;
    settledPaidDzd: number;
    outstandingDebtDzd: number;
  }[];
  suppliers: Record<string, unknown>[];
  supplierInvoices: Record<string, unknown>[];
}

export function FinanceView({ initialTab = 'summary' }: { initialTab?: FinTab }) {
  const [tab, setTab] = useState<FinTab>(initialTab);
  const [data, setData] = useState<FinanceResponse | null>(null);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  // Settlement form
  const [stProviderId, setStProviderId] = useState('');
  const [stAmount, setStAmount] = useState('');
  const [stMethod, setStMethod] = useState<'VIREMENT_BANCAIRE' | 'CHEQUE' | 'ESPECES_AGENCE'>('VIREMENT_BANCAIRE');
  const [stProof, setStProof] = useState('');

  // Expense form
  const [exAmount, setExAmount] = useState('');
  const [exDesc, setExDesc] = useState('');

  useEffect(() => {
    setTab(initialTab);
  }, [initialTab]);

  const loadFinance = useCallback(async () => {
    try {
      const res = await apiFetch<FinanceResponse>('/api/core/finance');
      setData(res);
      if (!stProviderId && res.providerAccounts[0]) {
        setStProviderId(String(res.providerAccounts[0].id));
      }
    } catch (err) {
      setError((err as Error).message);
    }
  }, [stProviderId]);

  useEffect(() => {
    void loadFinance();
  }, [loadFinance]);

  async function handleSettleProvider(e: FormEvent) {
    e.preventDefault();
    setError('');
    setNotice('');
    try {
      const res = await apiFetch<{ settlementRef: string; bordereauNum: string; amountDzd: number }>(
        '/api/core/finance/settlements',
        {
          method: 'POST',
          body: JSON.stringify({
            providerId: Number(stProviderId),
            amountDzd: Number(stAmount),
            paymentMethod: stMethod,
            proofRef: stProof,
          }),
        }
      );
      setNotice(`Règlement ${res.settlementRef} enregistré (${formatDzd(res.amountDzd)}). Bordereau ${res.bordereauNum} généré.`);
      setStAmount('');
      setStProof('');
      await loadFinance();
    } catch (err) {
      setError((err as Error).message);
    }
  }

  async function handleRecordExpense(e: FormEvent) {
    e.preventDefault();
    setError('');
    setNotice('');
    try {
      const res = await apiFetch<{ reference: string; amountDzd: number }>('/api/core/finance/expenses', {
        method: 'POST',
        body: JSON.stringify({
          amountDzd: Number(exAmount),
          description: exDesc,
        }),
      });
      setNotice(`Dépense ${res.reference} enregistrée (${formatDzd(res.amountDzd)}).`);
      setExAmount('');
      setExDesc('');
      await loadFinance();
    } catch (err) {
      setError((err as Error).message);
    }
  }

  async function paySupplierInvoice(id: number) {
    setError('');
    setNotice('');
    try {
      await apiFetch(`/api/core/finance/supplier-invoices/${id}/pay`, { method: 'POST' });
      setNotice('Facture fournisseur réglée et comptabilisée.');
      await loadFinance();
    } catch (err) {
      setError((err as Error).message);
    }
  }

  const s = data?.summary;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4 pb-4 border-b border-slate-200">
        <div>
          <h2 className="text-xl font-bold text-[#0B1F3A]">Gestion Financière, Trésorerie & Comptabilité</h2>
          <p className="text-xs text-slate-500 mt-1">
            Séparation comptable stricte : Trésorerie réelle · Passif Unités VOYAGEUR · Commissions · Dettes prestataires
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-lg">
            {(
              [
                ['summary', 'Synthèse & Rapports'],
                ['providers', 'Dettes & Règlements Prestataires'],
                ['inflows', 'Encaissements'],
                ['outflows', 'Décaissements & Dépenses'],
                ['suppliers', 'Fournisseurs'],
                ['ledger', 'Grand Livre'],
              ] as const
            ).map(([id, label]) => (
              <button
                key={id}
                type="button"
                onClick={() => setTab(id)}
                className={`px-2.5 py-1.5 text-xs font-medium rounded-md whitespace-nowrap ${
                  tab === id ? 'bg-white text-[#0B1F3A] shadow-xs' : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {label}
              </button>
            ))}
          </div>
          <button
            type="button"
            onClick={() => data && exportRowsToCsv('silat-journal-comptable.csv', data.entries)}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium bg-[#0B1F3A] text-white rounded-lg"
          >
            <Download className="w-3.5 h-3.5" />
            Export CSV
          </button>
        </div>
      </div>

      {error && <div className="p-3 bg-red-50 border border-red-200 rounded-lg text-xs text-red-800">{error}</div>}
      {notice && <div className="p-3 bg-emerald-50 border border-emerald-200 rounded-lg text-xs text-emerald-800">{notice}</div>}

      {s && tab === 'summary' && (
        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          <div className="bg-white border border-slate-200 rounded-lg p-5 space-y-2">
            <h3 className="text-xs font-bold uppercase tracking-wider text-slate-500">1. Trésorerie Entreprise (Réelle)</h3>
            <div className="flex justify-between text-xs pt-2"><span>Espèces encaissées</span><span className="font-mono tabular-nums">{formatDzd(s.cashCollectedDzd)}</span></div>
            <div className="flex justify-between text-xs"><span>Paiements électroniques</span><span className="font-mono tabular-nums">{formatDzd(s.electronicCollectedDzd)}</span></div>
            <div className="flex justify-between text-xs"><span>Règlements prestataires payés</span><span className="font-mono tabular-nums text-red-700">-{formatDzd(s.providerSettlementsPaidDzd)}</span></div>
            <div className="flex justify-between text-xs"><span>Dépenses & remboursements</span><span className="font-mono tabular-nums text-red-700">-{formatDzd(s.operatingExpensesDzd + s.refundsOutDzd)}</span></div>
            <div className="flex justify-between text-sm font-bold pt-2 border-t border-slate-200 text-[#0B1F3A]">
              <span>Solde trésorerie nette</span>
              <span className="font-mono tabular-nums">{formatDzd(s.cashTreasuryNetDzd)}</span>
            </div>
          </div>

          <div className="bg-white border border-slate-200 rounded-lg p-5 space-y-2">
            <h3 className="text-xs font-bold uppercase tracking-wider text-slate-500">2. Passif Unités VOYAGEUR</h3>
            <div className="flex justify-between text-xs pt-2"><span>Unités émises</span><span className="font-mono tabular-nums">{s.unitsIssuedDzd.toLocaleString('fr-FR')} U</span></div>
            <div className="flex justify-between text-xs"><span>Unités remboursées</span><span className="font-mono tabular-nums">{s.unitsRefundedDzd.toLocaleString('fr-FR')} U</span></div>
            <div className="flex justify-between text-xs"><span>Unités consommées</span><span className="font-mono tabular-nums">-{s.unitsConsumedDzd.toLocaleString('fr-FR')} U</span></div>
            <div className="flex justify-between text-sm font-bold pt-2 border-t border-slate-200 text-[#B8860B]">
              <span>Encours unités clients</span>
              <span className="font-mono tabular-nums">{s.unitsLiabilityOutstandingDzd.toLocaleString('fr-FR')} U</span>
            </div>
            <p className="text-[11px] text-slate-500 pt-1">
              Crédits contractuels clients non assimilés à la trésorerie disponible.
            </p>
          </div>

          <div className="bg-white border border-slate-200 rounded-lg p-5 space-y-2">
            <h3 className="text-xs font-bold uppercase tracking-wider text-slate-500">3. Rentabilité & Dettes Partenaires</h3>
            <div className="flex justify-between text-xs pt-2"><span>Ventes réalisées (CA brut)</span><span className="font-mono tabular-nums">{formatDzd(s.grossSalesDzd)}</span></div>
            <div className="flex justify-between text-xs"><span>Marge / Commissions acquises</span><span className="font-mono tabular-nums text-emerald-700">{formatDzd(s.commissionsEarnedDzd)}</span></div>
            <div className="flex justify-between text-xs"><span>Dépenses de fonctionnement</span><span className="font-mono tabular-nums text-red-700">-{formatDzd(s.operatingExpensesDzd)}</span></div>
            <div className="flex justify-between text-sm font-bold pt-2 border-t border-slate-200 text-emerald-800">
              <span>Résultat d’exploitation</span>
              <span className="font-mono tabular-nums">{formatDzd(s.netOperatingResultDzd)}</span>
            </div>
            <div className="flex justify-between text-xs pt-1 text-amber-800 font-semibold">
              <span>Dettes prestataires restant dues</span>
              <span className="font-mono tabular-nums">{formatDzd(s.providerDebtsOutstandingDzd)}</span>
            </div>
          </div>
        </div>
      )}

      {tab === 'providers' && (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
          <form onSubmit={handleSettleProvider} className="bg-white border border-slate-200 rounded-lg p-5 space-y-3">
            <h3 className="text-sm font-bold text-[#0B1F3A]">Enregistrer un règlement prestataire réel</h3>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Prestataire</label>
              <select
                value={stProviderId}
                onChange={(e) => setStProviderId(e.target.value)}
                className="w-full px-3 py-1.5 text-xs border border-slate-300 rounded-lg bg-white"
              >
                {data?.providerAccounts.map((p) => (
                  <option key={p.id} value={String(p.id)}>
                    {p.name} — Dû : {formatDzd(p.outstandingDebtDzd)}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Montant réglé (DA)</label>
              <input
                type="number"
                required
                min={1}
                value={stAmount}
                onChange={(e) => setStAmount(e.target.value)}
                className="w-full px-3 py-1.5 text-xs border border-slate-300 rounded-lg"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Mode de règlement</label>
              <select
                value={stMethod}
                onChange={(e) => setStMethod(e.target.value as typeof stMethod)}
                className="w-full px-3 py-1.5 text-xs border border-slate-300 rounded-lg bg-white"
              >
                <option value="VIREMENT_BANCAIRE">Virement bancaire</option>
                <option value="CHEQUE">Chèque bancaire</option>
                <option value="ESPECES_AGENCE">Espèces agence (avec reçu)</option>
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Référence preuve (obligatoire)</label>
              <input
                type="text"
                required
                placeholder="Ex. VIR-CPA-2026-881"
                value={stProof}
                onChange={(e) => setStProof(e.target.value)}
                className="w-full px-3 py-1.5 text-xs border border-slate-300 rounded-lg font-mono"
              />
            </div>
            <button type="submit" className="w-full py-2 px-4 bg-[#0B1F3A] text-white text-xs font-medium rounded-lg">
              Valider le règlement & générer bordereau
            </button>
          </form>

          <div className="lg:col-span-2 space-y-4">
            <div className="bg-white border border-slate-200 rounded-lg overflow-hidden">
              <table className="w-full text-xs text-left">
                <thead className="bg-slate-50 text-slate-600 border-b border-slate-200">
                  <tr>
                    <th className="py-2.5 px-3">Prestataire</th>
                    <th className="py-2.5 px-3 text-right">Dû reconnu</th>
                    <th className="py-2.5 px-3 text-right">Déjà réglé</th>
                    <th className="py-2.5 px-3 text-right">Solde dû</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {data?.providerAccounts.map((p) => (
                    <tr key={p.id}>
                      <td className="py-2.5 px-3">
                        <p className="font-semibold">{p.name}</p>
                        <p className="text-[11px] font-mono text-slate-500">RIB : {p.rib || 'Non renseigné'}</p>
                      </td>
                      <td className="py-2.5 px-3 text-right font-mono tabular-nums">{formatDzd(p.recognizedPayablesDzd)}</td>
                      <td className="py-2.5 px-3 text-right font-mono tabular-nums text-emerald-700">{formatDzd(p.settledPaidDzd)}</td>
                      <td className="py-2.5 px-3 text-right font-mono tabular-nums font-bold text-amber-700">{formatDzd(p.outstandingDebtDzd)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <div className="bg-white border border-slate-200 rounded-lg overflow-hidden">
              <div className="px-4 py-2.5 border-b border-slate-200 text-xs font-bold text-[#0B1F3A]">
                Historique des règlements effectués
              </div>
              <table className="w-full text-xs text-left">
                <thead className="bg-slate-50 text-slate-600 border-b border-slate-200">
                  <tr>
                    <th className="py-2 px-3">Référence</th>
                    <th className="py-2 px-3">Prestataire</th>
                    <th className="py-2 px-3">Mode / Preuve</th>
                    <th className="py-2 px-3 text-right">Montant</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {data?.settlements.map((st) => (
                    <tr key={String(st.id)}>
                      <td className="py-2 px-3 font-mono">{String(st.reference)}</td>
                      <td className="py-2 px-3">{String(st.provider_name)}</td>
                      <td className="py-2 px-3 text-slate-600">{String(st.payment_method)} · {String(st.proof_ref)}</td>
                      <td className="py-2 px-3 text-right font-mono tabular-nums font-semibold">{formatDzd(Number(st.amount_dzd))}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {tab === 'outflows' && (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
          <form onSubmit={handleRecordExpense} className="bg-white border border-slate-200 rounded-lg p-5 space-y-3">
            <h3 className="text-sm font-bold text-[#0B1F3A]">Enregistrer une dépense de fonctionnement</h3>
            <input
              type="text"
              required
              placeholder="Libellé (ex. Loyer agence, matériel guichet)"
              value={exDesc}
              onChange={(e) => setExDesc(e.target.value)}
              className="w-full px-3 py-1.5 text-xs border border-slate-300 rounded-lg"
            />
            <input
              type="number"
              required
              min={1}
              placeholder="Montant (DA)"
              value={exAmount}
              onChange={(e) => setExAmount(e.target.value)}
              className="w-full px-3 py-1.5 text-xs border border-slate-300 rounded-lg"
            />
            <button type="submit" className="w-full py-2 px-4 bg-[#0B1F3A] text-white text-xs font-medium rounded-lg">
              Enregistrer la dépense
            </button>
          </form>

          <div className="lg:col-span-2 bg-white border border-slate-200 rounded-lg overflow-hidden">
            <table className="w-full text-xs text-left">
              <thead className="bg-slate-50 text-slate-600 border-b border-slate-200">
                <tr>
                  <th className="py-2.5 px-3">Référence</th>
                  <th className="py-2.5 px-3">Nature</th>
                  <th className="py-2.5 px-3">Description</th>
                  <th className="py-2.5 px-3 text-right">Montant</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {data?.entries
                  .filter((e) => ['DEPENSE_FONCTIONNEMENT', 'REGLEMENT_PRESTATAIRE', 'REMBOURSEMENT_CLIENT'].includes(String(e.entry_type)))
                  .map((e) => (
                    <tr key={String(e.id)}>
                      <td className="py-2.5 px-3 font-mono">{String(e.reference)}</td>
                      <td className="py-2.5 px-3">{String(e.entry_type)}</td>
                      <td className="py-2.5 px-3 text-slate-600">{String(e.description)}</td>
                      <td className="py-2.5 px-3 text-right font-mono tabular-nums text-red-700 font-semibold">
                        -{formatDzd(Number(e.amount_dzd))}
                      </td>
                    </tr>
                  ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {tab === 'inflows' && (
        <div className="bg-white border border-slate-200 rounded-lg overflow-hidden">
          <table className="w-full text-xs text-left">
            <thead className="bg-slate-50 text-slate-600 border-b border-slate-200">
              <tr>
                <th className="py-2.5 px-4">Référence</th>
                <th className="py-2.5 px-4">Canal</th>
                <th className="py-2.5 px-4">Agence / Guichet</th>
                <th className="py-2.5 px-4">Description</th>
                <th className="py-2.5 px-4 text-right">Montant encaissé</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {data?.entries
                .filter((e) => ['ENCAISSEMENT_ESPECES', 'ENCAISSEMENT_ELECTRONIQUE'].includes(String(e.entry_type)))
                .map((e) => (
                  <tr key={String(e.id)}>
                    <td className="py-2.5 px-4 font-mono">{String(e.reference)}</td>
                    <td className="py-2.5 px-4">{String(e.payment_method)}</td>
                    <td className="py-2.5 px-4">{String(e.agency_name || 'Siège Mostaganem')}</td>
                    <td className="py-2.5 px-4 text-slate-600">{String(e.description)}</td>
                    <td className="py-2.5 px-4 text-right font-mono tabular-nums text-emerald-700 font-semibold">
                      +{formatDzd(Number(e.amount_dzd))}
                    </td>
                  </tr>
                ))}
            </tbody>
          </table>
        </div>
      )}

      {tab === 'suppliers' && (
        <div className="bg-white border border-slate-200 rounded-lg overflow-hidden">
          <table className="w-full text-xs text-left">
            <thead className="bg-slate-50 text-slate-600 border-b border-slate-200">
              <tr>
                <th className="py-2.5 px-4">Facture</th>
                <th className="py-2.5 px-4">Fournisseur</th>
                <th className="py-2.5 px-4">Objet</th>
                <th className="py-2.5 px-4 text-right">Montant</th>
                <th className="py-2.5 px-4">Statut</th>
                <th className="py-2.5 px-4 text-right">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {data?.supplierInvoices.map((inv) => (
                <tr key={String(inv.id)}>
                  <td className="py-2.5 px-4 font-mono">{String(inv.reference)}</td>
                  <td className="py-2.5 px-4 font-medium">{String(inv.supplier_name)}</td>
                  <td className="py-2.5 px-4 text-slate-600">{String(inv.description)}</td>
                  <td className="py-2.5 px-4 text-right font-mono tabular-nums">{formatDzd(Number(inv.amount_dzd))}</td>
                  <td className="py-2.5 px-4 font-semibold">{String(inv.status)}</td>
                  <td className="py-2.5 px-4 text-right">
                    {inv.status !== 'PAYEE' && (
                      <button
                        type="button"
                        onClick={() => void paySupplierInvoice(Number(inv.id))}
                        className="text-xs font-medium text-[#0B1F3A] underline"
                      >
                        Régler facture
                      </button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {tab === 'ledger' && (
        <div className="bg-white border border-slate-200 rounded-lg overflow-hidden">
          <table className="w-full text-xs text-left">
            <thead className="bg-slate-50 text-slate-600 border-b border-slate-200">
              <tr>
                <th className="py-2.5 px-3">Date</th>
                <th className="py-2.5 px-3">Référence</th>
                <th className="py-2.5 px-3">Type écriture</th>
                <th className="py-2.5 px-3">Libellé</th>
                <th className="py-2.5 px-3 text-right">Montant (DA)</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {data?.entries.map((e) => (
                <tr key={String(e.id)}>
                  <td className="py-2 px-3 font-mono text-slate-500">{String(e.created_at).slice(0, 16)}</td>
                  <td className="py-2 px-3 font-mono text-[#0B1F3A]">{String(e.reference)}</td>
                  <td className="py-2 px-3 font-medium">{String(e.entry_type)}</td>
                  <td className="py-2 px-3 text-slate-600">{String(e.description)}</td>
                  <td className="py-2 px-3 text-right font-mono tabular-nums font-semibold">
                    {formatDzd(Number(e.amount_dzd))}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
