import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { QrCode, Printer } from 'lucide-react';
import { apiFetch, type SessionUser } from '../../lib/api.ts';
import type { SilatDocumentRecord } from '../../lib/documents.ts';
import { ALL_58_WILAYAS, formatDzd } from '../../shared/wilayas.ts';
import { DocumentModal } from '../DocumentModal.tsx';

interface SmartCaisseViewProps {
  user: SessionUser;
}

export function SmartCaisseView({ user }: SmartCaisseViewProps) {
  const isProviderOnly = user.role_code === 'PRESTATAIRE';
  const [mode, setMode] = useState<'guichet' | 'provider'>(isProviderOnly ? 'provider' : 'guichet');

  // Guichet state
  const [guichetData, setGuichetData] = useState<{
    agency: Record<string, unknown>;
    openClosure: Record<string, unknown> | null;
    closuresHistory: Record<string, unknown>[];
    todayOperations: Record<string, unknown>[];
    clients: { id: number; code: string; full_name: string; phone: string; units_balance: number }[];
    offers: { id: number; title: string; price_dzd: number; wilaya_code: string; provider_name: string }[];
  } | null>(null);

  // Provider state
  const [selectedProviderId, setSelectedProviderId] = useState<string>(
    user.provider_id ? String(user.provider_id) : ''
  );
  const [providersList, setProvidersList] = useState<{ id: number; name: string; wilaya_code: string }[]>([]);
  const [providerData, setProviderData] = useState<{
    provider: Record<string, unknown>;
    offers: Record<string, unknown>[];
    tickets: Record<string, unknown>[];
    settlements: Record<string, unknown>[];
    documents: SilatDocumentRecord[];
    balance: { recognizedPayablesDzd: number; settledPaidDzd: number; outstandingDebtDzd: number };
  } | null>(null);

  const [selectedDoc, setSelectedDoc] = useState<SilatDocumentRecord | null>(null);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  // Guichet forms
  const [ncName, setNcName] = useState('');
  const [ncPhone, setNcPhone] = useState('');
  const [ncWilaya, setNcWilaya] = useState('27');

  const [saleClientId, setSaleClientId] = useState('');
  const [saleOfferId, setSaleOfferId] = useState('');
  const [saleQty, setSaleQty] = useState('1');
  const [saleChannel, setSaleChannel] = useState<'ESPECES_GUICHET' | 'UNITES_VOYAGEUR' | 'TPE_CARTE_CIB'>('ESPECES_GUICHET');

  const [rechClientId, setRechClientId] = useState('');
  const [rechAmount, setRechAmount] = useState('2000');

  const [countedCash, setCountedCash] = useState('');
  const [varianceNote, setVarianceNote] = useState('');

  // Provider QR scan form
  const [qrInput, setQrInput] = useState('');

  const loadGuichet = useCallback(async () => {
    if (isProviderOnly) return;
    const res = await apiFetch<NonNullable<typeof guichetData>>('/api/caisse/guichet/overview');
    setGuichetData(res);
    if (!saleClientId && res.clients[0]) {
      setSaleClientId(String(res.clients[0].id));
      setRechClientId(String(res.clients[0].id));
    }
    if (!saleOfferId && res.offers[0]) setSaleOfferId(String(res.offers[0].id));
  }, [isProviderOnly, saleClientId, saleOfferId]);

  const loadProvider = useCallback(async (provId: string) => {
    if (!provId && !user.provider_id) return;
    const qs = user.provider_id ? '' : `?providerId=${provId}`;
    const res = await apiFetch<NonNullable<typeof providerData>>(`/api/caisse/provider/overview${qs}`);
    setProviderData(res);
  }, [user.provider_id]);

  useEffect(() => {
    if (mode === 'guichet' && !isProviderOnly) {
      void loadGuichet().catch((e) => setError((e as Error).message));
    } else {
      if (!isProviderOnly && providersList.length === 0) {
        apiFetch<{ providers: { id: number; name: string; wilaya_code: string }[] }>('/api/core/providers')
          .then((r) => {
            setProvidersList(r.providers);
            const firstId = selectedProviderId || (r.providers[0] ? String(r.providers[0].id) : '');
            if (firstId) {
              setSelectedProviderId(firstId);
              void loadProvider(firstId);
            }
          })
          .catch((e) => setError((e as Error).message));
      } else {
        void loadProvider(selectedProviderId).catch((e) => setError((e as Error).message));
      }
    }
  }, [mode, isProviderOnly, loadGuichet, loadProvider, providersList.length, selectedProviderId]);

  async function handleQuickClient(e: FormEvent) {
    e.preventDefault();
    setError('');
    setNotice('');
    try {
      const res = await apiFetch<{ code: string }>('/api/core/clients', {
        method: 'POST',
        body: JSON.stringify({ fullName: ncName, phone: ncPhone, wilayaCode: ncWilaya }),
      });
      setNotice(`Client ${res.code} créé.`);
      setNcName('');
      setNcPhone('');
      await loadGuichet();
    } catch (err) {
      setError((err as Error).message);
    }
  }

  async function handleGuichetSale(e: FormEvent) {
    e.preventDefault();
    setError('');
    setNotice('');
    try {
      const res = await apiFetch<{ saleRef: string; ticketNumber: string; receiptNum: string }>(
        '/api/core/sales',
        {
          method: 'POST',
          body: JSON.stringify({
            clientId: Number(saleClientId),
            offerId: Number(saleOfferId),
            quantity: Number(saleQty),
            paymentChannel: saleChannel,
          }),
        }
      );
      setNotice(`Vente ${res.saleRef} encaissée · Billet ${res.ticketNumber} · Reçu ${res.receiptNum}`);
      await loadGuichet();
    } catch (err) {
      setError((err as Error).message);
    }
  }

  async function handleGuichetRecharge(e: FormEvent) {
    e.preventDefault();
    setError('');
    setNotice('');
    try {
      const res = await apiFetch<{ txRef: string; newBalance: number }>('/api/core/units/recharge', {
        method: 'POST',
        body: JSON.stringify({
          clientId: Number(rechClientId),
          amountUnits: Number(rechAmount),
          source: 'GUICHET_ESPECES',
        }),
      });
      setNotice(`Compte rechargé (${res.txRef}). Solde : ${res.newBalance.toLocaleString('fr-FR')} U.`);
      await loadGuichet();
    } catch (err) {
      setError((err as Error).message);
    }
  }

  async function handleOpenCash() {
    setError('');
    await apiFetch('/api/caisse/guichet/open', {
      method: 'POST',
      body: JSON.stringify({ openingFloatDzd: 10000 }),
    });
    setNotice('Caisse ouverte avec fonds initial 10 000 DA.');
    await loadGuichet();
  }

  async function handleCloseCash(e: FormEvent) {
    e.preventDefault();
    if (!guichetData?.openClosure) return;
    setError('');
    setNotice('');
    try {
      const res = await apiFetch<{ varianceDzd: number }>('/api/caisse/guichet/close', {
        method: 'POST',
        body: JSON.stringify({
          closureId: Number(guichetData.openClosure.id),
          countedCashDzd: Number(countedCash),
          justification: varianceNote,
        }),
      });
      setNotice(`Caisse clôturée. Écart constaté : ${formatDzd(res.varianceDzd)}. Rapport généré.`);
      setCountedCash('');
      setVarianceNote('');
      await loadGuichet();
    } catch (err) {
      setError((err as Error).message);
    }
  }

  async function handleProviderScan(e: FormEvent) {
    e.preventDefault();
    setError('');
    setNotice('');
    try {
      const res = await apiFetch<{ ticketNumber: string; offerTitle: string; providerNetDzd: number }>(
        '/api/caisse/provider/scan',
        {
          method: 'POST',
          body: JSON.stringify({ codeOrToken: qrInput }),
        }
      );
      setNotice(
        `Billet ${res.ticketNumber} confirmé (${res.offerTitle}). Montant dû ajouté à votre relevé : ${formatDzd(res.providerNetDzd)}.`
      );
      setQrInput('');
      await loadProvider(selectedProviderId);
    } catch (err) {
      setError((err as Error).message);
    }
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4 pb-4 border-b border-slate-200">
        <div>
          <h2 className="text-xl font-bold text-[#0B1F3A]">Smart Caisse — Terminal Opérationnel</h2>
          <p className="text-xs text-slate-500 mt-1">
            {mode === 'guichet'
              ? 'Guichet SILAT AL DJAZAÏR : ventes, encaissements, recharges VOYAGEUR et clôture de caisse'
              : 'Espace Prestataire conventionné : vérification QR, confirmation réalisation et suivi des règlements'}
          </p>
        </div>

        <div className="flex items-center gap-3">
          {!isProviderOnly && (
            <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-lg">
              <button
                type="button"
                onClick={() => setMode('guichet')}
                className={`px-3 py-1.5 text-xs font-medium rounded-md ${
                  mode === 'guichet' ? 'bg-white text-[#0B1F3A] shadow-xs' : 'text-slate-600'
                }`}
              >
                Guichet SILAT
              </button>
              <button
                type="button"
                onClick={() => setMode('provider')}
                className={`px-3 py-1.5 text-xs font-medium rounded-md ${
                  mode === 'provider' ? 'bg-white text-[#0B1F3A] shadow-xs' : 'text-slate-600'
                }`}
              >
                Terminal Prestataire
              </button>
            </div>
          )}

          {mode === 'provider' && !isProviderOnly && providersList.length > 0 && (
            <select
              aria-label="Choisir un prestataire"
              value={selectedProviderId}
              onChange={(e) => setSelectedProviderId(e.target.value)}
              className="px-3 py-1.5 text-xs bg-white border border-slate-300 rounded-lg"
            >
              {providersList.map((p) => (
                <option key={p.id} value={String(p.id)}>
                  {p.name} ({p.wilaya_code})
                </option>
              ))}
            </select>
          )}
        </div>
      </div>

      {error && <div className="p-3 bg-red-50 border border-red-200 rounded-lg text-xs text-red-800">{error}</div>}
      {notice && <div className="p-3 bg-emerald-50 border border-emerald-200 rounded-lg text-xs text-emerald-800">{notice}</div>}

      {mode === 'guichet' && guichetData && (
        <div className="space-y-6">
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
            {/* POS Sale */}
            <form onSubmit={handleGuichetSale} className="bg-white border border-slate-200 rounded-lg p-5 space-y-3">
              <h3 className="text-sm font-bold text-[#0B1F3A]">1. Vente & Billet QR au Guichet</h3>
              <select
                value={saleClientId}
                onChange={(e) => setSaleClientId(e.target.value)}
                className="w-full px-3 py-1.5 text-xs border border-slate-300 rounded-lg bg-white"
              >
                {guichetData.clients.map((c) => (
                  <option key={c.id} value={String(c.id)}>
                    {c.full_name} ({c.units_balance.toLocaleString('fr-FR')} U)
                  </option>
                ))}
              </select>
              <select
                value={saleOfferId}
                onChange={(e) => setSaleOfferId(e.target.value)}
                className="w-full px-3 py-1.5 text-xs border border-slate-300 rounded-lg bg-white"
              >
                {guichetData.offers.map((o) => (
                  <option key={o.id} value={String(o.id)}>
                    {o.title} — {formatDzd(o.price_dzd)}
                  </option>
                ))}
              </select>
              <div className="grid grid-cols-2 gap-2">
                <input
                  type="number"
                  min={1}
                  value={saleQty}
                  onChange={(e) => setSaleQty(e.target.value)}
                  className="w-full px-3 py-1.5 text-xs border border-slate-300 rounded-lg"
                />
                <select
                  value={saleChannel}
                  onChange={(e) => setSaleChannel(e.target.value as typeof saleChannel)}
                  className="w-full px-2 py-1.5 text-xs border border-slate-300 rounded-lg bg-white"
                >
                  <option value="ESPECES_GUICHET">Espèces</option>
                  <option value="UNITES_VOYAGEUR">Unités VOYAGEUR</option>
                  <option value="TPE_CARTE_CIB">TPE / CIB</option>
                </select>
              </div>
              <button type="submit" className="w-full py-2 px-4 bg-[#0B1F3A] text-white text-xs font-semibold rounded-lg">
                Encaisser & Émettre Billet
              </button>
            </form>

            {/* POS Recharge + Quick Client */}
            <div className="space-y-4">
              <form onSubmit={handleGuichetRecharge} className="bg-white border border-slate-200 rounded-lg p-5 space-y-3">
                <h3 className="text-sm font-bold text-[#0B1F3A]">2. Recharge Unités VOYAGEUR (Espèces)</h3>
                <select
                  value={rechClientId}
                  onChange={(e) => setRechClientId(e.target.value)}
                  className="w-full px-3 py-1.5 text-xs border border-slate-300 rounded-lg bg-white"
                >
                  {guichetData.clients.map((c) => (
                    <option key={c.id} value={String(c.id)}>
                      {c.full_name} ({c.units_balance.toLocaleString('fr-FR')} U)
                    </option>
                  ))}
                </select>
                <input
                  type="number"
                  min={100}
                  value={rechAmount}
                  onChange={(e) => setRechAmount(e.target.value)}
                  className="w-full px-3 py-1.5 text-xs border border-slate-300 rounded-lg"
                />
                <button type="submit" className="w-full py-2 px-4 bg-[#B8860B] text-white text-xs font-semibold rounded-lg">
                  Recharger le compte client
                </button>
              </form>

              <form onSubmit={handleQuickClient} className="bg-white border border-slate-200 rounded-lg p-4 space-y-2">
                <h4 className="text-xs font-bold text-[#0B1F3A]">Création rapide client guichet</h4>
                <div className="grid grid-cols-3 gap-2">
                  <input
                    type="text"
                    required
                    placeholder="Nom complet"
                    value={ncName}
                    onChange={(e) => setNcName(e.target.value)}
                    className="px-2.5 py-1.5 text-xs border border-slate-300 rounded-lg"
                  />
                  <input
                    type="text"
                    required
                    placeholder="Téléphone"
                    value={ncPhone}
                    onChange={(e) => setNcPhone(e.target.value)}
                    className="px-2.5 py-1.5 text-xs border border-slate-300 rounded-lg"
                  />
                  <select
                    value={ncWilaya}
                    onChange={(e) => setNcWilaya(e.target.value)}
                    className="px-2 py-1.5 text-xs border border-slate-300 rounded-lg bg-white"
                  >
                    {ALL_58_WILAYAS.map((w) => (
                      <option key={w.code} value={w.code}>
                        {w.code} — {w.name}
                      </option>
                    ))}
                  </select>
                </div>
                <button type="submit" className="w-full py-1.5 text-xs font-medium border border-[#0B1F3A] text-[#0B1F3A] rounded-lg">
                  Créer client
                </button>
              </form>
            </div>

            {/* Cash Closure */}
            <div className="bg-white border border-slate-200 rounded-lg p-5 space-y-3">
              <div className="flex justify-between items-center">
                <h3 className="text-sm font-bold text-[#0B1F3A]">3. Clôture de Caisse & Rapport</h3>
                <button
                  type="button"
                  onClick={() => window.print()}
                  className="inline-flex items-center gap-1 text-xs text-[#0B1F3A] underline"
                >
                  <Printer className="w-3.5 h-3.5" />
                  Rapport
                </button>
              </div>
              {guichetData.openClosure ? (
                <form onSubmit={handleCloseCash} className="space-y-3">
                  <div className="p-3 bg-slate-50 rounded-lg text-xs space-y-1">
                    <p>Session : <span className="font-mono font-semibold">{String(guichetData.openClosure.reference)}</span></p>
                    <p>Espèces théoriques attendues : <span className="font-mono font-bold text-[#0B1F3A]">{formatDzd(Number(guichetData.openClosure.expected_cash_dzd))}</span></p>
                  </div>
                  <input
                    type="number"
                    required
                    placeholder="Espèces comptées physiquement (DA)"
                    value={countedCash}
                    onChange={(e) => setCountedCash(e.target.value)}
                    className="w-full px-3 py-1.5 text-xs border border-slate-300 rounded-lg"
                  />
                  <input
                    type="text"
                    placeholder="Justification d’écart (obligatoire si écart ≠ 0)"
                    value={varianceNote}
                    onChange={(e) => setVarianceNote(e.target.value)}
                    className="w-full px-3 py-1.5 text-xs border border-slate-300 rounded-lg"
                  />
                  <button type="submit" className="w-full py-2 px-4 bg-[#0B1F3A] text-white text-xs font-semibold rounded-lg">
                    Clôturer la caisse
                  </button>
                </form>
              ) : (
                <div className="space-y-3">
                  <p className="text-xs text-slate-500">Aucune session ouverte actuellement sur ce guichet.</p>
                  <button
                    type="button"
                    onClick={() => void handleOpenCash()}
                    className="w-full py-2 px-4 bg-[#0B1F3A] text-white text-xs font-semibold rounded-lg"
                  >
                    Ouvrir une nouvelle session de caisse
                  </button>
                </div>
              )}
            </div>
          </div>

          <div className="bg-white border border-slate-200 rounded-lg overflow-hidden">
            <div className="px-5 py-3 border-b border-slate-200 text-xs font-bold text-[#0B1F3A]">
              Opérations de caisse du jour ({guichetData.todayOperations.length})
            </div>
            <table className="w-full text-xs text-left">
              <thead className="bg-slate-50 text-slate-600 border-b border-slate-200">
                <tr>
                  <th className="py-2 px-4">Référence</th>
                  <th className="py-2 px-4">Nature</th>
                  <th className="py-2 px-4">Libellé</th>
                  <th className="py-2 px-4 text-right">Montant</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {guichetData.todayOperations.map((op) => (
                  <tr key={String(op.id)}>
                    <td className="py-2 px-4 font-mono">{String(op.reference)}</td>
                    <td className="py-2 px-4">{String(op.entry_type)}</td>
                    <td className="py-2 px-4 text-slate-600">{String(op.description)}</td>
                    <td className="py-2 px-4 text-right font-mono tabular-nums">{formatDzd(Number(op.amount_dzd))}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {mode === 'provider' && providerData && (
        <div className="space-y-6">
          <div className="grid grid-cols-1 md:grid-cols-4 gap-4">
            <div className="bg-white border border-slate-200 rounded-lg p-4">
              <p className="text-xs text-slate-500">Prestataire connecté</p>
              <p className="text-sm font-bold text-[#0B1F3A] mt-1">{String(providerData.provider.name)}</p>
              <p className="text-[11px] text-slate-500">{String(providerData.provider.wilaya_name)} · Comm. {String(providerData.provider.commission_rate)}%</p>
            </div>
            <div className="bg-white border border-slate-200 rounded-lg p-4">
              <p className="text-xs text-slate-500">Montants acquis (Net prestataire)</p>
              <p className="text-lg font-bold font-mono tabular-nums text-[#0B1F3A] mt-1">
                {formatDzd(providerData.balance.recognizedPayablesDzd)}
              </p>
            </div>
            <div className="bg-white border border-slate-200 rounded-lg p-4">
              <p className="text-xs text-slate-500">Règlements perçus de SILAT</p>
              <p className="text-lg font-bold font-mono tabular-nums text-emerald-700 mt-1">
                {formatDzd(providerData.balance.settledPaidDzd)}
              </p>
            </div>
            <div className="bg-white border border-slate-200 rounded-lg p-4">
              <p className="text-xs text-slate-500">Solde restant dû par SILAT</p>
              <p className="text-lg font-bold font-mono tabular-nums text-amber-700 mt-1">
                {formatDzd(providerData.balance.outstandingDebtDzd)}
              </p>
            </div>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
            <form onSubmit={handleProviderScan} className="bg-white border border-slate-200 rounded-lg p-5 space-y-3">
              <div className="flex items-center gap-2 text-[#0B1F3A]">
                <QrCode className="w-5 h-5 text-[#B8860B]" />
                <h3 className="text-sm font-bold">Scanner & Confirmer un Billet QR</h3>
              </div>
              <p className="text-xs text-slate-600">
                Vérifiez le billet présenté par le client (téléphone ou imprimé) pour confirmer la réalisation de la prestation.
              </p>
              <input
                type="text"
                required
                placeholder="SL-TKT-... ou SLQ|..."
                value={qrInput}
                onChange={(e) => setQrInput(e.target.value)}
                className="w-full px-3 py-2 text-xs font-mono border border-slate-300 rounded-lg"
              />
              <button type="submit" className="w-full py-2 px-4 bg-[#0B1F3A] text-white text-xs font-semibold rounded-lg">
                Confirmer la réalisation
              </button>
            </form>

            <div className="lg:col-span-2 bg-white border border-slate-200 rounded-lg overflow-hidden">
              <div className="px-4 py-3 border-b border-slate-200 text-xs font-bold text-[#0B1F3A]">
                Billets à vérifier & historique ({providerData.tickets.length})
              </div>
              <table className="w-full text-xs text-left">
                <thead className="bg-slate-50 text-slate-600 border-b border-slate-200">
                  <tr>
                    <th className="py-2 px-3">Numéro billet</th>
                    <th className="py-2 px-3">Prestation & Client</th>
                    <th className="py-2 px-3 text-right">Net prestataire</th>
                    <th className="py-2 px-3">Statut</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {providerData.tickets.map((t) => (
                    <tr key={String(t.id)}>
                      <td className="py-2 px-3 font-mono text-[#0B1F3A]">{String(t.ticket_number)}</td>
                      <td className="py-2 px-3">
                        <p className="font-medium">{String(t.offer_title)}</p>
                        <p className="text-[11px] text-slate-500">{String(t.client_name)}</p>
                      </td>
                      <td className="py-2 px-3 text-right font-mono tabular-nums">{formatDzd(Number(t.provider_net_dzd))}</td>
                      <td className="py-2 px-3 font-semibold">{String(t.status)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          <div className="bg-white border border-slate-200 rounded-lg overflow-hidden">
            <div className="px-4 py-3 border-b border-slate-200 text-xs font-bold text-[#0B1F3A]">
              Justificatifs & Bordereaux de règlement téléchargeables
            </div>
            <table className="w-full text-xs text-left">
              <thead className="bg-slate-50 text-slate-600 border-b border-slate-200">
                <tr>
                  <th className="py-2 px-4">Numéro</th>
                  <th className="py-2 px-4">Document</th>
                  <th className="py-2 px-4 text-right">Montant</th>
                  <th className="py-2 px-4 text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {providerData.documents.map((d) => (
                  <tr key={d.id}>
                    <td className="py-2 px-4 font-mono">{d.doc_number}</td>
                    <td className="py-2 px-4">{d.title}</td>
                    <td className="py-2 px-4 text-right font-mono tabular-nums">{formatDzd(d.amount_dzd)}</td>
                    <td className="py-2 px-4 text-right">
                      <button
                        type="button"
                        onClick={() => setSelectedDoc(d)}
                        className="text-xs font-medium text-[#0B1F3A] underline"
                      >
                        Ouvrir / PDF
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      <DocumentModal doc={selectedDoc} onClose={() => setSelectedDoc(null)} />
    </div>
  );
}
