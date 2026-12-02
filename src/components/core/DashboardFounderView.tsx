import { useCallback, useEffect, useState } from 'react';
import { Play, RefreshCw } from 'lucide-react';
import { apiFetch } from '../../lib/api.ts';
import type { FinancialSummary } from '../../shared/finance.ts';
import { ALL_58_WILAYAS, TOURISM_CATEGORIES, formatDzd } from '../../shared/wilayas.ts';

interface DashboardPayload {
  financial: FinancialSummary;
  todaySales: { count: number; total: number };
  counts: {
    reservationsCount: number;
    clientsCount: number;
    activeProvidersCount: number;
    publishedOffersCount: number;
    ticketsTotal: number;
    ticketsUsed: number;
    ticketsAvailable: number;
    anomaliesCount: number;
    activeWilayasCount: number;
  };
  filteredSalesCount: number;
  filteredTurnoverDzd: number;
  byWilaya: { code: string; name: string; network_status: string; providers_count: number; sales_count: number; turnover_dzd: number }[];
  byCategory: { category: string; sales_count: number; turnover_dzd: number; commissions_dzd: number }[];
  byAgency: { id: number; code: string; name: string; type: string; sales_count: number; turnover_dzd: number }[];
  recentSales: { id: number; reference: string; offer_title: string; provider_name: string; wilaya_code: string; gross_amount_dzd: number; commission_amount_dzd: number; payment_channel: string; status: string; created_at: string }[];
}

