import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { Download } from 'lucide-react';
import { apiFetch } from '../../lib/api.ts';
import type { RoleCode, RoleDefinition } from '../../shared/wilayas.ts';

type GovTab = 'users' | 'roles' | 'audit' | 'config';

export function GovernanceView({ initialTab = 'users' }: { initialTab?: GovTab }) {
  const [tab, setTab] = useState<GovTab>(initialTab);
  const [users, setUsers] = useState<Record<string, unknown>[]>([]);
  const [roles, setRoles] = useState<RoleDefinition[]>([]);
  const [logs, setLogs] = useState<Record<string, unknown>[]>([]);
  const [config, setConfig] = useState<{ key: string; value: string }[]>([]);
  const [cibStatus, setCibStatus] = useState<{ enabled: boolean; configured: boolean; statusMessage: string } | null>(null);
  const [envName, setEnvName] = useState('');
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  // Create user form
  const [uUsername, setUUsername] = useState('');
  const [uFullName, setUFullName] = useState('');
  const [uEmail, setUEmail] = useState('');
  const [uRole, setURole] = useState<RoleCode>('AGENT_GUICHET');
  const [uPassword, setUPassword] = useState('');

  useEffect(() => {
    setTab(initialTab);
  }, [initialTab]);

  const loadAll = useCallback(async () => {
    try {
      const [u, a, c] = await Promise.all([
        apiFetch<{ users: Record<string, unknown>[]; roles: RoleDefinition[] }>('/api/core/users'),
        apiFetch<{ logs: Record<string, unknown>[] }>('/api/core/audit'),
        apiFetch<{
          config: { key: string; value: string }[];
          environment: string;
          cibEdahabia: { enabled: boolean; configured: boolean; statusMessage: string };
        }>('/api/core/config'),
      ]);
      setUsers(u.users);
      setRoles(u.roles);
      setLogs(a.logs);
      setConfig(c.config);
      setEnvName(c.environment);
      setCibStatus(c.cibEdahabia);
    } catch (err) {
      setError((err as Error).message);
    }
  }, []);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  async function handleCreateUser(e: FormEvent) {
    e.preventDefault();
    setError('');
    setNotice('');
    try {
      await apiFetch('/api/core/users', {
        method: 'POST',
        body: JSON.stringify({
          username: uUsername,
          fullName: uFullName,
          email: uEmail,
          roleCode: uRole,
          agencyId: 1,
          password: uPassword,
        }),
      });
      setNotice(`Compte "${uUsername}" (${uRole}) créé avec mot de passe haché.`);
      setUUsername('');
      setUFullName('');
      setUEmail('');
      setUPassword('');
      await loadAll();
    } catch (err) {
      setError((err as Error).message);
    }
  }

  async function handleDownloadBackup() {
    const snap = await apiFetch<Record<string, unknown>>('/api/core/backup/export');
    const blob = new Blob([JSON.stringify(snap, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `silat-backup-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(url);
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4 pb-4 border-b border-slate-200">
        <div>
          <h2 className="text-xl font-bold text-[#0B1F3A]">Gouvernance, Rôles (14), Audit & Configuration</h2>
          <p className="text-xs text-slate-500 mt-1">
            Contrôle d’accès serveur, piste d’audit immuable, passerelle CIB/Edahabia et sauvegarde SQLite
          </p>
        </div>
        <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-lg">
          {(
            [
              ['users', 'Utilisateurs'],
              ['roles', 'Rôles & Permissions'],
              ['audit', 'Audit & Traçabilité'],
              ['config', 'Configuration & Sauvegarde'],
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

      {tab === 'users' && (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
          <form onSubmit={handleCreateUser} className="bg-white border border-slate-200 rounded-lg p-5 space-y-3">
            <h3 className="text-sm font-bold text-[#0B1F3A]">Créer un compte utilisateur</h3>
            <input
              type="text"
              required
              placeholder="Identifiant (ex. guichet.mosta)"
              value={uUsername}
              onChange={(e) => setUUsername(e.target.value)}
              className="w-full px-3 py-1.5 text-xs border border-slate-300 rounded-lg"
            />
            <input
              type="text"
              required
              placeholder="Nom complet"
              value={uFullName}
              onChange={(e) => setUFullName(e.target.value)}
              className="w-full px-3 py-1.5 text-xs border border-slate-300 rounded-lg"
            />
            <input
              type="email"
              required
              placeholder="Email"
              value={uEmail}
              onChange={(e) => setUEmail(e.target.value)}
              className="w-full px-3 py-1.5 text-xs border border-slate-300 rounded-lg"
            />
            <select
              value={uRole}
              onChange={(e) => setURole(e.target.value as RoleCode)}
              className="w-full px-3 py-1.5 text-xs border border-slate-300 rounded-lg bg-white"
            >
              {roles.map((r) => (
                <option key={r.code} value={r.code}>
                  {r.label}
                </option>
              ))}
            </select>
            <input
              type="password"
              required
              minLength={6}
              placeholder="Mot de passe (6+ car.)"
              value={uPassword}
              onChange={(e) => setUPassword(e.target.value)}
              className="w-full px-3 py-1.5 text-xs border border-slate-300 rounded-lg"
            />
            <button type="submit" className="w-full py-2 px-4 bg-[#0B1F3A] text-white text-xs font-medium rounded-lg">
              Créer le compte sécurisé
            </button>
          </form>

          <div className="lg:col-span-2 bg-white border border-slate-200 rounded-lg overflow-hidden">
            <table className="w-full text-xs text-left">
              <thead className="bg-slate-50 text-slate-600 border-b border-slate-200">
                <tr>
                  <th className="py-2.5 px-3">Identifiant</th>
                  <th className="py-2.5 px-3">Nom complet</th>
                  <th className="py-2.5 px-3">Rôle</th>
                  <th className="py-2.5 px-3">Rattachement</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {users.map((u) => (
                  <tr key={String(u.id)}>
                    <td className="py-2.5 px-3 font-mono text-[#0B1F3A]">{String(u.username)}</td>
                    <td className="py-2.5 px-3 font-medium">{String(u.full_name)}</td>
                    <td className="py-2.5 px-3">{String(u.role_code)}</td>
                    <td className="py-2.5 px-3 text-slate-500">
                      {String(u.provider_name || u.agency_name || 'Client VOYAGEUR')}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {tab === 'roles' && (
        <div className="bg-white border border-slate-200 rounded-lg overflow-hidden">
          <table className="w-full text-xs text-left">
            <thead className="bg-slate-50 text-slate-600 border-b border-slate-200">
              <tr>
                <th className="py-2.5 px-4">Code Rôle</th>
                <th className="py-2.5 px-4">Intitulé</th>
                <th className="py-2.5 px-4">Périmètre</th>
                <th className="py-2.5 px-4">Permissions serveur</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {roles.map((r) => (
                <tr key={r.code}>
                  <td className="py-2.5 px-4 font-mono text-[#0B1F3A]">{r.code}</td>
                  <td className="py-2.5 px-4 font-semibold">{r.label}</td>
                  <td className="py-2.5 px-4 text-slate-600">{r.scope}</td>
                  <td className="py-2.5 px-4 font-mono text-[11px] text-slate-500">{r.permissions.join(', ')}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {tab === 'audit' && (
        <div className="bg-white border border-slate-200 rounded-lg overflow-hidden">
          <table className="w-full text-xs text-left">
            <thead className="bg-slate-50 text-slate-600 border-b border-slate-200">
              <tr>
                <th className="py-2.5 px-3">Horodatage</th>
                <th className="py-2.5 px-3">Acteur</th>
                <th className="py-2.5 px-3">Action</th>
                <th className="py-2.5 px-3">Cible</th>
                <th className="py-2.5 px-3">Détails</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {logs.map((l) => (
                <tr key={String(l.id)}>
                  <td className="py-2 px-3 font-mono text-slate-500">{String(l.created_at)}</td>
                  <td className="py-2 px-3">{String(l.actor_name)} ({String(l.actor_role)})</td>
                  <td className="py-2 px-3 font-semibold text-[#0B1F3A]">{String(l.action)}</td>
                  <td className="py-2 px-3 font-mono">{String(l.target_type)}#{String(l.target_id)}</td>
                  <td className="py-2 px-3 font-mono text-[11px] text-slate-500 max-w-xs truncate">{String(l.details_json)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {tab === 'config' && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          <div className="bg-white border border-slate-200 rounded-lg p-5 space-y-3">
            <h3 className="text-sm font-bold text-[#0B1F3A]">Paramètres généraux & Passerelle CIB/Edahabia</h3>
            <p className="text-xs text-slate-600">Environnement actif : <span className="font-mono font-semibold">{envName}</span></p>
            {cibStatus && (
              <div className="p-3 bg-amber-50 border border-amber-200 rounded-lg text-xs text-amber-900">
                <p className="font-semibold">Statut CIB / Edahabia : {cibStatus.configured ? 'Actif' : 'Désactivé (en attente)'}</p>
                <p className="mt-1">{cibStatus.statusMessage}</p>
              </div>
            )}
            <div className="divide-y divide-slate-100 text-xs pt-2">
              {config.map((c) => (
                <div key={c.key} className="py-2 flex justify-between gap-4">
                  <span className="font-mono text-slate-500">{c.key}</span>
                  <span className="font-medium text-right text-slate-900">{c.value}</span>
                </div>
              ))}
            </div>
          </div>

          <div className="bg-white border border-slate-200 rounded-lg p-5 space-y-4">
            <h3 className="text-sm font-bold text-[#0B1F3A]">Sauvegarde & Exportation de la base SQLite</h3>
            <p className="text-xs text-slate-600 leading-relaxed">
              Exportez l’intégralité des données commerciales, financières, prestataires, billets QR et écritures d’audit de SILAT AL DJAZAÏR au format JSON horodaté pour archivage externe.
            </p>
            <button
              type="button"
              onClick={() => void handleDownloadBackup()}
              className="inline-flex items-center gap-2 px-4 py-2 bg-[#0B1F3A] text-white text-xs font-semibold rounded-lg"
            >
              <Download className="w-4 h-4" />
              Télécharger une sauvegarde complète (JSON)
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
