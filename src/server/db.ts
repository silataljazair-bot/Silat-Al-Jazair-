import { DatabaseSync } from 'node:sqlite';
import { ensureDataDirectory, getDbPath } from './config.ts';
import { ALL_58_WILAYAS } from '../shared/wilayas.ts';

let dbInstance: DatabaseSync | null = null;

export function getDb(customPath?: string): DatabaseSync {
  if (dbInstance && !customPath) {
    return dbInstance;
  }
  const dbPath = customPath || getDbPath();
  ensureDataDirectory(dbPath);
  const db = new DatabaseSync(dbPath);
  db.exec('PRAGMA journal_mode = WAL;');
  db.exec('PRAGMA foreign_keys = ON;');
  runMigrations(db);
  seedReferenceData(db);
  if (!customPath) {
    dbInstance = db;
  }
  return db;
}

export function runInTransaction<T>(db: DatabaseSync, fn: () => T): T {
  db.exec('BEGIN IMMEDIATE;');
  try {
    const result = fn();
    db.exec('COMMIT;');
    return result;
  } catch (err) {
    db.exec('ROLLBACK;');
    throw err;
  }
}

export function nextDocumentNumber(db: DatabaseSync, docType: string, prefix: string): string {
  const key = `doc_seq_${docType}`;
  const existing = db.prepare('SELECT value FROM app_config WHERE key = ?').get(key) as
    | { value: string }
    | undefined;
  const nextSeq = existing ? Number.parseInt(existing.value, 10) + 1 : 1;
  db.prepare(
    `INSERT INTO app_config (key, value, updated_at) VALUES (?, ?, datetime('now'))
     ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = datetime('now')`
  ).run(key, String(nextSeq));
  const year = new Date().getFullYear();
  return `${prefix}-${year}-${String(nextSeq).padStart(5, '0')}`;
}

export function writeAuditLog(
  db: DatabaseSync,
  params: {
    actorUserId?: number | null;
    actorName: string;
    actorRole: string;
    action: string;
    targetType: string;
    targetId: string;
    details?: Record<string, unknown>;
  }
): void {
  db.prepare(
    `INSERT INTO audit_logs (actor_user_id, actor_name, actor_role, action, target_type, target_id, details_json)
     VALUES (?, ?, ?, ?, ?, ?, ?)`
  ).run(
    params.actorUserId ?? null,
    params.actorName,
    params.actorRole,
    params.action,
    params.targetType,
    params.targetId,
    JSON.stringify(params.details ?? {})
  );
}

