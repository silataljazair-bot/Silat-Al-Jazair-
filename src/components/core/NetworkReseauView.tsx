import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { apiFetch } from '../../lib/api.ts';
import { ALL_58_WILAYAS, TOURISM_CATEGORIES, formatDzd } from '../../shared/wilayas.ts';

type NetworkTab = 'providers' | 'conventions' | 'offers' | 'wilayas' | 'agencies';

export function NetworkReseauView({ initialTab = 'providers' }: { initialTab?: NetworkTab }) {
  const [tab, setTab] = useState<NetworkTab>(initialTab);
  const [providers, setProviders] = useState<Record<string, unknown>[]>([]);
  const [conventions, setConventions] = useState<Record<string, unknown>[]>([]);
  const [offers, setOffers] = useState<Record<string, unknown>[]>([]);
  const [wilayas, setWilayas] = useState<Record<string, unknown>[]>([]);
  const [agencies, setAgencies] = useState<Record<string, unknown>[]>([]);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  // Forms
  const [pName, setPName] = useState('');
  const [pCategory, setPCategory] = useState<string>(TOURISM_CATEGORIES[2]);
  const [pWilaya, setPWilaya] = useState('31');
  const [pCommune, setPCommune] = useState('Oran');
  const [pContact, setPContact] = useState('');
  const [pPhone, setPPhone] = useState('');
  const [pCommRate, setPCommRate] = useState('15');
  const [pPortalUser, setPPortalUser] = useState('');
  const [pPortalPass, setPPortalPass] = useState('');

  const [cProviderId, setCProviderId] = useState('');
  const [cTitle, setCTitle] = useState('');
  const [cRate, setCRate] = useState('15');

  const [oProviderId, setOProviderId] = useState('');
  const [oTitle, setOTitle] = useState('');
  const [oCategory, setOCategory] = useState<string>(TOURISM_CATEGORIES[2]);
  const [oPrice, setOPrice] = useState('4500');
  const [oDuration, setODuration] = useState('30 min');
  const [oDesc, setODesc] = useState('');

  const [agName, setAgName] = useState('');
  const [agType, setAgType] = useState('GUICHET');
  const [agWilaya, setAgWilaya] = useState('27');
  const [agCommune, setAgCommune] = useState('Mostaganem');
  const [agManager, setAgManager] = useState('');

  useEffect(() => {
    setTab(initialTab);
  }, [initialTab]);

  const loadAll = useCallback(async () => {
    try {
      const [p, c, o, w, a] = await Promise.all([
        apiFetch<{ providers: Record<string, unknown>[] }>('/api/core/providers'),
        apiFetch<{ conventions: Record<string, unknown>[] }>('/api/core/conventions'),
        apiFetch<{ offers: Record<string, unknown>[] }>('/api/core/offers'),
        apiFetch<{ wilayas: Record<string, unknown>[] }>('/api/core/wilayas'),
        apiFetch<{ agencies: Record<string, unknown>[] }>('/api/core/agencies'),
      ]);
      setProviders(p.providers);
      setConventions(c.conventions);
      setOffers(o.offers);
      setWilayas(w.wilayas);
      setAgencies(a.agencies);
      if (!cProviderId && p.providers[0]) setCProviderId(String(p.providers[0].id));
      if (!oProviderId && p.providers[0]) setOProviderId(String(p.providers[0].id));
    } catch (err) {
      setError((err as Error).message);
    }
  }, [cProviderId, oProviderId]);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  async function handleCreateProvider(e: FormEvent) {
    e.preventDefault();
    setError('');
    setNotice('');
    try {
      const res = await apiFetch<{ code: string }>('/api/core/providers', {
        method: 'POST',
        body: JSON.stringify({
          name: pName,
          category: pCategory,
          wilayaCode: pWilaya,
          commune: pCommune,
          contactName: pContact,
          phone: pPhone,
          commissionRate: Number(pCommRate),
          portalUsername: pPortalUser || undefined,
          portalPassword: pPortalPass || undefined,
        }),
      });
      setNotice(`Prestataire ${res.code} enregistré dans le réseau national.`);
      setPName('');
      setPContact('');
      setPPhone('');
      setPPortalUser('');
      setPPortalPass('');
      await loadAll();
    } catch (err) {
      setError((err as Error).message);
    }
  }

  async function handleCreateConvention(e: FormEvent) {
    e.preventDefault();
    setError('');
    setNotice('');
    try {
      const res = await apiFetch<{ reference: string; docNum: string }>('/api/core/conventions', {
        method: 'POST',
        body: JSON.stringify({
          providerId: Number(cProviderId),
          title: cTitle,
          commissionRate: Number(cRate),
        }),
      });
      setNotice(`Convention ${res.reference} signée et archivée (${res.docNum}).`);
      setCTitle('');
      await loadAll();
    } catch (err) {
      setError((err as Error).message);
    }
  }

  async function handleCreateOffer(e: FormEvent) {
    e.preventDefault();
    setError('');
    setNotice('');
    try {
      const res = await apiFetch<{ code: string }>('/api/core/offers', {
        method: 'POST',
        body: JSON.stringify({
          providerId: Number(oProviderId),
          title: oTitle,
          category: oCategory,
          priceDzd: Number(oPrice),
          durationLabel: oDuration,
          description: oDesc,
          isPublished: true,
        }),
      });
      setNotice(`Offre ${res.code} créée et publiée dans VOYAGEUR.`);
      setOTitle('');
      setODesc('');
      await loadAll();
    } catch (err) {
      setError((err as Error).message);
    }
  }

  async function togglePublish(id: number, current: number) {
    await apiFetch(`/api/core/offers/${id}/publish`, {
      method: 'PATCH',
      body: JSON.stringify({ isPublished: !current }),
    });
    await loadAll();
  }

  async function handleCreateAgency(e: FormEvent) {
    e.preventDefault();
    setError('');
    setNotice('');
    try {
      const res = await apiFetch<{ code: string }>('/api/core/agencies', {
        method: 'POST',
        body: JSON.stringify({
          name: agName,
          type: agType,
          wilayaCode: agWilaya,
          commune: agCommune,
          managerName: agManager,
        }),
      });
      setNotice(`Structure territoriale ${res.code} ajoutée.`);
      setAgName('');
      await loadAll();
    } catch (err) {
      setError((err as Error).message);
    }
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4 pb-4 border-b border-slate-200">
        <div>
          <h2 className="text-xl font-bold text-[#0B1F3A]">Réseau National & Partenaires (58 Wilayas)</h2>
          <p className="text-xs text-slate-500 mt-1">
            Gestion des prestataires conventionnés (20 catégories), offres VOYAGEUR, agences et zones commerciales
          </p>
        </div>
        <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-lg">
          {(
            [
              ['providers', 'Prestataires'],
              ['conventions', 'Conventions'],
              ['offers', 'Catalogue & Offres'],
              ['wilayas', '58 Wilayas'],
              ['agencies', 'Agences & Guichets'],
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

      {tab === 'providers' && (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
          <form onSubmit={handleCreateProvider} className="bg-white border border-slate-200 rounded-lg p-5 space-y-3">
            <h3 className="text-sm font-bold text-[#0B1F3A]">Nouveau prestataire conventionné</h3>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Dénomination</label>
              <input
                type="text"
                required
                placeholder="Ex. Oran Nautique Pro"
                value={pName}
                onChange={(e) => setPName(e.target.value)}
                className="w-full px-3 py-1.5 text-xs border border-slate-300 rounded-lg"
              />
            </div>
            <div className="grid grid-cols-2 gap-2">
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Wilaya</label>
                <select
                  value={pWilaya}
                  onChange={(e) => setPWilaya(e.target.value)}
                  className="w-full px-2 py-1.5 text-xs border border-slate-300 rounded-lg bg-white"
                >
                  {ALL_58_WILAYAS.map((w) => (
                    <option key={w.code} value={w.code}>
                      {w.code} — {w.name}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Commune</label>
                <input
                  type="text"
                  value={pCommune}
                  onChange={(e) => setPCommune(e.target.value)}
                  className="w-full px-3 py-1.5 text-xs border border-slate-300 rounded-lg"
                />
              </div>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Catégorie (20 filières)</label>
              <select
                value={pCategory}
                onChange={(e) => setPCategory(e.target.value)}
                className="w-full px-2 py-1.5 text-xs border border-slate-300 rounded-lg bg-white"
              >
                {TOURISM_CATEGORIES.map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </select>
            </div>
            <div className="grid grid-cols-2 gap-2">
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Responsable</label>
                <input
                  type="text"
                  value={pContact}
                  onChange={(e) => setPContact(e.target.value)}
                  className="w-full px-3 py-1.5 text-xs border border-slate-300 rounded-lg"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Commission (%)</label>
                <input
                  type="number"
                  min={0}
                  max={60}
                  value={pCommRate}
                  onChange={(e) => setPCommRate(e.target.value)}
                  className="w-full px-3 py-1.5 text-xs border border-slate-300 rounded-lg"
                />
              </div>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Téléphone</label>
              <input
                type="text"
                value={pPhone}
                onChange={(e) => setPPhone(e.target.value)}
                className="w-full px-3 py-1.5 text-xs border border-slate-300 rounded-lg"
              />
            </div>
            <div className="pt-2 border-t border-slate-100 space-y-2">
              <p className="text-[11px] font-semibold text-slate-600">Compte Smart Caisse Prestataire (optionnel)</p>
              <div className="grid grid-cols-2 gap-2">
                <input
                  type="text"
                  placeholder="Identifiant pro"
                  value={pPortalUser}
                  onChange={(e) => setPPortalUser(e.target.value)}
                  className="w-full px-2.5 py-1.5 text-xs border border-slate-300 rounded-lg"
                />
                <input
                  type="password"
                  placeholder="Mot de passe"
                  value={pPortalPass}
                  onChange={(e) => setPPortalPass(e.target.value)}
                  className="w-full px-2.5 py-1.5 text-xs border border-slate-300 rounded-lg"
                />
              </div>
            </div>
            <button
              type="submit"
              className="w-full py-2 px-4 bg-[#0B1F3A] text-white text-xs font-medium rounded-lg hover:bg-[#132D52]"
            >
              Enregistrer le prestataire
            </button>
          </form>

          <div className="lg:col-span-2 bg-white border border-slate-200 rounded-lg overflow-hidden">
            <div className="px-5 py-3.5 border-b border-slate-200 flex justify-between items-center">
              <h3 className="text-sm font-bold text-[#0B1F3A]">Répertoire des prestataires ({providers.length})</h3>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-xs text-left">
                <thead className="bg-slate-50 text-slate-600 border-b border-slate-200">
                  <tr>
                    <th className="py-2.5 px-3">Code</th>
                    <th className="py-2.5 px-3">Dénomination</th>
                    <th className="py-2.5 px-3">Wilaya / Catégorie</th>
                    <th className="py-2.5 px-3 text-right">Comm.</th>
                    <th className="py-2.5 px-3 text-right">Dû exigible</th>
                    <th className="py-2.5 px-3">Conformité</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {providers.map((p) => (
                    <tr key={String(p.id)} className="hover:bg-slate-50">
                      <td className="py-2.5 px-3 font-mono text-[#0B1F3A]">{String(p.code)}</td>
                      <td className="py-2.5 px-3">
                        <p className="font-semibold text-slate-900">{String(p.name)}</p>
                        <p className="text-[11px] text-slate-500">
                          {String(p.contact_name)} · {String(p.phone)}
                          {p.portal_username ? ` · Compte : ${String(p.portal_username)}` : ''}
                        </p>
                      </td>
                      <td className="py-2.5 px-3 text-slate-600">
                        {String(p.wilaya_code)} {String(p.wilaya_name)} · {String(p.category)}
                      </td>
                      <td className="py-2.5 px-3 text-right font-mono tabular-nums">{String(p.commission_rate)}%</td>
                      <td className="py-2.5 px-3 text-right font-mono tabular-nums text-amber-700 font-semibold">
                        {formatDzd(Number(p.outstandingDebtDzd || 0))}
                      </td>
                      <td className="py-2.5 px-3 font-medium text-emerald-700">{String(p.compliance_status)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {tab === 'conventions' && (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
          <form onSubmit={handleCreateConvention} className="bg-white border border-slate-200 rounded-lg p-5 space-y-3">
            <h3 className="text-sm font-bold text-[#0B1F3A]">Nouvelle convention partenaire</h3>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Prestataire</label>
              <select
                value={cProviderId}
                onChange={(e) => setCProviderId(e.target.value)}
                className="w-full px-3 py-1.5 text-xs border border-slate-300 rounded-lg bg-white"
              >
                {providers.map((p) => (
                  <option key={String(p.id)} value={String(p.id)}>
                    {String(p.name)} ({String(p.wilaya_code)})
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Intitulé de la convention</label>
              <input
                type="text"
                required
                placeholder="Convention annuelle d’exploitation"
                value={cTitle}
                onChange={(e) => setCTitle(e.target.value)}
                className="w-full px-3 py-1.5 text-xs border border-slate-300 rounded-lg"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Commission négociée (%)</label>
              <input
                type="number"
                min={0}
                max={60}
                value={cRate}
                onChange={(e) => setCRate(e.target.value)}
                className="w-full px-3 py-1.5 text-xs border border-slate-300 rounded-lg"
              />
            </div>
            <button type="submit" className="w-full py-2 px-4 bg-[#0B1F3A] text-white text-xs font-medium rounded-lg">
              Signer et archiver la convention
            </button>
          </form>

          <div className="lg:col-span-2 bg-white border border-slate-200 rounded-lg overflow-hidden">
            <table className="w-full text-xs text-left">
              <thead className="bg-slate-50 text-slate-600 border-b border-slate-200">
                <tr>
                  <th className="py-2.5 px-4">Référence</th>
                  <th className="py-2.5 px-4">Prestataire</th>
                  <th className="py-2.5 px-4">Intitulé</th>
                  <th className="py-2.5 px-4 text-right">Commission</th>
                  <th className="py-2.5 px-4">Validité</th>
                  <th className="py-2.5 px-4">Statut</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {conventions.map((c) => (
                  <tr key={String(c.id)}>
                    <td className="py-2.5 px-4 font-mono text-[#0B1F3A]">{String(c.reference)}</td>
                    <td className="py-2.5 px-4 font-medium">{String(c.provider_name)}</td>
                    <td className="py-2.5 px-4 text-slate-600">{String(c.title)}</td>
                    <td className="py-2.5 px-4 text-right font-mono tabular-nums">{String(c.commission_rate)}%</td>
                    <td className="py-2.5 px-4 text-slate-500">{String(c.start_date)} → {String(c.end_date)}</td>
                    <td className="py-2.5 px-4 font-medium text-emerald-700">{String(c.status)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {tab === 'offers' && (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
          <form onSubmit={handleCreateOffer} className="bg-white border border-slate-200 rounded-lg p-5 space-y-3">
            <h3 className="text-sm font-bold text-[#0B1F3A]">Créer et publier une offre VOYAGEUR</h3>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Prestataire</label>
              <select
                value={oProviderId}
                onChange={(e) => setOProviderId(e.target.value)}
                className="w-full px-3 py-1.5 text-xs border border-slate-300 rounded-lg bg-white"
              >
                {providers.map((p) => (
                  <option key={String(p.id)} value={String(p.id)}>
                    {String(p.name)} ({String(p.wilaya_code)})
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Titre de l’expérience</label>
              <input
                type="text"
                required
                placeholder="Session Jet-Ski 30 min"
                value={oTitle}
                onChange={(e) => setOTitle(e.target.value)}
                className="w-full px-3 py-1.5 text-xs border border-slate-300 rounded-lg"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Catégorie</label>
              <select
                value={oCategory}
                onChange={(e) => setOCategory(e.target.value)}
                className="w-full px-3 py-1.5 text-xs border border-slate-300 rounded-lg bg-white"
              >
                {TOURISM_CATEGORIES.map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </select>
            </div>
            <div className="grid grid-cols-2 gap-2">
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Tarif (DA / Unités)</label>
                <input
                  type="number"
                  required
                  value={oPrice}
                  onChange={(e) => setOPrice(e.target.value)}
                  className="w-full px-3 py-1.5 text-xs border border-slate-300 rounded-lg"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Durée</label>
                <input
                  type="text"
                  value={oDuration}
                  onChange={(e) => setODuration(e.target.value)}
                  className="w-full px-3 py-1.5 text-xs border border-slate-300 rounded-lg"
                />
              </div>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Description</label>
              <textarea
                rows={2}
                value={oDesc}
                onChange={(e) => setODesc(e.target.value)}
                className="w-full px-3 py-1.5 text-xs border border-slate-300 rounded-lg"
              />
            </div>
            <button type="submit" className="w-full py-2 px-4 bg-[#0B1F3A] text-white text-xs font-medium rounded-lg">
              Publier dans VOYAGEUR
            </button>
          </form>

          <div className="lg:col-span-2 bg-white border border-slate-200 rounded-lg overflow-hidden">
            <table className="w-full text-xs text-left">
              <thead className="bg-slate-50 text-slate-600 border-b border-slate-200">
                <tr>
                  <th className="py-2.5 px-3">Code</th>
                  <th className="py-2.5 px-3">Offre</th>
                  <th className="py-2.5 px-3">Wilaya / Catégorie</th>
                  <th className="py-2.5 px-3 text-right">Tarif</th>
                  <th className="py-2.5 px-3 text-right">Places</th>
                  <th className="py-2.5 px-3">VOYAGEUR</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {offers.map((o) => (
                  <tr key={String(o.id)}>
                    <td className="py-2.5 px-3 font-mono text-[#0B1F3A]">{String(o.code)}</td>
                    <td className="py-2.5 px-3">
                      <p className="font-semibold text-slate-900">{String(o.title)}</p>
                      <p className="text-[11px] text-slate-500">{String(o.provider_name)}</p>
                    </td>
                    <td className="py-2.5 px-3 text-slate-600">
                      {String(o.wilaya_code)} {String(o.wilaya_name)} · {String(o.category)}
                    </td>
                    <td className="py-2.5 px-3 text-right font-mono tabular-nums font-semibold">
                      {formatDzd(Number(o.price_dzd))}
                    </td>
                    <td className="py-2.5 px-3 text-right font-mono tabular-nums">{String(o.available_slots)}</td>
                    <td className="py-2.5 px-3">
                      <button
                        type="button"
                        onClick={() => void togglePublish(Number(o.id), Number(o.is_published))}
                        className={`text-xs font-medium underline ${
                          o.is_published ? 'text-emerald-700' : 'text-slate-500'
                        }`}
                      >
                        {o.is_published ? 'Publiée' : 'Masquée'}
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {tab === 'wilayas' && (
        <div className="bg-white border border-slate-200 rounded-lg overflow-hidden">
          <div className="px-5 py-3.5 border-b border-slate-200 flex justify-between items-center">
            <h3 className="text-sm font-bold text-[#0B1F3A]">Couverture Territoriale — Les 58 Wilayas d’Algérie</h3>
            <span className="text-xs text-slate-500">Déploiement progressif depuis Mostaganem sans obligation d’agences physiques partout</span>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 divide-y sm:divide-y-0 sm:gap-px bg-slate-200">
            {wilayas.map((w) => (
              <div key={String(w.code)} className="bg-white p-3.5 flex items-center justify-between text-xs">
                <div>
                  <p className="font-semibold text-slate-900">
                    <span className="font-mono text-[#0B1F3A] mr-1.5">{String(w.code)}</span>
                    {String(w.name)}
                  </p>
                  <p className="text-[11px] text-slate-500 mt-0.5">
                    {String(w.region)} · {String(w.providers_count)} prest. · {String(w.offers_count)} offres
                  </p>
                </div>
                <span
                  className={`text-[11px] font-medium ${
                    w.network_status === 'SIEGE_ACTIF'
                      ? 'text-[#B8860B]'
                      : w.network_status === 'ACTIVE'
                      ? 'text-emerald-700'
                      : 'text-slate-400'
                  }`}
                >
                  {String(w.network_status).replace(/_/g, ' ')}
                </span>
              </div>
            ))}
          </div>
        </div>
      )}

      {tab === 'agencies' && (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
          <form onSubmit={handleCreateAgency} className="bg-white border border-slate-200 rounded-lg p-5 space-y-3">
            <h3 className="text-sm font-bold text-[#0B1F3A]">Nouvelle agence, guichet ou zone</h3>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Nom de l’entité</label>
              <input
                type="text"
                required
                value={agName}
                onChange={(e) => setAgName(e.target.value)}
                className="w-full px-3 py-1.5 text-xs border border-slate-300 rounded-lg"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Type territorial</label>
              <select
                value={agType}
                onChange={(e) => setAgType(e.target.value)}
                className="w-full px-3 py-1.5 text-xs border border-slate-300 rounded-lg bg-white"
              >
                <option value="AGENCE_PHYSIQUE">Agence physique SILAT</option>
                <option value="GUICHET">Guichet commercial</option>
                <option value="EQUIPE_COMMERCIALE">Équipe commerciale terrain</option>
                <option value="ZONE_COMMERCIALISATION">Zone de commercialisation (sans agence)</option>
              </select>
            </div>
            <div className="grid grid-cols-2 gap-2">
              <select
                value={agWilaya}
                onChange={(e) => setAgWilaya(e.target.value)}
                className="w-full px-2 py-1.5 text-xs border border-slate-300 rounded-lg bg-white"
              >
                {ALL_58_WILAYAS.map((w) => (
                  <option key={w.code} value={w.code}>
                    {w.code} — {w.name}
                  </option>
                ))}
              </select>
              <input
                type="text"
                placeholder="Commune"
                value={agCommune}
                onChange={(e) => setAgCommune(e.target.value)}
                className="w-full px-3 py-1.5 text-xs border border-slate-300 rounded-lg"
              />
            </div>
            <input
              type="text"
              placeholder="Responsable"
              value={agManager}
              onChange={(e) => setAgManager(e.target.value)}
              className="w-full px-3 py-1.5 text-xs border border-slate-300 rounded-lg"
            />
            <button type="submit" className="w-full py-2 px-4 bg-[#0B1F3A] text-white text-xs font-medium rounded-lg">
              Créer l’entité territoriale
            </button>
          </form>

          <div className="lg:col-span-2 bg-white border border-slate-200 rounded-lg overflow-hidden">
            <table className="w-full text-xs text-left">
              <thead className="bg-slate-50 text-slate-600 border-b border-slate-200">
                <tr>
                  <th className="py-2.5 px-4">Code</th>
                  <th className="py-2.5 px-4">Désignation</th>
                  <th className="py-2.5 px-4">Type</th>
                  <th className="py-2.5 px-4">Wilaya</th>
                  <th className="py-2.5 px-4">Responsable</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {agencies.map((a) => (
                  <tr key={String(a.id)}>
                    <td className="py-2.5 px-4 font-mono text-[#0B1F3A]">{String(a.code)}</td>
                    <td className="py-2.5 px-4 font-medium">{String(a.name)}</td>
                    <td className="py-2.5 px-4 text-slate-600">{String(a.type)}</td>
                    <td className="py-2.5 px-4 text-slate-600">{String(a.wilaya_code)} {String(a.wilaya_name)}</td>
                    <td className="py-2.5 px-4 text-slate-600">{String(a.manager_name)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
}
