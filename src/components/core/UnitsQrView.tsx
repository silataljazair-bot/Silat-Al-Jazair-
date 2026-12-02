import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { QrCode } from 'lucide-react';
import { apiFetch } from '../../lib/api.ts';
import { formatDzd } from '../../shared/wilayas.ts';

type UnitsTab = 'ledger' | 'cards' | 'stocks' | 'scan';

export function UnitsQrView({ initialTab = 'ledger' }: { initialTab?: UnitsTab }) {
  const [tab, setTab] = useState<UnitsTab>(initialTab);
  const [transactions, setTransactions] = useState<Record<string, unknown>[]>([]);
  const [cards, setCards] = useState<Record<string, unknown>[]>([]);
  const [stocks, setStocks] = useState<Record<string, unknown>[]>([]);
  const [clients, setClients] = useState<Record<string, unknown>[]>([]);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  // Forms
  const [rClientId, setRClientId] = useState('');
  const [rSource, setRSource] = useState<'GUICHET_ESPECES' | 'CARTE_RECHARGE' | 'CODE_NUMERIQUE'>('GUICHET_ESPECES');
  const [rAmount, setRAmount] = useState('5000');
  const [rCardCode, setRCardCode] = useState('');

  const [bCount, setBCount] = useState('5');
  const [bAmount, setBAmount] = useState('2000');
  const [bType, setBType] = useState<'CARTE_PHYSIQUE' | 'CODE_NUMERIQUE'>('CARTE_PHYSIQUE');

  const [scanInput, setScanInput] = useState('');
  const [scanResult, setScanResult] = useState<Record<string, unknown> | null>(null);

  useEffect(() => {
    setTab(initialTab);
  }, [initialTab]);

  const loadAll = useCallback(async () => {
    try {
      const [u, cl] = await Promise.all([
        apiFetch<{
          transactions: Record<string, unknown>[];
          cards: Record<string, unknown>[];
          stocks: Record<string, unknown>[];
        }>('/api/core/units'),
        apiFetch<{ clients: Record<string, unknown>[] }>('/api/core/clients'),
      ]);
      setTransactions(u.transactions);
      setCards(u.cards);
      setStocks(u.stocks);
      setClients(cl.clients);
      if (!rClientId && cl.clients[0]) setRClientId(String(cl.clients[0].id));
    } catch (err) {
      setError((err as Error).message);
    }
  }, [rClientId]);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  async function handleRecharge(e: FormEvent) {
    e.preventDefault();
    setError('');
    setNotice('');
    try {
      const res = await apiFetch<{ txRef: string; docNumber: string; newBalance: number }>(
        '/api/core/units/recharge',
        {
          method: 'POST',
          body: JSON.stringify({
            clientId: Number(rClientId),
            amountUnits: Number(rAmount),
            source: rSource,
            cardSecretCode: rCardCode || undefined,
          }),
        }
      );
      setNotice(`Recharge ${res.txRef} effectuée (${res.docNumber}). Nouveau solde : ${res.newBalance.toLocaleString('fr-FR')} unités.`);
      setRCardCode('');
      await loadAll();
    } catch (err) {
      setError((err as Error).message);
    }
  }

  async function handleGenerateBatch(e: FormEvent) {
    e.preventDefault();
    setError('');
    setNotice('');
    try {
      const res = await apiFetch<{ batchCode: string; created: { cardNumber: string }[] }>(
        '/api/core/recharge-cards/batch',
        {
          method: 'POST',
          body: JSON.stringify({
            count: Number(bCount),
            unitsAmount: Number(bAmount),
            cardType: bType,
          }),
        }
      );
      setNotice(`Lot ${res.batchCode} généré (${res.created.length} cartes/codes).`);
      await loadAll();
    } catch (err) {
      setError((err as Error).message);
    }
  }

  async function handleScan(e: FormEvent) {
    e.preventDefault();
    setError('');
    setNotice('');
    setScanResult(null);
    try {
      const res = await apiFetch<Record<string, unknown>>('/api/core/tickets/scan', {
        method: 'POST',
        body: JSON.stringify({ codeOrToken: scanInput }),
      });
      setScanResult(res);
      setNotice(`Billet ${String(res.ticketNumber)} validé et marqué Utilisé.`);
      setScanInput('');
    } catch (err) {
      setError((err as Error).message);
    }
  }

  async function adjustStock(stockId: number, delta: number) {
    await apiFetch('/api/core/stocks/adjust', {
      method: 'POST',
      body: JSON.stringify({ stockId, delta }),
    });
    await loadAll();
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4 pb-4 border-b border-slate-200">
        <div>
          <h2 className="text-xl font-bold text-[#0B1F3A]">Unités VOYAGEUR, Cartes de Recharge & Smart Scan</h2>
          <p className="text-xs text-slate-500 mt-1">
            Crédits contractuels d’utilisation SILAT (séparés des comptes bancaires/espèces), lots de cartes, stocks et contrôle QR
          </p>
        </div>
        <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-lg">
          {(
            [
              ['ledger', 'Unités VOYAGEUR'],
              ['cards', 'Cartes de recharge'],
              ['stocks', 'Stocks cartes & billets'],
              ['scan', 'QR Codes & Smart Scan'],
            ] as const
          ).map(([id, label]) => (
            <button
              key={id}
              type="button"
              onClick={() => setTab(id)}
              className={`px-3 py-1.5 text-xs font-medium rounded-md whitespace-nowrap ${
                tab === id ? 'bg-white text-[#0B1F3A] shadow-xs' : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              {label}
            </button>
          ))}
        </div>
      </div>

      {error && <div className="p-3 bg-red-50 border border-red-200 rounded-lg text-xs text-red-800">{error}</div>}
      {notice && <div className="p-3 bg-emerald-50 border border-emerald-200 rounded-lg text-xs text-emerald-800">{notice}</div>}

      {tab === 'ledger' && (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
          <form onSubmit={handleRecharge} className="bg-white border border-slate-200 rounded-lg p-5 space-y-3">
            <h3 className="text-sm font-bold text-[#0B1F3A]">Recharger un portefeuille VOYAGEUR</h3>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Client</label>
              <select
                value={rClientId}
                onChange={(e) => setRClientId(e.target.value)}
                className="w-full px-3 py-1.5 text-xs border border-slate-300 rounded-lg bg-white"
              >
                {clients.map((c) => (
                  <option key={String(c.id)} value={String(c.id)}>
                    {String(c.full_name)} ({Number(c.units_balance).toLocaleString('fr-FR')} U)
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Moyen de recharge</label>
              <select
                value={rSource}
                onChange={(e) => setRSource(e.target.value as typeof rSource)}
                className="w-full px-3 py-1.5 text-xs border border-slate-300 rounded-lg bg-white"
              >
                <option value="GUICHET_ESPECES">Recharge au guichet physique (Espèces)</option>
                <option value="CARTE_RECHARGE">Carte de recharge physique</option>
                <option value="CODE_NUMERIQUE">Code de recharge numérique</option>
              </select>
            </div>
            {rSource === 'GUICHET_ESPECES' ? (
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Montant (Unités / DA)</label>
                <input
                  type="number"
                  min={100}
                  value={rAmount}
                  onChange={(e) => setRAmount(e.target.value)}
                  className="w-full px-3 py-1.5 text-xs border border-slate-300 rounded-lg"
                />
              </div>
            ) : (
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Code secret / Numéro carte</label>
                <input
                  type="text"
                  required
                  placeholder="Ex. SILAT-2000-A1"
                  value={rCardCode}
                  onChange={(e) => setRCardCode(e.target.value)}
                  className="w-full px-3 py-1.5 text-xs border border-slate-300 rounded-lg font-mono"
                />
              </div>
            )}
            <button type="submit" className="w-full py-2 px-4 bg-[#0B1F3A] text-white text-xs font-medium rounded-lg">
              Créditer les unités
            </button>
          </form>

          <div className="lg:col-span-2 bg-white border border-slate-200 rounded-lg overflow-hidden">
            <table className="w-full text-xs text-left">
              <thead className="bg-slate-50 text-slate-600 border-b border-slate-200">
                <tr>
                  <th className="py-2.5 px-3">Référence</th>
                  <th className="py-2.5 px-3">Client</th>
                  <th className="py-2.5 px-3">Type / Origine</th>
                  <th className="py-2.5 px-3 text-right">Variation</th>
                  <th className="py-2.5 px-3 text-right">Solde après</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {transactions.map((t) => (
                  <tr key={String(t.id)}>
                    <td className="py-2.5 px-3 font-mono text-[#0B1F3A]">{String(t.reference)}</td>
                    <td className="py-2.5 px-3 font-medium">{String(t.client_name)}</td>
                    <td className="py-2.5 px-3 text-slate-600">{String(t.direction)} · {String(t.source)}</td>
                    <td
                      className={`py-2.5 px-3 text-right font-mono tabular-nums font-semibold ${
                        Number(t.units_delta) >= 0 ? 'text-emerald-700' : 'text-red-700'
                      }`}
                    >
                      {Number(t.units_delta) >= 0 ? '+' : ''}
                      {Number(t.units_delta).toLocaleString('fr-FR')} U
                    </td>
                    <td className="py-2.5 px-3 text-right font-mono tabular-nums">
                      {Number(t.balance_after).toLocaleString('fr-FR')} U
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {tab === 'cards' && (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
          <form onSubmit={handleGenerateBatch} className="bg-white border border-slate-200 rounded-lg p-5 space-y-3">
            <h3 className="text-sm font-bold text-[#0B1F3A]">Générer un lot de cartes / codes</h3>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Type</label>
              <select
                value={bType}
                onChange={(e) => setBType(e.target.value as typeof bType)}
                className="w-full px-3 py-1.5 text-xs border border-slate-300 rounded-lg bg-white"
              >
                <option value="CARTE_PHYSIQUE">Carte physique prépayée</option>
                <option value="CODE_NUMERIQUE">Code numérique VOYAGEUR</option>
              </select>
            </div>
            <div className="grid grid-cols-2 gap-2">
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Quantité</label>
                <input
                  type="number"
                  min={1}
                  max={50}
                  value={bCount}
                  onChange={(e) => setBCount(e.target.value)}
                  className="w-full px-3 py-1.5 text-xs border border-slate-300 rounded-lg"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Valeur (Unités)</label>
                <input
                  type="number"
                  min={500}
                  step={500}
                  value={bAmount}
                  onChange={(e) => setBAmount(e.target.value)}
                  className="w-full px-3 py-1.5 text-xs border border-slate-300 rounded-lg"
                />
              </div>
            </div>
            <button type="submit" className="w-full py-2 px-4 bg-[#0B1F3A] text-white text-xs font-medium rounded-lg">
              Émettre le lot sécurisé
            </button>
          </form>

          <div className="lg:col-span-2 bg-white border border-slate-200 rounded-lg overflow-hidden">
            <table className="w-full text-xs text-left">
              <thead className="bg-slate-50 text-slate-600 border-b border-slate-200">
                <tr>
                  <th className="py-2.5 px-3">Numéro carte</th>
                  <th className="py-2.5 px-3">Code d’activation</th>
                  <th className="py-2.5 px-3">Type</th>
                  <th className="py-2.5 px-3 text-right">Unités</th>
                  <th className="py-2.5 px-3">Statut</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {cards.map((card) => (
                  <tr key={String(card.id)}>
                    <td className="py-2.5 px-3 font-mono text-[#0B1F3A]">{String(card.card_number)}</td>
                    <td className="py-2.5 px-3 font-mono font-semibold">{String(card.secret_code)}</td>
                    <td className="py-2.5 px-3 text-slate-600">{String(card.card_type)}</td>
                    <td className="py-2.5 px-3 text-right font-mono tabular-nums">{Number(card.units_amount).toLocaleString('fr-FR')} U</td>
                    <td className="py-2.5 px-3 font-medium">
                      {String(card.status)}
                      {card.redeemed_by_name ? ` (${String(card.redeemed_by_name)})` : ''}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {tab === 'stocks' && (
        <div className="bg-white border border-slate-200 rounded-lg overflow-hidden">
          <table className="w-full text-xs text-left">
            <thead className="bg-slate-50 text-slate-600 border-b border-slate-200">
              <tr>
                <th className="py-2.5 px-4">Agence / Guichet</th>
                <th className="py-2.5 px-4">Article</th>
                <th className="py-2.5 px-4 text-right">Stock disponible</th>
                <th className="py-2.5 px-4 text-right">Seuil alerte</th>
                <th className="py-2.5 px-4 text-right">Mouvement</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {stocks.map((st) => (
                <tr key={String(st.id)}>
                  <td className="py-2.5 px-4 font-medium">{String(st.agency_name)}</td>
                  <td className="py-2.5 px-4">{String(st.label)}</td>
                  <td className="py-2.5 px-4 text-right font-mono tabular-nums font-bold">
                    {String(st.quantity_available)}
                  </td>
                  <td className="py-2.5 px-4 text-right font-mono tabular-nums text-slate-500">
                    {String(st.min_threshold)}
                  </td>
                  <td className="py-2.5 px-4 text-right space-x-2">
                    <button
                      type="button"
                      onClick={() => void adjustStock(Number(st.id), 10)}
                      className="px-2 py-1 border border-slate-300 rounded hover:bg-slate-50"
                    >
                      +10
                    </button>
                    <button
                      type="button"
                      onClick={() => void adjustStock(Number(st.id), -1)}
                      className="px-2 py-1 border border-slate-300 rounded hover:bg-slate-50"
                    >
                      -1
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {tab === 'scan' && (
        <div className="bg-white border border-slate-200 rounded-lg p-6 max-w-xl space-y-4">
          <div className="flex items-center gap-2 text-[#0B1F3A]">
            <QrCode className="w-5 h-5 text-[#B8860B]" />
            <h3 className="text-sm font-bold">Smart Scan — Contrôle & Validation de billet QR</h3>
          </div>
          <p className="text-xs text-slate-600">
            Saisissez ou scannez un numéro de billet (ex. <span className="font-mono">SL-TKT-2026-00001</span>) ou jeton QR (<span className="font-mono">SLQ|...</span>). La validation bloque automatiquement les doubles scans.
          </p>
          <form onSubmit={handleScan} className="flex gap-2">
            <input
              type="text"
              required
              placeholder="SL-TKT-2026-... ou SLQ|..."
              value={scanInput}
              onChange={(e) => setScanInput(e.target.value)}
              className="flex-1 px-3 py-2 text-xs font-mono border border-slate-300 rounded-lg"
            />
            <button type="submit" className="px-4 py-2 bg-[#0B1F3A] text-white text-xs font-semibold rounded-lg whitespace-nowrap">
              Valider le billet
            </button>
          </form>
          {scanResult && (
            <div className="p-4 bg-emerald-50 border border-emerald-200 rounded-lg text-xs space-y-1">
              <p className="font-bold text-emerald-900">Billet validé : {String(scanResult.ticketNumber)}</p>
              <p>Prestation : {String(scanResult.offerTitle)} ({String(scanResult.providerName)})</p>
              <p>Commission SILAT : {formatDzd(Number(scanResult.commissionDzd))} · Dû prestataire : {formatDzd(Number(scanResult.providerNetDzd))}</p>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
