import { Router } from 'express';
import type { DatabaseSync } from 'node:sqlite';
import { validateCashClosureVariance } from '../../shared/finance.ts';
import { getCibEdahabiaConfig } from '../config.ts';
import { nextDocumentNumber, runInTransaction, writeAuditLog } from '../db.ts';
import {
  requireAuthMiddleware,
  requireRoles,
  type AuthedRequest,
} from '../security.ts';
import {
  executeSaleAndTicket,
  getProviderPayableBalance,
  rechargeClientUnits,
  verifyAndRealizeTicket,
} from '../services/operations.ts';
import { resolveSessionUser } from './auth.ts';

export function createCaisseRouter(db: DatabaseSync): Router {
  const router = Router();
  const auth = requireAuthMiddleware((tok) => resolveSessionUser(db, tok));
  router.use(auth);

  // --- PRESTATAIRE SMART CAISSE (Strict isolation by req.user.provider_id!) ---
  router.get(
    '/provider/overview',
    requireRoles(['PRESTATAIRE', 'SUPER_ADMIN']),
    (req: AuthedRequest, res) => {
      const requestedProviderId = req.query.providerId ? Number(req.query.providerId) : null;
      const providerId =
        req.user?.role_code === 'PRESTATAIRE' ? req.user.provider_id : requestedProviderId;
      if (!providerId) {
        res.status(400).json({ error: 'Aucun compte prestataire associé.' });
        return;
      }

      const provider = db
        .prepare('SELECT p.*, w.name as wilaya_name FROM providers p JOIN wilayas w ON w.code = p.wilaya_code WHERE p.id = ?')
        .get(providerId);
      const offers = db
        .prepare('SELECT * FROM offers WHERE provider_id = ? ORDER BY id DESC')
        .all(providerId);
      const tickets = db
        .prepare(
          `SELECT t.*, c.full_name as client_name, o.title as offer_title, s.gross_amount_dzd, s.commission_amount_dzd, s.provider_net_dzd
           FROM tickets t
           JOIN clients c ON c.id = t.client_id
           JOIN offers o ON o.id = t.offer_id
           JOIN sales s ON s.id = t.sale_id
           WHERE t.provider_id = ?
           ORDER BY t.id DESC`
        )
        .all(providerId);
      const settlements = db
        .prepare('SELECT * FROM provider_settlements WHERE provider_id = ? ORDER BY id DESC')
        .all(providerId);
      const documents = db
        .prepare(
          `SELECT * FROM documents
           WHERE (entity_type = 'settlement' AND entity_id IN (SELECT id FROM provider_settlements WHERE provider_id = ?))
              OR (entity_type = 'ticket' AND entity_id IN (SELECT id FROM tickets WHERE provider_id = ?))
           ORDER BY id DESC`
        )
        .all(providerId, providerId);
      const balance = getProviderPayableBalance(db, providerId);

      res.json({ provider, offers, tickets, settlements, documents, balance });
    }
  );

  router.post(
    '/provider/scan',
    requireRoles(['PRESTATAIRE', 'SUPER_ADMIN', 'AGENT_GUICHET']),
    (req: AuthedRequest, res) => {
      try {
        const { codeOrToken } = req.body as { codeOrToken: string };
        const result = verifyAndRealizeTicket(db, {
          codeOrToken,
          channel: 'SMART_CAISSE_PRESTATAIRE',
          actor: {
            userId: req.user?.id ?? null,
            name: req.user?.full_name ?? 'Prestataire',
            role: req.user?.role_code ?? 'PRESTATAIRE',
            providerId: req.user?.provider_id ?? null,
          },
        });
        res.json(result);
      } catch (err) {
        res.status(400).json({ error: (err as Error).message });
      }
    }
  );

  // --- GUICHET SILAT SMART CAISSE ---
  router.get(
    '/guichet/overview',
    requireRoles(['SUPER_ADMIN', 'RESPONSABLE_AGENCE', 'AGENT_GUICHET', 'RESPONSABLE_FINANCIER']),
    (req: AuthedRequest, res) => {
      const agencyId = req.query.agencyId ? Number(req.query.agencyId) : req.user?.agency_id ?? 1;
      const agency = db.prepare('SELECT * FROM agencies WHERE id = ?').get(agencyId);
      const openClosure = db
        .prepare(`SELECT * FROM cash_closures WHERE agency_id = ? AND status = 'OUVERTE' ORDER BY id DESC LIMIT 1`)
        .get(agencyId);
      const closuresHistory = db
        .prepare('SELECT * FROM cash_closures WHERE agency_id = ? ORDER BY id DESC LIMIT 20')
        .all(agencyId);
      const todayOperations = db
        .prepare(
          `SELECT * FROM financial_entries
           WHERE agency_id = ? AND date(created_at) = date('now')
           ORDER BY id DESC`
        )
        .all(agencyId);
      const clients = db.prepare('SELECT id, code, full_name, phone, units_balance, wilaya_code FROM clients ORDER BY id DESC').all();
      const offers = db
        .prepare(
          `SELECT o.*, p.name as provider_name, w.name as wilaya_name
           FROM offers o JOIN providers p ON p.id = o.provider_id JOIN wilayas w ON w.code = o.wilaya_code
           WHERE o.is_published = 1 ORDER BY o.id DESC`
        )
        .all();

      res.json({ agency, openClosure, closuresHistory, todayOperations, clients, offers });
    }
  );

  router.post(
    '/guichet/open',
    requireRoles(['SUPER_ADMIN', 'RESPONSABLE_AGENCE', 'AGENT_GUICHET']),
    (req: AuthedRequest, res) => {
      const agencyId = Number(req.body.agencyId || req.user?.agency_id || 1);
      const openingFloat = Math.max(0, Math.round(Number(req.body.openingFloatDzd || 0)));
      const alreadyOpen = db
        .prepare(`SELECT id FROM cash_closures WHERE agency_id = ? AND status = 'OUVERTE'`)
        .get(agencyId);
      if (alreadyOpen) {
        res.status(400).json({ error: 'Une session de caisse est déjà ouverte pour ce guichet.' });
        return;
      }
      const ref = nextDocumentNumber(db, 'CASH_CLOSURE', 'CAI');
      db.prepare(
        `INSERT INTO cash_closures (reference, agency_id, opened_by_user_id, opening_float_dzd, expected_cash_dzd, status)
         VALUES (?, ?, ?, ?, ?, 'OUVERTE')`
      ).run(ref, agencyId, req.user?.id ?? null, openingFloat, openingFloat);
      res.json({ reference: ref });
    }
  );

  router.post(
    '/guichet/close',
    requireRoles(['SUPER_ADMIN', 'RESPONSABLE_AGENCE', 'AGENT_GUICHET', 'RESPONSABLE_FINANCIER']),
    (req: AuthedRequest, res) => {
      try {
        const { closureId, countedCashDzd, justification } = req.body as {
          closureId: number;
          countedCashDzd: number;
          justification: string;
        };
        const closure = db.prepare('SELECT * FROM cash_closures WHERE id = ?').get(Number(closureId)) as
          | { id: number; reference: string; agency_id: number; expected_cash_dzd: number; status: string }
          | undefined;
        if (!closure || closure.status !== 'OUVERTE') {
          res.status(400).json({ error: 'Session de caisse introuvable ou déjà clôturée.' });
          return;
        }
        const check = validateCashClosureVariance(
          closure.expected_cash_dzd,
          Number(countedCashDzd),
          justification || ''
        );
        if (!check.valid) {
          res.status(400).json({ error: check.error });
          return;
        }
        runInTransaction(db, () => {
          db.prepare(
            `UPDATE cash_closures
             SET counted_cash_dzd = ?, variance_dzd = ?, variance_justification = ?, closed_by_user_id = ?, status = 'CLOTUREE', closed_at = datetime('now')
             WHERE id = ?`
          ).run(
            Math.round(Number(countedCashDzd)),
            check.varianceDzd,
            justification || '',
            req.user?.id ?? null,
            closure.id
          );
          const docNum = nextDocumentNumber(db, 'RAPPORT_CAISSE', 'RCA');
          db.prepare(
            `INSERT INTO documents (doc_number, doc_type, title, entity_type, entity_id, amount_dzd, status, payload_json, created_by_user_id)
             VALUES (?, 'RAPPORT_CAISSE', ?, 'cash_closure', ?, ?, 'CLOTURE', ?, ?)`
          ).run(
            docNum,
            `Rapport de clôture de caisse ${closure.reference}`,
            closure.id,
            Math.round(Number(countedCashDzd)),
            JSON.stringify({
              docNum,
              closureRef: closure.reference,
              expectedCashDzd: closure.expected_cash_dzd,
              countedCashDzd: Math.round(Number(countedCashDzd)),
              varianceDzd: check.varianceDzd,
              justification: justification || 'Aucun écart',
            }),
            req.user?.id ?? null
          );
          writeAuditLog(db, {
            actorUserId: req.user?.id,
            actorName: req.user?.full_name || '',
            actorRole: req.user?.role_code || '',
            action: 'CLOTURE_CAISSE',
            targetType: 'cash_closure',
            targetId: String(closure.id),
            details: { expected: closure.expected_cash_dzd, counted: countedCashDzd, variance: check.varianceDzd },
          });
        });
        res.json({ ok: true, varianceDzd: check.varianceDzd });
      } catch (err) {
        res.status(400).json({ error: (err as Error).message });
      }
    }
  );

  return router;
}

