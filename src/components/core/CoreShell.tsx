import { useState } from 'react';
import {
  Building2,
  CreditCard,
  FileText,
  LayoutDashboard,
  QrCode,
  Shield,
  Users,
  Wallet,
} from 'lucide-react';
import type { SessionUser } from '../../lib/api.ts';
import { DashboardFounderView } from './DashboardFounderView.tsx';
import { NetworkReseauView } from './NetworkReseauView.tsx';
import { OperationsView } from './OperationsView.tsx';
import { UnitsQrView } from './UnitsQrView.tsx';
import { FinanceView } from './FinanceView.tsx';
import { DocumentsView } from './DocumentsView.tsx';
import { GovernanceView } from './GovernanceView.tsx';

export type CoreModuleId =
  | 'founder_dashboard'
  | 'direction'
  | 'stats'
  | 'agencies'
  | 'wilayas'
  | 'providers'
  | 'conventions'
  | 'offers'
  | 'clients'
  | 'reservations'
  | 'sales'
  | 'tickets'
  | 'refunds'
  | 'units'
  | 'cards'
  | 'stocks'
  | 'scan'
  | 'finance_summary'
  | 'inflows'
  | 'outflows'
  | 'provider_accounts'
  | 'suppliers'
  | 'ledger'
  | 'documents'
  | 'quotes'
  | 'invoices'
  | 'receipts'
  | 'users'
  | 'roles'
  | 'audit'
  | 'config';

const NAV_GROUPS: {
  title: string;
  icon: typeof LayoutDashboard;
  items: { id: CoreModuleId; label: string }[];
}[] = [
  {
    title: 'Pilotage & Direction',
    icon: LayoutDashboard,
    items: [
      { id: 'founder_dashboard', label: 'Tableau de bord fondateur' },
      { id: 'direction', label: 'Direction générale' },
      { id: 'stats', label: 'Statistiques commerciales' },
    ],
  },
  {
    title: 'Réseau (58 Wilayas)',
    icon: Building2,
    items: [
      { id: 'providers', label: 'Prestataires' },
      { id: 'conventions', label: 'Conventions' },
      { id: 'offers', label: 'Catalogue & Offres' },
      { id: 'wilayas', label: 'Réseau national' },
      { id: 'agencies', label: 'Agences et guichets' },
    ],
  },
  {
    title: 'Opérations & Billetterie',
    icon: Users,
    items: [
      { id: 'clients', label: 'Clients et CRM' },
      { id: 'reservations', label: 'Réservations' },
      { id: 'sales', label: 'Ventes' },
      { id: 'tickets', label: 'Billets QR' },
      { id: 'refunds', label: 'Remboursements & Annulations' },
    ],
  },
  {
    title: 'Unités & Smart Scan',
    icon: QrCode,
    items: [
      { id: 'units', label: 'Unités VOYAGEUR' },
      { id: 'cards', label: 'Cartes de recharge' },
      { id: 'stocks', label: 'Stocks cartes et billets' },
      { id: 'scan', label: 'QR codes & Smart Scan' },
    ],
  },
  {
    title: 'Finance & Comptabilité',
    icon: Wallet,
    items: [
      { id: 'finance_summary', label: 'Rapports financiers' },
      { id: 'provider_accounts', label: 'Dettes & Règlements prestataires' },
      { id: 'inflows', label: 'Encaissements' },
      { id: 'outflows', label: 'Décaissements & Dépenses' },
      { id: 'suppliers', label: 'Comptes fournisseurs' },
      { id: 'ledger', label: 'Comptabilité & Exports' },
    ],
  },
  {
    title: 'Facturation & Documents',
    icon: FileText,
    items: [
      { id: 'documents', label: 'Gestion documentaire' },
      { id: 'invoices', label: 'Factures' },
      { id: 'quotes', label: 'Devis' },
      { id: 'receipts', label: 'Reçus' },
    ],
  },
  {
    title: 'Gouvernance & Sécurité',
    icon: Shield,
    items: [
      { id: 'users', label: 'Utilisateurs' },
      { id: 'roles', label: 'Rôles et permissions (14)' },
      { id: 'audit', label: 'Audit et traçabilité' },
      { id: 'config', label: 'Configuration générale' },
    ],
  },
];