function runMigrations(db: DatabaseSync): void {
  db.exec(`
    CREATE TABLE IF NOT EXISTS schema_migrations (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL UNIQUE,
      applied_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
  `);

  const applied = new Set(
    (db.prepare('SELECT name FROM schema_migrations').all() as { name: string }[]).map(
      (r) => r.name
    )
  );

  if (!applied.has('001_initial_silat_schema')) {
    db.exec(`
      CREATE TABLE IF NOT EXISTS app_config (
        key TEXT PRIMARY KEY,
        value TEXT NOT NULL,
        updated_at TEXT NOT NULL DEFAULT (datetime('now'))
      );

      CREATE TABLE IF NOT EXISTS wilayas (
        code TEXT PRIMARY KEY,
        name TEXT NOT NULL,
        region TEXT NOT NULL,
        network_status TEXT NOT NULL DEFAULT 'PLANIFIEE',
        has_physical_agency INTEGER NOT NULL DEFAULT 0,
        commercial_zone_active INTEGER NOT NULL DEFAULT 0
      );

      CREATE TABLE IF NOT EXISTS agencies (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        code TEXT NOT NULL UNIQUE,
        name TEXT NOT NULL,
        type TEXT NOT NULL,
        wilaya_code TEXT NOT NULL REFERENCES wilayas(code),
        commune TEXT NOT NULL,
        address TEXT NOT NULL,
        manager_name TEXT NOT NULL,
        phone TEXT NOT NULL,
        is_active INTEGER NOT NULL DEFAULT 1,
        created_at TEXT NOT NULL DEFAULT (datetime('now'))
      );

      CREATE TABLE IF NOT EXISTS providers (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        code TEXT NOT NULL UNIQUE,
        name TEXT NOT NULL,
        category TEXT NOT NULL,
        wilaya_code TEXT NOT NULL REFERENCES wilayas(code),
        commune TEXT NOT NULL,
        address TEXT NOT NULL,
        contact_name TEXT NOT NULL,
        phone TEXT NOT NULL,
        email TEXT NOT NULL,
        nif TEXT NOT NULL DEFAULT '',
        nis TEXT NOT NULL DEFAULT '',
        rc TEXT NOT NULL DEFAULT '',
        rib TEXT NOT NULL DEFAULT '',
        commission_rate REAL NOT NULL DEFAULT 15,
        booking_terms TEXT NOT NULL DEFAULT 'Présentation du billet QR 15 minutes avant le créneau.',
        compliance_status TEXT NOT NULL DEFAULT 'CONFORME',
        is_active INTEGER NOT NULL DEFAULT 1,
        created_at TEXT NOT NULL DEFAULT (datetime('now'))
      );

      CREATE TABLE IF NOT EXISTS users (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        username TEXT NOT NULL UNIQUE,
        email TEXT NOT NULL UNIQUE,
        full_name TEXT NOT NULL,
        phone TEXT NOT NULL DEFAULT '',
        role_code TEXT NOT NULL,
        agency_id INTEGER REFERENCES agencies(id),
        provider_id INTEGER REFERENCES providers(id),
        password_hash TEXT NOT NULL,
        is_active INTEGER NOT NULL DEFAULT 1,
        created_at TEXT NOT NULL DEFAULT (datetime('now'))
      );

      CREATE TABLE IF NOT EXISTS sessions (
        token_hash TEXT PRIMARY KEY,
        user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        expires_at TEXT NOT NULL,
        created_at TEXT NOT NULL DEFAULT (datetime('now'))
      );

      CREATE TABLE IF NOT EXISTS conventions (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        reference TEXT NOT NULL UNIQUE,
        provider_id INTEGER NOT NULL REFERENCES providers(id),
        title TEXT NOT NULL,
        commission_rate REAL NOT NULL,
        settlement_delay_days INTEGER NOT NULL DEFAULT 7,
        start_date TEXT NOT NULL,
        end_date TEXT NOT NULL,
        terms TEXT NOT NULL,
        status TEXT NOT NULL DEFAULT 'ACTIVE',
        signed_by TEXT NOT NULL,
        created_at TEXT NOT NULL DEFAULT (datetime('now'))
      );

      CREATE TABLE IF NOT EXISTS offers (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        code TEXT NOT NULL UNIQUE,
        provider_id INTEGER NOT NULL REFERENCES providers(id),
        title TEXT NOT NULL,
        category TEXT NOT NULL,
        wilaya_code TEXT NOT NULL REFERENCES wilayas(code),
        commune TEXT NOT NULL,
        description TEXT NOT NULL,
        duration_label TEXT NOT NULL,
        price_dzd INTEGER NOT NULL,
        units_price INTEGER NOT NULL,
        commission_rate REAL NOT NULL,
        capacity_per_slot INTEGER NOT NULL DEFAULT 10,
        available_slots INTEGER NOT NULL DEFAULT 20,
        image_url TEXT NOT NULL,
        is_published INTEGER NOT NULL DEFAULT 1,
        created_at TEXT NOT NULL DEFAULT (datetime('now'))
      );

      CREATE TABLE IF NOT EXISTS clients (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        code TEXT NOT NULL UNIQUE,
        user_id INTEGER REFERENCES users(id),
        full_name TEXT NOT NULL,
        phone TEXT NOT NULL,
        email TEXT NOT NULL DEFAULT '',
        wilaya_code TEXT NOT NULL REFERENCES wilayas(code),
        address TEXT NOT NULL DEFAULT '',
        segment TEXT NOT NULL DEFAULT 'Particulier',
        units_balance INTEGER NOT NULL DEFAULT 0,
        units_expiring_at TEXT NOT NULL DEFAULT (date('now', '+365 days')),
        created_at TEXT NOT NULL DEFAULT (datetime('now'))
      );

      CREATE TABLE IF NOT EXISTS recharge_cards (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        batch_code TEXT NOT NULL,
        card_number TEXT NOT NULL UNIQUE,
        secret_code TEXT NOT NULL UNIQUE,
        units_amount INTEGER NOT NULL,
        price_dzd INTEGER NOT NULL,
        card_type TEXT NOT NULL,
        status TEXT NOT NULL DEFAULT 'EN_STOCK',
        agency_id INTEGER REFERENCES agencies(id),
        redeemed_by_client_id INTEGER REFERENCES clients(id),
        redeemed_at TEXT,
        created_at TEXT NOT NULL DEFAULT (datetime('now'))
      );

      CREATE TABLE IF NOT EXISTS card_ticket_stocks (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        agency_id INTEGER NOT NULL REFERENCES agencies(id),
        item_type TEXT NOT NULL,
        label TEXT NOT NULL,
        quantity_available INTEGER NOT NULL DEFAULT 0,
        min_threshold INTEGER NOT NULL DEFAULT 20,
        updated_at TEXT NOT NULL DEFAULT (datetime('now'))
      );

      CREATE TABLE IF NOT EXISTS reservations (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        reference TEXT NOT NULL UNIQUE,
        client_id INTEGER NOT NULL REFERENCES clients(id),
        offer_id INTEGER NOT NULL REFERENCES offers(id),
        provider_id INTEGER NOT NULL REFERENCES providers(id),
        agency_id INTEGER REFERENCES agencies(id),
        quantity INTEGER NOT NULL DEFAULT 1,
        scheduled_date TEXT NOT NULL,
        total_dzd INTEGER NOT NULL,
        status TEXT NOT NULL DEFAULT 'EN_ATTENTE',
        notes TEXT NOT NULL DEFAULT '',
        created_at TEXT NOT NULL DEFAULT (datetime('now'))
      );

      CREATE TABLE IF NOT EXISTS sales (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        reference TEXT NOT NULL UNIQUE,
        client_id INTEGER NOT NULL REFERENCES clients(id),
        offer_id INTEGER NOT NULL REFERENCES offers(id),
        provider_id INTEGER NOT NULL REFERENCES providers(id),
        agency_id INTEGER REFERENCES agencies(id),
        reservation_id INTEGER REFERENCES reservations(id),
        quantity INTEGER NOT NULL DEFAULT 1,
        unit_price_dzd INTEGER NOT NULL,
        gross_amount_dzd INTEGER NOT NULL,
        commission_rate REAL NOT NULL,
        commission_amount_dzd INTEGER NOT NULL,
        provider_net_dzd INTEGER NOT NULL,
        payment_channel TEXT NOT NULL,
        status TEXT NOT NULL DEFAULT 'CONFIRMEE',
        idempotency_key TEXT UNIQUE,
        created_by_user_id INTEGER REFERENCES users(id),
        created_at TEXT NOT NULL DEFAULT (datetime('now'))
      );

      CREATE TABLE IF NOT EXISTS tickets (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        ticket_number TEXT NOT NULL UNIQUE,
        qr_token TEXT NOT NULL UNIQUE,
        sale_id INTEGER NOT NULL REFERENCES sales(id),
        reservation_id INTEGER REFERENCES reservations(id),
        client_id INTEGER NOT NULL REFERENCES clients(id),
        offer_id INTEGER NOT NULL REFERENCES offers(id),
        provider_id INTEGER NOT NULL REFERENCES providers(id),
        status TEXT NOT NULL DEFAULT 'Disponible',
        purchased_at TEXT NOT NULL DEFAULT (datetime('now')),
        valid_until TEXT NOT NULL,
        verified_at TEXT,
        verified_by_user_id INTEGER REFERENCES users(id),
        verification_channel TEXT,
        created_at TEXT NOT NULL DEFAULT (datetime('now'))
      );

      CREATE TABLE IF NOT EXISTS unit_transactions (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        reference TEXT NOT NULL UNIQUE,
        client_id INTEGER NOT NULL REFERENCES clients(id),
        direction TEXT NOT NULL,
        units_delta INTEGER NOT NULL,
        balance_after INTEGER NOT NULL,
        source TEXT NOT NULL,
        related_sale_id INTEGER REFERENCES sales(id),
        agency_id INTEGER REFERENCES agencies(id),
        idempotency_key TEXT UNIQUE,
        anomaly_flag INTEGER NOT NULL DEFAULT 0,
        notes TEXT NOT NULL DEFAULT '',
        created_by_user_id INTEGER REFERENCES users(id),
        created_at TEXT NOT NULL DEFAULT (datetime('now'))
      );

      CREATE TABLE IF NOT EXISTS financial_entries (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        reference TEXT NOT NULL UNIQUE,
        entry_type TEXT NOT NULL,
        direction TEXT NOT NULL,
        amount_dzd INTEGER NOT NULL,
        agency_id INTEGER REFERENCES agencies(id),
        provider_id INTEGER REFERENCES providers(id),
        client_id INTEGER REFERENCES clients(id),
        sale_id INTEGER REFERENCES sales(id),
        payment_method TEXT NOT NULL,
        proof_ref TEXT NOT NULL DEFAULT '',
        description TEXT NOT NULL,
        created_by_user_id INTEGER REFERENCES users(id),
        created_at TEXT NOT NULL DEFAULT (datetime('now'))
      );

      CREATE TABLE IF NOT EXISTS provider_settlements (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        reference TEXT NOT NULL UNIQUE,
        provider_id INTEGER NOT NULL REFERENCES providers(id),
        amount_dzd INTEGER NOT NULL,
        payment_method TEXT NOT NULL,
        proof_ref TEXT NOT NULL,
        period_label TEXT NOT NULL,
        notes TEXT NOT NULL DEFAULT '',
        status TEXT NOT NULL DEFAULT 'REGLE',
        created_by_user_id INTEGER REFERENCES users(id),
        created_at TEXT NOT NULL DEFAULT (datetime('now'))
      );

      CREATE TABLE IF NOT EXISTS suppliers (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        code TEXT NOT NULL UNIQUE,
        name TEXT NOT NULL,
        category TEXT NOT NULL,
        wilaya_code TEXT NOT NULL REFERENCES wilayas(code),
        phone TEXT NOT NULL,
        nif TEXT NOT NULL DEFAULT '',
        created_at TEXT NOT NULL DEFAULT (datetime('now'))
      );

      CREATE TABLE IF NOT EXISTS supplier_invoices (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        reference TEXT NOT NULL UNIQUE,
        supplier_id INTEGER NOT NULL REFERENCES suppliers(id),
        description TEXT NOT NULL,
        amount_dzd INTEGER NOT NULL,
        paid_dzd INTEGER NOT NULL DEFAULT 0,
        status TEXT NOT NULL DEFAULT 'A_PAYER',
        due_date TEXT NOT NULL,
        created_at TEXT NOT NULL DEFAULT (datetime('now'))
      );

      CREATE TABLE IF NOT EXISTS documents (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        doc_number TEXT NOT NULL UNIQUE,
        doc_type TEXT NOT NULL,
        title TEXT NOT NULL,
        entity_type TEXT NOT NULL,
        entity_id INTEGER NOT NULL,
        amount_dzd INTEGER NOT NULL DEFAULT 0,
        status TEXT NOT NULL DEFAULT 'EMIS',
        payload_json TEXT NOT NULL,
        created_by_user_id INTEGER REFERENCES users(id),
        created_at TEXT NOT NULL DEFAULT (datetime('now'))
      );

      CREATE TABLE IF NOT EXISTS quotes (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        reference TEXT NOT NULL UNIQUE,
        client_id INTEGER NOT NULL REFERENCES clients(id),
        offer_id INTEGER NOT NULL REFERENCES offers(id),
        quantity INTEGER NOT NULL DEFAULT 1,
        unit_price_dzd INTEGER NOT NULL,
        total_dzd INTEGER NOT NULL,
        valid_until TEXT NOT NULL,
        status TEXT NOT NULL DEFAULT 'BROUILLON',
        notes TEXT NOT NULL DEFAULT '',
        created_by_user_id INTEGER REFERENCES users(id),
        created_at TEXT NOT NULL DEFAULT (datetime('now'))
      );

      CREATE TABLE IF NOT EXISTS cash_closures (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        reference TEXT NOT NULL UNIQUE,
        agency_id INTEGER NOT NULL REFERENCES agencies(id),
        opened_by_user_id INTEGER REFERENCES users(id),
        closed_by_user_id INTEGER REFERENCES users(id),
        opening_float_dzd INTEGER NOT NULL DEFAULT 0,
        expected_cash_dzd INTEGER NOT NULL DEFAULT 0,
        counted_cash_dzd INTEGER NOT NULL DEFAULT 0,
        variance_dzd INTEGER NOT NULL DEFAULT 0,
        variance_justification TEXT NOT NULL DEFAULT '',
        status TEXT NOT NULL DEFAULT 'OUVERTE',
        opened_at TEXT NOT NULL DEFAULT (datetime('now')),
        closed_at TEXT
      );

      CREATE TABLE IF NOT EXISTS refunds_cancellations (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        reference TEXT NOT NULL UNIQUE,
        ticket_id INTEGER NOT NULL REFERENCES tickets(id),
        sale_id INTEGER NOT NULL REFERENCES sales(id),
        client_id INTEGER NOT NULL REFERENCES clients(id),
        kind TEXT NOT NULL,
        amount_dzd INTEGER NOT NULL,
        units_restored INTEGER NOT NULL DEFAULT 0,
        reason TEXT NOT NULL,
        status TEXT NOT NULL DEFAULT 'APPROUVE',
        created_by_user_id INTEGER REFERENCES users(id),
        created_at TEXT NOT NULL DEFAULT (datetime('now'))
      );

      CREATE TABLE IF NOT EXISTS favorites (
        client_id INTEGER NOT NULL REFERENCES clients(id) ON DELETE CASCADE,
        offer_id INTEGER NOT NULL REFERENCES offers(id) ON DELETE CASCADE,
        created_at TEXT NOT NULL DEFAULT (datetime('now')),
        PRIMARY KEY (client_id, offer_id)
      );

      CREATE TABLE IF NOT EXISTS notifications (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        user_id INTEGER REFERENCES users(id) ON DELETE CASCADE,
        client_id INTEGER REFERENCES clients(id) ON DELETE CASCADE,
        title TEXT NOT NULL,
        message TEXT NOT NULL,
        is_read INTEGER NOT NULL DEFAULT 0,
        created_at TEXT NOT NULL DEFAULT (datetime('now'))
      );

      CREATE TABLE IF NOT EXISTS support_tickets (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        reference TEXT NOT NULL UNIQUE,
        client_id INTEGER NOT NULL REFERENCES clients(id),
        subject TEXT NOT NULL,
        message TEXT NOT NULL,
        status TEXT NOT NULL DEFAULT 'OUVERT',
        reply TEXT NOT NULL DEFAULT '',
        created_at TEXT NOT NULL DEFAULT (datetime('now'))
      );

      CREATE TABLE IF NOT EXISTS audit_logs (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        actor_user_id INTEGER REFERENCES users(id),
        actor_name TEXT NOT NULL,
        actor_role TEXT NOT NULL,
        action TEXT NOT NULL,
        target_type TEXT NOT NULL,
        target_id TEXT NOT NULL,
        details_json TEXT NOT NULL DEFAULT '{}',
        created_at TEXT NOT NULL DEFAULT (datetime('now'))
      );
    `);

    db.prepare('INSERT INTO schema_migrations (name) VALUES (?)').run('001_initial_silat_schema');
  }
}