export function createVoyageurRouter(db: DatabaseSync): Router {
  const router = Router();
  const auth = requireAuthMiddleware((tok) => resolveSessionUser(db, tok));

  // Public catalog across all 58 wilayas
  router.get('/catalog', (req, res) => {
    const wilaya = (req.query.wilaya as string) || '';
    const category = (req.query.category as string) || '';
    const search = (req.query.q as string) || '';

    const where = ['o.is_published = 1', 'p.is_active = 1'];
    const params: unknown[] = [];
    if (wilaya) {
      where.push('o.wilaya_code = ?');
      params.push(wilaya);
    }
    if (category) {
      where.push('o.category = ?');
      params.push(category);
    }
    if (search.trim()) {
      where.push('(LOWER(o.title) LIKE ? OR LOWER(o.commune) LIKE ? OR LOWER(p.name) LIKE ?)');
      const term = `%${search.trim().toLowerCase()}%`;
      params.push(term, term, term);
    }

    const offers = db
      .prepare(
        `SELECT o.*, p.name as provider_name, p.booking_terms, w.name as wilaya_name
         FROM offers o
         JOIN providers p ON p.id = o.provider_id
         JOIN wilayas w ON w.code = o.wilaya_code
         WHERE ${where.join(' AND ')}
         ORDER BY o.id DESC`
      )
      .all(...params);

    const wilayas = db.prepare('SELECT code, name, region, network_status FROM wilayas ORDER BY code ASC').all();
    res.json({
      offers,
      wilayas,
      cibEdahabia: getCibEdahabiaConfig(),
    });
  });

  // Authenticated client VOYAGEUR actions (also accessible if SUPER_ADMIN tests client profile)
  router.use(auth);

  function resolveClientId(req: AuthedRequest): number {
    if (req.user?.client_id) return req.user.client_id;
    const requested = req.query.clientId || req.body?.clientId;
    if (requested && req.user?.role_code !== 'CLIENT_VOYAGEUR') {
      return Number(requested);
    }
    const firstClient = db.prepare('SELECT id FROM clients ORDER BY id ASC LIMIT 1').get() as
      | { id: number }
      | undefined;
    if (!firstClient) throw new Error('Aucun profil client VOYAGEUR trouvé.');
    return firstClient.id;
  }

  router.get('/me', (req: AuthedRequest, res) => {
    try {
      const clientId = resolveClientId(req);
      const client = db
        .prepare('SELECT c.*, w.name as wilaya_name FROM clients c JOIN wilayas w ON w.code = c.wilaya_code WHERE c.id = ?')
        .get(clientId);
      const unitTransactions = db
        .prepare('SELECT * FROM unit_transactions WHERE client_id = ? ORDER BY id DESC LIMIT 50')
        .all(clientId);
      const tickets = db
        .prepare(
          `SELECT t.*, o.title as offer_title, o.wilaya_code, o.commune, o.image_url, p.name as provider_name, p.booking_terms,
                  s.gross_amount_dzd, s.payment_channel
           FROM tickets t
           JOIN offers o ON o.id = t.offer_id
           JOIN providers p ON p.id = t.provider_id
           JOIN sales s ON s.id = t.sale_id
           WHERE t.client_id = ?
           ORDER BY t.id DESC`
        )
        .all(clientId);
      const reservations = db
        .prepare(
          `SELECT r.*, o.title as offer_title, p.name as provider_name
           FROM reservations r JOIN offers o ON o.id = r.offer_id JOIN providers p ON p.id = r.provider_id
           WHERE r.client_id = ? ORDER BY r.id DESC`
        )
        .all(clientId);
      const refunds = db
        .prepare(
          `SELECT rc.*, t.ticket_number FROM refunds_cancellations rc JOIN tickets t ON t.id = rc.ticket_id
           WHERE rc.client_id = ? ORDER BY rc.id DESC`
        )
        .all(clientId);
      const favorites = (
        db.prepare('SELECT offer_id FROM favorites WHERE client_id = ?').all(clientId) as { offer_id: number }[]
      ).map((f) => f.offer_id);
      const notifications = db
        .prepare('SELECT * FROM notifications WHERE client_id = ? ORDER BY id DESC LIMIT 30')
        .all(clientId);
      const supportTickets = db
        .prepare('SELECT * FROM support_tickets WHERE client_id = ? ORDER BY id DESC')
        .all(clientId);

      res.json({
        client,
        unitTransactions,
        tickets,
        reservations,
        refunds,
        favorites,
        notifications,
        supportTickets,
      });
    } catch (err) {
      res.status(400).json({ error: (err as Error).message });
    }
  });

  router.post('/redeem-code', (req: AuthedRequest, res) => {
    try {
      const clientId = resolveClientId(req);
      const { code } = req.body as { code: string };
      const source = code?.trim().toUpperCase().startsWith('DIGI') ? 'CODE_NUMERIQUE' : 'CARTE_RECHARGE';
      const result = rechargeClientUnits(db, {
        clientId,
        amountUnits: 0,
        source,
        cardSecretCode: code,
        actor: {
          userId: req.user?.id ?? null,
          name: req.user?.full_name ?? 'Client VOYAGEUR',
          role: req.user?.role_code ?? 'CLIENT_VOYAGEUR',
        },
      });
      res.json(result);
    } catch (err) {
      res.status(400).json({ error: (err as Error).message });
    }
  });

  router.post('/purchase', (req: AuthedRequest, res) => {
    try {
      const clientId = resolveClientId(req);
      const { offerId, quantity, idempotencyKey } = req.body as {
        offerId: number;
        quantity?: number;
        idempotencyKey?: string;
      };
      const result = executeSaleAndTicket(db, {
        clientId,
        offerId: Number(offerId),
        quantity: Number(quantity || 1),
        paymentChannel: 'UNITES_VOYAGEUR',
        agencyId: 1,
        idempotencyKey,
        actor: {
          userId: req.user?.id ?? null,
          name: req.user?.full_name ?? 'Client VOYAGEUR',
          role: req.user?.role_code ?? 'CLIENT_VOYAGEUR',
        },
      });
      res.json(result);
    } catch (err) {
      res.status(400).json({ error: (err as Error).message });
    }
  });

  router.post('/reserve', (req: AuthedRequest, res) => {
    try {
      const clientId = resolveClientId(req);
      const { offerId, quantity, scheduledDate, notes } = req.body as {
        offerId: number;
        quantity?: number;
        scheduledDate?: string;
        notes?: string;
      };
      const offer = db.prepare('SELECT id, provider_id, price_dzd FROM offers WHERE id = ?').get(Number(offerId)) as
        | { id: number; provider_id: number; price_dzd: number }
        | undefined;
      if (!offer) {
        res.status(404).json({ error: 'Offre introuvable.' });
        return;
      }
      const qty = Math.max(1, Number(quantity || 1));
      const ref = nextDocumentNumber(db, 'RESERVATION', 'RSV');
      db.prepare(
        `INSERT INTO reservations (reference, client_id, offer_id, provider_id, agency_id, quantity, scheduled_date, total_dzd, status, notes)
         VALUES (?, ?, ?, ?, 1, ?, ?, ?, 'EN_ATTENTE', ?)`
      ).run(
        ref,
        clientId,
        offer.id,
        offer.provider_id,
        qty,
        scheduledDate || new Date().toISOString().slice(0, 10),
        offer.price_dzd * qty,
        notes || ''
      );
      res.json({ reference: ref });
    } catch (err) {
      res.status(400).json({ error: (err as Error).message });
    }
  });

  router.post('/favorites/toggle', (req: AuthedRequest, res) => {
    const clientId = resolveClientId(req);
    const offerId = Number(req.body.offerId);
    const exists = db
      .prepare('SELECT 1 FROM favorites WHERE client_id = ? AND offer_id = ?')
      .get(clientId, offerId);
    if (exists) {
      db.prepare('DELETE FROM favorites WHERE client_id = ? AND offer_id = ?').run(clientId, offerId);
      res.json({ favorited: false });
    } else {
      db.prepare('INSERT INTO favorites (client_id, offer_id) VALUES (?, ?)').run(clientId, offerId);
      res.json({ favorited: true });
    }
  });

  router.post('/support', (req: AuthedRequest, res) => {
    const clientId = resolveClientId(req);
    const { subject, message } = req.body as { subject: string; message: string };
    if (!subject?.trim() || !message?.trim()) {
      res.status(400).json({ error: 'Objet et message requis.' });
      return;
    }
    const ref = nextDocumentNumber(db, 'SUPPORT', 'SUP');
    db.prepare(
      `INSERT INTO support_tickets (reference, client_id, subject, message, status)
       VALUES (?, ?, ?, ?, 'OUVERT')`
    ).run(ref, clientId, subject.trim(), message.trim());
    res.json({ reference: ref });
  });

  return router;
}
