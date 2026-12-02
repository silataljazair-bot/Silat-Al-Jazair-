import { useState, type FormEvent } from 'react';
import { Lock, ShieldCheck, UserPlus } from 'lucide-react';
import { apiFetch, setAuthToken, type SessionUser } from '../lib/api.ts';
import { ALL_58_WILAYAS } from '../shared/wilayas.ts';

interface AuthGateProps {
  founderClaimed: boolean;
  envPasscodeConfigured: boolean;
  onAuthenticated: (user: SessionUser) => void;
  onBrowseVoyageurPublic?: () => void;
}

export function AuthGate({
  founderClaimed,
  envPasscodeConfigured,
  onAuthenticated,
  onBrowseVoyageurPublic,
}: AuthGateProps) {
  const [mode, setMode] = useState<'bootstrap' | 'login' | 'register_voyageur'>(
    founderClaimed ? 'login' : 'bootstrap'
  );
  const [identifier, setIdentifier] = useState('');
  const [password, setPassword] = useState('');
  const [fullName, setFullName] = useState('Abdelaaziz Bendjebour');
  const [email, setEmail] = useState('fondateur@silat-aldjazair.dz');
  const [phone, setPhone] = useState('0550 00 00 00');
  const [wilayaCode, setWilayaCode] = useState('27');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  async function handleBootstrap(e: FormEvent) {
    e.preventDefault();
    setError('');
    setLoading(true);
    try {
      const res = await apiFetch<{ token: string; user: SessionUser }>(
        '/api/auth/bootstrap-founder',
        {
          method: 'POST',
          body: JSON.stringify({ fullName, email, password }),
        }
      );
      setAuthToken(res.token);
      onAuthenticated(res.user);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setLoading(false);
    }
  }

  async function handleLogin(e: FormEvent) {
    e.preventDefault();
    setError('');
    setLoading(true);
    try {
      const res = await apiFetch<{ token: string; user: SessionUser }>('/api/auth/login', {
        method: 'POST',
        body: JSON.stringify({ identifier, password }),
      });
      setAuthToken(res.token);
      onAuthenticated(res.user);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setLoading(false);
    }
  }

  async function handleRegisterVoyageur(e: FormEvent) {
    e.preventDefault();
    setError('');
    setLoading(true);
    try {
      const res = await apiFetch<{ token: string; user: SessionUser }>(
        '/api/auth/register-voyageur',
        {
          method: 'POST',
          body: JSON.stringify({
            fullName: fullName === 'Abdelaaziz Bendjebour' ? '' : fullName,
            email,
            phone,
            wilayaCode,
            password,
          }),
        }
      );
      setAuthToken(res.token);
      onAuthenticated(res.user);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="min-h-screen bg-slate-50 flex flex-col lg:flex-row">
      {/* Left Brand Editorial Panel */}
      <div className="lg:w-1/2 bg-[#0B1F3A] text-white p-8 lg:p-14 flex flex-col justify-between relative overflow-hidden">
        <div className="relative z-10">
          <p className="text-xs tracking-widest uppercase text-[#D4AF37] font-semibold">
            Opérateur Touristique National Privé · Algérie
          </p>
          <h1 className="text-3xl lg:text-4xl font-bold mt-3 tracking-tight leading-tight max-w-lg">
            SILAT AL DJAZAÏR
          </h1>
          <p className="text-slate-300 mt-4 max-w-md text-sm leading-relaxed">
            Système nerveux d’exploitation SILAT CORE, terminal Smart Caisse et plateforme
            VOYAGEUR. Siège opérationnel à Mostaganem avec déploiement progressif sur les
            58 wilayas.
          </p>
        </div>

        <div className="relative z-10 my-8 rounded-xl overflow-hidden border border-white/15">
          <img
            src="/src/assets/images/hero_mostaganem_coast_1796242819475.jpg"
            alt="Côte méditerranéenne de Mostaganem, base opérationnelle de SILAT AL DJAZAÏR"
            className="w-full h-56 object-cover"
            referrerPolicy="no-referrer"
          />
        </div>

        <div className="relative z-10 grid grid-cols-3 gap-6 pt-6 border-t border-white/15 text-xs">
          <div>
            <p className="text-slate-400">Base opérationnelle</p>
            <p className="font-semibold text-white mt-0.5">Mostaganem (27)</p>
          </div>
          <div>
            <p className="text-slate-400">Couverture cible</p>
            <p className="font-semibold text-white mt-0.5">58 Wilayas</p>
          </div>
          <div>
            <p className="text-slate-400">Fondateur</p>
            <p className="font-semibold text-white mt-0.5">Abdelaaziz Bendjebour</p>
          </div>
        </div>
      </div>

      {/* Right Authentication Form Panel */}
      <div className="lg:w-1/2 flex items-center justify-center p-6 lg:p-12">
        <div className="w-full max-w-md bg-white border border-slate-200 rounded-xl p-8">
          <div className="flex items-center gap-2 p-1 bg-slate-100 rounded-lg mb-6">
            {!founderClaimed && (
              <button
                type="button"
                onClick={() => {
                  setError('');
                  setMode('bootstrap');
                }}
                className={`flex-1 py-2 px-3 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                  mode === 'bootstrap'
                    ? 'bg-white text-[#0B1F3A] shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                Initialiser Fondateur
              </button>
            )}
            <button
              type="button"
              onClick={() => {
                setError('');
                setMode('login');
              }}
              className={`flex-1 py-2 px-3 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                mode === 'login'
                  ? 'bg-white text-[#0B1F3A] shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Connexion
            </button>
            <button
              type="button"
              onClick={() => {
                setError('');
                setMode('register_voyageur');
                if (fullName === 'Abdelaaziz Bendjebour') setFullName('');
                if (email === 'fondateur@silat-aldjazair.dz') setEmail('');
              }}
              className={`flex-1 py-2 px-3 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                mode === 'register_voyageur'
                  ? 'bg-white text-[#0B1F3A] shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Compte VOYAGEUR
            </button>
          </div>

          {error && (
            <div
              role="alert"
              className="mb-4 p-3 rounded-lg bg-red-50 border border-red-200 text-xs text-red-800"
            >
              {error}
            </div>
          )}

          {mode === 'bootstrap' && !founderClaimed && (
            <form onSubmit={handleBootstrap} className="space-y-4">
              <div className="flex items-center gap-2 text-[#0B1F3A]">
                <ShieldCheck className="w-5 h-5 text-[#B8860B]" />
                <h2 className="text-lg font-bold">Initialisation Fondateur (SUPER ADMIN)</h2>
              </div>
              <p className="text-xs text-slate-600 leading-relaxed">
                Premier démarrage : définissez votre mot de passe fondateur pour verrouiller
                l’accès SUPER ADMIN.{' '}
                {envPasscodeConfigured
                  ? 'Un mot de passe serveur est également configuré.'
                  : ''}
              </p>

              <div>
                <label htmlFor="boot-fullname" className="block text-xs font-medium text-slate-700 mb-1">
                  Fondateur et propriétaire
                </label>
                <input
                  id="boot-fullname"
                  type="text"
                  required
                  value={fullName}
                  onChange={(e) => setFullName(e.target.value)}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#0B1F3A]"
                />
              </div>

              <div>
                <label htmlFor="boot-email" className="block text-xs font-medium text-slate-700 mb-1">
                  Email professionnel
                </label>
                <input
                  id="boot-email"
                  type="email"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#0B1F3A]"
                />
              </div>

              <div>
                <label htmlFor="boot-password" className="block text-xs font-medium text-slate-700 mb-1">
                  Mot de passe Fondateur (6 caractères minimum)
                </label>
                <input
                  id="boot-password"
                  type="password"
                  required
                  minLength={6}
                  placeholder="Choisir votre mot de passe sécurisé"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#0B1F3A]"
                />
              </div>

              <button
                type="submit"
                disabled={loading}
                className="w-full py-2.5 px-4 bg-[#0B1F3A] text-white text-sm font-medium rounded-lg hover:bg-[#132D52] disabled:opacity-50"
              >
                {loading ? 'Initialisation...' : 'Activer SILAT CORE'}
              </button>
            </form>
          )}

          {mode === 'login' && (
            <form onSubmit={handleLogin} className="space-y-4">
              <div className="flex items-center gap-2 text-[#0B1F3A]">
                <Lock className="w-5 h-5 text-[#B8860B]" />
                <h2 className="text-lg font-bold">Accès SILAT CORE · Caisse · VOYAGEUR</h2>
              </div>
              <p className="text-xs text-slate-600">
                Connectez-vous avec votre identifiant ou email (Fondateur, Guichet, Prestataire ou
                Client VOYAGEUR).
              </p>

              <div>
                <label htmlFor="login-id" className="block text-xs font-medium text-slate-700 mb-1">
                  Identifiant ou Email
                </label>
                <input
                  id="login-id"
                  type="text"
                  required
                  placeholder="fondateur ou email@silat-aldjazair.dz"
                  value={identifier}
                  onChange={(e) => setIdentifier(e.target.value)}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#0B1F3A]"
                />
              </div>

              <div>
                <label htmlFor="login-pass" className="block text-xs font-medium text-slate-700 mb-1">
                  Mot de passe
                </label>
                <input
                  id="login-pass"
                  type="password"
                  required
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#0B1F3A]"
                />
              </div>

              <button
                type="submit"
                disabled={loading}
                className="w-full py-2.5 px-4 bg-[#0B1F3A] text-white text-sm font-medium rounded-lg hover:bg-[#132D52] disabled:opacity-50"
              >
                {loading ? 'Vérification...' : 'Se connecter'}
              </button>
            </form>
          )}

          {mode === 'register_voyageur' && (
            <form onSubmit={handleRegisterVoyageur} className="space-y-3.5">
              <div className="flex items-center gap-2 text-[#0B1F3A]">
                <UserPlus className="w-5 h-5 text-[#B8860B]" />
                <h2 className="text-lg font-bold">Inscription Client VOYAGEUR</h2>
              </div>
              <div>
                <label htmlFor="reg-name" className="block text-xs font-medium text-slate-700 mb-1">
                  Nom complet
                </label>
                <input
                  id="reg-name"
                  type="text"
                  required
                  value={fullName}
                  onChange={(e) => setFullName(e.target.value)}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label htmlFor="reg-phone" className="block text-xs font-medium text-slate-700 mb-1">
                    Téléphone
                  </label>
                  <input
                    id="reg-phone"
                    type="tel"
                    required
                    value={phone}
                    onChange={(e) => setPhone(e.target.value)}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                  />
                </div>
                <div>
                  <label htmlFor="reg-wilaya" className="block text-xs font-medium text-slate-700 mb-1">
                    Wilaya
                  </label>
                  <select
                    id="reg-wilaya"
                    value={wilayaCode}
                    onChange={(e) => setWilayaCode(e.target.value)}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
                  >
                    {ALL_58_WILAYAS.map((w) => (
                      <option key={w.code} value={w.code}>
                        {w.code} — {w.name}
                      </option>
                    ))}
                  </select>
                </div>
              </div>
              <div>
                <label htmlFor="reg-email" className="block text-xs font-medium text-slate-700 mb-1">
                  Email
                </label>
                <input
                  id="reg-email"
                  type="email"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                />
              </div>
              <div>
                <label htmlFor="reg-pass" className="block text-xs font-medium text-slate-700 mb-1">
                  Mot de passe (6+ caractères)
                </label>
                <input
                  id="reg-pass"
                  type="password"
                  required
                  minLength={6}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                />
              </div>
              <button
                type="submit"
                disabled={loading}
                className="w-full py-2.5 px-4 bg-[#0B1F3A] text-white text-sm font-medium rounded-lg hover:bg-[#132D52] disabled:opacity-50"
              >
                {loading ? 'Création...' : 'Créer mon compte VOYAGEUR'}
              </button>
            </form>
          )}

          {onBrowseVoyageurPublic && (
            <div className="mt-6 pt-5 border-t border-slate-200 flex items-center justify-between text-xs">
              <span className="text-slate-500">Découvrir les expériences disponibles :</span>
              <button
                type="button"
                onClick={onBrowseVoyageurPublic}
                className="font-semibold text-[#0B1F3A] hover:underline whitespace-nowrap"
              >
                Catalogue VOYAGEUR →
              </button>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
