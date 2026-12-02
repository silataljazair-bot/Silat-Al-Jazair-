import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { apiFetch } from '../../lib/api.ts';
import { ALL_58_WILAYAS, formatDzd } from '../../shared/wilayas.ts';
import { QrCodeBox } from '../QrCodeBox.tsx';

type OpsTab = 'clients' | 'reservations' | 'sales' | 'tickets' | 'refunds';

export function OperationsView({ initialTab = 'clients' }: { initialTab?: OpsTab }) {
  const [tab, setTab] = useState<OpsTab>(initialTab);
  const [clients, setClients] = useState<Record<string, unknown>[]>([]);
  const [offers, setOffers] = useState<Record<string, unknown>[]>([]);
  const [reservations, setReservations] = useState<Record<string, unknown>[]>([]);
  const [sales, setSales] = useState<Record<string, unknown>[]>([]);
  const [tickets, setTickets] = useState<Record<string, unknown>[]>([]);
  const [refunds, setRefunds] = useState<Record<string, unknown>[]>([]);
  const [selectedQrTicket, setSelectedQrTicket] = useState<Record<string, unknown> | null>(null);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  // Forms
  const [cName, setCName] = useState('');
  const [cPhone, setCPhone] = useState('');
  const [cEmail, setCEmail] = useState('');
  const [cWilaya, setCWilaya] = useState('27');

  const [rClientId, setRClientId] = useState('');
  const [rOfferId, setROfferId] = useState('');
  const [rDate, setRDate] = useState(new Date().toISOString().slice(0, 10));
  const [rQty, setRQty] = useState('1');

  const [sClientId, setSClientId] = useState('');
  const [sOfferId, setSOfferId] = useState('');
  const [sQty, setSQty] = useState('1');
  const [sChannel, setSChannel] = useState<'UNITES_VOYAGEUR' | 'ESPECES_GUICHET' | 'TPE_CARTE_CIB'>('UNITES_VOYAGEUR');

  useEffect(() => {
    setTab(initialTab);
  }, [initialTab]);

  const loadAll = useCallback(async () => {
    try {
      const [cl, of, rs, sl, tk, rf] = await Promise.all([
        apiFetch<{ clients: Record<string, unknown>[] }>('/api/core/clients'),
        apiFetch<{ offers: Record<string, unknown>[] }>('/api/core/offers'),
        apiFetch<{ reservations: Record<string, unknown>[] }>('/api/core/reservations'),
        apiFetch<{ sales: Record<string, unknown>[] }>('/api/core/sales'),
        apiFetch<{ tickets: Record<string, unknown>[] }>('/api/core/tickets'),
        apiFetch<{ refunds: Record<string, unknown>[] }>('/api/core/refunds'),
      ]);
      setClients(cl.clients);
      setOffers(of.offers);
      setReservations(rs.reservations);
      setSales(sl.sales);
      setTickets(tk.tickets);
      setRefunds(rf.refunds);
      if (!rClientId && cl.clients[0]) setRClientId(String(cl.clients[0].id));
      if (!sClientId && cl.clients[0]) setSClientId(String(cl.clients[0].id));
      if (!rOfferId && of.offers[0]) setROfferId(String(of.offers[0].id));
      if (!sOfferId && of.offers[0]) setSOfferId(String(of.offers[0].id));
    } catch (err) {
      setError((err as Error).message);
    }
  }, [rClientId, rOfferId, sClientId, sOfferId]);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  async function handleCreateClient(e: FormEvent) {
    e.preventDefault();
    setError('');
    setNotice('');
    try {
      const res = await apiFetch<{ code: string }>('/api/core/clients', {
        method: 'POST',
        body: JSON.stringify({ fullName: cName, phone: cPhone, email: cEmail, wilayaCode: cWilaya }),
      });
      setNotice(`Client ${res.code} enregistré dans le CRM.`);
      setCName('');
      setCPhone('');
      setCEmail('');
      await loadAll();
    } catch (err) {
      setError((err as Error).message);
    }
  }

  async function handleCreateReservation(e: FormEvent) {
    e.preventDefault();
    setError('');
    setNotice('');
    try {
      const res = await apiFetch<{ reference: string; docNum: string }>('/api/core/reservations', {
        method: 'POST',
        body: JSON.stringify({
          clientId: Number(rClientId),
          offerId: Number(rOfferId),
          quantity: Number(rQty),
          scheduledDate: rDate,
        }),
      });
      setNotice(`Réservation ${res.reference} enregistrée (Bon ${res.docNum}).`);
      await loadAll();
    } catch (err) {
      setError((err as Error).message);
    }
  }

  async function handleCreateSale(e: FormEvent) {
    e.preventDefault();
    setError('');
    setNotice('');
    try {
      const res = await apiFetch<{ saleRef: string; ticketNumber: string; invoiceNum: string }>(
        '/api/core/sales',
        {
          method: 'POST',
          body: JSON.stringify({
            clientId: Number(sClientId),
            offerId: Number(sOfferId),
            quantity: Number(sQty),
            paymentChannel: sChannel,
          }),
        }
      );
      setNotice(`Vente ${res.saleRef} validée · Billet ${res.ticketNumber} & Facture ${res.invoiceNum} générés.`);
      await loadAll();
    } catch (err) {
      setError((err as Error).message);
    }
  }

  async function handleRefund(ticketId: number, kind: 'ANNULATION' | 'REMBOURSEMENT') {
    setError('');
    setNotice('');
    try {
      const res = await apiFetch<{ reference: string; newStatus: string }>('/api/core/refunds', {
        method: 'POST',
        body: JSON.stringify({
          ticketId,
          kind,
          reason: kind === 'REMBOURSEMENT' ? 'Remboursement approuvé SILAT' : 'Annulation opérée',
        }),
      });
      setNotice(`${res.reference} traité : billet passé à "${res.newStatus}".`);
      await loadAll();
    } catch (err) {
      setError((err as Error).message);
    }
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4 pb-4 border-b border-slate-200">
        <div>
          <h2 className="text-xl font-bold text-[#0B1F3A]">Opérations Commerciales, Clients & Billetterie</h2>
          <p className="text-xs text-slate-500 mt-1">
            CRM clients, réservations, ventes, billets QR individuels, annulations et remboursements
          </p>
        </div>
        <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-lg">
          {(
            [
              ['clients', 'Clients & CRM'],
              ['reservations', 'Réservations'],
              ['sales', 'Ventes'],
              ['tickets', 'Billets QR'],
              ['refunds', 'Remboursements & Annulations'],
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

      {tab === 'clients' && (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
          <form onSubmit={handleCreateClient} className="bg-white border border-slate-200 rounded-lg p-5 space-y-3">
            <h3 className="text-sm font-bold text-[#0B1F3A]">Nouveau client</h3>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Nom complet</label>
              <input
                type="text"
                required
                value={cName}
                onChange={(e) => setCName(e.target.value)}
                className="w-full px-3 py-1.5 text-xs border border-slate-300 rounded-lg"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Téléphone</label>
              <input
                type="text"
                required
                value={cPhone}
                onChange={(e) => setCPhone(e.target.value)}
                className="w-full px-3 py-1.5 text-xs border border-slate-300 rounded-lg"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Email</label>
              <input
                type="email"
                value={cEmail}
                onChange={(e) => setCEmail(e.target.value)}
                className="w-full px-3 py-1.5 text-xs border border-slate-300 rounded-lg"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Wilaya</label>
              <select
                value={cWilaya}
                onChange={(e) => setCWilaya(e.target.value)}
                className="w-full px-3 py-1.5 text-xs border border-slate-300 rounded-lg bg-white"
              >
                {ALL_58_WILAYAS.map((w) => (
                  <option key={w.code} value={w.code}>
                    {w.code} — {w.name}
                  </option>
                ))}
              </select>
            </div>
            <button type="submit" className="w-full py-2 px-4 bg-[#0B1F3A] text-white text-xs font-medium rounded-lg">
              Créer le dossier client
            </button>
          </form>

          <div className="lg:col-span-2 bg-white border border-slate-200 rounded-lg overflow-hidden">
            <table className="w-full text-xs text-left">
              <thead className="bg-slate-50 text-slate-600 border-b border-slate-200">
                <tr>
                  <th className="py-2.5 px-3">Code</th>
                  <th className="py-2.5 px-3">Client</th>
                  <th className="py-2.5 px-3">Wilaya</th>
                  <th className="py-2.5 px-3 text-right">Solde Unités</th>
                  <th className="py-2.5 px-3 text-right">Achats</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {clients.map((c) => (
                  <tr key={String(c.id)}>
                    <td className="py-2.5 px-3 font-mono text-[#0B1F3A]">{String(c.code)}</td>
                    <td className="py-2.5 px-3">
                      <p className="font-semibold text-slate-900">{String(c.full_name)}</p>
                      <p className="text-[11px] text-slate-500">{String(c.phone)} · {String(c.email)}</p>
                    </td>
                    <td className="py-2.5 px-3 text-slate-600">{String(c.wilaya_code)} {String(c.wilaya_name)}</td>
                    <td className="py-2.5 px-3 text-right font-mono tabular-nums font-semibold text-[#B8860B]">
                      {Number(c.units_balance).toLocaleString('fr-FR')} U
                    </td>
                    <td className="py-2.5 px-3 text-right font-mono tabular-nums">
                      {formatDzd(Number(c.total_spent_dzd || 0))} ({String(c.orders_count)})
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {tab === 'reservations' && (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
          <form onSubmit={handleCreateReservation} className="bg-white border border-slate-200 rounded-lg p-5 space-y-3">
            <h3 className="text-sm font-bold text-[#0B1F3A]">Enregistrer une réservation</h3>
            <select
              value={rClientId}
              onChange={(e) => setRClientId(e.target.value)}
              className="w-full px-3 py-1.5 text-xs border border-slate-300 rounded-lg bg-white"
            >
              {clients.map((c) => (
                <option key={String(c.id)} value={String(c.id)}>
                  {String(c.full_name)} ({String(c.code)})
                </option>
              ))}
            </select>
            <select
              value={rOfferId}
              onChange={(e) => setROfferId(e.target.value)}
              className="w-full px-3 py-1.5 text-xs border border-slate-300 rounded-lg bg-white"
            >
              {offers.map((o) => (
                <option key={String(o.id)} value={String(o.id)}>
                  {String(o.title)} — {formatDzd(Number(o.price_dzd))}
                </option>
              ))}
            </select>
            <div className="grid grid-cols-2 gap-2">
              <input
                type="date"
                value={rDate}
                onChange={(e) => setRDate(e.target.value)}
                className="w-full px-3 py-1.5 text-xs border border-slate-300 rounded-lg"
              />
              <input
                type="number"
                min={1}
                value={rQty}
                onChange={(e) => setRQty(e.target.value)}
                className="w-full px-3 py-1.5 text-xs border border-slate-300 rounded-lg"
              />
            </div>
            <button type="submit" className="w-full py-2 px-4 bg-[#0B1F3A] text-white text-xs font-medium rounded-lg">
              Créer la réservation
            </button>
          </form>

          <div className="lg:col-span-2 bg-white border border-slate-200 rounded-lg overflow-hidden">
            <table className="w-full text-xs text-left">
              <thead className="bg-slate-50 text-slate-600 border-b border-slate-200">
                <tr>
                  <th className="py-2.5 px-3">Référence</th>
                  <th className="py-2.5 px-3">Client</th>
                  <th className="py-2.5 px-3">Prestation</th>
                  <th className="py-2.5 px-3">Date prévue</th>
                  <th className="py-2.5 px-3 text-right">Montant</th>
                  <th className="py-2.5 px-3">Statut</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {reservations.map((r) => (
                  <tr key={String(r.id)}>
                    <td className="py-2.5 px-3 font-mono text-[#0B1F3A]">{String(r.reference)}</td>
                    <td className="py-2.5 px-3 font-medium">{String(r.client_name)}</td>
                    <td className="py-2.5 px-3 text-slate-600">{String(r.offer_title)} (x{String(r.quantity)})</td>
                    <td className="py-2.5 px-3 font-mono">{String(r.scheduled_date)}</td>
                    <td className="py-2.5 px-3 text-right font-mono tabular-nums">{formatDzd(Number(r.total_dzd))}</td>
                    <td className="py-2.5 px-3 font-medium">{String(r.status)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {tab === 'sales' && (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
          <form onSubmit={handleCreateSale} className="bg-white border border-slate-200 rounded-lg p-5 space-y-3">
            <h3 className="text-sm font-bold text-[#0B1F3A]">Réaliser une vente & émettre un billet QR</h3>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Client</label>
              <select
                value={sClientId}
                onChange={(e) => setSClientId(e.target.value)}
                className="w-full px-3 py-1.5 text-xs border border-slate-300 rounded-lg bg-white"
              >
                {clients.map((c) => (
                  <option key={String(c.id)} value={String(c.id)}>
                    {String(c.full_name)} — {Number(c.units_balance).toLocaleString('fr-FR')} U
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Prestation</label>
              <select
                value={sOfferId}
                onChange={(e) => setSOfferId(e.target.value)}
                className="w-full px-3 py-1.5 text-xs border border-slate-300 rounded-lg bg-white"
              >
                {offers.map((o) => (
                  <option key={String(o.id)} value={String(o.id)}>
                    {String(o.title)} — {formatDzd(Number(o.price_dzd))}
                  </option>
                ))}
              </select>
            </div>
            <div className="grid grid-cols-2 gap-2">
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Quantité</label>
                <input
                  type="number"
                  min={1}
                  value={sQty}
                  onChange={(e) => setSQty(e.target.value)}
                  className="w-full px-3 py-1.5 text-xs border border-slate-300 rounded-lg"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Canal d’encaissement</label>
                <select
                  value={sChannel}
                  onChange={(e) => setSChannel(e.target.value as typeof sChannel)}
                  className="w-full px-2 py-1.5 text-xs border border-slate-300 rounded-lg bg-white"
                >
                  <option value="UNITES_VOYAGEUR">Unités VOYAGEUR</option>
                  <option value="ESPECES_GUICHET">Espèces guichet</option>
                  <option value="TPE_CARTE_CIB">TPE / Carte CIB</option>
                </select>
              </div>
            </div>
            <button type="submit" className="w-full py-2 px-4 bg-[#0B1F3A] text-white text-xs font-medium rounded-lg">
              Valider la vente & générer billet
            </button>
          </form>

          <div className="lg:col-span-2 bg-white border border-slate-200 rounded-lg overflow-hidden">
            <table className="w-full text-xs text-left">
              <thead className="bg-slate-50 text-slate-600 border-b border-slate-200">
                <tr>
                  <th className="py-2.5 px-3">Référence</th>
                  <th className="py-2.5 px-3">Client & Offre</th>
                  <th className="py-2.5 px-3">Canal</th>
                  <th className="py-2.5 px-3 text-right">Brut</th>
                  <th className="py-2.5 px-3 text-right">Comm. SILAT</th>
                  <th className="py-2.5 px-3 text-right">Net Prest.</th>
                  <th className="py-2.5 px-3">Statut</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {sales.map((s) => (
                  <tr key={String(s.id)}>
                    <td className="py-2.5 px-3 font-mono text-[#0B1F3A]">{String(s.reference)}</td>
                    <td className="py-2.5 px-3">
                      <p className="font-semibold">{String(s.offer_title)}</p>
                      <p className="text-[11px] text-slate-500">{String(s.client_name)} · {String(s.provider_name)}</p>
                    </td>
                    <td className="py-2.5 px-3 text-slate-600">{String(s.payment_channel)}</td>
                    <td className="py-2.5 px-3 text-right font-mono tabular-nums">{formatDzd(Number(s.gross_amount_dzd))}</td>
                    <td className="py-2.5 px-3 text-right font-mono tabular-nums text-emerald-700">{formatDzd(Number(s.commission_amount_dzd))}</td>
                    <td className="py-2.5 px-3 text-right font-mono tabular-nums">{formatDzd(Number(s.provider_net_dzd))}</td>
                    <td className="py-2.5 px-3 font-medium">{String(s.status)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {tab === 'tickets' && (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
          <div className="lg:col-span-2 bg-white border border-slate-200 rounded-lg overflow-hidden">
            <table className="w-full text-xs text-left">
              <thead className="bg-slate-50 text-slate-600 border-b border-slate-200">
                <tr>
                  <th className="py-2.5 px-3">Numéro billet</th>
                  <th className="py-2.5 px-3">Prestation & Client</th>
                  <th className="py-2.5 px-3">Validité</th>
                  <th className="py-2.5 px-3">Statut</th>
                  <th className="py-2.5 px-3 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {tickets.map((t) => (
                  <tr key={String(t.id)}>
                    <td className="py-2.5 px-3 font-mono text-[#0B1F3A]">{String(t.ticket_number)}</td>
                    <td className="py-2.5 px-3">
                      <p className="font-semibold">{String(t.offer_title)}</p>
                      <p className="text-[11px] text-slate-500">{String(t.client_name)} · {String(t.provider_name)}</p>
                    </td>
                    <td className="py-2.5 px-3 font-mono text-slate-500">{String(t.valid_until)}</td>
                    <td className="py-2.5 px-3 font-semibold text-[#0B1F3A]">{String(t.status)}</td>
                    <td className="py-2.5 px-3 text-right space-x-2">
                      <button
                        type="button"
                        onClick={() => setSelectedQrTicket(t)}
                        className="text-xs font-medium text-[#0B1F3A] underline"
                      >
                        Voir QR
                      </button>
                      {(t.status === 'Disponible' || t.status === 'Confirmé') && (
                        <button
                          type="button"
                          onClick={() => void handleRefund(Number(t.id), 'REMBOURSEMENT')}
                          className="text-xs font-medium text-red-700 underline"
                        >
                          Rembourser
                        </button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <div className="bg-white border border-slate-200 rounded-lg p-5 flex flex-col items-center justify-center text-center">
            {selectedQrTicket ? (
              <div className="space-y-3">
                <h3 className="text-sm font-bold text-[#0B1F3A]">{String(selectedQrTicket.ticket_number)}</h3>
                <p className="text-xs text-slate-600">{String(selectedQrTicket.offer_title)}</p>
                <QrCodeBox value={String(selectedQrTicket.qr_token)} size={160} />
                <p className="text-xs text-slate-500">
                  Client : {String(selectedQrTicket.client_name)} · Statut : {String(selectedQrTicket.status)}
                </p>
              </div>
            ) : (
              <p className="text-xs text-slate-500">Sélectionnez un billet dans le registre pour afficher son QR sécurisé.</p>
            )}
          </div>
        </div>
      )}

      {tab === 'refunds' && (
        <div className="bg-white border border-slate-200 rounded-lg overflow-hidden">
          <div className="px-5 py-3.5 border-b border-slate-200">
            <h3 className="text-sm font-bold text-[#0B1F3A]">Historique des annulations & remboursements</h3>
          </div>
          <table className="w-full text-xs text-left">
            <thead className="bg-slate-50 text-slate-600 border-b border-slate-200">
              <tr>
                <th className="py-2.5 px-4">Référence</th>
                <th className="py-2.5 px-4">Type</th>
                <th className="py-2.5 px-4">Billet</th>
                <th className="py-2.5 px-4">Client</th>
                <th className="py-2.5 px-4 text-right">Montant</th>
                <th className="py-2.5 px-4 text-right">Unités restituées</th>
                <th className="py-2.5 px-4">Motif</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {refunds.length ? (
                refunds.map((r) => (
                  <tr key={String(r.id)}>
                    <td className="py-2.5 px-4 font-mono">{String(r.reference)}</td>
                    <td className="py-2.5 px-4 font-semibold">{String(r.kind)}</td>
                    <td className="py-2.5 px-4 font-mono">{String(r.ticket_number)}</td>
                    <td className="py-2.5 px-4">{String(r.client_name)}</td>
                    <td className="py-2.5 px-4 text-right font-mono tabular-nums">{formatDzd(Number(r.amount_dzd))}</td>
                    <td className="py-2.5 px-4 text-right font-mono tabular-nums">{Number(r.units_restored).toLocaleString('fr-FR')} U</td>
                    <td className="py-2.5 px-4 text-slate-600">{String(r.reason)}</td>
                  </tr>
                ))
              ) : (
                <tr>
                  <td colSpan={7} className="py-6 text-center text-slate-500">
                    Aucune annulation ni remboursement enregistré.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
