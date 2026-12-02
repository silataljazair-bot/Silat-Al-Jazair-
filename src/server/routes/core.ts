import { Router } from 'express';
import type { DatabaseSync } from 'node:sqlite';
import { calculateFinancialSummary } from '../../shared/finance.ts';
import { ROLES_MATRIX, type RoleCode } from '../../shared/wilayas.ts';
import { getCibEdahabiaConfig, getSilatEnv } from '../config.ts';
import { nextDocumentNumber, runInTransaction, writeAuditLog } from '../db.ts';
import {
  hashPassword,
  requireAuthMiddleware,
  requireRoles,
  type AuthedRequest,
} from '../security.ts';
import {
  executeSaleAndTicket,
  getProviderPayableBalance,
  processRefundOrCancellation,
  rechargeClientUnits,
  recordProviderSettlement,
  verifyAndRealizeTicket,
  type ActorContext,
} from '../services/operations.ts';
import { resolveSessionUser } from './auth.ts';

function toActor(req: AuthedRequest): ActorContext {
  return {
    userId: req.user?.id ?? null,
    name: req.user?.full_name ?? 'Système',
    role: req.user?.role_code ?? 'SUPER_ADMIN',
    agencyId: req.user?.agency_id ?? 1,
    providerId: req.user?.provider_id ?? null,
  };
}

const CORE_STAFF_ROLES: RoleCode[] = [
  'SUPER_ADMIN',
  'DIRECTION_GENERALE',
  'DIRECTION_COMMERCIALE',
  'RESPONSABLE_AGENCE',
  'AGENT_GUICHET',
  'RESPONSABLE_FINANCIER',
  'COMPTABILITE',
  'RESPONSABLE_RESEAU',
  'GESTIONNAIRE_PRESTATAIRES',
  'SUPPORT_CLIENT',
  'CONTROLEUR_AUDITEUR',
  'ADMIN_TECHNIQUE',
];

