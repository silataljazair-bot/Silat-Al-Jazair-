export interface WilayaInfo {
  code: string;
  name: string;
  region: 'Ouest' | 'Centre' | 'Est' | 'Hauts Plateaux' | 'Sud';
}

export const ALL_58_WILAYAS: WilayaInfo[] = [
  { code: '01', name: 'Adrar', region: 'Sud' },
  { code: '02', name: 'Chlef', region: 'Ouest' },
  { code: '03', name: 'Laghouat', region: 'Hauts Plateaux' },
  { code: '04', name: 'Oum El Bouaghi', region: 'Est' },
  { code: '05', name: 'Batna', region: 'Est' },
  { code: '06', name: 'Béjaïa', region: 'Centre' },
  { code: '07', name: 'Biskra', region: 'Sud' },
  { code: '08', name: 'Béchar', region: 'Sud' },
  { code: '09', name: 'Blida', region: 'Centre' },
  { code: '10', name: 'Bouira', region: 'Centre' },
  { code: '11', name: 'Tamanrasset', region: 'Sud' },
  { code: '12', name: 'Tébessa', region: 'Est' },
  { code: '13', name: 'Tlemcen', region: 'Ouest' },
  { code: '14', name: 'Tiaret', region: 'Hauts Plateaux' },
  { code: '15', name: 'Tizi Ouzou', region: 'Centre' },
  { code: '16', name: 'Alger', region: 'Centre' },
  { code: '17', name: 'Djelfa', region: 'Hauts Plateaux' },
  { code: '18', name: 'Jijel', region: 'Est' },
  { code: '19', name: 'Sétif', region: 'Est' },
  { code: '20', name: 'Saïda', region: 'Ouest' },
  { code: '21', name: 'Skikda', region: 'Est' },
  { code: '22', name: 'Sidi Bel Abbès', region: 'Ouest' },
  { code: '23', name: 'Annaba', region: 'Est' },
  { code: '24', name: 'Guelma', region: 'Est' },
  { code: '25', name: 'Constantine', region: 'Est' },
  { code: '26', name: 'Médéa', region: 'Centre' },
  { code: '27', name: 'Mostaganem', region: 'Ouest' },
  { code: '28', name: "M'Sila", region: 'Hauts Plateaux' },
  { code: '29', name: 'Mascara', region: 'Ouest' },
  { code: '30', name: 'Ouargla', region: 'Sud' },
  { code: '31', name: 'Oran', region: 'Ouest' },
  { code: '32', name: 'El Bayadh', region: 'Hauts Plateaux' },
  { code: '33', name: 'Illizi', region: 'Sud' },
  { code: '34', name: 'Bordj Bou Arréridj', region: 'Est' },
  { code: '35', name: 'Boumerdès', region: 'Centre' },
  { code: '36', name: 'El Tarf', region: 'Est' },
  { code: '37', name: 'Tindouf', region: 'Sud' },
  { code: '38', name: 'Tissemsilt', region: 'Hauts Plateaux' },
  { code: '39', name: 'El Oued', region: 'Sud' },
  { code: '40', name: 'Khenchela', region: 'Est' },
  { code: '41', name: 'Souk Ahras', region: 'Est' },
  { code: '42', name: 'Tipaza', region: 'Centre' },
  { code: '43', name: 'Mila', region: 'Est' },
  { code: '44', name: 'Aïn Defla', region: 'Centre' },
  { code: '45', name: 'Naâma', region: 'Hauts Plateaux' },
  { code: '46', name: 'Aïn Témouchent', region: 'Ouest' },
  { code: '47', name: 'Ghardaïa', region: 'Sud' },
  { code: '48', name: 'Relizane', region: 'Ouest' },
  { code: '49', name: 'Timimoun', region: 'Sud' },
  { code: '50', name: 'Bordj Badji Mokhtar', region: 'Sud' },
  { code: '51', name: 'Ouled Djellal', region: 'Sud' },
  { code: '52', name: 'Béni Abbès', region: 'Sud' },
  { code: '53', name: 'In Salah', region: 'Sud' },
  { code: '54', name: 'In Guezzam', region: 'Sud' },
  { code: '55', name: 'Touggourt', region: 'Sud' },
  { code: '56', name: 'Djanet', region: 'Sud' },
  { code: '57', name: 'El Meghaier', region: 'Sud' },
  { code: '58', name: 'El Meniaa', region: 'Sud' },
];

export const TOURISM_CATEGORIES = [
  'Activités nautiques',
  'Plages et loisirs balnéaires',
  'Jet-ski',
  'Kayak',
  'Paddle',
  'Pédalo',
  'Excursions en bateau',
  'Plongée',
  'Parcs de loisirs',
  'Hôtels et résidences',
  'Locations touristiques',
  'Camping',
  'Restaurants',
  'Espaces récréatifs',
  'Événements',
  'Activités culturelles',
  'Patrimoine et visites guidées',
  'Transport touristique',
  'Excursions organisées',
  'Expériences locales et autres loisirs',
] as const;

export type TourismCategory = (typeof TOURISM_CATEGORIES)[number];

