# SILAT AL DJAZAÏR — Documentation Technique & Guide d’Exploitation

## 1. Architecture Globale
- **Fondateur et propriétaire** : Abdelaaziz Bendjebour
- **Base opérationnelle** : Mostaganem, Algérie (déploiement progressif sur 58 wilayas)
- **Composantes** :
  1. **SILAT CORE** : Système interne d’exploitation (34 modules métier, 14 rôles RBAC, piste d’audit, facturation numérotée, comptabilité séparée).
  2. **Smart Caisse** : Terminal Guichet SILAT (ventes, recharges, clôture de caisse) et Terminal Prestataire isolé (vérification QR, confirmation de réalisation, suivi des règlements).
  3. **VOYAGEUR** : Application client mobile-first et web (catalogue 58 wilayas, portefeuille Unités VOYAGEUR, cartes/codes de recharge, billets QR, support).

## 2. Base de Données Relationnelle & Migrations
- Moteur : **SQLite transactionnel** (`node:sqlite`, mode WAL, clés étrangères activées, transactions `BEGIN IMMEDIATE` pour les écritures financières et anti-double scan).
- Migrations versionnées via la table `schema_migrations` dans `src/server/db.ts`.
- Séparation des environnements (`SILAT_ENV`) :
  - `development` → `./data/silat-dev.db`
  - `test` → `./data/silat-test.db` (ou `:memory:` pour les tests unitaires)
  - `production` → `./data/silat-prod.db` (ou `SILAT_DB_PATH`)

## 3. Variables d’Environnement (`.env.example`)
- `SILAT_ENV` : `development` | `test` | `production`
- `SILAT_DB_PATH` : Chemin personnalisé de la base SQLite
- `SILAT_SESSION_SECRET` : Clé secrète HMAC-SHA256 des jetons de session Bearer
- `SILAT_ADMIN_PASSCODE` : Mot de passe optionnel de supervision Fondateur (si vide, le formulaire d’initialisation sécurisée permet au Fondateur de définir son mot de passe au premier démarrage)
- `CIB_EDAHABIA_ENABLED`, `CIB_EDAHABIA_MERCHANT_ID`, `CIB_EDAHABIA_API_KEY` : Passerelle e-paiement CIB/Edahabia (désactivée tant que les agréments et identifiants marchands ne sont pas renseignés)

## 4. Règles Financières & Comptables
1. **Trésorerie Entreprise** : Espèces guichet et paiements électroniques encaissés, diminués des règlements prestataires réellement effectués et des dépenses de fonctionnement.
2. **Passif Unités VOYAGEUR** : Crédits contractuels d’utilisation des services SILAT. Ils ne sont jamais confondus avec la trésorerie disponible ni comptés en chiffre d’affaires tant que la prestation n’est pas achetée/consommée.
3. **Dettes Prestataires vs Règlements** : Chaque validation de billet QR enregistre la commission SILAT acquise et la dette nette due au prestataire. Une dette enregistrée reste due jusqu’à saisie d’un règlement réel avec référence justificative (`Bordereau de règlement`).

## 5. Tests & Déploiement
- Tests unitaires et d’intégration SQLite : `npm test` (exécute `src/shared/finance.test.ts` et `src/server/operations.test.ts`).
- Développement : `npm run dev` (Express + Vite sur le port `3000`).
- Build de production : `npm run build` puis `NODE_ENV=production npm start`.