export function createCoreRouter(db: DatabaseSync): Router {
  const router = Router();
  const auth = requireAuthMiddleware((tok) => resolveSessionUser(db, tok));

  router.use(auth);
  router.use(requireRoles(CORE_STAFF_ROLES));

  // 1 & 2. Founder Dashboard & Direction Générale (with filters by period, wilaya, agency, provider, category)
  router.get('/dashboard', (req, res) => {
    const wilaya = (req.query.wilaya as string) || '';
    const agencyId = req.query.agencyId ? Number(req.query.agencyId) : null;
    const providerId = req.query.providerId ? Number(req.query.providerId) : null;
    const category = (req.query.category as string) || '';
    const period = (req.query.period as string) || 'all';

    let dateCondition = '';
    if (period === 'today') {
      dateCondition = ` AND date(s.created_at) = date('now')`;
    } else if (period === 'month') {
      dateCondition = ` AND strftime('%Y-%m', s.created_at) = strftime('%Y-%m', 'now')`;
    }

    const salesWhere: string[] = ['1=1'];
    const salesParams: unknown[] = [];
    if (wilaya) {
      salesWhere.push('o.wilaya_code = ?');
      salesParams.push(wilaya);
    }
    if (agencyId) {
      salesWhere.push('s.agency_id = ?');
      salesParams.push(agencyId);
    }
    if (providerId) {
      salesWhere.push('s.provider_id = ?');
      salesParams.push(providerId);
    }
    if (category) {
      salesWhere.push('o.category = ?');
      salesParams.push(category);
    }

    const salesRows = db
      .prepare(
        `SELECT s.*, o.title as offer_title, o.category, o.wilaya_code, p.name as provider_name, a.name as agency_name
         FROM sales s
         JOIN offers o ON o.id = s.offer_id
         JOIN providers p ON p.id = s.provider_id
         LEFT JOIN agencies a ON a.id = s.agency_id
         WHERE ${salesWhere.join(' AND ')} ${dateCondition}
         ORDER BY s.created_at DESC`
      )
      .all(...salesParams) as Record<string, unknown>[];

    const allFinEntries = db
      .prepare('SELECT entry_type, direction, amount_dzd FROM financial_entries')
      .all() as { entry_type: string; direction: string; amount_dzd: number }[];
    const allUnitTxs = db
      .prepare('SELECT direction, units_delta FROM unit_transactions')
      .all() as { direction: string; units_delta: number }[];
    const allSettlements = db
      .prepare('SELECT amount_dzd FROM provider_settlements')
      .all() as { amount_dzd: number }[];

    const financial = calculateFinancialSummary(allFinEntries, allUnitTxs, allSettlements);

    const todaySales = db
      .prepare(
        `SELECT COUNT(*) as count, COALESCE(SUM(gross_amount_dzd), 0) as total
         FROM sales WHERE status = 'CONFIRMEE' AND date(created_at) = date('now')`
      )
      .get() as { count: number; total: number };

    const counts = {
      reservationsCount: (
        db.prepare(`SELECT COUNT(*) as c FROM reservations WHERE status IN ('EN_ATTENTE', 'CONFIRMEE')`).get() as {
          c: number;
        }
      ).c,
      clientsCount: (db.prepare('SELECT COUNT(*) as c FROM clients').get() as { c: number }).c,
      activeProvidersCount: (
        db.prepare('SELECT COUNT(*) as c FROM providers WHERE is_active = 1').get() as { c: number }
      ).c,
      publishedOffersCount: (
        db.prepare('SELECT COUNT(*) as c FROM offers WHERE is_published = 1').get() as { c: number }
      ).c,
      ticketsTotal: (db.prepare('SELECT COUNT(*) as c FROM tickets').get() as { c: number }).c,
      ticketsUsed: (
        db.prepare(`SELECT COUNT(*) as c FROM tickets WHERE status = 'Utilisé'`).get() as { c: number }
      ).c,
      ticketsAvailable: (
        db.prepare(`SELECT COUNT(*) as c FROM tickets WHERE status IN ('Disponible', 'Confirmé')`).get() as {
          c: number;
        }
      ).c,
      anomaliesCount: (
        db.prepare('SELECT COUNT(*) as c FROM unit_transactions WHERE anomaly_flag = 1').get() as {
          c: number;
        }
      ).c,
      activeWilayasCount: (
        db
          .prepare(
            `SELECT COUNT(*) as c FROM wilayas WHERE network_status IN ('SIEGE_ACTIF', 'ACTIVE')`
          )
          .get() as { c: number }
      ).c,
    };

    const byWilaya = db
      .prepare(
        `SELECT w.code, w.name, w.network_status,
                COUNT(DISTINCT p.id) as providers_count,
                COUNT(DISTINCT s.id) as sales_count,
                COALESCE(SUM(s.gross_amount_dzd), 0) as turnover_dzd
         FROM wilayas w
         LEFT JOIN providers p ON p.wilaya_code = w.code AND p.is_active = 1
         LEFT JOIN offers o ON o.wilaya_code = w.code
         LEFT JOIN sales s ON s.offer_id = o.id AND s.status = 'CONFIRMEE'
         GROUP BY w.code
         HAVING providers_count > 0 OR sales_count > 0 OR w.network_status != 'PLANIFIEE'
         ORDER BY turnover_dzd DESC, providers_count DESC`
      )
      .all();

    const byCategory = db
      .prepare(
        `SELECT o.category,
                COUNT(DISTINCT s.id) as sales_count,
                COALESCE(SUM(s.gross_amount_dzd), 0) as turnover_dzd,
                COALESCE(SUM(s.commission_amount_dzd), 0) as commissions_dzd
         FROM offers o
         LEFT JOIN sales s ON s.offer_id = o.id AND s.status = 'CONFIRMEE'
         GROUP BY o.category
         ORDER BY turnover_dzd DESC`
      )
      .all();

    const byAgency = db
      .prepare(
        `SELECT a.id, a.code, a.name, a.type, a.wilaya_code,
                COUNT(DISTINCT s.id) as sales_count,
                COALESCE(SUM(s.gross_amount_dzd), 0) as turnover_dzd
         FROM agencies a
         LEFT JOIN sales s ON s.agency_id = a.id AND s.status = 'CONFIRMEE'
         GROUP BY a.id
         ORDER BY turnover_dzd DESC`
      )
      .all();

    res.json({
      financial,
      todaySales,
      counts,
      filteredSalesCount: salesRows.length,
      filteredTurnoverDzd: salesRows.reduce(
        (acc, r) => acc + (r.status === 'CONFIRMEE' ? Number(r.gross_amount_dzd || 0) : 0),
        0
      ),
      byWilaya,
      byCategory,
      byAgency,
      recentSales: salesRows.slice(0, 10),
    });
  });

  // 3. Agencies & Guichets
  router.get('/agencies', (_req, res) => {
    const rows = db
      .prepare(
        `SELECT a.*, w.name as wilaya_name FROM agencies a JOIN wilayas w ON w.code = a.wilaya_code ORDER BY a.id ASC`
      )
      .all();
    res.json({ agencies: rows });
  });

  router.post('/agencies', requireRoles(['SUPER_ADMIN', 'DIRECTION_GENERALE', 'RESPONSABLE_RESEAU']), (req: AuthedRequest, res) => {
    try {
      const { code, name, type, wilayaCode, commune, address, managerName, phone } = req.body as Record<string, string>;
      if (!name?.trim() || !wilayaCode?.trim()) {
        res.status(400).json({ error: 'Nom et wilaya requis.' });
        return;
      }
      const agCode = code?.trim() || nextDocumentNumber(db, 'AGENCY', 'AG');
      const ins = db
        .prepare(
          `INSERT INTO agencies (code, name, type, wilaya_code, commune, address, manager_name, phone)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
        )
        .run(
          agCode,
          name.trim(),
          type || 'GUICHET',
          wilayaCode,
          commune || '',
          address || '',
          managerName || 'Abdelaaziz Bendjebour',
          phone || ''
        );
      if (type === 'AGENCE_PHYSIQUE' || type === 'SIEGE_CENTRAL') {
        db.prepare(`UPDATE wilayas SET has_physical_agency = 1, network_status = 'ACTIVE' WHERE code = ?`).run(wilayaCode);
      } else {
        db.prepare(`UPDATE wilayas SET commercial_zone_active = 1, network_status = CASE WHEN network_status = 'PLANIFIEE' THEN 'ACTIVE' ELSE network_status END WHERE code = ?`).run(wilayaCode);
      }
      writeAuditLog(db, {
        actorUserId: req.user?.id,
        actorName: req.user?.full_name || '',
        actorRole: req.user?.role_code || '',
        action: 'CREATION_AGENCE',
        targetType: 'agency',
        targetId: String(ins.lastInsertRowid),
        details: { agCode, name, wilayaCode },
      });
      res.json({ id: Number(ins.lastInsertRowid), code: agCode });
    } catch (err) {
      res.status(400).json({ error: (err as Error).message });
    }
  });

  // 4. National Network (58 Wilayas)
  router.get('/wilayas', (_req, res) => {
    const rows = db
      .prepare(
        `SELECT w.*,
                (SELECT COUNT(*) FROM providers p WHERE p.wilaya_code = w.code AND p.is_active = 1) as providers_count,
                (SELECT COUNT(*) FROM offers o WHERE o.wilaya_code = w.code AND o.is_published = 1) as offers_count,
                (SELECT COUNT(*) FROM agencies a WHERE a.wilaya_code = w.code AND a.is_active = 1) as agencies_count
         FROM wilayas w ORDER BY w.code ASC`
      )
      .all();
    res.json({ wilayas: rows });
  });

  router.patch('/wilayas/:code', requireRoles(['SUPER_ADMIN', 'RESPONSABLE_RESEAU', 'DIRECTION_GENERALE']), (req: AuthedRequest, res) => {
    const { networkStatus, commercialZoneActive } = req.body as {
      networkStatus?: string;
      commercialZoneActive?: boolean;
    };
    db.prepare(
      `UPDATE wilayas SET network_status = COALESCE(?, network_status), commercial_zone_active = COALESCE(?, commercial_zone_active) WHERE code = ?`
    ).run(networkStatus ?? null, commercialZoneActive !== undefined ? (commercialZoneActive ? 1 : 0) : null, req.params.code);
    res.json({ ok: true });
  });

  // 5 & 6. Providers & Conventions + Professional Account Creation
  router.get('/providers', (_req, res) => {
    const rows = db
      .prepare(
        `SELECT p.*, w.name as wilaya_name,
                (SELECT COUNT(*) FROM offers o WHERE o.provider_id = p.id) as offers_count,
                (SELECT COUNT(*) FROM conventions c WHERE c.provider_id = p.id AND c.status = 'ACTIVE') as active_conventions,
                (SELECT username FROM users u WHERE u.provider_id = p.id LIMIT 1) as portal_username
         FROM providers p JOIN wilayas w ON w.code = p.wilaya_code ORDER BY p.id DESC`
      )
      .all() as Record<string, unknown>[];

    const enriched = rows.map((p) => ({
      ...p,
      ...getProviderPayableBalance(db, Number(p.id)),
    }));
    res.json({ providers: enriched });
  });

  router.post('/providers', requireRoles(['SUPER_ADMIN', 'RESPONSABLE_RESEAU', 'GESTIONNAIRE_PRESTATAIRES']), (req: AuthedRequest, res) => {
    try {
      const b = req.body as Record<string, string | number>;
      if (!String(b.name || '').trim() || !String(b.wilayaCode || '').trim()) {
        res.status(400).json({ error: 'Dénomination et wilaya du prestataire requises.' });
        return;
      }
      const resData = runInTransaction(db, () => {
        const code = nextDocumentNumber(db, 'PROVIDER', `PRV-${String(b.wilayaCode)}`);
        const ins = db
          .prepare(
            `INSERT INTO providers (code, name, category, wilaya_code, commune, address, contact_name, phone, email, nif, nis, rc, rib, commission_rate, booking_terms, compliance_status)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
          )
          .run(
            code,
            String(b.name).trim(),
            String(b.category || 'Activités nautiques'),
            String(b.wilayaCode),
            String(b.commune || ''),
            String(b.address || ''),
            String(b.contactName || ''),
            String(b.phone || ''),
            String(b.email || ''),
            String(b.nif || ''),
            String(b.nis || ''),
            String(b.rc || ''),
            String(b.rib || ''),
            Number(b.commissionRate ?? 15),
            String(b.bookingTerms || 'Présentation du billet QR 15 minutes avant la prestation.'),
            String(b.complianceStatus || 'CONFORME')
          );
        const providerId = Number(ins.lastInsertRowid);
        db.prepare(
          `UPDATE wilayas SET commercial_zone_active = 1, network_status = CASE WHEN network_status = 'PLANIFIEE' THEN 'ACTIVE' ELSE network_status END WHERE code = ?`
        ).run(String(b.wilayaCode));

        // Optional immediate professional account creation
        let portalUsername: string | null = null;
        if (b.portalUsername && b.portalPassword) {
          const uname = String(b.portalUsername).trim().toLowerCase();
          const uEmail = String(b.email || `${uname}@prestataire.silat.dz`).trim().toLowerCase();
          db.prepare(
            `INSERT INTO users (username, email, full_name, phone, role_code, provider_id, password_hash)
             VALUES (?, ?, ?, ?, 'PRESTATAIRE', ?, ?)`
          ).run(
            uname,
            uEmail,
            String(b.contactName || b.name).trim(),
            String(b.phone || ''),
            providerId,
            hashPassword(String(b.portalPassword))
          );
          portalUsername = uname;
        }

        writeAuditLog(db, {
          actorUserId: req.user?.id,
          actorName: req.user?.full_name || '',
          actorRole: req.user?.role_code || '',
          action: 'CREATION_PRESTATAIRE',
          targetType: 'provider',
          targetId: String(providerId),
          details: { code, name: b.name, wilayaCode: b.wilayaCode, portalUsername },
        });
        return { id: providerId, code, portalUsername };
      });
      res.json(resData);
    } catch (err) {
      res.status(400).json({ error: (err as Error).message });
    }
  });

  router.get('/conventions', (_req, res) => {
    const rows = db
      .prepare(
        `SELECT c.*, p.name as provider_name, p.code as provider_code, p.wilaya_code
         FROM conventions c JOIN providers p ON p.id = c.provider_id ORDER BY c.id DESC`
      )
      .all();
    res.json({ conventions: rows });
  });

  router.post('/conventions', requireRoles(['SUPER_ADMIN', 'RESPONSABLE_RESEAU', 'DIRECTION_GENERALE']), (req: AuthedRequest, res) => {
    try {
      const b = req.body as Record<string, string | number>;
      const providerId = Number(b.providerId);
      const provider = db.prepare('SELECT id, name, wilaya_code FROM providers WHERE id = ?').get(providerId) as
        | { id: number; name: string; wilaya_code: string }
        | undefined;
      if (!provider) {
        res.status(404).json({ error: 'Prestataire introuvable.' });
        return;
      }
      const ref = nextDocumentNumber(db, 'CONVENTION', `CONV-${provider.wilaya_code}`);
      const comm = Number(b.commissionRate ?? 15);
      const ins = db
        .prepare(
          `INSERT INTO conventions (reference, provider_id, title, commission_rate, settlement_delay_days, start_date, end_date, terms, status, signed_by)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'ACTIVE', ?)`
        )
        .run(
          ref,
          providerId,
          String(b.title || `Convention ${provider.name}`),
          comm,
          Number(b.settlementDelayDays ?? 7),
          String(b.startDate || new Date().toISOString().slice(0, 10)),
          String(b.endDate || '2027-12-31'),
          String(b.terms || 'Distribution catalogue VOYAGEUR et guichets SILAT. Règlement sur justificatifs scannés.'),
          String(b.signedBy || 'Abdelaaziz Bendjebour')
        );
      db.prepare('UPDATE providers SET commission_rate = ? WHERE id = ?').run(comm, providerId);

      const docNum = nextDocumentNumber(db, 'CONVENTION_DOC', 'CNV');
      db.prepare(
        `INSERT INTO documents (doc_number, doc_type, title, entity_type, entity_id, amount_dzd, status, payload_json, created_by_user_id)
         VALUES (?, 'CONVENTION', ?, 'convention', ?, 0, 'SIGNE', ?, ?)`
      ).run(
        docNum,
        `Convention ${ref} — ${provider.name}`,
        Number(ins.lastInsertRowid),
        JSON.stringify({ docNum, ref, providerName: provider.name, commissionRate: comm, terms: b.terms }),
        req.user?.id ?? null
      );

      writeAuditLog(db, {
        actorUserId: req.user?.id,
        actorName: req.user?.full_name || '',
        actorRole: req.user?.role_code || '',
        action: 'SIGNATURE_CONVENTION',
        targetType: 'convention',
        targetId: String(ins.lastInsertRowid),
        details: { ref, providerId, comm },
      });
      res.json({ id: Number(ins.lastInsertRowid), reference: ref, docNum });
    } catch (err) {
      res.status(400).json({ error: (err as Error).message });
    }
  });

  // 7. Offers / Catalogue
  router.get('/offers', (_req, res) => {
    const rows = db
      .prepare(
        `SELECT o.*, p.name as provider_name, w.name as wilaya_name
         FROM offers o
         JOIN providers p ON p.id = o.provider_id
         JOIN wilayas w ON w.code = o.wilaya_code
         ORDER BY o.id DESC`
      )
      .all();
    res.json({ offers: rows });
  });

  router.post('/offers', requireRoles(['SUPER_ADMIN', 'RESPONSABLE_RESEAU', 'GESTIONNAIRE_PRESTATAIRES', 'DIRECTION_COMMERCIALE']), (req: AuthedRequest, res) => {
    try {
      const b = req.body as Record<string, string | number | boolean>;
      const providerId = Number(b.providerId);
      const provider = db
        .prepare('SELECT id, wilaya_code, commune, commission_rate, category FROM providers WHERE id = ?')
        .get(providerId) as
        | { id: number; wilaya_code: string; commune: string; commission_rate: number; category: string }
        | undefined;
      if (!provider) {
        res.status(404).json({ error: 'Prestataire introuvable.' });
        return;
      }
      const code = nextDocumentNumber(db, 'OFFER', `OFR-${provider.wilaya_code}`);
      const price = Math.round(Number(b.priceDzd));
      const comm = b.commissionRate !== undefined ? Number(b.commissionRate) : provider.commission_rate;
      const imageUrl = String(
        b.imageUrl ||
          (String(b.category || provider.category).toLowerCase().includes('jet')
            ? '/src/assets/images/exp_oran_jetski_1796242819325.jpg'
            : '/src/assets/images/hero_mostaganem_coast_1796242819475.jpg')
      );
      const ins = db
        .prepare(
          `INSERT INTO offers (code, provider_id, title, category, wilaya_code, commune, description, duration_label, price_dzd, units_price, commission_rate, capacity_per_slot, available_slots, image_url, is_published)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
        )
        .run(
          code,
          providerId,
          String(b.title).trim(),
          String(b.category || provider.category),
          String(b.wilayaCode || provider.wilaya_code),
          String(b.commune || provider.commune),
          String(b.description || 'Prestation touristique distribuée par SILAT AL DJAZAÏR.'),
          String(b.durationLabel || '1h00'),
          price,
          price,
          comm,
          Number(b.capacityPerSlot ?? 10),
          Number(b.availableSlots ?? 20),
          imageUrl,
          b.isPublished === false ? 0 : 1
        );
      writeAuditLog(db, {
        actorUserId: req.user?.id,
        actorName: req.user?.full_name || '',
        actorRole: req.user?.role_code || '',
        action: 'CREATION_OFFRE',
        targetType: 'offer',
        targetId: String(ins.lastInsertRowid),
        details: { code, title: b.title, price, comm },
      });
      res.json({ id: Number(ins.lastInsertRowid), code });
    } catch (err) {
      res.status(400).json({ error: (err as Error).message });
    }
  });

  router.patch('/offers/:id/publish', (req: AuthedRequest, res) => {
    const { isPublished } = req.body as { isPublished: boolean };
    db.prepare('UPDATE offers SET is_published = ? WHERE id = ?').run(isPublished ? 1 : 0, Number(req.params.id));
    res.json({ ok: true });
  });

  // 8. Clients & CRM
  router.get('/clients', (_req, res) => {
    const rows = db
      .prepare(
        `SELECT c.*, w.name as wilaya_name,
                (SELECT COUNT(*) FROM sales s WHERE s.client_id = c.id AND s.status = 'CONFIRMEE') as orders_count,
                (SELECT COALESCE(SUM(s.gross_amount_dzd), 0) FROM sales s WHERE s.client_id = c.id AND s.status = 'CONFIRMEE') as total_spent_dzd
         FROM clients c JOIN wilayas w ON w.code = c.wilaya_code ORDER BY c.id DESC`
      )
      .all();
    res.json({ clients: rows });
  });

  router.post('/clients', (req: AuthedRequest, res) => {
    try {
      const b = req.body as Record<string, string>;
      if (!b.fullName?.trim() || !b.phone?.trim()) {
        res.status(400).json({ error: 'Nom complet et téléphone requis.' });
        return;
      }
      const code = nextDocumentNumber(db, 'CLIENT', 'CLI');
      const ins = db
        .prepare(
          `INSERT INTO clients (code, full_name, phone, email, wilaya_code, address, segment, units_balance)
           VALUES (?, ?, ?, ?, ?, ?, ?, 0)`
        )
        .run(
          code,
          b.fullName.trim(),
          b.phone.trim(),
          (b.email || '').trim().toLowerCase(),
          b.wilayaCode || '27',
          b.address || '',
          b.segment || 'Particulier'
        );
      writeAuditLog(db, {
        actorUserId: req.user?.id,
        actorName: req.user?.full_name || '',
        actorRole: req.user?.role_code || '',
        action: 'CREATION_CLIENT',
        targetType: 'client',
        targetId: String(ins.lastInsertRowid),
        details: { code, fullName: b.fullName },
      });
      res.json({ id: Number(ins.lastInsertRowid), code });
    } catch (err) {
      res.status(400).json({ error: (err as Error).message });
    }
  });

  // 9. Reservations
  router.get('/reservations', (_req, res) => {
    const rows = db
      .prepare(
        `SELECT r.*, c.full_name as client_name, c.phone as client_phone, o.title as offer_title, p.name as provider_name
         FROM reservations r
         JOIN clients c ON c.id = r.client_id
         JOIN offers o ON o.id = r.offer_id
         JOIN providers p ON p.id = r.provider_id
         ORDER BY r.id DESC`
      )
      .all();
    res.json({ reservations: rows });
  });

  router.post('/reservations', (req: AuthedRequest, res) => {
    try {
      const b = req.body as {
        clientId: number;
        offerId: number;
        quantity?: number;
        scheduledDate?: string;
        notes?: string;
      };
      const offer = db
        .prepare('SELECT id, provider_id, price_dzd FROM offers WHERE id = ?')
        .get(Number(b.offerId)) as { id: number; provider_id: number; price_dzd: number } | undefined;
      if (!offer) {
        res.status(404).json({ error: 'Offre introuvable.' });
        return;
      }
      const qty = Math.max(1, Number(b.quantity || 1));
      const total = offer.price_dzd * qty;
      const ref = nextDocumentNumber(db, 'RESERVATION', 'RSV');
      const ins = db
        .prepare(
          `INSERT INTO reservations (reference, client_id, offer_id, provider_id, agency_id, quantity, scheduled_date, total_dzd, status, notes)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'CONFIRMEE', ?)`
        )
        .run(
          ref,
          Number(b.clientId),
          offer.id,
          offer.provider_id,
          req.user?.agency_id ?? 1,
          qty,
          b.scheduledDate || new Date().toISOString().slice(0, 10),
          total,
          b.notes || ''
        );
      const docNum = nextDocumentNumber(db, 'BON_RESERVATION', 'BRV');
      db.prepare(
        `INSERT INTO documents (doc_number, doc_type, title, entity_type, entity_id, amount_dzd, status, payload_json, created_by_user_id)
         VALUES (?, 'BON_RESERVATION', ?, 'reservation', ?, ?, 'EMIS', ?, ?)`
      ).run(
        docNum,
        `Bon de réservation ${ref}`,
        Number(ins.lastInsertRowid),
        total,
        JSON.stringify({ docNum, ref, total, qty }),
        req.user?.id ?? null
      );
      res.json({ id: Number(ins.lastInsertRowid), reference: ref, docNum });
    } catch (err) {
      res.status(400).json({ error: (err as Error).message });
    }
  });

  // 10. Sales & Ticket creation
  router.get('/sales', (_req, res) => {
    const rows = db
      .prepare(
        `SELECT s.*, c.full_name as client_name, o.title as offer_title, o.wilaya_code, p.name as provider_name, a.name as agency_name
         FROM sales s
         JOIN clients c ON c.id = s.client_id
         JOIN offers o ON o.id = s.offer_id
         JOIN providers p ON p.id = s.provider_id
         LEFT JOIN agencies a ON a.id = s.agency_id
         ORDER BY s.id DESC`
      )
      .all();
    res.json({ sales: rows });
  });

  router.post('/sales', (req: AuthedRequest, res) => {
    try {
      const b = req.body as {
        clientId: number;
        offerId: number;
        quantity?: number;
        paymentChannel: 'UNITES_VOYAGEUR' | 'ESPECES_GUICHET' | 'TPE_CARTE_CIB' | 'VIREMENT';
        reservationId?: number;
        idempotencyKey?: string;
      };
      const result = executeSaleAndTicket(db, {
        clientId: Number(b.clientId),
        offerId: Number(b.offerId),
        quantity: Number(b.quantity || 1),
        paymentChannel: b.paymentChannel || 'UNITES_VOYAGEUR',
        agencyId: req.user?.agency_id ?? 1,
        reservationId: b.reservationId ? Number(b.reservationId) : null,
        idempotencyKey: b.idempotencyKey,
        actor: toActor(req),
      });
      res.json(result);
    } catch (err) {
      res.status(400).json({ error: (err as Error).message });
    }
  });

  // 11. Tickets & QR verification (Smart Scan)
  router.get('/tickets', (_req, res) => {
    const rows = db
      .prepare(
        `SELECT t.*, c.full_name as client_name, c.phone as client_phone,
                o.title as offer_title, o.wilaya_code, p.name as provider_name,
                s.reference as sale_ref, s.gross_amount_dzd, s.commission_amount_dzd, s.provider_net_dzd
         FROM tickets t
         JOIN clients c ON c.id = t.client_id
         JOIN offers o ON o.id = t.offer_id
         JOIN providers p ON p.id = t.provider_id
         JOIN sales s ON s.id = t.sale_id
         ORDER BY t.id DESC`
      )
      .all();
    res.json({ tickets: rows });
  });

  router.post('/tickets/scan', (req: AuthedRequest, res) => {
    try {
      const { codeOrToken } = req.body as { codeOrToken: string };
      const result = verifyAndRealizeTicket(db, {
        codeOrToken,
        channel: 'SMART_SCAN_CORE',
        actor: toActor(req),
      });
      res.json(result);
    } catch (err) {
      res.status(400).json({ error: (err as Error).message });
    }
  });

  // 12. VOYAGEUR Units, Recharge Cards & Stocks
  router.get('/units', (_req, res) => {
    const transactions = db
      .prepare(
        `SELECT u.*, c.full_name as client_name, c.code as client_code
         FROM unit_transactions u
         JOIN clients c ON c.id = u.client_id
         ORDER BY u.id DESC LIMIT 150`
      )
      .all();
    const cards = db
      .prepare(
        `SELECT r.*, a.name as agency_name, c.full_name as redeemed_by_name
         FROM recharge_cards r
         LEFT JOIN agencies a ON a.id = r.agency_id
         LEFT JOIN clients c ON c.id = r.redeemed_by_client_id
         ORDER BY r.id DESC`
      )
      .all();
    const stocks = db
      .prepare(
        `SELECT s.*, a.name as agency_name FROM card_ticket_stocks s JOIN agencies a ON a.id = s.agency_id`
      )
      .all();
    res.json({ transactions, cards, stocks });
  });

  router.post('/units/recharge', (req: AuthedRequest, res) => {
    try {
      const b = req.body as {
        clientId: number;
        amountUnits: number;
        source: 'GUICHET_ESPECES' | 'CARTE_RECHARGE' | 'CODE_NUMERIQUE';
        cardSecretCode?: string;
        notes?: string;
        idempotencyKey?: string;
      };
      const result = rechargeClientUnits(db, {
        clientId: Number(b.clientId),
        amountUnits: Number(b.amountUnits || 0),
        source: b.source || 'GUICHET_ESPECES',
        agencyId: req.user?.agency_id ?? 1,
        cardSecretCode: b.cardSecretCode,
        notes: b.notes,
        idempotencyKey: b.idempotencyKey,
        actor: toActor(req),
      });
      res.json(result);
    } catch (err) {
      res.status(400).json({ error: (err as Error).message });
    }
  });

  router.post('/recharge-cards/batch', requireRoles(['SUPER_ADMIN', 'RESPONSABLE_AGENCE', 'ADMIN_TECHNIQUE', 'RESPONSABLE_FINANCIER']), (req: AuthedRequest, res) => {
    try {
      const { count, unitsAmount, cardType, agencyId } = req.body as {
        count: number;
        unitsAmount: number;
        cardType: 'CARTE_PHYSIQUE' | 'CODE_NUMERIQUE';
        agencyId?: number;
      };
      const qty = Math.min(50, Math.max(1, Number(count || 5)));
      const units = Math.max(500, Number(unitsAmount || 2000));
      const batchCode = nextDocumentNumber(db, 'CARD_BATCH', 'LOT');
      const created: { cardNumber: string; secretCode: string }[] = [];
      runInTransaction(db, () => {
        const ins = db.prepare(
          `INSERT INTO recharge_cards (batch_code, card_number, secret_code, units_amount, price_dzd, card_type, status, agency_id)
           VALUES (?, ?, ?, ?, ?, ?, 'DISTRIBUEE', ?)`
        );
        for (let i = 0; i < qty; i++) {
          const rand = Math.random().toString(36).slice(2, 6).toUpperCase();
          const cardNumber = nextDocumentNumber(db, 'CARD_NUM', 'SL');
          const secretCode = `${cardType === 'CODE_NUMERIQUE' ? 'DIGI' : 'SILAT'}-${units}-${rand}`;
          ins.run(batchCode, cardNumber, secretCode, units, units, cardType || 'CARTE_PHYSIQUE', agencyId || 1);
          created.push({ cardNumber, secretCode });
        }
        writeAuditLog(db, {
          actorUserId: req.user?.id,
          actorName: req.user?.full_name || '',
          actorRole: req.user?.role_code || '',
          action: 'GENERATION_LOT_CARTES',
          targetType: 'recharge_cards',
          targetId: batchCode,
          details: { qty, units, cardType },
        });
      });
      res.json({ batchCode, created });
    } catch (err) {
      res.status(400).json({ error: (err as Error).message });
    }
  });

  router.post('/stocks/adjust', (req: AuthedRequest, res) => {
    const { stockId, delta } = req.body as { stockId: number; delta: number };
    db.prepare(
      `UPDATE card_ticket_stocks SET quantity_available = MAX(0, quantity_available + ?), updated_at = datetime('now') WHERE id = ?`
    ).run(Math.round(Number(delta)), Number(stockId));
    res.json({ ok: true });
  });

  // 13. Finance, Settlements, Suppliers, Expenses, Quotes, Refunds, Exports
  router.get('/finance', (_req, res) => {
    const entries = db
      .prepare(
        `SELECT f.*, a.name as agency_name, p.name as provider_name, c.full_name as client_name
         FROM financial_entries f
         LEFT JOIN agencies a ON a.id = f.agency_id
         LEFT JOIN providers p ON p.id = f.provider_id
         LEFT JOIN clients c ON c.id = f.client_id
         ORDER BY f.id DESC LIMIT 200`
      )
      .all() as Record<string, unknown>[];
    const unitTxs = db
      .prepare('SELECT direction, units_delta FROM unit_transactions')
      .all() as { direction: string; units_delta: number }[];
    const settlements = db
      .prepare(
        `SELECT s.*, p.name as provider_name, p.code as provider_code
         FROM provider_settlements s JOIN providers p ON p.id = s.provider_id ORDER BY s.id DESC`
      )
      .all() as Record<string, unknown>[];

    const summary = calculateFinancialSummary(
      entries as { entry_type: string; direction: string; amount_dzd: number }[],
      unitTxs,
      settlements as { amount_dzd: number }[]
    );

    const providers = db
      .prepare('SELECT id, code, name, wilaya_code, commission_rate, rib FROM providers ORDER BY name ASC')
      .all() as { id: number; code: string; name: string; wilaya_code: string; commission_rate: number; rib: string }[];
    const providerAccounts = providers.map((p) => ({
      ...p,
      ...getProviderPayableBalance(db, p.id),
    }));

    const suppliers = db.prepare('SELECT * FROM suppliers ORDER BY id DESC').all();
    const supplierInvoices = db
      .prepare(
        `SELECT si.*, s.name as supplier_name FROM supplier_invoices si JOIN suppliers s ON s.id = si.supplier_id ORDER BY si.id DESC`
      )
      .all();

    res.json({
      summary,
      entries,
      settlements,
      providerAccounts,
      suppliers,
      supplierInvoices,
    });
  });

  router.post('/finance/expenses', requireRoles(['SUPER_ADMIN', 'RESPONSABLE_FINANCIER', 'COMPTABILITE', 'RESPONSABLE_AGENCE']), (req: AuthedRequest, res) => {
    try {
      const { amountDzd, description, paymentMethod, proofRef, agencyId } = req.body as {
        amountDzd: number;
        description: string;
        paymentMethod?: string;
        proofRef?: string;
        agencyId?: number;
      };
      const amt = Math.round(Number(amountDzd));
      if (!amt || amt <= 0 || !description?.trim()) {
        res.status(400).json({ error: 'Montant positif et libellé requis.' });
        return;
      }
      const ref = nextDocumentNumber(db, 'FIN_ENTRY', 'FIN');
      db.prepare(
        `INSERT INTO financial_entries (reference, entry_type, direction, amount_dzd, agency_id, payment_method, proof_ref, description, created_by_user_id)
         VALUES (?, 'DEPENSE_FONCTIONNEMENT', 'OUT', ?, ?, ?, ?, ?, ?)`
      ).run(
        ref,
        amt,
        agencyId || req.user?.agency_id || 1,
        paymentMethod || 'ESPECES_GUICHET',
        proofRef || ref,
        description.trim(),
        req.user?.id ?? null
      );
      writeAuditLog(db, {
        actorUserId: req.user?.id,
        actorName: req.user?.full_name || '',
        actorRole: req.user?.role_code || '',
        action: 'DEPENSE_FONCTIONNEMENT',
        targetType: 'financial_entry',
        targetId: ref,
        details: { amt, description },
      });
      res.json({ reference: ref, amountDzd: amt });
    } catch (err) {
      res.status(400).json({ error: (err as Error).message });
    }
  });

  router.post('/finance/settlements', requireRoles(['SUPER_ADMIN', 'RESPONSABLE_FINANCIER', 'COMPTABILITE']), (req: AuthedRequest, res) => {
    try {
      const b = req.body as {
        providerId: number;
        amountDzd: number;
        paymentMethod: 'VIREMENT_BANCAIRE' | 'CHEQUE' | 'ESPECES_AGENCE';
        proofRef: string;
        periodLabel?: string;
        notes?: string;
      };
      const result = recordProviderSettlement(db, {
        providerId: Number(b.providerId),
        amountDzd: Number(b.amountDzd),
        paymentMethod: b.paymentMethod || 'VIREMENT_BANCAIRE',
        proofRef: b.proofRef,
        periodLabel: b.periodLabel,
        notes: b.notes,
        actor: toActor(req),
      });
      res.json(result);
    } catch (err) {
      res.status(400).json({ error: (err as Error).message });
    }
  });

  router.post('/finance/supplier-invoices/:id/pay', requireRoles(['SUPER_ADMIN', 'RESPONSABLE_FINANCIER', 'COMPTABILITE']), (req: AuthedRequest, res) => {
    const id = Number(req.params.id);
    const inv = db.prepare('SELECT * FROM supplier_invoices WHERE id = ?').get(id) as
      | { id: number; reference: string; amount_dzd: number; paid_dzd: number; description: string }
      | undefined;
    if (!inv) {
      res.status(404).json({ error: 'Facture fournisseur introuvable.' });
      return;
    }
    const remaining = inv.amount_dzd - inv.paid_dzd;
    if (remaining <= 0) {
      res.status(400).json({ error: 'Facture déjà réglée.' });
      return;
    }
    runInTransaction(db, () => {
      db.prepare(`UPDATE supplier_invoices SET paid_dzd = amount_dzd, status = 'PAYEE' WHERE id = ?`).run(id);
      const ref = nextDocumentNumber(db, 'FIN_ENTRY', 'FIN');
      db.prepare(
        `INSERT INTO financial_entries (reference, entry_type, direction, amount_dzd, agency_id, payment_method, proof_ref, description, created_by_user_id)
         VALUES (?, 'DEPENSE_FONCTIONNEMENT', 'OUT', ?, 1, 'VIREMENT_BANCAIRE', ?, ?, ?)`
      ).run(ref, remaining, inv.reference, `Règlement fournisseur ${inv.reference} — ${inv.description}`, req.user?.id ?? null);
    });
    res.json({ ok: true });
  });

  // Refunds & Cancellations
  router.get('/refunds', (_req, res) => {
    const rows = db
      .prepare(
        `SELECT rc.*, c.full_name as client_name, t.ticket_number
         FROM refunds_cancellations rc
         JOIN clients c ON c.id = rc.client_id
         JOIN tickets t ON t.id = rc.ticket_id
         ORDER BY rc.id DESC`
      )
      .all();
    res.json({ refunds: rows });
  });

  router.post('/refunds', (req: AuthedRequest, res) => {
    try {
      const { ticketId, kind, reason } = req.body as {
        ticketId: number;
        kind: 'ANNULATION' | 'REMBOURSEMENT';
        reason: string;
      };
      const result = processRefundOrCancellation(db, {
        ticketId: Number(ticketId),
        kind: kind || 'REMBOURSEMENT',
        reason: reason || 'Demande client',
        actor: toActor(req),
      });
      res.json(result);
    } catch (err) {
      res.status(400).json({ error: (err as Error).message });
    }
  });

  // Quotes (Devis)
  router.get('/quotes', (_req, res) => {
    const rows = db
      .prepare(
        `SELECT q.*, c.full_name as client_name, o.title as offer_title
         FROM quotes q JOIN clients c ON c.id = q.client_id JOIN offers o ON o.id = q.offer_id
         ORDER BY q.id DESC`
      )
      .all();
    res.json({ quotes: rows });
  });

  router.post('/quotes', (req: AuthedRequest, res) => {
    try {
      const { clientId, offerId, quantity, validUntil, notes } = req.body as {
        clientId: number;
        offerId: number;
        quantity?: number;
        validUntil?: string;
        notes?: string;
      };
      const offer = db.prepare('SELECT id, title, price_dzd FROM offers WHERE id = ?').get(Number(offerId)) as
        | { id: number; title: string; price_dzd: number }
        | undefined;
      const client = db.prepare('SELECT id, full_name FROM clients WHERE id = ?').get(Number(clientId)) as
        | { id: number; full_name: string }
        | undefined;
      if (!offer || !client) {
        res.status(404).json({ error: 'Client ou prestation introuvable.' });
        return;
      }
      const qty = Math.max(1, Number(quantity || 1));
      const total = offer.price_dzd * qty;
      const ref = nextDocumentNumber(db, 'DEVIS', 'DEV');
      const vDate = validUntil || new Date(Date.now() + 15 * 24 * 3600 * 1000).toISOString().slice(0, 10);
      const ins = db
        .prepare(
          `INSERT INTO quotes (reference, client_id, offer_id, quantity, unit_price_dzd, total_dzd, valid_until, status, notes, created_by_user_id)
           VALUES (?, ?, ?, ?, ?, ?, ?, 'EMIS', ?, ?)`
        )
        .run(ref, client.id, offer.id, qty, offer.price_dzd, total, vDate, notes || '', req.user?.id ?? null);

      db.prepare(
        `INSERT INTO documents (doc_number, doc_type, title, entity_type, entity_id, amount_dzd, status, payload_json, created_by_user_id)
         VALUES (?, 'DEVIS', ?, 'quote', ?, ?, 'EMIS', ?, ?)`
      ).run(
        ref,
        `Devis ${client.full_name} — ${offer.title}`,
        Number(ins.lastInsertRowid),
        total,
        JSON.stringify({ docNumber: ref, clientName: client.full_name, offerTitle: offer.title, quantity: qty, totalDzd: total, validUntil: vDate }),
        req.user?.id ?? null
      );
      res.json({ id: Number(ins.lastInsertRowid), reference: ref, totalDzd: total });
    } catch (err) {
      res.status(400).json({ error: (err as Error).message });
    }
  });

  // Documents center (all 16 official document types)
  router.get('/documents', (req, res) => {
    const docType = (req.query.type as string) || '';
    const rows = docType
      ? db.prepare('SELECT * FROM documents WHERE doc_type = ? ORDER BY id DESC').all(docType)
      : db.prepare('SELECT * FROM documents ORDER BY id DESC LIMIT 200').all();
    res.json({ documents: rows });
  });

  // Users, Roles, Audit, Config, Backups
  router.get('/users', (_req, res) => {
    const users = db
      .prepare(
        `SELECT u.id, u.username, u.email, u.full_name, u.phone, u.role_code, u.agency_id, u.provider_id, u.is_active, u.created_at,
                a.name as agency_name, p.name as provider_name
         FROM users u
         LEFT JOIN agencies a ON a.id = u.agency_id
         LEFT JOIN providers p ON p.id = u.provider_id
         ORDER BY u.id DESC`
      )
      .all();
    res.json({ users, roles: ROLES_MATRIX });
  });

  router.post('/users', requireRoles(['SUPER_ADMIN', 'ADMIN_TECHNIQUE', 'DIRECTION_GENERALE']), (req: AuthedRequest, res) => {
    try {
      const b = req.body as {
        username: string;
        email: string;
        fullName: string;
        phone?: string;
        roleCode: RoleCode;
        agencyId?: number | null;
        providerId?: number | null;
        password: string;
      };
      if (!b.username?.trim() || !b.fullName?.trim() || !b.password || b.password.length < 6) {
        res.status(400).json({ error: 'Identifiant, nom complet et mot de passe (6+ car.) requis.' });
        return;
      }
      const ins = db
        .prepare(
          `INSERT INTO users (username, email, full_name, phone, role_code, agency_id, provider_id, password_hash)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
        )
        .run(
          b.username.trim().toLowerCase(),
          (b.email || `${b.username}@silat-aldjazair.dz`).trim().toLowerCase(),
          b.fullName.trim(),
          b.phone || '',
          b.roleCode,
          b.agencyId ?? null,
          b.providerId ?? null,
          hashPassword(b.password)
        );
      writeAuditLog(db, {
        actorUserId: req.user?.id,
        actorName: req.user?.full_name || '',
        actorRole: req.user?.role_code || '',
        action: 'CREATION_UTILISATEUR',
        targetType: 'user',
        targetId: String(ins.lastInsertRowid),
        details: { username: b.username, roleCode: b.roleCode },
      });
      res.json({ id: Number(ins.lastInsertRowid) });
    } catch (err) {
      res.status(400).json({ error: (err as Error).message });
    }
  });

  router.get('/audit', (_req, res) => {
    const logs = db.prepare('SELECT * FROM audit_logs ORDER BY id DESC LIMIT 200').all();
    res.json({ logs });
  });

  router.get('/config', (_req, res) => {
    const rows = db.prepare('SELECT * FROM app_config ORDER BY key ASC').all();
    res.json({
      config: rows,
      environment: getSilatEnv(),
      cibEdahabia: getCibEdahabiaConfig(),
    });
  });

  router.post('/config', requireRoles(['SUPER_ADMIN', 'ADMIN_TECHNIQUE']), (req: AuthedRequest, res) => {
    const { key, value } = req.body as { key: string; value: string };
    if (!key?.trim()) {
      res.status(400).json({ error: 'Clé requise.' });
      return;
    }
    db.prepare(
      `INSERT INTO app_config (key, value, updated_at) VALUES (?, ?, datetime('now'))
       ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = datetime('now')`
    ).run(key.trim(), String(value ?? ''));
    writeAuditLog(db, {
      actorUserId: req.user?.id,
      actorName: req.user?.full_name || '',
      actorRole: req.user?.role_code || '',
      action: 'MODIFICATION_CONFIG',
      targetType: 'app_config',
      targetId: key,
    });
    res.json({ ok: true });
  });

  router.get('/backup/export', requireRoles(['SUPER_ADMIN', 'ADMIN_TECHNIQUE', 'CONTROLEUR_AUDITEUR']), (_req, res) => {
    const snapshot = {
      exportedAt: new Date().toISOString(),
      environment: getSilatEnv(),
      agencies: db.prepare('SELECT * FROM agencies').all(),
      providers: db.prepare('SELECT * FROM providers').all(),
      conventions: db.prepare('SELECT * FROM conventions').all(),
      offers: db.prepare('SELECT * FROM offers').all(),
      clients: db.prepare('SELECT * FROM clients').all(),
      sales: db.prepare('SELECT * FROM sales').all(),
      tickets: db.prepare('SELECT * FROM tickets').all(),
      unitTransactions: db.prepare('SELECT * FROM unit_transactions').all(),
      financialEntries: db.prepare('SELECT * FROM financial_entries').all(),
      providerSettlements: db.prepare('SELECT * FROM provider_settlements').all(),
      documents: db.prepare('SELECT * FROM documents').all(),
    };
    res.json(snapshot);
  });

  // 18-Step End-to-End Founder Scenario Executor (Real persistent DB execution!)
  router.post('/scenario/run-oran-18-steps', requireRoles(['SUPER_ADMIN', 'DIRECTION_GENERALE']), (req: AuthedRequest, res) => {
    try {
      const { providerPassword } = (req.body || {}) as { providerPassword?: string };
      const provPass = (providerPassword || 'OranJet2026!').trim();
      const actor = toActor(req);

      const timeline: { step: number; label: string; detail: string }[] = [];

      // 1. Création prestataire à Oran
      const existingOran = db
        .prepare(`SELECT id, code, name FROM providers WHERE wilaya_code = '31' AND name = 'Oran Nautique Jet-Ski Pro' LIMIT 1`)
        .get() as { id: number; code: string; name: string } | undefined;

      let providerId: number;
      let providerCode: string;
      if (existingOran) {
        providerId = existingOran.id;
        providerCode = existingOran.code;
      } else {
        providerCode = nextDocumentNumber(db, 'PROVIDER', 'PRV-31');
        const pIns = db
          .prepare(
            `INSERT INTO providers (code, name, category, wilaya_code, commune, address, contact_name, phone, email, nif, rc, rib, commission_rate, compliance_status)
             VALUES (?, 'Oran Nautique Jet-Ski Pro', 'Jet-ski', '31', 'Aïn El Turck', 'Plage Eden, Corniche Oranaise, Oran', 'Karim Benyahia', '0555 31 00 88', 'karim@oran-jetski.dz', '002431099887766', 'RC 31/00-887766', '00200031310099887766', 15, 'CONFORME')`
          )
          .run(providerCode);
        providerId = Number(pIns.lastInsertRowid);
      }
      timeline.push({ step: 1, label: 'Prestataire Oran créé', detail: `${providerCode} — Oran Nautique Jet-Ski Pro (Wilaya 31)` });

      // 2. Enregistrement convention
      let convRef = (
        db.prepare('SELECT reference FROM conventions WHERE provider_id = ? LIMIT 1').get(providerId) as
          | { reference: string }
          | undefined
      )?.reference;
      if (!convRef) {
        convRef = nextDocumentNumber(db, 'CONVENTION', 'CONV-31');
        db.prepare(
          `INSERT INTO conventions (reference, provider_id, title, commission_rate, settlement_delay_days, start_date, end_date, terms, status, signed_by)
           VALUES (?, ?, 'Convention Jet-Ski Corniche Oranaise', 15, 7, '2026-01-01', '2027-12-31', 'Commission SILAT 15%. Validation QR obligatoire.', 'ACTIVE', 'Abdelaaziz Bendjebour')`
        ).run(convRef, providerId);
      }
      timeline.push({ step: 2, label: 'Convention enregistrée', detail: `${convRef} (Active)` });

      // 3. Création compte professionnel prestataire
      const provUsername = `oran.jetski.${providerId}`;
      let provUser = db
        .prepare('SELECT id, username FROM users WHERE provider_id = ? LIMIT 1')
        .get(providerId) as { id: number; username: string } | undefined;
      if (!provUser) {
        const uIns = db
          .prepare(
            `INSERT INTO users (username, email, full_name, phone, role_code, provider_id, password_hash)
             VALUES (?, ?, 'Karim Benyahia', '0555 31 00 88', 'PRESTATAIRE', ?, ?)`
          )
          .run(provUsername, `${provUsername}@prestataire.silat.dz`, providerId, hashPassword(provPass));
        provUser = { id: Number(uIns.lastInsertRowid), username: provUsername };
      }
      timeline.push({ step: 3, label: 'Compte professionnel créé', detail: `Identifiant : ${provUser.username} (Rôle PRESTATAIRE)` });

      // 4, 5, 6, 7. Création offre Jet-Ski, tarif 4500 DA, commission 15%, publication VOYAGEUR
      let offer = db
        .prepare(`SELECT id, code, price_dzd, commission_rate FROM offers WHERE provider_id = ? AND category = 'Jet-ski' LIMIT 1`)
        .get(providerId) as { id: number; code: string; price_dzd: number; commission_rate: number } | undefined;
      if (!offer) {
        const oCode = nextDocumentNumber(db, 'OFFER', 'OFR-31');
        const oIns = db
          .prepare(
            `INSERT INTO offers (code, provider_id, title, category, wilaya_code, commune, description, duration_label, price_dzd, units_price, commission_rate, capacity_per_slot, available_slots, image_url, is_published)
             VALUES (?, ?, 'Session Jet-Ski Corniche d’Oran (30 min)', 'Jet-ski', '31', 'Aïn El Turck', 'Pilotage jet-ski encadré face aux falaises d’Oran et fort Santa Cruz avec équipement complet.', '30 min', 4500, 4500, 15, 6, 30, '/src/assets/images/exp_oran_jetski_1796242819325.jpg', 1)`
          )
          .run(oCode, providerId);
        offer = { id: Number(oIns.lastInsertRowid), code: oCode, price_dzd: 4500, commission_rate: 15 };
      }
      timeline.push({ step: 4, label: 'Offre Jet-Ski créée', detail: `${offer.code} — Session Jet-Ski Corniche d’Oran` });
      timeline.push({ step: 5, label: 'Tarif défini', detail: '4 500 DA / 4 500 Unités VOYAGEUR' });
      timeline.push({ step: 6, label: 'Commission SILAT définie', detail: '15% (675 DA SILAT / 3 825 DA Prestataire)' });
      timeline.push({ step: 7, label: 'Publication dans VOYAGEUR', detail: 'Offre publiée et visible dans le catalogue national (Wilaya 31)' });

      // 8. Création client
      const cliCode = nextDocumentNumber(db, 'CLIENT', 'CLI');
      const cliIns = db
        .prepare(
          `INSERT INTO clients (code, full_name, phone, email, wilaya_code, address, segment, units_balance)
           VALUES (?, 'Riyad Bencherif', '0770 27 31 99', ?, '27', 'Salamandre, Mostaganem', 'VOYAGEUR Oran', 0)`
        )
        .run(cliCode, `riyad.${Date.now()}@voyageur.dz`);
      const clientId = Number(cliIns.lastInsertRowid);
      timeline.push({ step: 8, label: 'Client créé', detail: `${cliCode} — Riyad Bencherif (Mostaganem)` });

      // 9. Recharge unités (5 000 DA en espèces au guichet Mostaganem)
      const recharge = rechargeClientUnits(db, {
        clientId,
        amountUnits: 5000,
        source: 'GUICHET_ESPECES',
        agencyId: 1,
        notes: 'Recharge initiale Scénario Oran 18 étapes',
        actor,
      });
      timeline.push({ step: 9, label: 'Unités rechargées', detail: `${recharge.txRef} (+5 000 unités, reçu ${recharge.docNumber})` });

      // 10 & 11. Achat prestation & génération billet QR
      const sale = executeSaleAndTicket(db, {
        clientId,
        offerId: offer.id,
        quantity: 1,
        paymentChannel: 'UNITES_VOYAGEUR',
        agencyId: 1,
        actor,
      });
      timeline.push({ step: 10, label: 'Prestation achetée', detail: `Vente ${sale.saleRef} — 4 500 unités débitées (solde restant : 500)` });
      timeline.push({ step: 11, label: 'Billet QR généré', detail: `${sale.ticketNumber} (${sale.qrToken})` });

      // 12, 13, 14, 15. Vérification par le prestataire d'Oran, confirmation, calcul commission & dette
      const scan = verifyAndRealizeTicket(db, {
        codeOrToken: sale.qrToken!,
        channel: 'SMART_CAISSE_PRESTATAIRE',
        actor: {
          userId: provUser.id,
          name: 'Karim Benyahia',
          role: 'PRESTATAIRE',
          providerId,
        },
      });
      timeline.push({ step: 12, label: 'Billet vérifié par le prestataire', detail: `Scan Smart Caisse Oran : ${scan.ticketNumber}` });
      timeline.push({ step: 13, label: 'Réalisation confirmée', detail: `Statut billet passé à "Utilisé" — Bon ${scan.bonNum}` });
      timeline.push({ step: 14, label: 'Commission SILAT calculée', detail: `${scan.commissionDzd} DA acquise (15%)` });
      timeline.push({ step: 15, label: 'Dette prestataire enregistrée', detail: `${scan.providerNetDzd} DA due à Oran Nautique Jet-Ski Pro` });

      // 16 & 17. Règlement réel au prestataire & génération bordereau justificatif
      const settlement = recordProviderSettlement(db, {
        providerId,
        amountDzd: scan.providerNetDzd,
        paymentMethod: 'VIREMENT_BANCAIRE',
        proofRef: `VIR-CPA-${Date.now().toString().slice(-6)}`,
        periodLabel: new Date().toISOString().slice(0, 7),
        notes: 'Règlement réel prestation Jet-Ski Oran',
        actor,
      });
      timeline.push({ step: 16, label: 'Règlement réel enregistré', detail: `${settlement.settlementRef} — ${settlement.amountDzd} DA réglés` });
      timeline.push({ step: 17, label: 'Justificatifs générés', detail: `Facture ${sale.invoiceNum}, Reçu ${sale.receiptNum}, Bon ${scan.bonNum}, Bordereau ${settlement.bordereauNum}` });
      timeline.push({ step: 18, label: 'Résultat consultable au Tableau de bord', detail: 'Trésorerie, Passif Unités (500 DA), Commission (+675 DA) et Dette Oran (0 DA) synchronisés.' });

      res.json({ ok: true, timeline, providerUsername: provUser.username });
    } catch (err) {
      res.status(400).json({ error: (err as Error).message });
    }
  });

  return router;
}