export function CoreShell({
  user,
  onOpenSmartCaisse,
}: {
  user: SessionUser;
  onOpenSmartCaisse: () => void;
}) {
  const [activeModule, setActiveModule] = useState<CoreModuleId>('founder_dashboard');

  return (
    <div className="min-h-[calc(100vh-56px)] flex flex-col lg:flex-row">
      {/* Left 260px Enterprise Sidebar */}
      <aside className="no-print lg:w-64 shrink-0 bg-[#0B1F3A] text-slate-200 border-r border-slate-800 p-4 space-y-5 overflow-y-auto">
        <div className="pb-3 border-b border-white/10">
          <p className="text-[11px] font-semibold uppercase tracking-wider text-[#D4AF37]">
            SILAT CORE
          </p>
          <p className="text-xs text-slate-300 mt-0.5 truncate">{user.full_name}</p>
        </div>

        <button
          type="button"
          onClick={onOpenSmartCaisse}
          className="w-full flex items-center justify-center gap-2 py-2 px-3 bg-[#B8860B] text-white text-xs font-semibold rounded-lg hover:bg-[#9A7209]"
        >
          <CreditCard className="w-3.5 h-3.5" />
          Ouvrir Smart Caisse
        </button>

        <nav aria-label="Modules SILAT CORE" className="space-y-4">
          {NAV_GROUPS.map((group) => {
            const Icon = group.icon;
            return (
              <div key={group.title} className="space-y-1">
                <div className="flex items-center gap-1.5 px-2 text-xs font-semibold text-[#D4AF37] whitespace-nowrap">
                  <Icon className="w-3.5 h-3.5 shrink-0" />
                  <span>{group.title}</span>
                </div>
                <div className="space-y-0.5">
                  {group.items.map((item) => {
                    const active = activeModule === item.id;
                    return (
                      <button
                        key={item.id}
                        type="button"
                        onClick={() => setActiveModule(item.id)}
                        className={`w-full text-left px-2.5 py-1.5 text-xs rounded-md transition-colors ${
                          active
                            ? 'bg-white/15 text-white font-semibold'
                            : 'text-slate-300 hover:bg-white/5 hover:text-white'
                        }`}
                      >
                        {item.label}
                      </button>
                    );
                  })}
                </div>
              </div>
            );
          })}
        </nav>
      </aside>

      {/* Main Content Area */}
      <main className="flex-1 p-5 lg:p-8 max-w-[1440px]">
        {activeModule === 'founder_dashboard' && <DashboardFounderView section="dashboard" />}
        {activeModule === 'direction' && <DashboardFounderView section="direction" />}
        {activeModule === 'stats' && <DashboardFounderView section="stats" />}

        {activeModule === 'providers' && <NetworkReseauView initialTab="providers" />}
        {activeModule === 'conventions' && <NetworkReseauView initialTab="conventions" />}
        {activeModule === 'offers' && <NetworkReseauView initialTab="offers" />}
        {activeModule === 'wilayas' && <NetworkReseauView initialTab="wilayas" />}
        {activeModule === 'agencies' && <NetworkReseauView initialTab="agencies" />}

        {activeModule === 'clients' && <OperationsView initialTab="clients" />}
        {activeModule === 'reservations' && <OperationsView initialTab="reservations" />}
        {activeModule === 'sales' && <OperationsView initialTab="sales" />}
        {activeModule === 'tickets' && <OperationsView initialTab="tickets" />}
        {activeModule === 'refunds' && <OperationsView initialTab="refunds" />}

        {activeModule === 'units' && <UnitsQrView initialTab="ledger" />}
        {activeModule === 'cards' && <UnitsQrView initialTab="cards" />}
        {activeModule === 'stocks' && <UnitsQrView initialTab="stocks" />}
        {activeModule === 'scan' && <UnitsQrView initialTab="scan" />}

        {activeModule === 'finance_summary' && <FinanceView initialTab="summary" />}
        {activeModule === 'provider_accounts' && <FinanceView initialTab="providers" />}
        {activeModule === 'inflows' && <FinanceView initialTab="inflows" />}
        {activeModule === 'outflows' && <FinanceView initialTab="outflows" />}
        {activeModule === 'suppliers' && <FinanceView initialTab="suppliers" />}
        {activeModule === 'ledger' && <FinanceView initialTab="ledger" />}

        {activeModule === 'documents' && <DocumentsView initialFilter="" />}
        {activeModule === 'invoices' && <DocumentsView initialFilter="FACTURE_CLIENT" />}
        {activeModule === 'quotes' && <DocumentsView initialFilter="DEVIS" />}
        {activeModule === 'receipts' && <DocumentsView initialFilter="RECU_ENCAISSEMENT" />}

        {activeModule === 'users' && <GovernanceView initialTab="users" />}
        {activeModule === 'roles' && <GovernanceView initialTab="roles" />}
        {activeModule === 'audit' && <GovernanceView initialTab="audit" />}
        {activeModule === 'config' && <GovernanceView initialTab="config" />}
      </main>
    </div>
  );
}
