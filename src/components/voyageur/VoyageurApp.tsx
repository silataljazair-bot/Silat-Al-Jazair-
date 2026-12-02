import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { Compass, Heart, Ticket, User, Wallet } from 'lucide-react';
import { apiFetch, type SessionUser } from '../../lib/api.ts';
import { TOURISM_CATEGORIES, formatDzd } from '../../shared/wilayas.ts';
import { QrCodeBox } from '../QrCodeBox.tsx';

interface OfferItem {
  id: number;
  code: string;
  title: string;
  category: string;
  wilaya_code: string;
  wilaya_name: string;
  commune: string;
  description: string;
  duration_label: string;
  price_dzd: number;
  units_price: number;
  available_slots: number;
  image_url: string;
  provider_name: string;
  booking_terms: string;
}

interface VoyageurAppProps {
  user: SessionUser | null;
  onRequestAuth: () => void;
}

export function VoyageurApp({ user, onRequestAuth }: VoyageurAppProps) {
  const [tab, setTab] = useState<'explore' | 'wallet' | 'tickets' | 'profile'>('explore');
  const [offers, setOffers] = useState<OfferItem[]>([]);
  const [wilayas, setWilayas] = useState<{ code: string; name: string }[]>([]);
  const [cibStatus, setCibStatus] = useState<{ configured: boolean; statusMessage: string } | null>(null);

  const [filterWilaya, setFilterWilaya] = useState('');
  const [filterCategory, setFilterCategory] = useState('');
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedOffer, setSelectedOffer] = useState<OfferItem | null>(null);

  const [meData, setMeData] = useState<{
    client: { id: number; code: string; full_name: string; units_balance: number; units_expiring_at: string; wilaya_name: string };
    unitTransactions: Record<string, unknown>[];
    tickets: Record<string, unknown>[];
    reservations: Record<string, unknown>[];
    refunds: Record<string, unknown>[];
    favorites: number[];
    notifications: Record<string, unknown>[];
    supportTickets: Record<string, unknown>[];
  } | null>(null);

  const [redeemCode, setRedeemCode] = useState('');
  const [supSubject, setSupSubject] = useState('');
  const [supMessage, setSupMessage] = useState('');
  const [notice, setNotice] = useState('');
  const [error, setError] = useState('');

  const loadCatalog = useCallback(async () => {
    const qs = new URLSearchParams();
    if (filterWilaya) qs.set('wilaya', filterWilaya);
    if (filterCategory) qs.set('category', filterCategory);
    if (searchQuery.trim()) qs.set('q', searchQuery.trim());
    const res = await apiFetch<{
      offers: OfferItem[];
      wilayas: { code: string; name: string }[];
      cibEdahabia: { configured: boolean; statusMessage: string };
    }>(`/api/voyageur/catalog?${qs.toString()}`);
    setOffers(res.offers);
    setWilayas(res.wilayas);
    setCibStatus(res.cibEdahabia);
  }, [filterWilaya, filterCategory, searchQuery]);

  const loadMe = useCallback(async () => {
    if (!user) return;
    try {
      const res = await apiFetch<NonNullable<typeof meData>>('/api/voyageur/me');
      setMeData(res);
    } catch {
      // Non-blocking if user has no client profile yet
    }
  }, [user]);

  useEffect(() => {
    void loadCatalog();
  }, [loadCatalog]);

  useEffect(() => {
    void loadMe();
  }, [loadMe]);

  async function handleBuyWithUnits(offerId: number) {
    if (!user) {
      onRequestAuth();
      return;
    }
    setError('');
    setNotice('');
    try {
      const res = await apiFetch<{ ticketNumber: string; saleRef: string }>('/api/voyageur/purchase', {
        method: 'POST',
        body: JSON.stringify({ offerId, quantity: 1 }),
      });
      setNotice(`Achat confirmé (${res.saleRef}). Votre billet QR ${res.ticketNumber} est prêt dans "Mes billets".`);
      setSelectedOffer(null);
      setTab('tickets');
      await Promise.all([loadCatalog(), loadMe()]);
    } catch (err) {
      setError((err as Error).message);
    }
  }

  async function handleReserve(offerId: number) {
    if (!user) {
      onRequestAuth();
      return;
    }
    setError('');
    setNotice('');
    try {
      const res = await apiFetch<{ reference: string }>('/api/voyageur/reserve', {
        method: 'POST',
        body: JSON.stringify({ offerId, quantity: 1 }),
      });
      setNotice(`Réservation ${res.reference} enregistrée.`);
      await loadMe();
    } catch (err) {
      setError((err as Error).message);
    }
  }

  async function handleRedeemCode(e: FormEvent) {
    e.preventDefault();
    if (!user) {
      onRequestAuth();
      return;
    }
    setError('');
    setNotice('');
    try {
      const res = await apiFetch<{ unitsCredited: number; newBalance: number }>('/api/voyageur/redeem-code', {
        method: 'POST',
        body: JSON.stringify({ code: redeemCode }),
      });
      setNotice(`+${res.unitsCredited.toLocaleString('fr-FR')} unités créditées ! Solde : ${res.newBalance.toLocaleString('fr-FR')} U.`);
      setRedeemCode('');
      await loadMe();
    } catch (err) {
      setError((err as Error).message);
    }
  }

  async function toggleFavorite(offerId: number) {
    if (!user) {
      onRequestAuth();
      return;
    }
    await apiFetch('/api/voyageur/favorites/toggle', {
      method: 'POST',
      body: JSON.stringify({ offerId }),
    });
    await loadMe();
  }

  async function handleSupport(e: FormEvent) {
    e.preventDefault();
    setError('');
    setNotice('');
    const res = await apiFetch<{ reference: string }>('/api/voyageur/support', {
      method: 'POST',
      body: JSON.stringify({ subject: supSubject, message: supMessage }),
    });
    setNotice(`Demande d’assistance ${res.reference} transmise à l’équipe SILAT.`);
    setSupSubject('');
    setSupMessage('');
    await loadMe();
  }

  return (
    <div className="min-h-[calc(100vh-56px)] bg-slate-50 pb-20 md:pb-10">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 py-6 space-y-6">
        {/* Desktop Sub-navigation & Wallet Summary */}
        <div className="flex flex-wrap items-center justify-between gap-4 bg-white border border-slate-200 rounded-2xl p-4">
          <div>
            <h2 className="text-lg sm:text-xl font-bold text-[#0B1F3A]">
              VOYAGEUR — Catalogue National SILAT AL DJAZAÏR
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Expériences touristiques certifiées à travers les 58 wilayas d’Algérie
            </p>
          </div>

          <div className="hidden md:flex items-center gap-1 p-1 bg-slate-100 rounded-xl">
            {(
              [
                ['explore', 'Catalogue'],
                ['wallet', 'Portefeuille Unités'],
                ['tickets', 'Mes Billets QR'],
                ['profile', 'Profil & Support'],
              ] as const
            ).map(([id, label]) => (
              <button
                key={id}
                type="button"
                onClick={() => setTab(id)}
                className={`px-3.5 py-2 text-xs font-medium rounded-lg whitespace-nowrap ${
                  tab === id ? 'bg-white text-[#0B1F3A] shadow-xs' : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {label}
              </button>
            ))}
          </div>

          {meData?.client ? (
            <button
              type="button"
              onClick={() => setTab('wallet')}
              className="px-4 py-2 rounded-xl bg-[#0B1F3A] text-white text-xs font-semibold tabular-nums whitespace-nowrap"
            >
              Solde : {meData.client.units_balance.toLocaleString('fr-FR')} Unités
            </button>
          ) : (
            <button
              type="button"
              onClick={onRequestAuth}
              className="px-4 py-2 rounded-xl bg-[#0B1F3A] text-white text-xs font-semibold whitespace-nowrap"
            >
              Connexion / Inscription
            </button>
          )}
        </div>

        {error && <div className="p-3 bg-red-50 border border-red-200 rounded-xl text-xs text-red-800">{error}</div>}
        {notice && <div className="p-3 bg-emerald-50 border border-emerald-200 rounded-xl text-xs text-emerald-800">{notice}</div>}

        {tab === 'explore' && (
          <div className="space-y-6">
            {/* Search & Filters */}
            <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
              <input
                type="search"
                aria-label="Rechercher une expérience"
                placeholder="Rechercher jet-ski, kayak, patrimoine, Taghit..."
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                className="w-full px-4 py-2.5 text-sm bg-white border border-slate-200 rounded-xl"
              />
              <select
                aria-label="Filtrer par wilaya"
                value={filterWilaya}
                onChange={(e) => setFilterWilaya(e.target.value)}
                className="w-full px-4 py-2.5 text-sm bg-white border border-slate-200 rounded-xl"
              >
                <option value="">Toutes les wilayas (58)</option>
                {wilayas.map((w) => (
                  <option key={w.code} value={w.code}>
                    {w.code} — {w.name}
                  </option>
                ))}
              </select>
              <select
                aria-label="Filtrer par catégorie"
                value={filterCategory}
                onChange={(e) => setFilterCategory(e.target.value)}
                className="w-full px-4 py-2.5 text-sm bg-white border border-slate-200 rounded-xl"
              >
                <option value="">Toutes les catégories (20)</option>
                {TOURISM_CATEGORIES.map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </select>
            </div>

            {/* Offers Grid */}
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-5">
              {offers.map((offer) => {
                const isFav = meData?.favorites.includes(offer.id) ?? false;
                return (
                  <article
                    key={offer.id}
                    className="bg-white border border-slate-200 rounded-2xl overflow-hidden flex flex-col justify-between"
                  >
                    <div>
                      <div className="relative h-48 bg-slate-200">
                        <img
                          src={offer.image_url}
                          alt={offer.title}
                          className="w-full h-full object-cover"
                          referrerPolicy="no-referrer"
                        />
                        <button
                          type="button"
                          aria-label={isFav ? `Retirer ${offer.title} des favoris` : `Ajouter ${offer.title} aux favoris`}
                          onClick={() => void toggleFavorite(offer.id)}
                          className="absolute top-3 right-3 w-10 h-10 rounded-full bg-white/90 flex items-center justify-center text-[#0B1F3A]"
                        >
                          <Heart className={`w-4 h-4 ${isFav ? 'fill-red-600 text-red-600' : ''}`} />
                        </button>
                      </div>
                      <div className="p-4 space-y-2">
                        <p className="text-xs text-slate-500">
                          {offer.wilaya_code} {offer.wilaya_name} · {offer.category} · {offer.duration_label}
                        </p>
                        <h3 className="text-base font-bold text-[#0B1F3A] leading-snug">{offer.title}</h3>
                        <p className="text-xs text-slate-600 line-clamp-2">{offer.description}</p>
                        <p className="text-xs text-slate-500">
                          Prestataire : {offer.provider_name} · {offer.available_slots} places
                        </p>
                      </div>
                    </div>
                    <div className="px-4 py-3 border-t border-slate-100 flex items-center justify-between gap-2">
                      <div>
                        <p className="text-base font-bold font-mono tabular-nums text-[#0B1F3A]">
                          {formatDzd(offer.price_dzd)}
                        </p>
                        <p className="text-[11px] text-[#B8860B] font-medium tabular-nums">
                          {offer.units_price.toLocaleString('fr-FR')} Unités VOYAGEUR
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() => setSelectedOffer(offer)}
                        className="px-4 py-2.5 bg-[#0B1F3A] text-white text-xs font-semibold rounded-xl hover:bg-[#132D52] min-h-[44px]"
                      >
                        Voir & Réserver
                      </button>
                    </div>
                  </article>
                );
              })}
            </div>
          </div>
        )}

        {tab === 'wallet' && (
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
            <div className="space-y-4">
              <div className="bg-[#0B1F3A] text-white rounded-2xl p-6 space-y-2">
                <p className="text-xs text-slate-300">Solde disponible UNITÉS VOYAGEUR</p>
                <p className="text-3xl font-bold font-mono tabular-nums">
                  {(meData?.client?.units_balance ?? 0).toLocaleString('fr-FR')} U
                </p>
                <p className="text-[11px] text-slate-300">
                  Crédits contractuels d’utilisation des services SILAT AL DJAZAÏR · Validité : {meData?.client?.units_expiring_at || '365 jours'}
                </p>
              </div>

              <form onSubmit={handleRedeemCode} className="bg-white border border-slate-200 rounded-2xl p-5 space-y-3">
                <h3 className="text-sm font-bold text-[#0B1F3A]">Activer une carte ou code de recharge</h3>
                <input
                  type="text"
                  required
                  placeholder="Ex. SILAT-2000-A1 ou DIGI-3000-C3"
                  value={redeemCode}
                  onChange={(e) => setRedeemCode(e.target.value)}
                  className="w-full px-3 py-2 text-xs font-mono border border-slate-300 rounded-xl"
                />
                <button type="submit" className="w-full py-2.5 px-4 bg-[#B8860B] text-white text-xs font-semibold rounded-xl min-h-[44px]">
                  Créditer mon portefeuille
                </button>
                {cibStatus && (
                  <p className="text-[11px] text-slate-500 pt-2 border-t border-slate-100">
                    Paiement en ligne CIB / Edahabia : {cibStatus.statusMessage}
                  </p>
                )}
              </form>
            </div>

            <div className="lg:col-span-2 bg-white border border-slate-200 rounded-2xl overflow-hidden">
              <div className="px-5 py-3.5 border-b border-slate-200 text-sm font-bold text-[#0B1F3A]">
                Historique des crédits et débits d’unités
              </div>
              <table className="w-full text-xs text-left">
                <thead className="bg-slate-50 text-slate-600 border-b border-slate-200">
                  <tr>
                    <th className="py-2.5 px-4">Référence</th>
                    <th className="py-2.5 px-4">Opération</th>
                    <th className="py-2.5 px-4 text-right">Unités</th>
                    <th className="py-2.5 px-4 text-right">Solde</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {meData?.unitTransactions.length ? (
                    meData.unitTransactions.map((tx) => (
                      <tr key={String(tx.id)}>
                        <td className="py-2.5 px-4 font-mono">{String(tx.reference)}</td>
                        <td className="py-2.5 px-4 text-slate-600">{String(tx.notes || tx.source)}</td>
                        <td
                          className={`py-2.5 px-4 text-right font-mono tabular-nums font-semibold ${
                            Number(tx.units_delta) >= 0 ? 'text-emerald-700' : 'text-red-700'
                          }`}
                        >
                          {Number(tx.units_delta) >= 0 ? '+' : ''}
                          {Number(tx.units_delta).toLocaleString('fr-FR')} U
                        </td>
                        <td className="py-2.5 px-4 text-right font-mono tabular-nums">
                          {Number(tx.balance_after).toLocaleString('fr-FR')} U
                        </td>
                      </tr>
                    ))
                  ) : (
                    <tr>
                      <td colSpan={4} className="py-6 text-center text-slate-500">
                        Aucune transaction d’unités pour le moment.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {tab === 'tickets' && (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
            {meData?.tickets.length ? (
              meData.tickets.map((t) => (
                <div
                  key={String(t.id)}
                  className="bg-white border border-slate-200 rounded-2xl p-5 flex flex-col sm:flex-row justify-between gap-4 items-center"
                >
                  <div className="space-y-1.5 flex-1">
                    <p className="text-xs font-mono text-[#B8860B] font-semibold">
                      {String(t.ticket_number)} · {String(t.status)}
                    </p>
                    <h3 className="text-base font-bold text-[#0B1F3A]">{String(t.offer_title)}</h3>
                    <p className="text-xs text-slate-600">
                      {String(t.provider_name)} · {String(t.commune)} ({String(t.wilaya_code)})
                    </p>
                    <p className="text-xs text-slate-500">
                      Montant : {formatDzd(Number(t.gross_amount_dzd))} · Valable jusqu’au {String(t.valid_until)}
                    </p>
                    <button
                      type="button"
                      onClick={() => window.print()}
                      className="mt-2 px-3 py-1.5 text-xs font-medium border border-slate-300 rounded-lg hover:bg-slate-50"
                    >
                      Imprimer ce billet
                    </button>
                  </div>
                  <QrCodeBox value={String(t.qr_token)} size={124} />
                </div>
              ))
            ) : (
              <div className="md:col-span-2 bg-white border border-slate-200 rounded-2xl p-8 text-center text-sm text-slate-500">
                Aucun billet généré pour le moment. Parcourez le catalogue pour réserver une expérience.
              </div>
            )}
          </div>
        )}

        {tab === 'profile' && (
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            <div className="bg-white border border-slate-200 rounded-2xl p-5 space-y-4">
              <h3 className="text-sm font-bold text-[#0B1F3A]">Notifications & Réservations</h3>
              <div className="divide-y divide-slate-100 text-xs">
                {meData?.notifications.map((n) => (
                  <div key={String(n.id)} className="py-2.5">
                    <p className="font-semibold text-slate-900">{String(n.title)}</p>
                    <p className="text-slate-600 mt-0.5">{String(n.message)}</p>
                  </div>
                ))}
                {!meData?.notifications.length && (
                  <p className="py-4 text-slate-500">Aucune notification récente.</p>
                )}
              </div>
            </div>

            <form onSubmit={handleSupport} className="bg-white border border-slate-200 rounded-2xl p-5 space-y-3">
              <h3 className="text-sm font-bold text-[#0B1F3A]">Assistance client SILAT AL DJAZAÏR</h3>
              <input
                type="text"
                required
                placeholder="Objet de votre demande"
                value={supSubject}
                onChange={(e) => setSupSubject(e.target.value)}
                className="w-full px-3 py-2 text-xs border border-slate-300 rounded-xl"
              />
              <textarea
                rows={3}
                required
                placeholder="Décrivez votre question ou besoin d’assistance..."
                value={supMessage}
                onChange={(e) => setSupMessage(e.target.value)}
                className="w-full px-3 py-2 text-xs border border-slate-300 rounded-xl"
              />
              <button type="submit" className="w-full py-2.5 px-4 bg-[#0B1F3A] text-white text-xs font-semibold rounded-xl min-h-[44px]">
                Envoyer au support
              </button>
            </form>
          </div>
        )}
      </div>

      {/* Offer Detail Sheet / Modal */}
      {selectedOffer && (
        <div
          className="fixed inset-0 z-50 bg-slate-950/60 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4"
          role="dialog"
          aria-modal="true"
          aria-label={selectedOffer.title}
        >
          <div className="bg-white rounded-t-3xl sm:rounded-2xl max-w-lg w-full overflow-hidden shadow-2xl">
            <img
              src={selectedOffer.image_url}
              alt={selectedOffer.title}
              className="w-full h-52 object-cover"
              referrerPolicy="no-referrer"
            />
            <div className="p-6 space-y-3">
              <p className="text-xs text-slate-500">
                {selectedOffer.wilaya_code} {selectedOffer.wilaya_name} · {selectedOffer.category} · {selectedOffer.duration_label}
              </p>
              <h3 className="text-lg font-bold text-[#0B1F3A]">{selectedOffer.title}</h3>
              <p className="text-xs text-slate-600 leading-relaxed">{selectedOffer.description}</p>
              <div className="p-3 bg-slate-50 rounded-xl text-xs text-slate-700 space-y-1">
                <p><strong>Prestataire :</strong> {selectedOffer.provider_name}</p>
                <p><strong>Conditions :</strong> {selectedOffer.booking_terms}</p>
              </div>
              <div className="flex items-center justify-between pt-2">
                <div>
                  <p className="text-lg font-bold font-mono text-[#0B1F3A]">{formatDzd(selectedOffer.price_dzd)}</p>
                  <p className="text-xs text-[#B8860B]">{selectedOffer.units_price.toLocaleString('fr-FR')} Unités</p>
                </div>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setSelectedOffer(null)}
                    className="px-3 py-2 text-xs text-slate-600 hover:text-slate-900"
                  >
                    Fermer
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleReserve(selectedOffer.id)}
                    className="px-3.5 py-2.5 text-xs font-medium border border-[#0B1F3A] text-[#0B1F3A] rounded-xl min-h-[44px]"
                  >
                    Réserver
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleBuyWithUnits(selectedOffer.id)}
                    className="px-4 py-2.5 text-xs font-semibold bg-[#0B1F3A] text-white rounded-xl min-h-[44px]"
                  >
                    Acheter (Unités)
                  </button>
                </div>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Mobile Bottom Navigation Bar (Strictly <= 64px height, <= 15% cap) */}
      <nav
        aria-label="Navigation mobile VOYAGEUR"
        className="md:hidden fixed bottom-0 left-0 right-0 z-40 h-16 bg-white/95 backdrop-blur-md border-t border-slate-200 grid grid-cols-4 items-center"
      >
        {(
          [
            ['explore', 'Catalogue', Compass],
            ['wallet', 'Unités', Wallet],
            ['tickets', 'Billets', Ticket],
            ['profile', 'Profil', User],
          ] as const
        ).map(([id, label, Icon]) => (
          <button
            key={id}
            type="button"
            onClick={() => setTab(id)}
            className={`flex flex-col items-center justify-center h-full text-[10px] font-medium ${
              tab === id ? 'text-[#0B1F3A]' : 'text-slate-500'
            }`}
          >
            <Icon className="w-5 h-5 mb-0.5" />
            <span>{label}</span>
          </button>
        ))}
      </nav>
    </div>
  );
}