export function DashboardFounderView({ section }: { section: 'dashboard' | 'direction' | 'stats' }) {
  const [data, setData] = useState<DashboardPayload | null>(null);
  const [period, setPeriod] = useState('all');
  const [wilaya, setWilaya] = useState('');
  const [category, setCategory] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [scenarioRunning, setScenarioRunning] = useState(false);
  const [scenarioTimeline, setScenarioTimeline] = useState<
    { step: number; label: string; detail: string }[]
  >([]);
  const [providerUserCreated, setProviderUserCreated] = useState('');

  const loadDashboard = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const qs = new URLSearchParams();
      if (period !== 'all') qs.set('period', period);
      if (wilaya) qs.set('wilaya', wilaya);
      if (category) qs.set('category', category);
      const res = await apiFetch<DashboardPayload>(`/api/core/dashboard?${qs.toString()}`);
      setData(res);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setLoading(false);
    }
  }, [period, wilaya, category]);

  useEffect(() => {
    void loadDashboard();
  }, [loadDashboard]);

  async function run18StepScenario() {
    setScenarioRunning(true);
    setError('');
    try {
      const res = await apiFetch<{
        ok: boolean;
        timeline: { step: number; label: string; detail: string }[];
        providerUsername: string;
      }>('/api/core/scenario/run-oran-18-steps', {
        method: 'POST',
        body: JSON.stringify({}),
      });
      setScenarioTimeline(res.timeline);
      setProviderUserCreated(res.providerUsername);
      await loadDashboard();
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setScenarioRunning(false);
    }
  }

  if (loading && !data) {
    return <div className="p-8 text-sm text-slate-500">Chargement des données nationales...</div>;
  }

  const f = data?.financial;
  const c = data?.counts;
  const maxWilayaTurnover = Math.max(1, ...(data?.byWilaya.map((w) => w.turnover_dzd) || [1]));
  const maxCatTurnover = Math.max(1, ...(data?.byCategory.map((cat) => cat.turnover_dzd) || [1]));

  return (
    <div className="space-y-6">
      {/* Header & Filters */}
      <div className="flex flex-wrap items-end justify-between gap-4 pb-4 border-b border-slate-200">
        <div>
          <h2 className="text-xl font-bold text-[#0B1F3A]">
            {section === 'direction'
              ? 'Direction générale & Pilotage national'
              : section === 'stats'
              ? 'Statistiques commerciales nationales'
              : 'Tableau de bord du Fondateur — Abdelaaziz Bendjebour'}
          </h2>
          <p className="text-xs text-slate-500 mt-1">
            Siège Mostaganem · {c?.activeWilayasCount ?? 0} / 58 wilayas actives · Séparation stricte Trésorerie / Passif Unités / Dettes Prestataires
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <select
            aria-label="Filtrer par période"
            value={period}
            onChange={(e) => setPeriod(e.target.value)}
            className="px-3 py-1.5 text-xs bg-white border border-slate-300 rounded-lg"
          >
            <option value="all">Toute la période</option>
            <option value="today">Aujourd’hui</option>
            <option value="month">Ce mois-ci</option>
          </select>
          <select
            aria-label="Filtrer par wilaya"
            value={wilaya}
            onChange={(e) => setWilaya(e.target.value)}
            className="px-3 py-1.5 text-xs bg-white border border-slate-300 rounded-lg"
          >
            <option value="">Toutes les wilayas (58)</option>
            {ALL_58_WILAYAS.map((w) => (
              <option key={w.code} value={w.code}>
                {w.code} — {w.name}
              </option>
            ))}
          </select>
          <select
            aria-label="Filtrer par catégorie"
            value={category}
            onChange={(e) => setCategory(e.target.value)}
            className="px-3 py-1.5 text-xs bg-white border border-slate-300 rounded-lg"
          >
            <option value="">Toutes catégories</option>
            {TOURISM_CATEGORIES.map((cat) => (
              <option key={cat} value={cat}>
                {cat}
              </option>
            ))}
          </select>
          <button
            type="button"
            onClick={() => void loadDashboard()}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium border border-slate-300 bg-white rounded-lg hover:bg-slate-50"
          >
            <RefreshCw className="w-3.5 h-3.5" />
            Actualiser
          </button>
        </div>
      </div>

      {error && (
        <div className="p-3 bg-red-50 border border-red-200 rounded-lg text-xs text-red-800">
          {error}
        </div>
      )}

      {/* Primary KPI Grid */}
      {f && c && (
        <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
          <div className="bg-white border border-slate-200 rounded-lg p-4">
            <p className="text-xs text-slate-500">Chiffre d’affaires brut</p>
            <p className="text-xl font-bold text-[#0B1F3A] mt-1 tabular-nums font-mono">
              {formatDzd(f.grossSalesDzd)}
            </p>
            <p className="text-[11px] text-slate-500 mt-1 tabular-nums">
              Aujourd’hui : {formatDzd(data?.todaySales.total ?? 0)} ({data?.todaySales.count ?? 0} ventes)
            </p>
          </div>

          <div className="bg-white border border-slate-200 rounded-lg p-4">
            <p className="text-xs text-slate-500">Commissions SILAT acquises</p>
            <p className="text-xl font-bold text-emerald-700 mt-1 tabular-nums font-mono">
              {formatDzd(f.commissionsEarnedDzd)}
            </p>
            <p className="text-[11px] text-slate-500 mt-1 tabular-nums">
              Résultat net : {formatDzd(f.netOperatingResultDzd)}
            </p>
          </div>

          <div className="bg-white border border-slate-200 rounded-lg p-4">
            <p className="text-xs text-slate-500">Trésorerie nette réelle</p>
            <p className="text-xl font-bold text-[#0B1F3A] mt-1 tabular-nums font-mono">
              {formatDzd(f.cashTreasuryNetDzd)}
            </p>
            <p className="text-[11px] text-slate-500 mt-1 tabular-nums">
              Espèces : {formatDzd(f.cashCollectedDzd)} · Élec : {formatDzd(f.electronicCollectedDzd)}
            </p>
          </div>

          <div className="bg-white border border-slate-200 rounded-lg p-4">
            <p className="text-xs text-slate-500">Dettes prestataires exigibles</p>
            <p className="text-xl font-bold text-amber-700 mt-1 tabular-nums font-mono">
              {formatDzd(f.providerDebtsOutstandingDzd)}
            </p>
            <p className="text-[11px] text-slate-500 mt-1 tabular-nums">
              Réglé : {formatDzd(f.providerSettlementsPaidDzd)}
            </p>
          </div>

          <div className="bg-white border border-slate-200 rounded-lg p-4">
            <p className="text-xs text-slate-500">Passif Unités VOYAGEUR</p>
            <p className="text-lg font-bold text-[#0B1F3A] mt-1 tabular-nums font-mono">
              {f.unitsLiabilityOutstandingDzd.toLocaleString('fr-FR')} U
            </p>
            <p className="text-[11px] text-slate-500 mt-1 tabular-nums">
              Émises : {f.unitsIssuedDzd.toLocaleString('fr-FR')} · Consommées : {f.unitsConsumedDzd.toLocaleString('fr-FR')}
            </p>
          </div>

          <div className="bg-white border border-slate-200 rounded-lg p-4">
            <p className="text-xs text-slate-500">Billets QR générés / utilisés</p>
            <p className="text-lg font-bold text-[#0B1F3A] mt-1 tabular-nums font-mono">
              {c.ticketsTotal} / {c.ticketsUsed}
            </p>
            <p className="text-[11px] text-slate-500 mt-1 tabular-nums">
              Disponibles : {c.ticketsAvailable} · Anomalies : {c.anomaliesCount}
            </p>
          </div>

          <div className="bg-white border border-slate-200 rounded-lg p-4">
            <p className="text-xs text-slate-500">Réseau & Offres</p>
            <p className="text-lg font-bold text-[#0B1F3A] mt-1 tabular-nums font-mono">
              {c.activeProvidersCount} prestataires
            </p>
            <p className="text-[11px] text-slate-500 mt-1 tabular-nums">
              {c.publishedOffersCount} offres publiées · {c.reservationsCount} réservations
            </p>
          </div>

          <div className="bg-white border border-slate-200 rounded-lg p-4">
            <p className="text-xs text-slate-500">Base Clients CRM</p>
            <p className="text-lg font-bold text-[#0B1F3A] mt-1 tabular-nums font-mono">
              {c.clientsCount} clients
            </p>
            <p className="text-[11px] text-slate-500 mt-1 tabular-nums">
              Filtre actif : {data?.filteredSalesCount ?? 0} ventes ({formatDzd(data?.filteredTurnoverDzd ?? 0)})
            </p>
          </div>
        </div>
      )}

      {/* Interactive 18-Step End-to-End Oran Scenario Runner */}
      <div className="bg-white border border-slate-200 rounded-lg p-5">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <h3 className="text-sm font-bold text-[#0B1F3A]">
              Scénario de démonstration complet (18 étapes) — Circuit Oran Jet-Ski
            </h3>
            <p className="text-xs text-slate-600 mt-1">
              Exécute en base SQLite persistante : création prestataire Oran, convention, compte pro, offre Jet-Ski 4 500 DA (15%), publication VOYAGEUR, client, recharge 5 000 unités, achat, billet QR, scan prestataire, commission 675 DA, dette 3 825 DA, règlement réel et bordereaux.
            </p>
          </div>
          <button
            type="button"
            disabled={scenarioRunning}
            onClick={() => void run18StepScenario()}
            className="inline-flex items-center gap-2 px-4 py-2 bg-[#B8860B] text-white text-xs font-semibold rounded-lg hover:bg-[#9A7209] disabled:opacity-50 whitespace-nowrap"
          >
            <Play className="w-3.5 h-3.5" />
            {scenarioRunning ? 'Exécution en cours...' : 'Exécuter le scénario 18 étapes'}
          </button>
        </div>

        {scenarioTimeline.length > 0 && (
          <div className="mt-4 pt-4 border-t border-slate-200">
            <p className="text-xs font-semibold text-emerald-700 mb-3">
              Scénario exécuté et persisté · Compte prestataire Oran créé : {providerUserCreated}
            </p>
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-2.5">
              {scenarioTimeline.map((item) => (
                <div
                  key={item.step}
                  className="p-2.5 bg-slate-50 rounded-md text-xs"
                >
                  <p className="font-semibold text-[#0B1F3A] tabular-nums">
                    {String(item.step).padStart(2, '0')}. {item.label}
                  </p>
                  <p className="text-slate-600 mt-0.5">{item.detail}</p>
                </div>
              ))}
            </div>
          </div>
        )}
      </div>

      {/* Charts: Activity by Wilaya & Performance by Category */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <div className="bg-white border border-slate-200 rounded-lg p-5">
          <h3 className="text-sm font-bold text-[#0B1F3A] mb-4">Activité par wilaya</h3>
          <div className="space-y-3">
            {data?.byWilaya.map((w) => {
              const pct = Math.max(4, Math.round((w.turnover_dzd / maxWilayaTurnover) * 100));
              return (
                <div key={w.code} className="space-y-1">
                  <div className="flex justify-between text-xs">
                    <span className="font-medium text-slate-800">
                      {w.code} — {w.name} · {w.providers_count} prest. · {w.sales_count} ventes
                    </span>
                    <span className="font-mono tabular-nums text-[#0B1F3A] font-semibold">
                      {formatDzd(w.turnover_dzd)}
                    </span>
                  </div>
                  <div className="h-2 bg-slate-100 rounded-full overflow-hidden">
                    <div
                      className="h-full bg-[#0B1F3A] rounded-full"
                      style={{ width: `${w.turnover_dzd > 0 ? pct : 0}%` }}
                    />
                  </div>
                </div>
              );
            })}
          </div>
        </div>

        <div className="bg-white border border-slate-200 rounded-lg p-5">
          <h3 className="text-sm font-bold text-[#0B1F3A] mb-4">Performance par catégorie & guichets</h3>
          <div className="space-y-3 mb-6">
            {data?.byCategory.map((cat) => {
              const pct = Math.max(4, Math.round((cat.turnover_dzd / maxCatTurnover) * 100));
              return (
                <div key={cat.category} className="space-y-1">
                  <div className="flex justify-between text-xs">
                    <span className="font-medium text-slate-800">
                      {cat.category} · {cat.sales_count} ventes
                    </span>
                    <span className="font-mono tabular-nums text-emerald-700 font-semibold">
                      {formatDzd(cat.turnover_dzd)} (Comm. {formatDzd(cat.commissions_dzd)})
                    </span>
                  </div>
                  <div className="h-2 bg-slate-100 rounded-full overflow-hidden">
                    <div
                      className="h-full bg-[#B8860B] rounded-full"
                      style={{ width: `${cat.turnover_dzd > 0 ? pct : 0}%` }}
                    />
                  </div>
                </div>
              );
            })}
          </div>

          <h4 className="text-xs font-semibold text-slate-700 pt-3 border-t border-slate-200 mb-2">
            Performance agences & guichets
          </h4>
          <div className="divide-y divide-slate-100 text-xs">
            {data?.byAgency.map((ag) => (
              <div key={ag.id} className="py-2 flex justify-between items-center">
                <div>
                  <span className="font-medium text-slate-900">{ag.name}</span>
                  <span className="text-slate-500 ml-2">{ag.code} · {ag.sales_count} ventes</span>
                </div>
                <span className="font-mono tabular-nums font-semibold text-[#0B1F3A]">
                  {formatDzd(ag.turnover_dzd)}
                </span>
              </div>
            ))}
          </div>
        </div>
      </div>

      {/* Recent Sales Table */}
      <div className="bg-white border border-slate-200 rounded-lg overflow-hidden">
        <div className="px-5 py-3.5 border-b border-slate-200 flex items-center justify-between">
          <h3 className="text-sm font-bold text-[#0B1F3A]">Dernières opérations commerciales</h3>
          <span className="text-xs text-slate-500 tabular-nums">{data?.recentSales.length ?? 0} affichées</span>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-xs text-left">
            <thead className="bg-slate-50 text-slate-600 border-b border-slate-200">
              <tr>
                <th className="py-2.5 px-4 font-semibold">Référence</th>
                <th className="py-2.5 px-4 font-semibold">Prestation</th>
                <th className="py-2.5 px-4 font-semibold">Prestataire</th>
                <th className="py-2.5 px-4 font-semibold">Canal</th>
                <th className="py-2.5 px-4 font-semibold text-right">Montant brut</th>
                <th className="py-2.5 px-4 font-semibold text-right">Commission</th>
                <th className="py-2.5 px-4 font-semibold">Statut</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {data?.recentSales.length ? (
                data.recentSales.map((s) => (
                  <tr key={s.id} className="hover:bg-slate-50">
                    <td className="py-2.5 px-4 font-mono text-[#0B1F3A]">{s.reference}</td>
                    <td className="py-2.5 px-4 font-medium text-slate-900">{s.offer_title}</td>
                    <td className="py-2.5 px-4 text-slate-600">{s.provider_name} ({s.wilaya_code})</td>
                    <td className="py-2.5 px-4 text-slate-600">{s.payment_channel}</td>
                    <td className="py-2.5 px-4 text-right font-mono tabular-nums font-medium">
                      {formatDzd(s.gross_amount_dzd)}
                    </td>
                    <td className="py-2.5 px-4 text-right font-mono tabular-nums text-emerald-700">
                      {formatDzd(s.commission_amount_dzd)}
                    </td>
                    <td className="py-2.5 px-4 font-medium text-slate-700">{s.status}</td>
                  </tr>
                ))
              ) : (
                <tr>
                  <td colSpan={7} className="py-8 text-center text-slate-500">
                    Aucune vente enregistrée pour ces filtres. Utilisez Smart Caisse, VOYAGEUR ou le scénario 18 étapes ci-dessus.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
