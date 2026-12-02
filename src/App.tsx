import { useEffect, useState } from 'react';
import { apiFetch, setAuthToken, type SessionUser } from './lib/api.ts';
import { AuthGate } from './components/AuthGate.tsx';
import { CoreShell } from './components/core/CoreShell.tsx';
import { SmartCaisseView } from './components/caisse/SmartCaisseView.tsx';
import { VoyageurApp } from './components/voyageur/VoyageurApp.tsx';

type PortalView = 'core' | 'caisse' | 'voyageur';

export default function App() {
  const [user, setUser] = useState<SessionUser | null>(null);
  const [founderClaimed, setFounderClaimed] = useState<boolean>(true);
  const [envPasscodeConfigured, setEnvPasscodeConfigured] = useState<boolean>(false);
  const [bootLoaded, setBootLoaded] = useState(false);
  const [publicVoyageurMode, setPublicVoyageurMode] = useState(false);
  const [portal, setPortal] = useState<PortalView>('core');

  useEffect(() => {
    apiFetch<{ founderClaimed: boolean; envPasscodeConfigured: boolean }>('/api/auth/bootstrap-status')
      .then((res) => {
        setFounderClaimed(res.founderClaimed);
        setEnvPasscodeConfigured(res.envPasscodeConfigured);
      })
      .catch(() => {})
      .finally(() => setBootLoaded(true));
  }, []);

  function handleAuthenticated(u: SessionUser) {
    setUser(u);
    setPublicVoyageurMode(false);
    setFounderClaimed(true);
    if (u.role_code === 'CLIENT_VOYAGEUR') {
      setPortal('voyageur');
    } else if (u.role_code === 'PRESTATAIRE' || u.role_code === 'AGENT_GUICHET') {
      setPortal('caisse');
    } else {
      setPortal('core');
    }
  }

  async function handleLogout() {
    try {
      await apiFetch('/api/auth/logout', { method: 'POST' });
    } catch {
      // Ignore network errors during logout
    }
    setAuthToken(null);
    setUser(null);
    setPublicVoyageurMode(false);
  }

  if (!bootLoaded) {
    return (
      <div className="min-h-screen bg-slate-50 flex items-center justify-center text-sm text-slate-600">
        Chargement de SILAT AL DJAZAÏR...
      </div>
    );
  }

  if (!user && !publicVoyageurMode) {
    return (
      <AuthGate
        founderClaimed={founderClaimed}
        envPasscodeConfigured={envPasscodeConfigured}
        onAuthenticated={handleAuthenticated}
        onBrowseVoyageurPublic={() => {
          setPublicVoyageurMode(true);
          setPortal('voyageur');
        }}
      />
    );
  }

  const canAccessCore =
    user && user.role_code !== 'CLIENT_VOYAGEUR' && user.role_code !== 'PRESTATAIRE';
  const canAccessCaisse = user && user.role_code !== 'CLIENT_VOYAGEUR';

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900">
      {/* 3-Zone Top Bar Contract */}
      <header className="no-print sticky top-0 z-40 h-14 bg-white border-b border-slate-200 px-3 sm:px-6 flex items-center justify-between gap-2 sm:gap-8">
        <button
          type="button"
          onClick={() => setPortal(canAccessCore ? 'core' : canAccessCaisse ? 'caisse' : 'voyageur')}
          className="text-sm sm:text-lg font-bold tracking-tight text-[#0B1F3A] whitespace-nowrap shrink-0"
        >
          <span className="sm:hidden">SILAT</span>
          <span className="hidden sm:inline">SILAT AL DJAZAÏR</span>
        </button>

        <nav className="flex items-center gap-3 sm:gap-6 text-xs sm:text-sm font-medium text-slate-600">
          {canAccessCore && (
            <button
              type="button"
              onClick={() => setPortal('core')}
              className={`whitespace-nowrap shrink-0 py-1 border-b-2 transition-colors ${
                portal === 'core'
                  ? 'border-[#0B1F3A] text-[#0B1F3A] font-semibold'
                  : 'border-transparent hover:text-slate-900'
              }`}
            >
              <span className="sm:hidden">CORE</span>
              <span className="hidden sm:inline">SILAT CORE</span>
            </button>
          )}
          {canAccessCaisse && (
            <button
              type="button"
              onClick={() => setPortal('caisse')}
              className={`whitespace-nowrap shrink-0 py-1 border-b-2 transition-colors ${
                portal === 'caisse'
                  ? 'border-[#0B1F3A] text-[#0B1F3A] font-semibold'
                  : 'border-transparent hover:text-slate-900'
              }`}
            >
              <span className="sm:hidden">Caisse</span>
              <span className="hidden sm:inline">Smart Caisse</span>
            </button>
          )}
          <button
            type="button"
            onClick={() => setPortal('voyageur')}
            className={`whitespace-nowrap shrink-0 py-1 border-b-2 transition-colors ${
              portal === 'voyageur'
                ? 'border-[#0B1F3A] text-[#0B1F3A] font-semibold'
                : 'border-transparent hover:text-slate-900'
            }`}
          >
            VOYAGEUR
          </button>
        </nav>

        <div className="flex items-center gap-2 shrink-0">
          {user ? (
            <button
              type="button"
              onClick={() => void handleLogout()}
              className="px-2.5 sm:px-3.5 py-1.5 text-xs font-medium text-white bg-[#0B1F3A] rounded-lg hover:bg-[#132D52] whitespace-nowrap shrink-0"
            >
              <span className="sm:hidden">Sortir</span>
              <span className="hidden sm:inline">Déconnexion</span>
            </button>
          ) : (
            <button
              type="button"
              onClick={() => setPublicVoyageurMode(false)}
              className="px-2.5 sm:px-3.5 py-1.5 text-xs font-medium text-white bg-[#0B1F3A] rounded-lg hover:bg-[#132D52] whitespace-nowrap shrink-0"
            >
              Connexion
            </button>
          )}
        </div>
      </header>

      {portal === 'core' && canAccessCore && user && (
        <CoreShell user={user} onOpenSmartCaisse={() => setPortal('caisse')} />
      )}
      {portal === 'caisse' && canAccessCaisse && user && (
        <div className="max-w-7xl mx-auto p-5 lg:p-8">
          <SmartCaisseView user={user} />
        </div>
      )}
      {portal === 'voyageur' && (
        <VoyageurApp
          user={user}
          onRequestAuth={() => setPublicVoyageurMode(false)}
        />
      )}
    </div>
  );
}