export interface RoleDefinition {
  code: RoleCode;
  label: string;
  scope: string;
  permissions: string[];
}

export type RoleCode =
  | 'SUPER_ADMIN'
  | 'DIRECTION_GENERALE'
  | 'DIRECTION_COMMERCIALE'
  | 'RESPONSABLE_AGENCE'
  | 'AGENT_GUICHET'
  | 'RESPONSABLE_FINANCIER'
  | 'COMPTABILITE'
  | 'RESPONSABLE_RESEAU'
  | 'GESTIONNAIRE_PRESTATAIRES'
  | 'SUPPORT_CLIENT'
  | 'CONTROLEUR_AUDITEUR'
  | 'ADMIN_TECHNIQUE'
  | 'PRESTATAIRE'
  | 'CLIENT_VOYAGEUR';

export const ROLES_MATRIX: RoleDefinition[] = [
  {
    code: 'SUPER_ADMIN',
    label: 'SUPER ADMIN — Fondateur',
    scope: 'Contrôle général SILAT AL DJAZAÏR',
    permissions: ['*'],
  },
  {
    code: 'DIRECTION_GENERALE',
    label: 'Direction générale',
    scope: 'Pilotage stratégique & national',
    permissions: ['core:read', 'dashboard:read', 'network:read', 'finance:read', 'reports:read', 'documents:read'],
  },
  {
    code: 'DIRECTION_COMMERCIALE',
    label: 'Direction commerciale',
    scope: 'Ventes, offres, campagnes & statistiques',
    permissions: ['core:read', 'offers:write', 'sales:read', 'reservations:write', 'crm:write', 'reports:read'],
  },
  {
    code: 'RESPONSABLE_AGENCE',
    label: 'Responsable agence',
    scope: 'Supervision agence, guichets & clôtures',
    permissions: ['core:read', 'caisse:manage', 'agencies:read', 'sales:write', 'reservations:write', 'stocks:write', 'documents:write'],
  },
  {
    code: 'AGENT_GUICHET',
    label: 'Agent de guichet',
    scope: 'Ventes guichet, recharges & encaissements',
    permissions: ['caisse:pos', 'clients:write', 'sales:write', 'reservations:write', 'units:recharge', 'documents:print'],
  },
  {
    code: 'RESPONSABLE_FINANCIER',
    label: 'Responsable financier',
    scope: 'Trésorerie, règlements prestataires & clôtures',
    permissions: ['core:read', 'finance:write', 'settlements:write', 'refunds:approve', 'reports:read', 'documents:write'],
  },
  {
    code: 'COMPTABILITE',
    label: 'Comptabilité',
    scope: 'Écritures comptables, factures & exports',
    permissions: ['core:read', 'finance:read', 'accounting:export', 'invoices:write', 'documents:read'],
  },
  {
    code: 'RESPONSABLE_RESEAU',
    label: 'Responsable réseau',
    scope: 'Déploiement 58 wilayas & conventions',
    permissions: ['core:read', 'network:write', 'providers:write', 'conventions:write', 'offers:write'],
  },
  {
    code: 'GESTIONNAIRE_PRESTATAIRES',
    label: 'Gestionnaire prestataires',
    scope: 'Suivi prestataires, conformité & offres',
    permissions: ['core:read', 'providers:write', 'offers:write', 'conventions:read'],
  },
  {
    code: 'SUPPORT_CLIENT',
    label: 'Support client',
    scope: 'CRM, assistance, annulations & litiges',
    permissions: ['core:read', 'crm:write', 'tickets:read', 'support:write', 'refunds:request'],
  },
  {
    code: 'CONTROLEUR_AUDITEUR',
    label: 'Contrôleur et auditeur',
    scope: 'Audit, piste de traçabilité & conformité',
    permissions: ['core:read', 'audit:read', 'finance:read', 'reports:read', 'anomalies:read'],
  },
  {
    code: 'ADMIN_TECHNIQUE',
    label: 'Administrateur technique',
    scope: 'Utilisateurs, rôles, sauvegardes & config',
    permissions: ['core:read', 'users:write', 'config:write', 'backups:write', 'audit:read'],
  },
  {
    code: 'PRESTATAIRE',
    label: 'Prestataire conventionné',
    scope: 'Smart Caisse Prestataire (données propres uniquement)',
    permissions: ['provider:self', 'provider:scan', 'provider:settlements:read'],
  },
  {
    code: 'CLIENT_VOYAGEUR',
    label: 'Client VOYAGEUR',
    scope: 'Application client VOYAGEUR',
    permissions: ['voyageur:self', 'voyageur:buy', 'voyageur:wallet'],
  },
];

export const TICKET_STATUSES = [
  'En attente',
  'Confirmé',
  'Disponible',
  'Utilisé',
  'Annulé',
  'Remboursé',
  'Expiré',
] as const;

export type TicketStatus = (typeof TICKET_STATUSES)[number];

export function formatDzd(amount: number): string {
  const rounded = Math.round(amount);
  return `${rounded.toLocaleString('fr-FR')} DA`;
}

export function getWilayaName(code: string): string {
  return ALL_58_WILAYAS.find((w) => w.code === code)?.name ?? code;
}