function seedReferenceData(db: DatabaseSync): void {
  const wilayaCount = (db.prepare('SELECT COUNT(*) as c FROM wilayas').get() as { c: number }).c;
  if (wilayaCount === 0) {
    const stmt = db.prepare(
      'INSERT INTO wilayas (code, name, region, network_status, has_physical_agency, commercial_zone_active) VALUES (?, ?, ?, ?, ?, ?)'
    );
    const activeCommercial = new Set(['27', '31', '16', '06', '13', '08']);
    for (const w of ALL_58_WILAYAS) {
      const isMosta = w.code === '27';
      const isActive = activeCommercial.has(w.code);
      stmt.run(
        w.code,
        w.name,
        w.region,
        isMosta ? 'SIEGE_ACTIF' : isActive ? 'ACTIVE' : 'PLANIFIEE',
        isMosta ? 1 : 0,
        isActive ? 1 : 0
      );
    }
  }

  const configCount = (db.prepare('SELECT COUNT(*) as c FROM app_config').get() as { c: number }).c;
  if (configCount === 0) {
    const insertCfg = db.prepare('INSERT INTO app_config (key, value) VALUES (?, ?)');
    insertCfg.run('company_name', 'SILAT AL DJAZAÏR');
    insertCfg.run('company_legal_form', 'Agence de Voyages et Opérateur Touristique Privé');
    insertCfg.run('founder_name', 'Abdelaaziz Bendjebour');
    insertCfg.run('hq_city', 'Mostaganem, Algérie');
    insertCfg.run('hq_address', 'Boulevard de la Mer, Salamandre, 27000 Mostaganem');
    insertCfg.run('rc_number', 'RC 27/00-0481920B26');
    insertCfg.run('nif_number', 'NIF 002627048192045');
    insertCfg.run('tourism_license', 'Agrément Tourisme Privé — Dossier d’exploitation interne');
    insertCfg.run('units_validity_days', '365');
    insertCfg.run('doc_prefix_FACTURE_CLIENT', 'FAC');
    insertCfg.run('doc_prefix_DEVIS', 'DEV');
    insertCfg.run('doc_prefix_RECU_ENCAISSEMENT', 'REC');
    insertCfg.run('doc_prefix_BORDEREAU_REGLEMENT', 'BRD');
  }

  const agencyCount = (db.prepare('SELECT COUNT(*) as c FROM agencies').get() as { c: number }).c;
  if (agencyCount === 0) {
    const insertAgency = db.prepare(
      'INSERT INTO agencies (code, name, type, wilaya_code, commune, address, manager_name, phone) VALUES (?, ?, ?, ?, ?, ?, ?, ?)'
    );
    insertAgency.run(
      'AG-27-01',
      'Siège Central & Agence Pilote Mostaganem',
      'SIEGE_CENTRAL',
      '27',
      'Mostaganem',
      'Boulevard de la Mer, Quartier Salamandre, Mostaganem',
      'Abdelaaziz Bendjebour',
      '045 41 22 10'
    );
    insertAgency.run(
      'GU-27-02',
      'Guichet Maritime Salamandre',
      'GUICHET',
      '27',
      'Mostaganem',
      'Esplanade du Port de Plaisance, Salamandre, Mostaganem',
      'Yacine Benali',
      '045 41 22 18'
    );
    insertAgency.run(
      'ZC-31-01',
      'Zone Commerciale Oran Littoral',
      'ZONE_COMMERCIALISATION',
      '31',
      'Oran',
      'Déploiement réseau conventionné sans agence physique propre',
      'Kamel Mansouri',
      '041 33 80 12'
    );
  }

  const providerCount = (db.prepare('SELECT COUNT(*) as c FROM providers').get() as { c: number }).c;
  if (providerCount === 0) {
    const insertProvider = db.prepare(
      `INSERT INTO providers (code, name, category, wilaya_code, commune, address, contact_name, phone, email, nif, nis, rc, rib, commission_rate, booking_terms, compliance_status)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    );
    insertProvider.run(
      'PRV-27-001',
      'Club Nautique Les Sablettes',
      'Activités nautiques',
      '27',
      'Mazagran',
      'Corniche Les Sablettes, Mostaganem',
      'Sofiane Khelifi',
      '0550 42 18 90',
      'contact@sablettes-nautique.dz',
      '001927012345678',
      '198427010012345',
      'RC 27/01-112233',
      '00200027270012345678',
      15,
      'Présentation du billet QR 15 minutes avant embarquement. Gilet fourni.',
      'CONFORME'
    );
    insertProvider.run(
      'PRV-06-001',
      'Yemma Gouraya Kayak & Cap Carbon',
      'Kayak',
      '06',
      'Béjaïa',
      'Port de Tala Yilef, Béjaïa',
      'Nabil Ait Ahmed',
      '0551 74 30 11',
      'resa@gouraya-kayak.dz',
      '002006045678912',
      '199006010045678',
      'RC 06/00-224466',
      '00200006060098765432',
      14,
      'Sortie encadrée matin et après-midi selon météo marine.',
      'CONFORME'
    );
    insertProvider.run(
      'PRV-13-001',
      'Diwan Patrimoine & Zellige Tlemcen',
      'Patrimoine et visites guidées',
      '13',
      'Tlemcen',
      'Place El Mechouar, Tlemcen',
      'Meriem Bouabdallah',
      '0552 88 19 44',
      'visites@diwan-tlemcen.dz',
      '001813078945612',
      '198613010078945',
      'RC 13/00-335577',
      '00200013130045612378',
      12,
      'Visite guidée de 3h incluant accès palais et atelier artisanal.',
      'CONFORME'
    );
    insertProvider.run(
      'PRV-08-001',
      'Bivouac Erg Taghit Oasis',
      'Excursions organisées',
      '08',
      'Taghit',
      'Palmeraie Sud, Taghit, Béchar',
      'Abdelkader Saidi',
      '0554 11 90 25',
      'camp@taghit-oasis.dz',
      '002108032165498',
      '198908010032165',
      'RC 08/00-446688',
      '00200008080032165498',
      18,
      'Accueil à 15h00, excursion 4x4 dunes et dîner saharien inclus.',
      'CONFORME'
    );

    const insertConv = db.prepare(
      `INSERT INTO conventions (reference, provider_id, title, commission_rate, settlement_delay_days, start_date, end_date, terms, status, signed_by)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    );
    insertConv.run(
      'CONV-27-2026-001',
      1,
      'Convention Partenaire Nautique Mostaganem',
      15,
      7,
      '2026-01-01',
      '2027-12-31',
      'Distribution exclusive VOYAGEUR et guichets SILAT AL DJAZAÏR. Règlement sous 7 jours après scan QR.',
      'ACTIVE',
      'Abdelaaziz Bendjebour'
    );
    insertConv.run(
      'CONV-06-2026-001',
      2,
      'Convention Réseau Littoral Béjaïa',
      14,
      7,
      '2026-02-01',
      '2027-12-31',
      'Tarif public garanti. Validation obligatoire via Smart Caisse Prestataire.',
      'ACTIVE',
      'Abdelaaziz Bendjebour'
    );
    insertConv.run(
      'CONV-13-2026-001',
      3,
      'Convention Circuits Culturels Tlemcen',
      12,
      10,
      '2026-02-15',
      '2027-12-31',
      'Visites guidées certifiées. Règlement décadaire sur présentation des bons scannés.',
      'ACTIVE',
      'Abdelaaziz Bendjebour'
    );
    insertConv.run(
      'CONV-08-2026-001',
      4,
      'Convention Expériences Sahariennes Taghit',
      18,
      7,
      '2026-03-01',
      '2027-12-31',
      'Séjours dunes et oasis. Assurance et logistique prises en charge par le prestataire.',
      'ACTIVE',
      'Abdelaaziz Bendjebour'
    );
  }

  const offerCount = (db.prepare('SELECT COUNT(*) as c FROM offers').get() as { c: number }).c;
  if (offerCount === 0) {
    const insertOffer = db.prepare(
      `INSERT INTO offers (code, provider_id, title, category, wilaya_code, commune, description, duration_label, price_dzd, units_price, commission_rate, capacity_per_slot, available_slots, image_url, is_published)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    );
    insertOffer.run(
      'OFR-27-001',
      1,
      'Sortie Côtière & Bateau Plaisance Salamandre',
      'Excursions en bateau',
      '27',
      'Mostaganem',
      'Navigation côtière au départ du port de Salamandre vers les falaises dorées de Mostaganem avec pause baignade.',
      '2h00',
      3500,
      3500,
      15,
      12,
      24,
      '/src/assets/images/hero_mostaganem_coast_1796242819475.jpg',
      1
    );
    insertOffer.run(
      'OFR-06-001',
      2,
      'Exploration Kayak Crique Cap Carbon',
      'Kayak',
      '06',
      'Béjaïa',
      'Parcours en kayak de mer biplace dans les criques émeraude du Parc National de Gouraya avec moniteur diplômé.',
      '2h30',
      2800,
      2800,
      14,
      10,
      18,
      '/src/assets/images/exp_kayak_mediterranean_1796242819957.jpg',
      1
    );
    insertOffer.run(
      'OFR-13-001',
      3,
      'Circuit Palais El Mechouar & Médina de Tlemcen',
      'Patrimoine et visites guidées',
      '13',
      'Tlemcen',
      'Découverte architecturale des palais zianides, zelliges historiques et artisans du cuir avec guide conférencier.',
      '3h00',
      1900,
      1900,
      12,
      15,
      30,
      '/src/assets/images/exp_casbah_heritage_1796242819309.jpg',
      1
    );
    insertOffer.run(
      'OFR-08-001',
      4,
      'Coucher de Soleil Dunes & Bivouac Taghit',
      'Excursions organisées',
      '08',
      'Taghit',
      'Randonnée sur le Grand Erg Occidental, thé saharien sous tente traditionnelle et observation astronomique.',
      'Demi-journée',
      6500,
      6500,
      18,
      16,
      16,
      '/src/assets/images/exp_sahara_oasis_1796242820328.jpg',
      1
    );
  }

  const stockCount = (
    db.prepare('SELECT COUNT(*) as c FROM card_ticket_stocks').get() as { c: number }
  ).c;
  if (stockCount === 0) {
    const insertStock = db.prepare(
      'INSERT INTO card_ticket_stocks (agency_id, item_type, label, quantity_available, min_threshold) VALUES (?, ?, ?, ?, ?)'
    );
    insertStock.run(1, 'CARTE_RECHARGE_2000', 'Cartes Recharge 2 000 Unités', 120, 25);
    insertStock.run(1, 'CARTE_RECHARGE_5000', 'Cartes Recharge 5 000 Unités', 85, 20);
    insertStock.run(2, 'BILLET_THERMIQUE', 'Rouleaux Billets QR Guichet', 40, 10);
  }

  const cardCount = (
    db.prepare('SELECT COUNT(*) as c FROM recharge_cards').get() as { c: number }
  ).c;
  if (cardCount === 0) {
    const insertCard = db.prepare(
      `INSERT INTO recharge_cards (batch_code, card_number, secret_code, units_amount, price_dzd, card_type, status, agency_id)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
    );
    insertCard.run('LOT-2026-01', 'SL-27-10001', 'SILAT-2000-A1', 2000, 2000, 'CARTE_PHYSIQUE', 'DISTRIBUEE', 1);
    insertCard.run('LOT-2026-01', 'SL-27-10002', 'SILAT-5000-B2', 5000, 5000, 'CARTE_PHYSIQUE', 'DISTRIBUEE', 1);
    insertCard.run('LOT-2026-02', 'SL-27-20001', 'DIGI-3000-C3', 3000, 3000, 'CODE_NUMERIQUE', 'DISTRIBUEE', 1);
    insertCard.run('LOT-2026-02', 'SL-27-20002', 'DIGI-10000-D4', 10000, 10000, 'CODE_NUMERIQUE', 'EN_STOCK', 1);
  }

  const supplierCount = (db.prepare('SELECT COUNT(*) as c FROM suppliers').get() as { c: number }).c;
  if (supplierCount === 0) {
    const insertSupp = db.prepare(
      'INSERT INTO suppliers (code, name, category, wilaya_code, phone, nif) VALUES (?, ?, ?, ?, ?, ?)'
    );
    insertSupp.run('FRN-27-01', 'Imprimerie Ouest Cartes & Billets', 'Impression & Cartes', '27', '045 42 10 99', '001527098765432');
    insertSupp.run('FRN-16-01', 'Maghreb Équipements TPE & Scanners', 'Matériel Caisse', '16', '021 65 44 10', '001716011223344');

    const insertSuppInv = db.prepare(
      'INSERT INTO supplier_invoices (reference, supplier_id, description, amount_dzd, paid_dzd, status, due_date) VALUES (?, ?, ?, ?, ?, ?, ?)'
    );
    insertSuppInv.run('FFRN-2026-001', 1, 'Lot initial 500 cartes de recharge PVC SILAT', 42000, 42000, 'PAYEE', '2026-03-15');
    insertSuppInv.run('FFRN-2026-002', 2, '2 Lecteurs QR sans fil Smart Scan Mostaganem', 28000, 0, 'A_PAYER', '2026-12-30');
  }

  const clientCount = (db.prepare('SELECT COUNT(*) as c FROM clients').get() as { c: number }).c;
  if (clientCount === 0) {
    const insertClient = db.prepare(
      `INSERT INTO clients (code, full_name, phone, email, wilaya_code, address, segment, units_balance)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
    );
    insertClient.run('CLI-27-001', 'Amine Belkacem', '0550 14 28 36', 'amine.belkacem@exemple.dz', '27', 'Cité 5 Juillet, Mostaganem', 'Fidèle', 4500);
    insertClient.run('CLI-31-002', 'Samira Rahmani', '0661 88 22 41', 'samira.rahmani@exemple.dz', '31', 'Canastel, Oran', 'Particulier', 2000);
  }

  const closureCount = (db.prepare('SELECT COUNT(*) as c FROM cash_closures').get() as { c: number }).c;
  if (closureCount === 0) {
    db.prepare(
      `INSERT INTO cash_closures (reference, agency_id, opening_float_dzd, expected_cash_dzd, counted_cash_dzd, variance_dzd, variance_justification, status)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
    ).run('CAISSE-27-OPEN-01', 1, 15000, 15000, 0, 0, '', 'OUVERTE');
  }
}
